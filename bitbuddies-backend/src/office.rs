use crate::{
    config::{Config, Profile, Provider, VERSION},
    demo::Demo,
    quota::{QuotaObservation, QuotaOrigin, quota_time},
    sources::{Session, read_json},
};
use serde::Deserialize;
use serde_json::{Map, Value, json};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap, HashSet},
    fs, io,
    path::{Path, PathBuf},
    sync::{
        LazyLock,
        atomic::{AtomicU64, Ordering},
    },
};
use unicode_normalization::UnicodeNormalization;

mod characters;
mod projection_roster;
mod context_windows;
mod quota_ledger;
mod room_index;
use characters::CharacterLedger;
use projection_roster::ProjectionRoster;
use quota_ledger::QuotaLedger;
use room_index::{SeatingIndex, labels};

#[derive(Deserialize)]
struct CastMember {
    name: String,
    look: String,
    seed: u32,
}

static HUMAN_CAST: LazyLock<Vec<CastMember>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("../../shared/bitbuddies-human-cast.json"))
        .expect("catalogue of the human cast")
});

fn cast_name(seed: u32, look: &str) -> &'static str {
    if let Some(member) = HUMAN_CAST.iter().find(|member| member.seed == seed) {
        return &member.name;
    }
    let mut pool = HUMAN_CAST.iter().filter(|member| member.look == look);
    let count = pool.clone().count();
    // Use the renderer's hash and ordering for seeds outside the gallery.
    let mut value = seed ^ 0x4c19f5aa;
    value = (value ^ (value >> 16)).wrapping_mul(0x7feb352d);
    value = (value ^ (value >> 15)).wrapping_mul(0x846ca68b);
    let index = (value ^ (value >> 16)) as usize % count;
    &pool.nth(index).expect("cast for the selected finish").name
}

const CODEX_HOOK_PROFILES: &str = "codex-hook-profiles.json";
const DISMISSED_SESSIONS: &str = "dismissed-sessions.json";
const DISMISSED_TTL_MS: u64 = 14 * 86_400_000;

pub struct Office {
    pub snapshot: Value,
    pub feed: Vec<Value>,
    pub(crate) approval_feed: Vec<Value>,
    pub sessions: Vec<Session>,
    pub demo: Option<Demo>,
    pub permissions: BTreeMap<String, Value>,
    pub message_agents: HashSet<String>,
    pub pty_status: Value,
    pub ptys: Vec<Value>,
    pub update_status: Value,
    aliases: BTreeMap<String, String>,
    names: CharacterLedger,
    codex_hook_profiles: BTreeSet<String>,
    dismissed: BTreeMap<String, u64>,
    statusline: QuotaLedger,
    context_windows: context_windows::ContextWindows,
    character_notices: Vec<Value>,
    seats: SeatingIndex,
    gone: HashMap<String, (u64, Value)>,
    seen: HashSet<String>,
    github_notices: HashMap<String, u64>,
    github_effects: crate::github::RoomEffects,
    pub(crate) ci_watch: crate::github::CiWatch,
    started_at: u64,
    /// Dot requests by Codex thread, copied from the Dot registry (see `crate::dot::sync`).
    pub(crate) dot_origins: HashMap<String, Value>,
    pub(crate) dot_revision: u64,
}

/// Status line files with the context window size of each Claude session.
pub(crate) const CONTEXT_WINDOW_DIR: &str = "context";

pub(crate) fn valid_context_session(id: &str) -> bool {
    (1..=100).contains(&id.len()) && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

fn usage_dirs(config: &Config) -> Vec<PathBuf> {
    if let Some(dir) = crate::config::setting_os("BITBUDDIES_USAGE_DIR") {
        vec![PathBuf::from(dir)]
    } else {
        let local = config.data.join("usage");
        let user_usage = user_home().map(|home| home.join(".bitbuddies/usage"));
        std::iter::once(local.clone())
            .chain(user_usage.filter(|dir| *dir != local))
            .collect()
    }
}

impl Office {
    pub fn new(config: &Config, now: u64) -> Self {
        let file = read_json(&config.data.join("rooms.json"), 2 * 1024 * 1024).unwrap_or_default();
        let aliases = file["aliases"]
            .as_object()
            .into_iter()
            .flatten()
            .filter_map(|(path, name)| {
                let name = name.as_str()?.trim();
                (!name.is_empty()).then(|| (path_key(path), name.chars().take(40).collect()))
            })
            .collect();
        let names =
            CharacterLedger::load(read_json(&config.data.join("names.json"), 2 * 1024 * 1024));
        let codex_hook_profiles =
            read_json(&config.data.join(CODEX_HOOK_PROFILES), 2 * 1024 * 1024)
                .and_then(|value| serde_json::from_value(value).ok())
                .unwrap_or_default();
        let dismissed = read_json(&config.data.join(DISMISSED_SESSIONS), 2 * 1024 * 1024)
            .and_then(|value| serde_json::from_value(value).ok())
            .unwrap_or_default();
        let mut state = Self {
            snapshot: json!({"rev":0,"rooms":[],"agents":[],"accounts":[]}),
            feed: Vec::new(),
            approval_feed: Vec::new(),
            sessions: Vec::new(),
            demo: config.demo.then(|| Demo::new(now)),
            aliases,
            names,
            codex_hook_profiles,
            dismissed,
            statusline: QuotaLedger::default(),
            context_windows: Default::default(),
            character_notices: Vec::new(),
            permissions: BTreeMap::new(),
            message_agents: HashSet::new(),
            pty_status: json!({"enabled":config.claude_bin.is_some()}),
            ptys: Vec::new(),
            update_status: json!({"state":"off","available":false}),
            seats: SeatingIndex::default(),
            gone: HashMap::new(),
            seen: HashSet::new(),
            github_notices: HashMap::new(),
            github_effects: crate::github::RoomEffects::default(),
            ci_watch: crate::github::CiWatch::load(config.data.join("ci-watch.json")),
            started_at: now,
            dot_origins: HashMap::new(),
            dot_revision: 0,
        };
        state.project(config, now);
        state
    }

    pub(crate) fn observe_codex_hook(&mut self, config: &Config, profile: &Profile) {
        if self
            .codex_hook_profiles
            .insert(path_key(&profile.host_path()))
            && let Err(error) = atomic_json(
                &config.data.join(CODEX_HOOK_PROFILES),
                &json!(self.codex_hook_profiles),
            )
        {
            eprintln!("Could not save Codex hook confirmation: {error}");
        }
    }

    pub(crate) fn dismiss(&mut self, config: &Config, id: &str, at: u64) -> bool {
        let mut latest = at;
        let mut found = self.agent(id).is_some();
        for session in &self.sessions {
            if session.agent.as_deref() == Some(id) {
                found = true;
                latest = latest.max(session.data.last).max(session.data.status_since);
            }
        }
        if !found {
            return false;
        }
        self.dismissed.insert(id.to_owned(), latest);
        self.dismissed
            .retain(|_, ts| at.saturating_sub(*ts) <= DISMISSED_TTL_MS);
        self.permissions.remove(id);
        if let Err(error) = atomic_json(
            &config.data.join(DISMISSED_SESSIONS),
            &json!(self.dismissed),
        ) {
            eprintln!("Could not save dismissed sessions: {error}");
        }
        true
    }

    pub fn project(&mut self, config: &Config, at: u64) -> (bool, Vec<Value>, Vec<Value>) {
        if !self.dismissed.is_empty() {
            let mut changed = false;
            for session in &self.sessions {
                let Some(agent) = session.agent.as_deref() else {
                    continue;
                };
                if self
                    .dismissed
                    .get(agent)
                    .is_some_and(|&dismissed_at| session.data.last > dismissed_at)
                {
                    self.dismissed.remove(agent);
                    changed = true;
                }
            }
            let before = self.dismissed.len();
            self.dismissed
                .retain(|_, ts| at.saturating_sub(*ts) <= DISMISSED_TTL_MS);
            if changed || self.dismissed.len() != before {
                if let Err(error) = atomic_json(
                    &config.data.join(DISMISSED_SESSIONS),
                    &json!(self.dismissed),
                ) {
                    eprintln!("Could not save dismissed sessions: {error}");
                }
            }
        }
        self.context_windows.refresh(usage_dirs(config));
        let mut mapped = BTreeMap::new();
        let mut paths = BTreeMap::new();
        let roster =
            ProjectionRoster::from_reports(&self.sessions, self.names.names(), at, |room| {
                self.room_character(room)
            });
        for entry in &roster.ordered {
            let (session, id, room_id) = (entry.session, entry.agent, entry.room.clone());
            if self.dismissed.contains_key(id) {
                continue;
            }
            if let Some(parent) = session.data.parent.as_deref() {
                let parent_id = format!("{}:{parent}", session.account);
                if self.dismissed.contains_key(&parent_id) {
                    continue;
                }
            }
            let retained = self
                .agent(id)
                .is_some_and(|agent| agent["status"] != "offline");
            let Some(status) = roster.placement(entry, retained, at) else {
                continue;
            };
            let seed = hash(id);
            let custom = roster.represents_room(entry);
            let parts = self.room_character(&room_id);
            let named = self
                .names
                .names()
                .get(&session.id)
                .or_else(|| {
                    self.names
                        .names()
                        .get(format!("{}:{}", session.account, session.id))
                })
                .unwrap_or(&Value::Null);
            let look = named["look"]
                .as_str()
                .filter(|look| matches!(*look, "f" | "m"))
                .unwrap_or(if seed.is_multiple_of(2) { "f" } else { "m" });
            let mut agent = json!({
                "id":id,"kind":if session.data.parent.is_some() {"sub"} else {"main"},
                "provider":session.provider.name(),"sessionId":session.id,"roomId":room_id,"account":session.account,
                "name":named["name"].as_str().unwrap_or_else(|| cast_name(seed, look)),
                "look":look,
                "role":session.data.role.as_deref().unwrap_or(if session.data.parent.is_some() {"Subagent"} else {"Main agent"}),
                "seed":seed,"startedAt":session.data.start,"lastEventAt":session.data.last,
                "statusSince":if session.data.status_since == 0 {session.data.start} else {session.data.status_since},
                "status":status,
                "tasks":session.data.tasks,"recent":session.data.recent_activities(),
                "stats":{"toolCalls":session.data.tool_calls,"tokensIn":session.data.tokens_in,
                    "tokensOut":session.data.tokens_out,"subagents":session.data.subagents},
            });
            if !session.data.project_evidence.paths.is_empty() {
                agent["detectedProjects"] = json!(session.data.project_evidence.paths);
                agent["projectInferred"] =
                    json!(session.data.project_evidence.inferred().is_some());
            }
            if !session.data.file_changes.paths().is_empty() {
                agent["changedFiles"] = json!(session.data.file_changes.paths());
            }
            if let Some(job) = &session.data.claude_job_id {
                agent["claudeJobId"] = json!(job);
            }
            if session.data.parent.is_none()
                && let Some(dot) = self.dot_origins.get(&session.id)
            {
                agent["dot"] = dot.clone();
            }
            let shells = session.data.shell_jobs(at);
            if !shells.is_empty() {
                agent["shells"] = json!(shells);
            }
            if !session.data.context.is_empty() {
                let window = (session.provider == Provider::Claude)
                    .then(|| self.context_windows.size(&session.id))
                    .flatten();
                agent["context"] = session.data.context.view(window);
            }
            if let Some(cost) = session.data.cost_usd {
                agent["stats"]["costUSD"] = json!(cost);
            }
            if custom {
                for key in ["name", "look", "seed", "parts"] {
                    if !parts[key].is_null() {
                        agent[key] = parts[key].clone();
                    }
                }
                agent["custom"] = json!(true);
            }
            if let Some(parent) = &session.data.parent {
                agent["parentId"] = json!(format!("{}:{parent}", session.account));
            }
            if let Some(value) = session.title() {
                agent["title"] = json!(value);
            }
            if let Some(prompt) = &session.data.last_prompt {
                agent["task"] = json!(prompt);
            }
            if let Some(value) = &session.data.model {
                agent["model"] = json!(value);
            }
            if let Some(value) = &session.data.branch {
                agent["gitBranch"] = json!(value);
            }
            if let Some(value) = session.data.activities.last() {
                agent["activity"] = value.clone();
            }
            if agent["status"] == "shell" && agent["activity"]["tool"] != "ShellDone" {
                let job = shells
                    .iter()
                    .find(|job| job["kind"] == "shell")
                    .or_else(|| shells.first());
                let label = job
                    .and_then(|job| job["label"].as_str())
                    .map(|label| format!(": {label}"))
                    .unwrap_or_default();
                agent["activity"] = json!({"id":format!("{id}:shell-wait:{}", agent["statusSince"]),"kind":"wait",
                    "at":agent["statusSince"],"tool":"ShellWait","icon":"⏳","text":format!("Waiting for the command{label}")});
            }
            if agent["status"] == "waiting" {
                agent["waitingFor"] = json!("reply in the terminal");
                if let Some(questions) = &session.data.job_questions {
                    agent["waitingFor"] = json!("answer a question");
                    agent["activity"] = json!({"id":format!("{id}:job-ask:{}", agent["statusSince"]),
                        "kind":"ask","at":agent["statusSince"],"tool":"AskUserQuestion","icon":"❓",
                        "text":"Asking for an answer","questions":questions});
                }
            }
            if let Some(permission) = self.permissions.get(id) {
                agent["permission"] = permission.clone();
                agent["status"] = json!("waiting");
                agent["statusSince"] = permission["createdAt"].clone();
                agent["waitingFor"] = json!(if permission["questions"].is_array() {
                    "answer a question"
                } else if permission["provider"] == "codex" {
                    "approve a command"
                } else {
                    "approve a permission"
                });
            }
            if self.message_agents.contains(id) {
                agent["canMessage"] = json!(true);
            }
            if session.data.acp {
                agent["acp"] = json!(true);
            }
            paths.insert(room_id.clone(), room_id);
            mapped.insert(id.to_owned(), agent);
        }
        if let Some(demo) = &mut self.demo {
            demo.project(at, config.messages, &mut mapped, &mut paths);
        }
        if let Some(old) = self.snapshot["agents"].as_array() {
            for agent in old {
                let id = str_at(agent, "id");
                if id.starts_with("demo:")
                    || mapped.contains_key(id)
                    || self.gone.contains_key(id)
                    || matches!(agent["status"].as_str(), Some("offline" | "done"))
                {
                    continue;
                }
                let mut value = agent.clone();
                value["status"] = json!("offline");
                value["statusSince"] = json!(at);
                self.gone.insert(id.to_owned(), (at + 5_000, value));
            }
        }
        self.gone
            .retain(|id, (expires, _)| *expires > at && !mapped.contains_key(id));
        for (id, (_, agent)) in &self.gone {
            let room = str_at(agent, "roomId");
            if let Some(old) = self.room(room) {
                paths
                    .entry(room.to_owned())
                    .or_insert_with(|| str_at(old, "path").to_owned());
            }
            mapped.insert(id.clone(), agent.clone());
        }
        let room_keys: HashMap<_, _> = paths.keys().map(|room| (path_key(room), room)).collect();
        for agent in mapped.values_mut() {
            for activity in agent["recent"].as_array_mut().into_iter().flatten() {
                if let Some(room) = crate::github::target_room(activity)
                    && let Some(id) = room_keys.get(&path_key(room))
                {
                    activity["github"]["roomId"] = json!(id);
                }
            }
        }
        if crate::github::ci_watch_enabled(config) {
            self.ci_watch.observe(mapped.values(), at);
            self.ci_watch.decorate(&mut mapped);
        }
        let effects = self.github_effects.sample_with_outcomes(
            mapped.values(), self.ci_watch.outcomes(), at,
        );
        let running = self.ci_watch.running_rooms(at);
        let completed_rooms = self.ci_watch.outcomes()
            .filter_map(|(_, outcome)| crate::github::target_room(outcome))
            .filter(|room| effects.contains_key(*room));
        for room in running.keys().copied().chain(completed_rooms) {
            paths.entry(room.to_owned()).or_insert_with(|| room.to_owned());
        }
        self.seats.reconcile(&paths, at);
        let display = labels(paths.keys().map(String::as_str));
        let mut rooms = Vec::new();
        for (id, path) in paths {
            let (slot, since) = self.seats.assignment(&id);
            let name = self
                .aliases
                .get(&path_key(&id))
                .or_else(|| display.get(&id))
                .map(String::as_str)
                .unwrap_or(&path);
            let mut room = json!({"id":id,"name":name,"path":path,"createdAt":since,"slot":slot,"seed":hash(&id)});
            if let Some(effect) = effects.get(id.as_str()).or_else(|| running.get(id.as_str())) {
                room["effect"] = effect.clone();
            }
            rooms.push(room);
        }
        rooms.sort_unstable_by_key(|room| room["slot"].as_u64());
        let accounts = self.accounts(config, &mapped, at);
        let sources: Vec<_> = accounts.iter().filter(|account| !str_at(account, "id").starts_with("demo:"))
            .map(|a| json!({"label":a["id"],"provider":a["provider"],"path":a["configDir"],"sessions":a["sessions"],"ok":true})).collect();
        let old_revision = self.snapshot["rev"].as_u64().unwrap_or_default();
        let mut snapshot = json!({
            "rev":old_revision,"rooms":rooms,"agents":mapped.values().collect::<Vec<_>>(),"accounts":accounts,"ptys":self.ptys,
            "meta":{"demo":self.demo.is_some(),"sources":sources,"version":VERSION,"startedAt":self.started_at,
                "terminal":config.terminal,"messages":config.messages,"pty":self.pty_status,
                "updates":self.update_status,"world":{"enabled":false,"configured":false,"state":"off"}}
        });
        let changed = snapshot != self.snapshot;
        if changed {
            snapshot["rev"] = json!(old_revision + 1);
            self.snapshot = snapshot;
        }
        let mut latest = BTreeMap::new();
        for agent in mapped.values() {
            if agent["status"] == "offline" {
                continue;
            }
            let agent_id = str_at(agent, "id");
            for activity in agent["recent"].as_array().into_iter().flatten() {
                let room_id = crate::github::target_room(activity).unwrap_or_else(|| str_at(agent, "roomId"));
                let room_name = self.room(room_id).map(|r| str_at(r, "name")).unwrap_or(room_id);
                let id = format!("{agent_id}:{}", str_at(activity, "id"));
                let at = activity["at"].as_u64().unwrap_or_default();
                latest.insert((at, id.clone()), json!({"id":id,"agentId":agent_id,"roomId":room_id,
                    "agentName":agent["name"],"roomName":room_name,"account":agent["account"],"activity":activity}));
            }
        }
        let new: Vec<_> = latest
            .values()
            .filter(|entry| self.seen.insert(str_at(entry, "id").to_owned()))
            .rev()
            .take(50)
            .cloned()
            .collect();
        let recent: HashSet<_> = latest.values().map(|entry| str_at(entry, "id")).collect();
        self.seen.retain(|id| recent.contains(id.as_str()));
        if !new.is_empty() {
            self.feed
                .retain(|item| !new.iter().any(|entry| entry["id"] == item["id"]));
            self.feed.extend(new.iter().cloned());
            self.feed.sort_by(|a, b| {
                b["activity"]["at"]
                    .as_u64()
                    .cmp(&a["activity"]["at"].as_u64())
            });
            self.feed.truncate(50);
        }
        self.github_notices.retain(|_, expires| *expires > at);
        let mut notices = std::mem::take(&mut self.character_notices);
        for item in new.iter().rev() {
            let activity = &item["activity"];
            let kind = str_at(&activity["github"], "kind");
            let event_at = activity["at"].as_u64().unwrap_or_default();
            if activity["tool"] == "ShellDone"
                && activity["icon"] != "🛑"
                && event_at >= self.started_at
                && at.saturating_sub(event_at) <= 15_000
            {
                notices.push(json!({"id":item["id"],"level":if activity["error"] == true {"warn"} else {"success"},
                    "text":format!("{} {}: {}", str_at(activity,"icon"), str_at(item,"agentName"), str_at(activity,"text")),
                    "at":at,"roomId":item["roomId"],"agentId":item["agentId"]}));
            }
            if kind.is_empty() || event_at < self.started_at || at.saturating_sub(event_at) > 15_000
            {
                continue;
            }
            let room = str_at(item, "roomId");
            let subject = str_at(&activity["github"], "subject");
            let dedupe = format!("{room}|{kind}|{subject}");
            if self.github_notices.contains_key(&dedupe) {
                continue;
            }
            self.github_notices.insert(
                dedupe,
                at + if kind.starts_with("ci_") {
                    120_000
                } else {
                    15_000
                },
            );
            let text = if kind.starts_with("ci_") {
                let suffix = if subject.is_empty() {
                    String::new()
                } else {
                    format!(" ({subject})")
                };
                format!(
                    "{} CI {} in {}{suffix}",
                    str_at(activity, "icon"),
                    if kind == "ci_failed" {
                        "failed"
                    } else {
                        "passed"
                    },
                    str_at(item, "roomName")
                )
            } else {
                format!(
                    "{} {} {} in {}",
                    str_at(activity, "icon"),
                    str_at(item, "agentName"),
                    str_at(activity, "text"),
                    str_at(item, "roomName")
                )
            };
            notices.push(
                json!({"id":item["id"],"level":match kind { "push" => "info", "ci_failed" => "warn", _ => "success" },
                "text":text,"at":at,"roomId":room,"agentId":item["agentId"]}),
            );
        }
        (changed, new, notices)
    }

    pub(crate) fn update_approval_feed(
        &mut self,
        approvals: Vec<crate::bitbuddies_office::Approval>,
    ) -> Vec<Value> {
        let project_root = crate::project_association::observed_root();
        let rows: Vec<_> = approvals
            .into_iter()
            .map(|approval| {
                let session = self.sessions.iter().find(|session| {
                    session.id == approval.thread
                        && session.provider == Provider::Codex
                        && session.data.parent.is_none()
                });
                let agent_id = session.map_or_else(
                    || approval.thread.clone(),
                    |session| {
                        session
                            .agent
                            .clone()
                            .unwrap_or_else(|| format!("{}:{}", session.account, session.id))
                    },
                );
                let room_id = session
                    .map(|session| room_path(session.display_cwd()))
                    .or_else(|| {
                        project_root
                            .as_ref()
                            .map(|root| room_path(&format!("{root}/{}", approval.project)))
                    })
                    .unwrap_or_else(|| approval.project.clone());
                let agent_name = self
                    .agent(&agent_id)
                    .and_then(|agent| agent["name"].as_str())
                    .unwrap_or("Codex");
                let room_name = self
                    .room(&room_id)
                    .and_then(|room| room["name"].as_str())
                    .unwrap_or(&approval.project);
                let id = format!("approval:{}", approval.sequence);
                let (icon, text) = if approval.allowed {
                    ("🔓", "Approval confirmed")
                } else {
                    ("🔒", "Denial confirmed")
                };
                json!({
                    "id": id, "agentId": agent_id, "roomId": room_id,
                    "agentName": agent_name, "roomName": room_name,
                    "account": session.map(|session| &session.account),
                    "activity": {
                        "id": id, "kind": "other", "tool": "CodexApproval",
                        "icon": icon, "text": text, "at": approval.at,
                    },
                })
            })
            .collect();
        let known: HashSet<_> = self
            .approval_feed
            .iter()
            .map(|row| str_at(row, "id"))
            .collect();
        let fresh = rows
            .iter()
            .filter(|row| !known.contains(str_at(row, "id")))
            .cloned()
            .collect();
        self.approval_feed = rows;
        fresh
    }

    pub(crate) fn activity_feed(&self, local: bool) -> Vec<&Value> {
        let decisions = local
            .then_some(self.approval_feed.as_slice())
            .unwrap_or_default();
        let mut feed: Vec<_> = self.feed.iter().chain(decisions).collect();
        feed.sort_by_key(|row| std::cmp::Reverse(row["activity"]["at"].as_u64()));
        feed.truncate(50);
        feed
    }

    fn accounts(
        &mut self,
        config: &Config,
        agents: &BTreeMap<String, Value>,
        at: u64,
    ) -> Vec<Value> {
        self.statusline.refresh(usage_dirs(config));
        let mut accounts = Vec::new();
        for (index, profile) in config.profiles.iter().enumerate() {
            let id = &profile.id;
            let sessions = agents
                .values()
                .filter(|a| {
                    a["account"] == id.as_str() && a["status"] != "offline" && a["kind"] == "main"
                })
                .count();
            let codex = self
                .sessions
                .iter()
                .filter(|s| &s.account == id && s.data.usage.is_some())
                .max_by_key(|s| s.data.usage.as_ref().map(QuotaObservation::measured_at));
            let usage = match profile.provider {
                Provider::Claude => self.claude_account_usage(config, profile, at),
                Provider::Codex => codex.and_then(|s| s.data.usage.clone()),
                Provider::Antigravity => continue,
            };
            let metadata = profile.metadata();
            let short = if profile.provider == Provider::Codex {
                "X".to_owned()
            } else {
                char::from(b'C' + (index % 23) as u8).to_string()
            };
            let mut account = json!({"id":id,"provider":profile.provider.name(),"short":metadata["short"].as_str().unwrap_or(&short),
                "name":metadata["name"].as_str().unwrap_or(id),
                "color":crate::account_palette::account(metadata["color"].as_str(), index),"configDir":profile.host_path(),
                "sessions":sessions,"usageStatus":"disabled"});
            if profile.provider == Provider::Codex
                && self
                    .codex_hook_profiles
                    .contains(&path_key(&profile.host_path()))
            {
                account["codexHooksObserved"] = json!(true);
            }
            if let Some(plan) = metadata["plan"].as_str().map(str::to_owned).or_else(|| {
                codex
                    .and_then(|s| s.data.plan.as_deref())
                    .and_then(plan_label)
            }) {
                account["plan"] = json!(plan);
            }
            if let Some(usage) = usage {
                account["usageStatus"] = json!(usage.freshness(at));
                account["usage"] = usage.publish();
            }
            accounts.push(account);
        }
        let antigravity_sessions = agents
            .values()
            .filter(|agent| agent["provider"] == "antigravity" && agent["status"] != "offline")
            .count();
        accounts.extend(crate::antigravity::account(
            config,
            antigravity_sessions,
            at,
        ));
        if let Some(demo) = &self.demo {
            accounts.extend(demo.accounts(at));
        }
        accounts
    }

    fn claude_account_usage(
        &self,
        config: &Config,
        profile: &crate::config::Profile,
        at: u64,
    ) -> Option<QuotaObservation> {
        let host = path_key(&profile.host_path());
        let mounted = path_key(&display_path(&profile.path));
        let statusline = self
            .statusline
            .iter()
            .filter_map(|(file, reading)| {
                let matches = if let Some(dir) = reading
                    .config_dir
                    .as_deref()
                    .map(path_key)
                    .filter(|dir| !dir.is_empty())
                {
                    dir == host
                        || dir == mounted
                        || (dir.rsplit('/').next() == Some(profile.id.as_str())
                            && !config.profiles.iter().any(|other| {
                                other.provider == Provider::Claude
                                    && (path_key(&other.host_path()) == dir
                                        || path_key(&display_path(&other.path)) == dir)
                            }))
                } else {
                    reading
                        .account_id
                        .as_deref()
                        .or_else(|| file.file_stem().and_then(|name| name.to_str()))
                        == Some(profile.id.as_str())
                };
                matches.then(|| reading.project(at))
            })
            .max_by_key(QuotaObservation::measured_at);
        let global = user_home()
            .filter(|home| path_key(&display_path(&home.join(".claude"))) == mounted)
            .map(|home| home.join(".claude.json"));
        let local = profile.path.join(".claude.json");
        let cache = global.into_iter().chain([local]).find_map(|path| {
            let raw = read_json(&path, 8 * 1024 * 1024)?;
            let cache = &raw["cachedUsageUtilization"];
            let fetched = quota_time(cache.get("fetchedAtMs").unwrap_or(&cache["fetchedAt"]))?;
            QuotaObservation::claude(QuotaOrigin::Cache, fetched, &cache["utilization"])
        });
        [statusline, cache]
            .into_iter()
            .flatten()
            .max_by_key(QuotaObservation::measured_at)
    }

    pub fn demo_permission(&self, id: &str, at: u64) -> Option<&Value> {
        self.demo.as_ref()?;
        self.snapshot["agents"]
            .as_array()?
            .iter()
            .filter(|agent| str_at(agent, "id").starts_with("demo:"))
            .filter_map(|agent| agent.get("permission"))
            .find(|permission| {
                permission["id"] == id
                    && permission["expiresAt"]
                        .as_u64()
                        .is_some_and(|expires| at < expires)
            })
    }

    pub fn room(&self, id: &str) -> Option<&Value> {
        self.snapshot["rooms"]
            .as_array()?
            .iter()
            .find(|room| room["id"] == id)
    }

    pub fn agent(&self, id: &str) -> Option<&Value> {
        self.snapshot["agents"]
            .as_array()?
            .iter()
            .find(|agent| agent["id"] == id)
    }

    pub fn rename(&mut self, config: &Config, id: &str, name: &str) -> io::Result<bool> {
        if self.room(id).is_none() {
            return Ok(false);
        }
        let mut updated = self.aliases.clone();
        let name: String = name
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .chars()
            .take(40)
            .collect();
        let key = path_key(id);
        if name.is_empty() {
            updated.remove(&key);
        } else {
            updated.insert(key, name);
        }
        atomic_json(
            &config.data.join("rooms.json"),
            &json!({"version":1,"aliases":updated}),
        )?;
        self.aliases = updated;
        Ok(true)
    }

    pub fn character(
        &mut self,
        config: &Config,
        id: &str,
        character: Option<Value>,
    ) -> io::Result<bool> {
        let Some(agent) = self.editable_agent(id) else {
            return Ok(false);
        };
        let room = str_at(agent, "roomId");
        let at = crate::sources::now();
        let current = self.snapshot["agents"]
            .as_array()
            .map(Vec::as_slice)
            .unwrap_or_default();
        let Some(updated) = self.names.update(agent, current, character.as_ref(), at) else {
            return Ok(true);
        };
        let notice = character.map(|data| {
            let name = str_at(&data, "name");
            let old = str_at(agent, "name");
            let room_name = self
                .room(room)
                .map(|room| str_at(room, "name"))
                .unwrap_or(room);
            let text = if name == old {
                format!("\u{270f}\u{fe0f} {name} changed appearance in {room_name}")
            } else {
                format!("\u{270f}\u{fe0f} {old} is now {name} in {room_name}")
            };
            json!({"id":unique_id(),"level":"info","text":text,"at":at,"roomId":room,"agentId":id})
        });
        atomic_json(&config.data.join("names.json"), updated.view())?;
        self.names = updated;
        self.character_notices.extend(notice);
        Ok(true)
    }

    pub fn editable_agent(&self, id: &str) -> Option<&Value> {
        self.agent(id).filter(|agent| {
            agent["kind"] == "main" && agent["status"] != "offline" && !id.starts_with("demo:")
        })
    }

    fn room_character(&self, room: &str) -> &Value {
        self.names.for_room(room)
    }

    pub fn character_name_conflicts(&self, id: &str, name: &str) -> bool {
        let key = name_key(name);
        let room = self
            .agent(id)
            .map(|agent| path_key(str_at(agent, "roomId")));
        self.snapshot["agents"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|agent| agent["id"] != id && name_key(str_at(agent, "name")) == key)
            || self
                .names
                .rooms()
                .as_object()
                .into_iter()
                .flatten()
                .any(|(path, character)| {
                    room.as_ref().is_none_or(|room| *room != path_key(path))
                        && name_key(str_at(character, "name")) == key
                })
    }
}

fn name_key(name: &str) -> String {
    name.nfc().collect::<String>().to_lowercase()
}

#[cfg(test)]
use crate::tests::isolated_home as user_home;

#[cfg(not(test))]
fn user_home() -> Option<PathBuf> {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(PathBuf::from)
}

fn plan_label(raw: &str) -> Option<String> {
    let plan = raw.trim().to_lowercase();
    let label = match plan.as_str() {
        "" | "unknown" => return None,
        "free" => "Free",
        "go" => "Go",
        "plus" => "Plus",
        "pro" => "Pro",
        "team" => "Team",
        "business" | "self_serve_business_usage_based" => "Business",
        "enterprise" => "Enterprise",
        "edu" => "Edu",
        _ => {
            return Some(
                plan.split(|c: char| c == '_' || c.is_whitespace())
                    .filter(|s| !s.is_empty())
                    .map(|word| {
                        let mut chars = word.chars();
                        chars
                            .next()
                            .into_iter()
                            .flat_map(char::to_uppercase)
                            .chain(chars)
                            .collect::<String>()
                    })
                    .collect::<Vec<_>>()
                    .join(" ")
                    .chars()
                    .take(40)
                    .collect(),
            );
        }
    };
    Some(label.to_owned())
}

fn room_path(path: &str) -> String {
    let mut result = String::new();
    for ch in path.trim().chars() {
        if ch != '/' || !result.ends_with('/') {
            result.push(ch);
        }
    }
    if result.len() > 1 && result.ends_with('/') {
        result.pop();
    }
    result
}

pub fn str_at<'a>(value: &'a Value, key: &str) -> &'a str {
    value[key].as_str().unwrap_or_default()
}

pub fn path_key(path: &str) -> String {
    path.trim()
        .replace('\\', "/")
        .trim_end_matches('/')
        .to_lowercase()
}

pub fn display_path(path: &Path) -> String {
    let path = path.to_string_lossy();
    if let Some(unc) = path.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{unc}");
    }
    path.strip_prefix(r"\\?\").unwrap_or(&path).to_owned()
}

pub fn select(value: &Value, keys: &[&str]) -> Value {
    Value::Object(
        keys.iter()
            .filter_map(|key| value.get(key).map(|v| (key.to_string(), v.clone())))
            .collect::<Map<_, _>>(),
    )
}

pub(crate) fn hash(value: &str) -> u32 {
    value.encode_utf16().fold(0x811c9dc5, |hash, char| {
        (hash ^ u32::from(char)).wrapping_mul(0x01000193)
    })
}

pub fn atomic_json(path: &Path, value: &Value) -> io::Result<()> {
    let dir = path
        .parent()
        .ok_or_else(|| io::Error::other("Invalid state directory."))?;
    fs::create_dir_all(dir)?;
    let temporary = dir.join(format!(".{}.tmp", unique_id()));
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(&temporary)?;
    let written = serde_json::to_writer_pretty(&mut file, value)
        .map_err(io::Error::other)
        .and_then(|_| file.sync_all());
    drop(file);
    let result = written.and_then(|_| fs::rename(&temporary, path));
    if result.is_err() {
        let _ = fs::remove_file(&temporary);
    }
    result
}

pub fn unique_id() -> String {
    static NEXT: AtomicU64 = AtomicU64::new(0);
    format!(
        "{}-{}-{}",
        std::process::id(),
        crate::sources::now(),
        NEXT.fetch_add(1, Ordering::Relaxed)
    )
}
