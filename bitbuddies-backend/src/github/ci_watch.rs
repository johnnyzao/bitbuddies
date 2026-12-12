//! Follows the GitHub Actions runs that a pushed commit starts.
//!
//! Agents rarely ask GitHub for the outcome of their own push, so the office polls the
//! workflow runs of the pushed branch, projects a running room signal, and reports
//! the final verdict as an activity of the agent that pushed.

use super::{PR_URL, ci, target_room};
use crate::{
    api::App,
    config::Config,
    office::str_at,
    sources::{clean, now},
};
use regex::Regex;
use reqwest::{Client, StatusCode, Url, header};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashMap},
    path::PathBuf,
    sync::{Arc, LazyLock},
    time::Duration,
};
use time::{OffsetDateTime, format_description::well_known::Rfc3339};

/// A push older than this when the office first sees it is history, not news.
const PUSH_WINDOW_MS: u64 = 15 * 60_000;
const FIRST_LOOK_MS: u64 = 20_000;
const POLL_MS: u64 = 20_000;
const SLOW_POLL_MS: u64 = 60_000;
const SLOW_AFTER_MS: u64 = 10 * 60_000;
/// Repositories without workflows for the branch never start a run.
const NO_RUN_MS: u64 = 5 * 60_000;
const GIVE_UP_MS: u64 = 2 * 3_600_000;
const RETRY_MS: u64 = 60_000;
const BACKOFF_MS: u64 = 5 * 60_000;
/// Longer than the room alarm, so the receipt outlives the red lights it causes.
const RESULT_TTL_MS: u64 = 30 * 60_000;
const RESULTS_PER_AGENT: usize = 8;
const TICK: Duration = Duration::from_secs(5);
const BODY_LIMIT: usize = 4 * 1024 * 1024;
pub(super) const RESULT_ID_PREFIX: &str = "ci-watch:";

static REPO: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[A-Za-z0-9_.-]{1,100}/[A-Za-z0-9_.-]{1,100}$").unwrap());

#[derive(Clone, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub(crate) struct Key {
    repo: String,
    branch: String,
}

struct Watch {
    agent: String,
    room: String,
    push_id: String,
    commit: Option<String>,
    pushed_at: u64,
    started: bool,
    due: u64,
    etag: Option<String>,
    body: Option<Value>,
}

impl Watch {
    fn deadline(&self) -> u64 {
        self.pushed_at
            .saturating_add(if self.started { GIVE_UP_MS } else { NO_RUN_MS })
    }
}

struct Poll {
    key: Key,
    push_id: String,
    etag: Option<String>,
}

pub(crate) enum Reply {
    Runs {
        body: Value,
        etag: Option<String>,
    },
    NotModified,
    /// The repository is private, renamed or gone: nothing more to learn.
    Gone,
    Retry(u64),
}

enum Verdict {
    Wait { started: bool },
    Quiet,
    Report(bool, Value),
}

#[derive(Default)]
pub(crate) struct CiWatch {
    /// One watch per branch: a newer push supersedes the runs of the previous one.
    watches: BTreeMap<Key, Watch>,
    seen: HashMap<String, u64>,
    /// The repository each room last pushed to, for pushes whose output omitted it.
    repos: HashMap<String, String>,
    results: HashMap<String, Vec<Value>>,
    /// Verdicts are kept on disk so a server restart does not clear a red room.
    store: Option<PathBuf>,
}

impl CiWatch {
    pub(crate) fn load(store: PathBuf) -> Self {
        let results = std::fs::read(&store)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
            .and_then(|mut saved| serde_json::from_value(saved["results"].take()).ok())
            .unwrap_or_default();
        Self {
            results,
            store: Some(store),
            ..Self::default()
        }
    }

    fn save(&self) {
        if let Some(store) = &self.store {
            // Losing the file only costs the alarm after a restart.
            let _ = crate::office::atomic_json(store, &json!({"results":self.results}));
        }
    }

    pub(crate) fn observe<'a>(&mut self, agents: impl Iterator<Item = &'a Value>, now: u64) {
        let agents: Vec<_> = agents
            .filter(|agent| !str_at(agent, "id").starts_with("demo:"))
            .collect();
        let mut learned: HashMap<&str, (u64, String)> = HashMap::new();
        for agent in &agents {
            for activity in agent["recent"].as_array().into_iter().flatten() {
                let room = target_room(activity).unwrap_or_else(|| str_at(agent, "roomId"));
                let at = activity["at"].as_u64().unwrap_or_default();
                let repo = activity["github"]["repo"]
                    .as_str()
                    .map(str::to_owned)
                    .or_else(|| {
                        let url = PR_URL.find(activity["detail"].as_str()?)?;
                        let path = url.as_str().strip_prefix("https://github.com/")?;
                        let (owner, rest) = path.split_once('/')?;
                        Some(format!("{owner}/{}", rest.split('/').next()?))
                    });
                if let Some(repo) = repo.filter(|repo| REPO.is_match(repo))
                    && !room.is_empty()
                    && learned.get(room).is_none_or(|(when, _)| at >= *when)
                {
                    learned.insert(room, (at, repo));
                }
            }
        }
        self.repos
            .extend(learned.into_iter().map(|(room, (_, repo))| (room.to_owned(), repo)));
        for agent in &agents {
            let id = str_at(agent, "id");
            for activity in agent["recent"].as_array().into_iter().flatten() {
                let github = &activity["github"];
                let at = activity["at"].as_u64().unwrap_or_default();
                if str_at(github, "kind") != "push" || at > now || now - at > PUSH_WINDOW_MS {
                    continue;
                }
                let room = target_room(activity).unwrap_or_else(|| str_at(agent, "roomId"));
                let receipt = format!("{id}:{}", str_at(activity, "id"));
                if self.seen.insert(receipt.clone(), at).is_some() {
                    continue;
                }
                let branch = str_at(github, "branch");
                let Some(repo) = github["repo"]
                    .as_str()
                    .or_else(|| self.repos.get(room).map(String::as_str))
                    .filter(|repo| REPO.is_match(repo))
                else {
                    continue;
                };
                if branch.is_empty() || branch.len() > 200 {
                    continue;
                }
                let key = Key {
                    repo: repo.to_owned(),
                    branch: branch.to_owned(),
                };
                if self
                    .watches
                    .get(&key)
                    .is_some_and(|watch| watch.pushed_at > at)
                {
                    continue;
                }
                let commit = github["commit"]
                    .as_str()
                    .filter(|sha| (4..=40).contains(&sha.len()))
                    .filter(|sha| sha.bytes().all(|b| b.is_ascii_hexdigit()))
                    .map(str::to_ascii_lowercase);
                self.watches.insert(
                    key,
                    Watch {
                        agent: id.to_owned(),
                        room: room.to_owned(),
                        push_id: receipt,
                        commit,
                        pushed_at: at,
                        started: false,
                        due: now.max(at.saturating_add(FIRST_LOOK_MS)),
                        etag: None,
                        body: None,
                    },
                );
            }
        }
        self.seen
            .retain(|_, at| now.saturating_sub(*at) <= 2 * PUSH_WINDOW_MS);
        self.results.retain(|_, results| {
            results.retain(|result| {
                now.saturating_sub(result["at"].as_u64().unwrap_or_default()) <= RESULT_TTL_MS
            });
            !results.is_empty()
        });
    }

    pub(crate) fn running_rooms(&self, now: u64) -> HashMap<&str, Value> {
        let mut latest: HashMap<&str, (&Key, &Watch)> = HashMap::new();
        for (key, watch) in &self.watches {
            if watch.room.is_empty() || watch.deadline() <= now {
                continue;
            }
            let selected = latest.entry(watch.room.as_str()).or_insert((key, watch));
            if watch.pushed_at > selected.1.pushed_at {
                *selected = (key, watch);
            }
        }
        latest
            .into_iter()
            .map(|(room, (key, watch))| {
                let branch = clean(&key.branch, 200);
                let effect = json!({"kind":"ci_running","text":format!("CI running · {branch}"),
                    "branch":branch,"at":watch.pushed_at,"until":watch.deadline(),"agentId":watch.agent});
                (room, effect)
            })
            .collect()
    }

    /// Show each verdict among the recent activities of the agent that pushed.
    pub(crate) fn decorate(&self, agents: &mut BTreeMap<String, Value>) {
        for (id, results) in &self.results {
            let Some(agent) = agents.get_mut(id) else {
                continue;
            };
            let Some(recent) = agent["recent"].as_array_mut() else {
                continue;
            };
            for result in results {
                if !recent.iter().any(|item| item["id"] == result["id"]) {
                    recent.push(result.clone());
                }
            }
            recent.sort_by_key(|item| item["at"].as_u64().unwrap_or_default());
            let latest = results.iter().max_by_key(|r| r["at"].as_u64());
            if let Some(latest) = latest
                && latest["at"].as_u64() > agent["activity"]["at"].as_u64()
            {
                agent["activity"] = latest.clone();
            }
        }
    }

    pub(crate) fn outcomes(&self) -> impl Iterator<Item = (&str, &Value)> {
        self.results.iter().flat_map(|(agent, results)| {
            results.iter().map(|result| (agent.as_str(), result))
        })
    }

    fn due(&self, now: u64) -> Vec<Poll> {
        self.watches
            .iter()
            .filter(|(_, watch)| watch.due <= now)
            .map(|(key, watch)| Poll {
                key: key.clone(),
                push_id: watch.push_id.clone(),
                etag: watch.etag.clone(),
            })
            .collect()
    }

    fn apply_poll(&mut self, poll: &Poll, reply: Reply, now: u64) -> bool {
        if self.watches.get(&poll.key).is_some_and(|watch| watch.push_id == poll.push_id) {
            return self.apply(&poll.key, reply, now);
        }
        false
    }

    /// Returns whether the office needs an updated snapshot.
    fn apply(&mut self, key: &Key, reply: Reply, now: u64) -> bool {
        let Some(watch) = self.watches.get_mut(key) else {
            return false;
        };
        match reply {
            Reply::Gone => {
                self.watches.remove(key);
                return true;
            }
            Reply::Retry(delay) => {
                let deadline = watch.deadline();
                if now >= deadline {
                    self.watches.remove(key);
                    return true;
                }
                watch.due = now.saturating_add(delay).min(deadline);
                return false;
            }
            Reply::NotModified => {}
            Reply::Runs { body, etag } => {
                watch.body = Some(body);
                watch.etag = etag;
            }
        }
        let verdict = watch
            .body
            .as_ref()
            .map_or(Verdict::Wait { started: false }, |body| {
                judge(body, watch, &key.branch)
            });
        let age = now.saturating_sub(watch.pushed_at);
        match verdict {
            Verdict::Wait { started } => {
                let deadline_before = watch.deadline();
                watch.started |= started;
                let deadline = watch.deadline();
                if now >= deadline {
                    self.watches.remove(key);
                    return true;
                }
                let pause = if age > SLOW_AFTER_MS { SLOW_POLL_MS } else { POLL_MS };
                watch.due = now.saturating_add(pause).min(deadline);
                deadline_before != deadline
            }
            Verdict::Quiet => {
                self.watches.remove(key);
                true
            }
            Verdict::Report(passed, run) => {
                let agent = watch.agent.clone();
                let activity = receipt(passed, &run, key, &watch.room, now);
                self.watches.remove(key);
                let results = self.results.entry(agent).or_default();
                // A restart forgets which pushes were followed, so a restored verdict can be found again.
                if results.iter().any(|result| result["id"] == activity["id"]) {
                    return true;
                }
                results.push(activity);
                let excess = results.len().saturating_sub(RESULTS_PER_AGENT);
                results.drain(..excess);
                self.save();
                true
            }
        }
    }
}

fn timestamp(value: &Value) -> Option<u64> {
    let stamp = OffsetDateTime::parse(value.as_str()?, &Rfc3339).ok()?;
    u64::try_from(stamp.unix_timestamp_nanos() / 1_000_000).ok()
}

fn judge(body: &Value, watch: &Watch, branch: &str) -> Verdict {
    let runs: Vec<_> = body["workflow_runs"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|run| run["head_branch"] == branch)
        .filter(|run| match &watch.commit {
            Some(commit) => run["head_sha"]
                .as_str()
                .is_some_and(|sha| sha.to_ascii_lowercase().starts_with(commit.as_str())),
            // Without the commit, take the runs created around or after the push.
            None => timestamp(&run["created_at"])
                .is_some_and(|created| created.saturating_add(120_000) >= watch.pushed_at),
        })
        .collect();
    if runs.is_empty() {
        return Verdict::Wait { started: false };
    }
    let completed = |run: &Value| run["status"] == "completed";
    if let Some(failed) = runs.iter().find(|run| {
        completed(run)
            && matches!(
                run["conclusion"].as_str(),
                Some("failure" | "timed_out" | "startup_failure")
            )
    }) {
        return Verdict::Report(false, (*failed).clone());
    }
    if !runs.iter().all(|run| completed(run)) {
        return Verdict::Wait { started: true };
    }
    // Cancelled, skipped and neutral runs say nothing about the commit.
    runs.iter()
        .find(|run| run["conclusion"] == "success")
        .map_or(Verdict::Quiet, |run| Verdict::Report(true, (*run).clone()))
}

fn receipt(passed: bool, run: &Value, key: &Key, room: &str, now: u64) -> Value {
    let mut event = ci(passed, &key.branch);
    if let Some(workflow) = run["name"]
        .as_str()
        .filter(|name| !name.trim().is_empty() && !name.eq_ignore_ascii_case("ci"))
    {
        event.title = ci(passed, workflow).title;
    }
    let run_id = run["id"].as_u64().unwrap_or_default();
    let mut activity = json!({"id":format!("{RESULT_ID_PREFIX}{run_id}:{}", event.kind),"kind":"git",
        "icon":event.icon,"text":event.title,"at":now,"tool":"GitHub",
        "github":{"kind":event.kind,"subject":event.subject,"repo":key.repo,"branch":clean(&key.branch, 200),"roomId":room}});
    if let Some(commit) = run["head_sha"].as_str() {
        activity["github"]["commit"] = json!(clean(commit, 40));
    }
    if let Some(url) = run["html_url"]
        .as_str()
        .filter(|url| url.starts_with(&format!("https://github.com/{}/", key.repo)))
    {
        activity["detail"] = json!(clean(url, 300));
    }
    if !passed {
        activity["error"] = json!(true);
    }
    activity
}

pub(crate) fn enabled(config: &Config) -> bool {
    !config.demo
        && crate::config::setting("BITBUDDIES_CI_WATCH")
            .ok()
            .is_none_or(|flag| {
                !matches!(
                    flag.trim().to_ascii_lowercase().as_str(),
                    "0" | "false" | "off" | "no"
                )
            })
}

pub(super) fn token_file() -> Option<PathBuf> {
    // The update token is scoped to release contents, so it is not reused here.
    crate::config::setting_os("BITBUDDIES_GITHUB_TOKEN_FILE")
        .filter(|path| !path.is_empty())
        .map(PathBuf::from)
}

async fn fetch(client: &Client, key: &Key, etag: Option<String>) -> Reply {
    let Ok(url) = Url::parse_with_params(
        &format!("https://api.github.com/repos/{}/actions/runs", key.repo),
        &[
            ("branch", key.branch.as_str()),
            ("event", "push"),
            ("per_page", "20"),
            ("exclude_pull_requests", "true"),
        ],
    ) else {
        return Reply::Gone;
    };
    let mut request = client
        .get(url)
        .header("accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28");
    if let Some(tag) = etag.and_then(|tag| header::HeaderValue::from_str(&tag).ok()) {
        request = request.header(header::IF_NONE_MATCH, tag);
    }
    if let Some(Ok(authorization)) = token_file()
        .as_deref()
        .map(crate::updates::read_authorization)
    {
        request = request.header(header::AUTHORIZATION, authorization);
    }
    let Ok(mut response) = request.send().await else {
        return Reply::Retry(RETRY_MS);
    };
    match response.status() {
        StatusCode::NOT_MODIFIED => return Reply::NotModified,
        StatusCode::NOT_FOUND | StatusCode::GONE => return Reply::Gone,
        StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN | StatusCode::TOO_MANY_REQUESTS => {
            return Reply::Retry(BACKOFF_MS);
        }
        status if status.is_success() => {}
        _ => return Reply::Retry(RETRY_MS),
    }
    let etag = response
        .headers()
        .get(header::ETAG)
        .and_then(|tag| tag.to_str().ok())
        .filter(|tag| !tag.is_empty() && tag.len() <= 200)
        .map(str::to_owned);
    let mut data = Vec::new();
    loop {
        match response.chunk().await {
            Ok(Some(chunk)) if data.len() + chunk.len() <= BODY_LIMIT => {
                data.extend_from_slice(&chunk);
            }
            Ok(None) => break,
            _ => return Reply::Retry(RETRY_MS),
        }
    }
    match serde_json::from_slice(&data) {
        Ok(body) => Reply::Runs { body, etag },
        Err(_) => Reply::Retry(RETRY_MS),
    }
}

pub async fn run(app: Arc<App>) {
    if !enabled(&app.config) {
        return;
    }
    let Ok(client) = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(15))
        .user_agent("BitBuddies")
        .build()
    else {
        return;
    };
    loop {
        tokio::time::sleep(TICK).await;
        let due = app.office.lock().expect("office lock").ci_watch.due(now());
        let mut changed = false;
        for mut poll in due {
            let reply = fetch(&client, &poll.key, poll.etag.take()).await;
            changed |= app
                .office
                .lock()
                .expect("office lock")
                .ci_watch
                .apply_poll(&poll, reply, now());
        }
        if changed {
            app.publish_snapshot();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PUSHED: u64 = 1_000_000;

    fn agent(id: &str, room: &str, recent: Value) -> Value {
        json!({"id":id,"roomId":room,"recent":recent,"activity":{"at":PUSHED}})
    }

    fn push(id: &str, at: u64, repo: Option<&str>, commit: Option<&str>) -> Value {
        json!({"id":id,"at":at,"github":{"kind":"push","subject":"main","branch":"main",
            "repo":repo,"commit":commit}})
    }

    fn run(id: u64, sha: &str, status: &str, conclusion: Option<&str>) -> Value {
        json!({"id":id,"name":"CI","head_branch":"main","head_sha":sha,"status":status,
            "conclusion":conclusion,"created_at":"2026-12-07T14:48:43Z",
            "html_url":format!("https://github.com/example/project/actions/runs/{id}")})
    }

    fn runs(list: &[Value]) -> Reply {
        Reply::Runs {
            body: json!({"workflow_runs":list}),
            etag: None,
        }
    }

    fn key() -> Key {
        Key {
            repo: "example/project".into(),
            branch: "main".into(),
        }
    }

    fn watching(recent: Value) -> CiWatch {
        let mut watch = CiWatch::default();
        let agents = [agent("claude:a", "/work/project", recent)];
        watch.observe(agents.iter(), PUSHED + 1_000);
        watch
    }

    #[test]
    fn a_failed_run_of_the_pushed_commit_reaches_the_pushing_agent() {
        let mut watch = watching(json!([push(
            "p1",
            PUSHED,
            Some("example/project"),
            Some("def1234")
        )]));
        assert!(watch.due(PUSHED + 1_000).is_empty());
        assert_eq!(watch.due(PUSHED + FIRST_LOOK_MS).len(), 1);
        let pending = runs(&[run(7, "def1234aa", "in_progress", None)]);
        assert!(watch.apply(&key(), pending, PUSHED + 30_000));
        assert_eq!(watch.running_rooms(PUSHED + 30_000)["/work/project"]["until"], PUSHED + GIVE_UP_MS);
        let older = run(6, "abc0000", "completed", Some("failure"));
        let failed = runs(&[run(7, "def1234aa", "completed", Some("failure")), older]);
        assert!(watch.apply(&key(), failed, PUSHED + 90_000));
        assert!(watch.due(u64::MAX).is_empty());
        assert!(watch.running_rooms(PUSHED + 90_000).is_empty());

        let mut agents = BTreeMap::from([(
            "claude:a".to_owned(),
            agent("claude:a", "/work/project", json!([])),
        )]);
        watch.decorate(&mut agents);
        let agent = &agents["claude:a"];
        let result = &agent["recent"][0];
        assert_eq!(result["github"]["kind"], "ci_failed");
        assert_eq!(result["error"], true);
        assert_eq!(
            result["detail"],
            "https://github.com/example/project/actions/runs/7"
        );
        assert_eq!(agent["activity"]["id"], result["id"]);

        let mut effects = super::super::RoomEffects::default();
        let rooms = effects.sample(agents.values(), PUSHED + 91_000);
        assert_eq!(rooms["/work/project"]["kind"], "alarm");
    }

    #[test]
    fn cancelled_and_superseded_runs_do_not_raise_the_alarm() {
        let mut watch = watching(json!([push(
            "p1",
            PUSHED,
            Some("example/project"),
            Some("aaa1111")
        )]));
        let cancelled = runs(&[run(1, "aaa1111", "completed", Some("cancelled"))]);
        assert_eq!(watch.running_rooms(PUSHED + 1_000)["/work/project"]["agentId"], "claude:a");
        assert!(watch.apply(&key(), cancelled, PUSHED + 60_000));
        assert!(watch.due(u64::MAX).is_empty());
        assert!(watch.running_rooms(PUSHED + 60_000).is_empty());

        let mut watch = watching(json!([
            push("p1", PUSHED, Some("example/project"), Some("aaa1111")),
            push("p2", PUSHED + 500, Some("example/project"), Some("bbb2222")),
        ]));
        let mixed = runs(&[
            run(1, "aaa1111", "completed", Some("failure")),
            run(2, "bbb2222", "in_progress", None),
        ]);
        assert!(watch.apply(&key(), mixed, PUSHED + 60_000));
        let green = runs(&[run(2, "bbb2222", "completed", Some("success"))]);
        assert!(watch.apply(&key(), green, PUSHED + 120_000));
        assert_eq!(watch.results["claude:a"][0]["github"]["kind"], "ci_passed");
        assert!(watch.running_rooms(PUSHED + 120_000).is_empty());
        let mut agents = BTreeMap::from([(
            "claude:a".to_owned(),
            agent("claude:a", "/work/project", json!([])),
        )]);
        watch.decorate(&mut agents);
        let mut effects = super::super::RoomEffects::default();
        let rooms = effects.sample(agents.values(), PUSHED + 120_000);
        assert_eq!(rooms["/work/project"]["kind"], "party");
        assert_eq!(rooms["/work/project"]["text"], "CI passed");
        assert!(effects.sample(agents.values(), PUSHED + 132_000).is_empty());
    }

    #[test]
    fn a_response_for_a_replaced_push_cannot_end_the_current_signal() {
        let mut watch = watching(json!([push("p1", PUSHED, Some("example/project"), None)]));
        let poll = watch.due(PUSHED + FIRST_LOOK_MS).pop().unwrap();
        let later = PUSHED + FIRST_LOOK_MS + 1_000;
        let agents = [agent(
            "claude:b",
            "/work/second",
            json!([push("p2", later, Some("example/project"), None)]),
        )];
        watch.observe(agents.iter(), later);
        assert!(!watch.apply_poll(&poll, Reply::Gone, later + 1));
        let running = watch.running_rooms(later + 1);
        assert_eq!(running.len(), 1);
        assert_eq!(running["/work/second"]["agentId"], "claude:b");
    }

    #[test]
    fn a_cross_project_push_runs_and_celebrates_in_the_target_room() {
        let mut event = push("p1", PUSHED, Some("example/project"), Some("abc1234"));
        event["github"]["roomId"] = json!("/work/project");
        let sender = agent("codex:a", "/work/projectless-chat", json!([event]));
        let mut watch = CiWatch::default();
        watch.observe([&sender].into_iter(), PUSHED + 1_000);
        let during = watch.running_rooms(PUSHED + 30_000);
        assert_eq!(during.len(), 1);
        assert_eq!(during["/work/project"]["kind"], "ci_running");

        assert!(watch.apply(
            &key(), runs(&[run(1, "abc1234aa", "completed", Some("success"))]), PUSHED + 60_000,
        ));
        let mut effects = super::super::RoomEffects::default();
        let rooms = effects.sample_with_outcomes(std::iter::empty(), watch.outcomes(), PUSHED + 60_000);
        assert_eq!(rooms.len(), 1);
        assert_eq!(rooms["/work/project"]["kind"], "party");
        assert_eq!(watch.outcomes().next().unwrap().1["github"]["commit"], "abc1234aa");
        assert!(watch.running_rooms(PUSHED + 60_000).is_empty());
    }

    #[test]
    fn a_push_without_a_remote_uses_the_repository_the_room_last_used() {
        let watch = watching(json!([
            {"id":"pr","at":PUSHED - 5_000,"detail":"https://github.com/example/project/pull/4",
                "github":{"kind":"pr_opened"}},
            push("p1", PUSHED, None, None),
        ]));
        assert_eq!(watch.due(u64::MAX)[0].key, key());

        let unknown = watching(json!([push("p1", PUSHED, None, None)]));
        assert!(unknown.due(u64::MAX).is_empty());

        let mut old = CiWatch::default();
        let agents = [agent(
            "claude:a",
            "/work/project",
            json!([push("p1", PUSHED, Some("example/project"), None)]),
        )];
        old.observe(agents.iter(), PUSHED + PUSH_WINDOW_MS + 1);
        assert!(old.due(u64::MAX).is_empty());
    }

    #[test]
    fn a_branch_without_workflows_stops_being_followed() {
        let mut watch = watching(json!([push("p1", PUSHED, Some("example/project"), None)]));
        assert!(!watch.apply(&key(), runs(&[]), PUSHED + 30_000));
        assert_eq!(watch.due(u64::MAX).len(), 1);
        assert!(watch.apply(&key(), Reply::NotModified, PUSHED + NO_RUN_MS));
        assert!(watch.due(u64::MAX).is_empty());
    }

    struct Scratch(PathBuf);

    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_red_room_survives_a_restart_without_reporting_twice() {
        let dir = Scratch(std::env::temp_dir().join(format!(
            "bitbuddies-ci-watch-{}",
            crate::office::unique_id()
        )));
        let store = dir.0.join("ci-watch.json");
        let recent = json!([push("p1", PUSHED, Some("example/project"), Some("def1234"))]);
        let agents = [agent("claude:a", "/work/project", recent)];
        let failed = || runs(&[run(7, "def1234", "completed", Some("failure"))]);

        let mut before = CiWatch::load(store.clone());
        before.observe(agents.iter(), PUSHED + 1_000);
        assert!(before.apply(&key(), failed(), PUSHED + 60_000));

        let mut after = CiWatch::load(store.clone());
        after.observe(agents.iter(), PUSHED + 120_000);
        let mut effects = super::super::RoomEffects::default();
        let rooms = effects.sample_with_outcomes(std::iter::empty(), after.outcomes(), PUSHED + 120_000);
        assert_eq!(rooms["/work/project"]["kind"], "alarm");
        assert_eq!(rooms["/work/project"]["at"], PUSHED + 60_000);

        // The restored push is followed again, but its verdict is already known.
        assert!(after.apply(&key(), failed(), PUSHED + 125_000));
        assert_eq!(after.outcomes().count(), 1);
    }
}
