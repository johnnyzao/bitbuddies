//! Local session projection based on the formats observed by BitBuddies (MIT).
use std::{
    collections::{BTreeMap, BTreeSet, HashMap, HashSet},
    fs::{self, File},
    io::{self, BufRead, BufReader, Read, Seek, SeekFrom},
    path::{Component, Path, PathBuf},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

use super::journal::{Actor, Journal, JournalEntry};
use super::shells::{CommandSignal, ShellJob, ShellLog, Shells, millis, valid_id};
use crate::{
    config::Provider,
    sources::{ClaudeRegistration, CodexPresence, FileIndex, ForkContext},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
mod codex_turn;
use codex_turn::CodexTurn;

const ROOM_GRACE: Duration = Duration::from_secs(20);
const MAX_HEAD: u64 = 1024 * 1024;
const MAX_TAIL: u64 = 256 * 1024;
const HISTORY_FILES_PER_PROFILE: usize = 48;
const SESSION_ACTIVITY_LIMIT: usize = 32;

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
enum Status {
    Working,
    #[default]
    Idle,
    Waiting,
    Shell,
    Done,
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "snake_case")]
enum Attention {
    Permission,
    Question,
}

#[derive(Clone, Debug, Serialize)]
pub struct Session {
    id: String,
    provider: &'static str,
    account: String,
    project: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    detected_projects: Vec<String>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    project_inferred: bool,
    status: Status,
    parent: Option<String>,
    updated_at: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    status_since: Option<u64>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    shells: Vec<ShellJob>,
    #[serde(skip_serializing_if = "Option::is_none")]
    attention: Option<Attention>,
    #[serde(skip)]
    progress_at: Option<u64>,
    activity: Vec<Activity>,
}

impl Session {
    fn observe_permission(&mut self, requested: u64) {
        let known = match (self.provider, self.status) {
            ("Codex", Status::Working) => self.progress_at.is_some_and(|at| requested > at),
            ("Claude Code", Status::Waiting) => {
                requested.saturating_add(5_000) >= self.status_since.unwrap_or(self.updated_at)
            }
            _ => false,
        };
        if known {
            self.status = Status::Waiting;
            self.attention = Some(Attention::Permission);
            self.status_since = Some(requested);
        }
    }

    pub(crate) fn activities(&self) -> &[Activity] {
        &self.activity
    }

    pub(crate) fn actor(&self) -> Actor {
        Actor {
            id: self.id.clone(),
            provider: self.provider.into(),
            account: self.account.clone(),
            project: self.project.clone(),
            parent: self.parent.clone(),
        }
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(crate) struct Activity {
    pub offset: u64,
    #[serde(default, skip_serializing_if = "is_zero")]
    pub part: u16,
    pub kind: String,
    pub time: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

fn is_zero(value: &u16) -> bool {
    *value == 0
}

#[derive(Clone)]
struct Profile {
    home: PathBuf,
    namespace: String,
    account: String,
}

fn add_profiles(
    profiles: &mut Vec<Profile>,
    homes: impl IntoIterator<Item = PathBuf>,
    prefix: &str,
    label: &str,
) {
    for home in homes {
        let home = home.canonicalize().unwrap_or(home);
        if profiles.iter().any(|profile| profile.home == home) {
            continue;
        }
        let number = profiles.len() + 1;
        let namespace = if number == 1 {
            prefix.to_owned()
        } else {
            format!("{prefix}-{number}")
        };
        let account = if number == 1 {
            label.to_owned()
        } else {
            format!("{label} {number}")
        };
        profiles.push(Profile {
            home,
            namespace,
            account,
        });
    }
}

#[derive(Clone, Serialize)]
pub struct Project {
    id: String,
    visible: bool,
    closing: bool,
    sessions: Vec<Session>,
}

#[derive(Clone, Serialize)]
pub struct Snapshot {
    projects: Vec<Project>,
    recent: Vec<Session>,
    journal: Vec<JournalEntry>,
    ready: bool,
    version: &'static str,
}

impl Default for Snapshot {
    fn default() -> Self {
        Self {
            projects: Vec::new(),
            recent: Vec::new(),
            journal: Vec::new(),
            ready: false,
            version: env!("CARGO_PKG_VERSION"),
        }
    }
}

pub struct Presence {
    root: PathBuf,
    codex: Vec<Profile>,
    claude: Vec<Profile>,
    settings: Option<PathBuf>,
    hidden: BTreeSet<String>,
    projects: BTreeSet<String>,
    host_projects: Option<BTreeSet<String>>,
    recent: BTreeMap<String, Session>,
    last_open: BTreeMap<String, SystemTime>,
    files: HashMap<PathBuf, FileIndex>,
    rollouts: HashMap<PathBuf, (u64, SystemTime, Option<Session>)>,
    shell_logs: HashMap<PathBuf, ShellLog>,
    codex_signals: HashMap<String, (u64, Shells)>,
    docker: bool,
    journal: Journal,
    bootstrapped: bool,
}

impl Presence {
    pub fn new(
        root: PathBuf,
        codex: Option<PathBuf>,
        claude: Option<PathBuf>,
        settings: Option<PathBuf>,
    ) -> Self {
        let hidden = settings
            .as_ref()
            .and_then(|path| read_json(path, 128 * 1024))
            .and_then(|value| serde_json::from_value(value).ok())
            .unwrap_or_default();
        let journal = Journal::new(
            settings
                .as_ref()
                .map(|path| path.with_file_name("activity-journal.json")),
        );
        let mut presence = Self {
            root: root.canonicalize().unwrap_or(root),
            codex: Vec::new(),
            claude: Vec::new(),
            settings,
            hidden,
            projects: BTreeSet::new(),
            host_projects: crate::config::setting("BITBUDDIES_HOST_PROJECTS")
                .ok()
                .and_then(|raw| serde_json::from_str(&raw).ok()),
            recent: BTreeMap::new(),
            last_open: BTreeMap::new(),
            files: HashMap::new(),
            rollouts: HashMap::new(),
            shell_logs: HashMap::new(),
            codex_signals: HashMap::new(),
            docker: false,
            journal,
            bootstrapped: false,
        };
        add_profiles(&mut presence.codex, codex, "codex", "Codex");
        add_profiles(&mut presence.claude, claude, "claude", "Claude Code");
        presence
    }

    pub fn with_profiles(mut self, codex: Vec<PathBuf>, claude: Vec<PathBuf>) -> Self {
        add_profiles(&mut self.codex, codex, "codex", "Codex");
        add_profiles(&mut self.claude, claude, "claude", "Claude Code");
        self
    }

    pub fn with_docker(mut self, docker: bool) -> Self {
        self.docker = docker;
        self
    }

    pub fn codex_signal(&mut self, thread: String, signal: CommandSignal, now: u64) {
        let (last, shells) = self.codex_signals.entry(thread).or_default();
        *last = now;
        shells.signal(signal, now);
    }

    pub fn codex_shells(&mut self, thread: &str, disk: &Shells, now: u64) -> Vec<ShellJob> {
        self.prune_codex_signals(now);
        disk.codex_jobs(self.codex_signals.get(thread).map(|(_, shells)| shells))
    }

    fn prune_codex_signals(&mut self, now: u64) {
        self.codex_signals.retain(|_, (last, shells)| {
            shells.prune(now);
            now.saturating_sub(*last) < super::shells::MAX_AGE
        });
    }

    pub(crate) fn approvals(&self) -> Vec<super::journal::Approval> {
        self.journal
            .entries()
            .iter()
            .rev()
            .filter_map(JournalEntry::approval)
            .take(50)
            .collect()
    }

    pub(crate) fn record_codex_decision(
        &mut self,
        thread: &str,
        project: String,
        id: String,
        kind: &str,
        at: u64,
    ) {
        let actor = self
            .recent
            .values()
            .find(|session| {
                session.provider == "Codex" && session.id.rsplit(':').next() == Some(thread)
            })
            .map(Session::actor)
            .unwrap_or_else(|| Actor {
                id: format!("codex:{thread}"),
                provider: "Codex".into(),
                account: "Codex".into(),
                project,
                parent: None,
            });
        self.journal.record_decision(actor, id, kind, at);
    }

    pub fn set_visible(&mut self, project: &str, visible: bool) -> io::Result<bool> {
        if !self.projects.contains(project) {
            return Ok(false);
        }
        let mut hidden = self.hidden.clone();
        if visible {
            hidden.remove(project);
        } else {
            hidden.insert(project.to_owned());
        }
        if let Some(path) = &self.settings {
            if let Some(parent) = path.parent() {
                fs::create_dir_all(parent)?;
            }
            let temp = path.with_extension("tmp");
            fs::write(&temp, serde_json::to_vec(&hidden)?)?;
            fs::rename(temp, path)?;
        }
        self.hidden = hidden;
        Ok(true)
    }

    pub fn scan(
        &mut self,
        now: SystemTime,
        host_claude: Option<&HashSet<ClaudeRegistration>>,
    ) -> Snapshot {
        self.projects = self.host_projects.clone().unwrap_or_else(|| {
            crate::project_association::folders(&self.root)
                .into_iter()
                .collect()
        });
        let mut sessions = self.scan_codex(now);
        for profile in self.claude.clone() {
            self.scan_claude_home(&profile, epoch(now), host_claude, &mut sessions);
        }
        self.shell_logs
            .retain(|_, log| std::mem::take(&mut log.seen));
        if !self.bootstrapped {
            self.bootstrapped = true;
            let historical = self.historical_sessions();
            self.journal
                .update(historical.iter().chain(sessions.values()));
        } else {
            self.journal.update(sessions.values());
        }
        let pending_permissions = self.journal.pending_permissions();
        let mut by_project = BTreeMap::<String, Vec<Session>>::new();
        let now_ms = epoch(now);
        for mut session in sessions.into_values() {
            session.shells.retain(|job| job.active(now_ms));
            let requested = pending_permissions.get(session.id.as_str()).copied();
            if let Some(requested) = requested.filter(|at| *at <= now_ms) {
                session.observe_permission(requested);
            }
            self.projects.insert(session.project.clone());
            self.last_open.insert(session.project.clone(), now);
            by_project
                .entry(session.project.clone())
                .or_default()
                .push(session.clone());
            self.recent.insert(session.id.clone(), session);
        }
        self.last_open
            .retain(|_, last| now.duration_since(*last).unwrap_or_default() < ROOM_GRACE);
        let mut recent: Vec<_> = self.recent.values().cloned().collect();
        recent.sort_by_key(|session| std::cmp::Reverse(session.updated_at));
        recent.truncate(100);
        self.recent
            .retain(|id, _| recent.iter().any(|session| &session.id == id));

        let projects = self
            .projects
            .iter()
            .map(|id| {
                let sessions = by_project.remove(id).unwrap_or_default();
                Project {
                    id: id.clone(),
                    visible: !self.hidden.contains(id),
                    closing: sessions.is_empty() && self.last_open.contains_key(id),
                    sessions,
                }
            })
            .collect();
        Snapshot {
            projects,
            recent,
            journal: self.journal.entries().to_vec(),
            ready: true,
            ..Snapshot::default()
        }
    }

    pub(crate) fn update_projects(&mut self, projects: Vec<String>) {
        self.host_projects = Some(projects.into_iter().collect());
    }

    fn scan_codex(&mut self, now: SystemTime) -> BTreeMap<String, Session> {
        let now_ms = epoch(now);
        self.prune_codex_signals(now_ms);
        let mut observed = BTreeMap::new();
        let mut seen = BTreeSet::new();
        for profile in self.codex.clone() {
            self.scan_codex_home(&profile, now, &mut observed, &mut seen);
        }
        self.rollouts.retain(|path, _| seen.contains(path));
        observed
    }

    fn scan_codex_home(
        &mut self,
        profile: &Profile,
        now: SystemTime,
        observed: &mut BTreeMap<String, Session>,
        seen: &mut BTreeSet<PathBuf>,
    ) {
        let home = &profile.home;
        let presence = CodexPresence::at_home(home);
        let at = epoch(now);
        let ids = presence.indexed_threads();
        if ids.as_ref().is_some_and(HashSet::is_empty) {
            return;
        }
        let index = self.files.entry(home.clone()).or_default();
        for entry in index.candidates(home, Provider::Codex, at, ids, false) {
            if !presence.shows(&entry.id, entry.modified, at) {
                continue;
            }
            let id = entry.id.as_str();
            let modified = UNIX_EPOCH + Duration::from_millis(entry.modified);
            let path = entry.path;
            seen.insert(path.clone());
            if self
                .rollouts
                .get(&path)
                .is_none_or(|(length, date, _)| *length != entry.size || *date != modified)
            {
                let session = parse_rollout(&path, id, &self.root, modified, true)
                    .map(|session| apply_profile(session, profile));
                self.rollouts
                    .insert(path.clone(), (entry.size, modified, session));
            }
            if let Some((_, _, Some(session))) = self.rollouts.get(&path) {
                let mut session = session.clone();
                let log = self.shell_logs.entry(path.clone()).or_default();
                let _ = log.read(&path, epoch(now), |shells, event, at| {
                    if event["payload"]["thread_id"]
                        .as_str()
                        .is_none_or(|thread| thread == id)
                    {
                        shells.codex(event, at);
                    }
                });
                let live = self.codex_signals.get(id).map(|(_, shells)| shells);
                session.shells = log.shells.codex_jobs(live);
                session.shells.retain(|job| job.active(epoch(now)));
                if session.status == Status::Idle || session.status == Status::Done {
                    if session.shells.iter().any(|job| job.background) {
                        session.status = Status::Shell;
                    } else if !session.shells.is_empty() {
                        session.status = Status::Working;
                    }
                }
                let previously_seen: Option<&Session> = observed.get(&session.id);
                if previously_seen.is_none_or(|previous| previous.updated_at < session.updated_at) {
                    observed.insert(session.id.clone(), session);
                }
            }
        }
    }

    fn scan_claude_home(
        &mut self,
        profile: &Profile,
        now: u64,
        host_claude: Option<&HashSet<ClaudeRegistration>>,
        observed: &mut BTreeMap<String, Session>,
    ) {
        let home = &profile.home;
        let candidates: Vec<_> = entries(&home.join("sessions"))
            .into_iter()
            .filter_map(|entry| {
                if !entry.file_type().ok()?.is_file() {
                    return None;
                }
                let name = entry.file_name().into_string().ok()?;
                let pid: u32 = name.strip_suffix(".json")?.parse().ok()?;
                let record = read_json(&entry.path(), 64 * 1024)?;
                if record.get("pid")?.as_u64()? != u64::from(pid) {
                    return None;
                }
                Some((record, entry.metadata().ok()?.modified().ok()?))
            })
            .collect();
        for (record, modified) in candidates {
            let Some((session, children)) = (|| {
                let id = record.get("sessionId")?.as_str()?.to_owned();
                if !is_id(&id) {
                    return None;
                }
                let started = record
                    .get("startedAt")
                    .and_then(Value::as_u64)
                    .unwrap_or(epoch(modified));
                let registration = ClaudeRegistration::from_record(&record)?;
                let live = if self.docker {
                    host_claude.is_some_and(|sessions| sessions.contains(&registration))
                } else {
                    registration.process_exists()
                };
                if !live {
                    return None;
                }
                let cwd = record.get("cwd")?.as_str()?;
                let project = project_name(&self.root, Path::new(cwd))?;
                let path = claude_transcript(home, cwd, &id);
                let namespace = format!("{}:{id}", profile.namespace);
                let (activity, shells, children) = path
                    .as_deref()
                    .and_then(|path| {
                        self.claude_shell_presence(path, &id, &namespace, &project, started, now)
                    })
                    .unwrap_or_default();
                let mut status = match record["status"].as_str() {
                    Some("busy") => Status::Working,
                    Some("waiting") => Status::Waiting,
                    Some("shell") => Status::Shell,
                    Some("idle") if claude_reports_shells(record["version"].as_str()) => {
                        Status::Idle
                    }
                    _ if shells.iter().any(|job| {
                        job.background && !job.monitor && now - job.started_at < 12 * 3_600_000
                    }) =>
                    {
                        Status::Shell
                    }
                    _ => Status::Idle,
                };
                if status == Status::Idle && shells.iter().any(|job| !job.background) {
                    status = Status::Working;
                }
                Some((
                    Session {
                        id: namespace,
                        provider: "Claude Code",
                        account: profile.account.clone(),
                        project,
                        detected_projects: Vec::new(),
                        project_inferred: false,
                        status,
                        parent: None,
                        updated_at: epoch(modified),
                        status_since: record
                            .get("statusUpdatedAt")
                            .and_then(Value::as_u64)
                            .filter(|at| *at >= started),
                        shells,
                        attention: None,
                        progress_at: None,
                        activity,
                    },
                    children
                        .into_iter()
                        .map(|mut child| {
                            child.account.clone_from(&profile.account);
                            child
                        })
                        .collect::<Vec<_>>(),
                ))
            })() else {
                continue;
            };
            observed.insert(session.id.clone(), session);
            observed.extend(children.into_iter().map(|child| (child.id.clone(), child)));
        }
    }

    fn claude_shell_presence(
        &mut self,
        path: &Path,
        id: &str,
        namespace: &str,
        project: &str,
        started: u64,
        now: u64,
    ) -> Option<(Vec<Activity>, Vec<ShellJob>, Vec<Session>)> {
        let parent = parse_claude_transcript(
            path,
            id,
            &self.root,
            fs::metadata(path).ok()?.modified().ok()?,
            Some(project),
        )?;
        let agents = claude_subagents(path, started);
        let mut finished = HashMap::<String, u64>::new();
        let mut projects = HashMap::new();
        for (file, agent) in std::iter::once((path, None)).chain(
            agents
                .iter()
                .map(|agent| (agent.path.as_path(), Some(agent.id.as_str()))),
        ) {
            let log = self.shell_logs.entry(file.to_owned()).or_default();
            let _ = log.read(file, now, |shells, event, at| {
                if event["sessionId"]
                    .as_str()
                    .is_some_and(|session| session != id)
                    || event["agentId"]
                        .as_str()
                        .is_some_and(|owner| Some(owner) != agent)
                    || at.saturating_add(2_000) < started
                {
                    return;
                }
                if let Some(cwd) = event["cwd"].as_str()
                    && !*projects.entry(cwd.to_owned()).or_insert_with(|| {
                        project_name(&self.root, Path::new(cwd)).as_deref() == Some(project)
                    })
                {
                    return;
                }
                shells.claude(event, at);
            });
            for (id, at) in log.shells.finishes() {
                let known = finished.entry(id.to_owned()).or_default();
                *known = (*known).max(at);
            }
        }
        let active_jobs = |log: &ShellLog| {
            let mut jobs = log.shells.jobs(&finished);
            jobs.retain(|job| job.active(now) && job.started_at.saturating_add(2_000) >= started);
            jobs
        };
        let shells = active_jobs(self.shell_logs.get(path)?);
        let mut children = Vec::new();
        for agent in agents {
            let Some(log) = self.shell_logs.get(&agent.path) else {
                continue;
            };
            let Some((at, ended)) = log.shells.claude_activity else {
                continue;
            };
            if at.saturating_add(2_000) < started {
                continue;
            }
            let jobs = active_jobs(log);
            let meta = read_json(&agent.path.with_extension("meta.json"), 32 * 1024);
            let tool_id = meta
                .as_ref()
                .and_then(|meta| meta["toolUseId"].as_str())
                .and_then(valid_id);
            let completed = [Some(agent.id.as_str()), tool_id]
                .into_iter()
                .flatten()
                .filter_map(|id| finished.get(id))
                .any(|finished| *finished >= at)
                || agent
                    .workflow
                    .as_deref()
                    .is_some_and(|path| workflow_done(path, &agent.id));
            let status =
                if completed || ended || jobs.is_empty() && now.saturating_sub(at) >= 120_000 {
                    Status::Done
                } else {
                    Status::Working
                };
            let Some(mut session) =
                parse_claude_transcript(&agent.path, id, &self.root, agent.modified, Some(project))
            else {
                continue;
            };
            session.id = format!("{namespace}:{}", agent.key);
            session.parent = Some(namespace.to_owned());
            session.status = status;
            session.shells = jobs
                .into_iter()
                .filter(|job| status != Status::Done || job.background)
                .collect();
            children.push(session);
        }
        Some((parent.activity, shells, children))
    }

    fn historical_sessions(&self) -> Vec<Session> {
        let mut sessions = Vec::new();
        for profile in &self.codex {
            for (path, modified) in newest_logs(rollout_entries(&profile.home)) {
                let Some(id) = path
                    .file_name()
                    .and_then(|name| name.to_str())
                    .and_then(rollout_id)
                else {
                    continue;
                };
                if let Some(session) = parse_rollout(&path, id, &self.root, modified, false) {
                    sessions.push(apply_profile(session, profile));
                }
            }
        }
        for profile in &self.claude {
            for (path, modified) in newest_logs(claude_entries(&profile.home)) {
                let Some(id) = path
                    .file_stem()
                    .and_then(|name| name.to_str())
                    .filter(|id| is_id(id))
                else {
                    continue;
                };
                if let Some(session) =
                    parse_claude_transcript(&path, id, &self.root, modified, None)
                {
                    sessions.push(apply_profile(session, profile));
                }
            }
        }
        sessions
    }
}

fn epoch(time: SystemTime) -> u64 {
    time.duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn entries(path: &Path) -> Vec<fs::DirEntry> {
    fs::read_dir(path)
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .collect()
}

fn rollout_entries(home: &Path) -> Vec<fs::DirEntry> {
    let mut dirs = vec![home.join("sessions")];
    for _ in 0..3 {
        dirs = dirs
            .iter()
            .flat_map(|dir| entries(dir))
            .filter(|entry| {
                entry.file_type().is_ok_and(|kind| kind.is_dir())
                    && entry
                        .file_name()
                        .to_string_lossy()
                        .bytes()
                        .all(|byte| byte.is_ascii_digit())
            })
            .map(|entry| entry.path())
            .collect();
    }
    dirs.push(home.join("archived_sessions"));
    dirs.iter()
        .flat_map(|dir| entries(dir))
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_file()))
        .collect()
}

fn claude_entries(home: &Path) -> Vec<fs::DirEntry> {
    entries(&home.join("projects"))
        .into_iter()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()))
        .flat_map(|folder| entries(&folder.path()))
        .filter(|entry| {
            entry.file_type().is_ok_and(|kind| kind.is_file())
                && entry.path().extension().is_some_and(|ext| ext == "jsonl")
        })
        .collect()
}

fn newest_logs(entries: Vec<fs::DirEntry>) -> Vec<(PathBuf, SystemTime)> {
    let mut logs: Vec<_> = entries
        .into_iter()
        .filter_map(|entry| Some((entry.path(), entry.metadata().ok()?.modified().ok()?)))
        .collect();
    logs.sort_by_key(|(path, time)| (std::cmp::Reverse(*time), path.clone()));
    logs.truncate(HISTORY_FILES_PER_PROFILE);
    logs
}

fn claude_transcript(home: &Path, cwd: &str, id: &str) -> Option<PathBuf> {
    let directory: String = cwd
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    let name = format!("{id}.jsonl");
    let direct = home.join("projects").join(directory).join(&name);
    if direct
        .symlink_metadata()
        .is_ok_and(|metadata| metadata.is_file())
    {
        return Some(direct);
    }
    claude_entries(home)
        .into_iter()
        .find(|entry| entry.file_name() == name.as_str())
        .map(|entry| entry.path())
}

struct ClaudeSubagent {
    id: String,
    key: String,
    path: PathBuf,
    modified: SystemTime,
    workflow: Option<PathBuf>,
}

fn claude_subagents(transcript: &Path, started: u64) -> Vec<ClaudeSubagent> {
    let base = transcript.with_extension("").join("subagents");
    let is_directory = |path: &Path| path.symlink_metadata().is_ok_and(|meta| meta.is_dir());
    if !is_directory(&base)
        || !transcript
            .with_extension("")
            .symlink_metadata()
            .is_ok_and(|meta| meta.is_dir())
    {
        return Vec::new();
    }
    let workflows = base.join("workflows");
    let runs = entries(&workflows).into_iter().filter_map(|entry| {
        if !is_directory(&workflows) || !entry.file_type().ok()?.is_dir() {
            return None;
        }
        let run = entry.file_name().into_string().ok()?;
        valid_id(&run)?;
        Some((entry.path(), Some(run)))
    });
    std::iter::once((base, None))
        .chain(runs)
        .flat_map(|(directory, run)| {
            entries(&directory).into_iter().filter_map(move |entry| {
                if !entry.file_type().ok()?.is_file() {
                    return None;
                }
                let name = entry.file_name().into_string().ok()?;
                let id = valid_id(name.strip_prefix("agent-")?.strip_suffix(".jsonl")?)?;
                let modified = entry.metadata().ok()?.modified().ok()?;
                if epoch(modified).saturating_add(2_000) < started {
                    return None;
                }
                Some(ClaudeSubagent {
                    id: id.to_owned(),
                    key: run
                        .as_ref()
                        .map_or_else(|| id.to_owned(), |run| format!("workflow:{run}:{id}")),
                    path: entry.path(),
                    modified,
                    workflow: run.as_ref().map(|_| directory.join("journal.jsonl")),
                })
            })
        })
        .collect()
}

fn workflow_done(path: &Path, id: &str) -> bool {
    path.symlink_metadata().is_ok_and(|meta| meta.is_file())
        && File::open(path)
            .ok()
            .and_then(read_log_tail)
            .is_some_and(|records| {
                records.iter().any(|(_, row)| {
                    row["agentId"] == id
                        && (super::shells::terminal_status(row["type"].as_str())
                            || row["type"] == "result")
                })
            })
}

fn apply_profile(mut session: Session, profile: &Profile) -> Session {
    let qualify = |id: &str| {
        id.split_once(':')
            .map(|(_, id)| format!("{}:{id}", profile.namespace))
    };
    if let Some(id) = qualify(&session.id) {
        session.id = id;
    }
    session.parent = session.parent.as_deref().and_then(qualify);
    session.account = profile.account.clone();
    session
}

fn is_id(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(i, byte)| {
            if [8, 13, 18, 23].contains(&i) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit()
            }
        })
}

fn rollout_id(name: &str) -> Option<&str> {
    let stem = name.strip_prefix("rollout-")?.strip_suffix(".jsonl")?;
    let id = stem.get(stem.len().checked_sub(36)?..)?;
    is_id(id).then_some(id)
}

fn read_json(path: &Path, limit: u64) -> Option<Value> {
    let file = File::open(path).ok()?;
    let mut bytes = Vec::new();
    file.take(limit + 1).read_to_end(&mut bytes).ok()?;
    if bytes.len() as u64 > limit {
        return None;
    }
    serde_json::from_slice(&bytes).ok()
}

fn project_name(root: &Path, cwd: &Path) -> Option<String> {
    if crate::config::setting("BITBUDDIES_HOST_PROJECTS_DIR").is_ok() {
        return observed_project_name(
            &crate::office::display_path(root),
            &crate::office::display_path(cwd),
        );
    }
    let cwd = cwd.canonicalize().ok()?;
    let relative = cwd.strip_prefix(root).ok()?;
    match relative.components().next() {
        Some(Component::Normal(name)) if !name.to_string_lossy().starts_with('.') => {
            Some(name.to_str()?.to_owned())
        }
        None => Some(root.file_name()?.to_str()?.to_owned()),
        _ => None,
    }
}

fn observed_project_name(root: &str, cwd: &str) -> Option<String> {
    use crate::project_association::{path_eq, project_for};
    let absolute = if path_eq(root, cwd) {
        root.to_owned()
    } else {
        project_for(root, cwd)?
    };
    absolute.rsplit(['/', '\\']).next().map(str::to_owned)
}

fn claude_reports_shells(version: Option<&str>) -> bool {
    let Some(version) = version else { return false };
    let mut parts = version.split(['.', '-']);
    let numbers = [parts.next(), parts.next(), parts.next()]
        .map(|part| part.and_then(|n| n.parse::<u32>().ok()));
    matches!(numbers, [Some(major), Some(minor), Some(patch)] if [major, minor, patch] >= [2, 1, 292])
}

fn parse_rollout(
    path: &Path,
    id: &str,
    projects: &Path,
    modified: SystemTime,
    detect_edits: bool,
) -> Option<Session> {
    let mut file = File::open(path).ok()?;
    let mut head = Vec::new();
    BufReader::new((&mut file).take(MAX_HEAD))
        .read_until(b'\n', &mut head)
        .ok()?;
    let meta: Value = serde_json::from_slice(&head).ok()?;
    if meta.get("type")?.as_str()? != "session_meta" {
        return None;
    }
    let payload = meta.get("payload")?;
    if payload.get("id")?.as_str()? != id {
        return None;
    }
    let source = payload.get("source").unwrap_or(&Value::Null);
    let spawn = source.pointer("/subagent/thread_spawn");
    if source.get("internal").is_some()
        || (source.get("subagent").is_some() && spawn.is_none())
        || matches!(
            payload.get("thread_source").and_then(Value::as_str),
            Some("guardian_review" | "memory_consolidation")
        )
    {
        return None;
    }
    let parent = spawn
        .and_then(|value| value.get("parent_thread_id"))
        .or_else(|| payload.get("parent_thread_id"))
        .or_else(|| payload.get("session_id"))
        .and_then(Value::as_str)
        .filter(|parent| *parent != id && is_id(parent))
        .map(|parent| format!("codex:{parent}"));
    let cwd = payload.get("cwd")?.as_str()?;
    let observed_root = crate::office::display_path(projects);
    let mut project = project_name(projects, Path::new(cwd))?;
    let evidence = if detect_edits {
        crate::project_association::edits(path, cwd, &observed_root)
    } else {
        Default::default()
    };
    if let Some(inferred) = evidence
        .inferred()
        .and_then(|path| observed_project_name(&observed_root, path))
    {
        project = inferred;
    }
    let mut session = Session {
        id: format!("codex:{id}"),
        provider: "Codex",
        account: "Codex".into(),
        project,
        detected_projects: evidence
            .paths
            .iter()
            .filter_map(|path| observed_project_name(&observed_root, path))
            .collect(),
        project_inferred: evidence.inferred().is_some(),
        status: Status::Idle,
        parent,
        updated_at: epoch(modified),
        status_since: None,
        shells: Vec::new(),
        attention: None,
        progress_at: None,
        activity: Vec::new(),
    };
    let records = read_log_tail(file)?;
    let mut turn = CodexTurn::default();
    for (offset, event) in &records {
        apply_event(&mut session, event, *offset);
        turn.observe(event);
    }
    turn.project(&mut session);
    Some(session)
}

fn read_log_tail(mut file: File) -> Option<Vec<(u64, Value)>> {
    let length = file.metadata().ok()?.len();
    let offset = length.saturating_sub(MAX_TAIL);
    let mut predecessor = [b'\n'];
    if offset > 0 {
        file.seek(SeekFrom::Start(offset - 1)).ok()?;
        file.read_exact(&mut predecessor).ok()?;
    } else {
        file.seek(SeekFrom::Start(0)).ok()?;
    }
    let mut tail = Vec::new();
    file.take(MAX_TAIL).read_to_end(&mut tail).ok()?;
    let mut lines = tail.split_inclusive(|byte| *byte == b'\n');
    let mut line_offset = offset;
    if predecessor[0] != b'\n' {
        line_offset += lines.next().map_or(0, |line| line.len() as u64);
    }
    let mut result = Vec::new();
    for line in lines.take_while(|line| line.ends_with(b"\n")) {
        if let Ok(event) = serde_json::from_slice::<Value>(line) {
            result.push((line_offset, event));
        }
        line_offset += line.len() as u64;
    }
    Some(result)
}

pub(crate) fn log_time(event: &Value) -> Option<&str> {
    let time = event.get("timestamp")?.as_str()?;
    let bytes = time.as_bytes();
    (matches!(bytes.len(), 20..=35)
        && bytes[4] == b'-'
        && bytes[7] == b'-'
        && bytes[10] == b'T'
        && bytes[13] == b':'
        && bytes[16] == b':'
        && bytes
            .iter()
            .all(|b| b.is_ascii_digit() || b"-T:.+Z".contains(b)))
    .then_some(time)
}

fn push_activity(
    session: &mut Session,
    offset: u64,
    part: u16,
    time: &str,
    kind: &str,
    detail: Option<String>,
) {
    if session.activity.len() == SESSION_ACTIVITY_LIMIT {
        session.activity.remove(0);
    }
    session.activity.push(Activity {
        offset,
        part,
        time: time.into(),
        kind: kind.into(),
        detail,
    });
}

fn parse_claude_transcript(
    path: &Path,
    id: &str,
    root: &Path,
    modified: SystemTime,
    expected_project: Option<&str>,
) -> Option<Session> {
    let records = read_log_tail(File::open(path).ok()?)?;
    let documented_cwd = records
        .iter()
        .rev()
        .filter(|(_, entry)| entry["sessionId"].as_str() == Some(id))
        .find_map(|(_, entry)| entry["cwd"].as_str());
    let project = match documented_cwd {
        Some(cwd) => project_name(root, Path::new(cwd))?,
        None => expected_project?.to_owned(),
    };
    if expected_project.is_some_and(|expected| expected != project) {
        return None;
    }
    let mut session = Session {
        id: format!("claude:{id}"),
        provider: "Claude Code",
        account: "Claude Code".into(),
        project,
        detected_projects: Vec::new(),
        project_inferred: false,
        status: Status::Idle,
        parent: None,
        updated_at: epoch(modified),
        status_since: None,
        shells: Vec::new(),
        attention: None,
        progress_at: None,
        activity: Vec::new(),
    };
    let mut calls = HashMap::<&str, (&str, Option<&str>)>::new();
    let mut projects = HashMap::new();
    let mut fork = ForkContext::default();
    for (offset, entry) in &records {
        if entry["sessionId"]
            .as_str()
            .is_some_and(|session_id| session_id != id)
        {
            continue;
        }
        if let Some(cwd) = entry["cwd"].as_str() {
            if !*projects.entry(cwd).or_insert_with(|| {
                project_name(root, Path::new(cwd)).as_deref() == Some(&session.project)
            }) {
                continue;
            }
        }
        let frame = fork.observe(entry);
        let Some(time) = log_time(entry) else {
            continue;
        };
        let message = &entry["message"];
        let actor = entry["type"].as_str();
        if let Some(blocks) = message["content"].as_array() {
            for (index, block) in blocks.iter().take(128).enumerate() {
                if frame.copy == Some(index)
                    || frame.receipt
                        && block["type"] == "text"
                        && !frame.instruction.is_some_and(|(part, _)| part == index)
                {
                    continue;
                }
                let mut detail = None;
                let kind = match (actor, block["type"].as_str()) {
                    (Some("assistant"), Some("tool_use")) => {
                        let Some(tool) = block["name"].as_str() else {
                            continue;
                        };
                        let action = matches!(tool, "Bash" | "PowerShell")
                            .then(|| git_action(&block["input"]["command"]))
                            .flatten();
                        detail = action.map(|(_, detail)| detail.to_owned());
                        if let Some(call) = block["id"].as_str().filter(|id| id.len() <= 160) {
                            calls.insert(call, (tool, block["input"]["status"].as_str()));
                        }
                        action.map(|action| action.0).or_else(|| claude_tool(tool))
                    }
                    (Some("user"), Some("tool_result")) => block["tool_use_id"]
                        .as_str()
                        .and_then(|id| calls.remove(id))
                        .and_then(|(tool, status)| {
                            claude_result(tool, status, block, &entry["toolUseResult"])
                        }),
                    (Some("assistant"), Some("text")) => Some("Agent response"),
                    (Some("assistant"), Some("thinking")) => Some("Preparing response"),
                    (Some("user"), Some("text")) if entry["isMeta"] != true => {
                        Some("Request received")
                    }
                    _ => None,
                };
                if let Some(kind) = kind {
                    push_activity(&mut session, *offset, index as u16, time, kind, detail);
                }
            }
        } else {
            let kind = match (actor, entry["subtype"].as_str()) {
                (Some("user"), _) if message["content"].is_string() && entry["isMeta"] != true => {
                    Some("Request received")
                }
                (Some("system"), Some("turn_duration")) => Some("Turn completed"),
                (Some("system"), Some("compact_boundary")) => Some("Context compacted"),
                (Some("system"), Some("local_command")) => Some("Local command"),
                _ => None,
            };
            if let Some(kind) = kind {
                push_activity(&mut session, *offset, 0, time, kind, None);
            }
        }
    }
    Some(session)
}

fn claude_tool(tool: &str) -> Option<&'static str> {
    Some(match tool {
        "Read" => "Reading files",
        "Grep" => "Searching files",
        "Glob" => "Listing files",
        "Edit" | "MultiEdit" => "Editing files",
        "Write" | "NotebookEdit" => "Writing files",
        "WebSearch" => "Web search",
        "WebFetch" => "Viewed a web page",
        "Bash" | "PowerShell" => "Command started",
        "Agent" | "Task" => "Delegation",
        "AskUserQuestion" => "Question for the user",
        "TaskCreate" => "Creating a task",
        "TaskUpdate" | "TodoWrite" => "Updating tasks",
        "TaskList" | "TaskGet" => "Viewed tasks",
        "SendMessage" => "Message between agents",
        "Skill" => "Skill used",
        "EnterPlanMode" | "ExitPlanMode" => "Plan updated",
        tool if tool.starts_with("mcp__") => "Tool used",
        _ => return None,
    })
}

fn claude_result(
    tool: &str,
    status: Option<&str>,
    block: &Value,
    result: &Value,
) -> Option<&'static str> {
    if result["interrupted"] == true {
        return Some("Operation interrupted");
    }
    if block["is_error"] == true {
        let content = &block["content"];
        let text = content
            .as_str()
            .or_else(|| {
                content
                    .as_array()?
                    .iter()
                    .filter(|part| part["type"] == "text")
                    .filter_map(|part| part["text"].as_str())
                    .find(|text| !text.trim().is_empty())
            })
            .unwrap_or_default()
            .trim_start();
        if text.starts_with("[Request interrupted by user") {
            return Some("Operation interrupted");
        }
        if text.starts_with("The user rejected")
            || text.starts_with("The user doesn't want to proceed")
        {
            return Some("Approval denied");
        }
        return Some(if matches!(tool, "Bash" | "PowerShell") {
            "Command failed"
        } else {
            "Tool failed"
        });
    }
    Some(match tool {
        "Bash" | "PowerShell" => "Command completed",
        "AskUserQuestion" => "Response received",
        "TaskCreate" => "Task created",
        "TaskUpdate" if status == Some("completed") => "Task completed",
        "TaskUpdate" if status == Some("in_progress") => "Task started",
        "TaskUpdate" | "TodoWrite" => "Tasks updated",
        _ => return None,
    })
}

fn apply_event(session: &mut Session, event: &Value, offset: u64) {
    let Some(payload) = event.get("payload") else {
        return;
    };
    let kind = match payload.get("type").and_then(Value::as_str) {
        Some("task_started" | "turn_started") => {
            session.status = Status::Working;
            return;
        }
        Some("task_complete" | "turn_completed") => {
            session.status = if session.parent.is_some() {
                Status::Done
            } else {
                Status::Idle
            };
            "Turn completed"
        }
        Some("turn_aborted") => {
            session.status = Status::Idle;
            "Turn interrupted"
        }
        Some("user_message") => "Request received",
        Some("exec_command_end") => command_activity(payload),
        Some("function_call" | "custom_tool_call") => match payload["name"].as_str() {
            Some("request_user_input") => "Question for the user",
            Some("send_input" | "send_message") => "Message between agents",
            _ => return,
        },
        Some("item_completed") => {
            let Some(kind) = completed_activity(&payload["item"]) else {
                return;
            };
            kind
        }
        _ => return,
    };
    let Some(time) = log_time(event) else {
        return;
    };
    let item = if payload["type"] == "item_completed" {
        &payload["item"]
    } else {
        payload
    };
    let detail = match item["type"].as_str() {
        Some("CommandExecution" | "command_execution" | "exec_command_end") => {
            git_item_action(item)
                .map(|(_, action)| action.to_owned())
                .or_else(|| {
                    item["exit_code"]
                        .as_i64()
                        .map(|code| format!("Exit code {code}"))
                })
        }
        _ => None,
    };
    push_activity(session, offset, 0, time, kind, detail);
    if matches!(
        item["type"].as_str(),
        Some("AgentMessage" | "agent_message")
    ) && item["questions"]
        .as_array()
        .is_some_and(|questions| !questions.is_empty())
    {
        push_activity(session, offset, 1, time, "Question for the user", None);
    }
}

fn completed_activity(item: &Value) -> Option<&'static str> {
    Some(match item["type"].as_str()? {
        "CommandExecution" | "command_execution" => command_activity(item),
        "FileChange" | "file_change" => match item["status"].as_str() {
            Some("failed") => "File changes failed",
            Some("declined") => "File changes declined",
            _ => "Files updated",
        },
        "McpToolCall" | "mcp_tool_call" => match item["server"].as_str() {
            Some("chrome-devtools") => match item["tool"].as_str() {
                Some("new_page" | "navigate_page") => "Browser navigation",
                _ => "Browser action",
            },
            _ => "Tool used",
        },
        "WebSearch" => "Web search",
        "Extension" if item["kind"] == "web.search" => match item["action"]["type"].as_str() {
            Some("openPage") => "Viewed a web page",
            Some("findInPage") => "Searched a page",
            _ => "Web search",
        },
        "ImageView" => "Viewed an image",
        "UserMessage" | "user_message" => "Request received",
        "AgentMessage" | "agent_message" => "Agent response",
        "SubAgentActivity" if item["kind"] == "started" => "Subagent started",
        "SubAgentActivity" if item["kind"] == "completed" => "Subagent completed the task",
        "CollabAgentToolCall" if item["tool"] == "spawn_agent" => "Delegation",
        "Plan" => "Plan updated",
        "RequestUserInput" | "UserInput" => "Response received",
        "DynamicToolCall" if item["tool"] == "update_plan" => "Plan updated",
        "ContextCompaction" => "Context compacted",
        _ => return None,
    })
}

fn command_activity(item: &Value) -> &'static str {
    match item["status"].as_str() {
        Some("declined") => return "Command denied",
        Some("interrupted" | "aborted" | "cancelled") => return "Command interrupted",
        Some("failed") => return "Command failed",
        _ if item["exit_code"].as_i64().is_some_and(|code| code != 0) => return "Command failed",
        _ => {}
    }
    if let Some((kind, _)) = git_item_action(item) {
        return kind;
    }
    let kinds = item["parsed_cmd"].as_array();
    if let Some(commands) = kinds.filter(|commands| !commands.is_empty()) {
        let kind = commands[0]["type"].as_str();
        if commands
            .iter()
            .all(|command| command["type"].as_str() == kind)
        {
            return match kind {
                Some("read") => "Reading files",
                Some("search") => "Searching files",
                Some("list_files") => "Listing files",
                _ => "Command completed",
            };
        }
    }
    "Command completed"
}

fn git_item_action(item: &Value) -> Option<(&'static str, &'static str)> {
    git_action(&item["command"]).or_else(|| {
        item["parsed_cmd"]
            .as_array()?
            .iter()
            .find_map(|part| git_action(&part["cmd"]))
    })
}

fn program_name(token: &str) -> &str {
    token
        .trim_matches(['\'', '"'])
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or_default()
}

fn git_action(command: &Value) -> Option<(&'static str, &'static str)> {
    let mut tokens = if let Some(text) = command.as_str() {
        text.split_whitespace().take(16).collect::<Vec<_>>()
    } else {
        command
            .as_array()?
            .iter()
            .take(16)
            .map(Value::as_str)
            .collect::<Option<Vec<_>>>()?
    };
    if matches!(
        program_name(tokens.first()?).to_ascii_lowercase().as_str(),
        "powershell" | "powershell.exe" | "pwsh" | "pwsh.exe" | "bash" | "bash.exe" | "sh"
    ) {
        let script = tokens.windows(2).find(|pair| {
            matches!(
                pair[0].to_ascii_lowercase().as_str(),
                "-command" | "-c" | "-lc"
            )
        })?[1];
        tokens = script
            .trim_start_matches(['\'', '"'])
            .split_whitespace()
            .take(16)
            .collect();
    }
    let program = program_name(tokens.first()?).to_ascii_lowercase();
    let mut args = tokens.into_iter().skip(1);
    let mut operation = args.next();
    while matches!(operation, Some("-C" | "--no-pager" | "--paginate")) {
        if operation == Some("-C") {
            args.next();
        }
        operation = args.next();
    }
    Some(match program.as_str() {
        "git" | "git.exe" => (
            "Git operation",
            match operation {
                Some("status") => "Repository status",
                Some("diff") => "Differences",
                Some("log" | "show") => "History",
                Some("commit") => "Commit",
                Some("push") => "Push",
                Some("pull") => "Pull",
                Some("fetch") => "Fetch",
                Some("branch" | "switch" | "checkout") => "Branch",
                Some("merge") => "Merged branches",
                _ => "Git command",
            },
        ),
        "gh" | "gh.exe" => (
            "GitHub operation",
            match (operation, args.next()) {
                (Some("pr"), Some("create")) => "Opened a pull request",
                (Some("pr"), Some("merge")) => "Merged a pull request",
                (Some("pr"), _) => "Pull request",
                (Some("issue"), _) => "Issue",
                (Some("run" | "workflow"), _) => "Workflow",
                _ => "GitHub command",
            },
        ),
        _ => return None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn journal_restores_multiple_claude_profiles_and_consumes_safe_signals_once() {
        assert_eq!(
            git_item_action(
                &json!({"command": ["C:\\Windows\\powershell.exe", "-NoProfile", "-Command", "git diff -- PRIVATE"]})
            ),
            Some(("Git operation", "Differences"))
        );
        assert!(git_action(&json!("echo gh pr create")).is_none());
        let root = std::env::temp_dir().join(format!("bitbuddies-journal-{}", std::process::id()));
        let projects = root.join("Projects");
        let project = projects.join("Project");
        let state = root.join("state");
        let settings = state.join("hidden.json");
        fs::create_dir_all(&project).unwrap();
        let id = "01800000-0000-7000-8000-000000000003";
        let homes = [root.join("claude1"), root.join("claude2")];
        let mut sources = Vec::new();
        for home in &homes {
            let folder = home.join("projects/valid-dir");
            fs::create_dir_all(&folder).unwrap();
            let path = folder.join(format!("{id}.jsonl"));
            let rows = [
                json!({"type":"assistant","sessionId":id,"cwd":project,"timestamp":"2026-11-28T12:00:00.000Z",
                    "message":{"content":[{"type":"tool_use","name":"TaskCreate","id":"t1","input":{"subject":"PRIVATE"}},
                    {"type":"tool_use","name":"AskUserQuestion","id":"t2","input":{"question":"PRIVATE"}},
                    {"type":"tool_use","name":"Bash","id":"t3","input":{"command":"gh pr create --body PRIVATE"}}]}}),
                json!({"type":"user","sessionId":id,"cwd":project,"timestamp":"2026-11-28T12:00:01.000Z",
                    "message":{"content":[{"type":"tool_result","tool_use_id":"t1","content":"PRIVATE"},
                    {"type":"tool_result","tool_use_id":"t2","content":"PRIVATE"}]}}),
            ];
            fs::write(&path, rows.map(|row| format!("{row}\n")).concat()).unwrap();
            sources.push(path);
        }
        let make_presence = || {
            Presence::new(
                projects.clone(),
                None,
                Some(homes[0].clone()),
                Some(settings.clone()),
            )
            .with_profiles(Vec::new(), vec![homes[1].clone(), homes[0].clone()])
        };
        let mut presence = make_presence();
        let initial = serde_json::to_value(presence.scan(SystemTime::now(), None)).unwrap();
        assert!(
            initial["projects"][0]["sessions"]
                .as_array()
                .unwrap()
                .is_empty()
        );
        let history = initial["journal"].as_array().unwrap();
        assert_eq!(history.len(), 10);
        assert!(
            history
                .iter()
                .any(|entry| entry["session"]["account"] == "Claude Code 2")
        );
        for kind in [
            "Task created",
            "Question for the user",
            "Response received",
            "GitHub operation",
        ] {
            assert!(history.iter().any(|entry| entry["event"]["kind"] == kind));
        }
        assert!(!initial.to_string().contains("PRIVATE"));
        drop(presence);
        let journal_path = settings.with_file_name("activity-journal.json");
        let mut stored: Vec<Value> =
            serde_json::from_slice(&fs::read(&journal_path).unwrap()).unwrap();
        let legacy_labels: HashMap<String, String> =
            serde_json::from_str(include_str!("../assets/legacy-journal-labels.json")).unwrap();
        let legacy_task = legacy_labels
            .iter()
            .find_map(|(old, current)| (current == "Task created").then_some(old))
            .unwrap();
        for entry in &mut stored {
            if entry["event"]["kind"] == "Task created" {
                entry["event"]["kind"] = json!(legacy_task);
            }
        }
        fs::write(&journal_path, serde_json::to_vec(&stored).unwrap()).unwrap();
        let migrated = serde_json::to_value(make_presence().scan(SystemTime::now(), None)).unwrap();
        assert_eq!(migrated["journal"], initial["journal"]);
        for source in sources {
            fs::remove_file(source).unwrap();
        }
        let inbox = state.join("activity-signals");
        fs::create_dir_all(&inbox).unwrap();
        let signal = inbox.join("aaaabaaacaaadaaaeaaafaaa01234567.json");
        fs::write(
            &signal,
            json!({ "session": format!("claude-2:{id}"), "kind": "permission_requested",
            "timestamp":"2026-11-28T12:00:02.000Z", "extra":"PRIVATE" })
            .to_string(),
        )
        .unwrap();
        let mut restarted = make_presence();
        let later = serde_json::to_value(restarted.scan(SystemTime::now(), None)).unwrap();
        let final_history = later["journal"].as_array().unwrap();
        assert_eq!(final_history.len(), 11);
        assert_eq!(final_history[10]["sequence"], 11);
        assert_eq!(final_history[10]["event"]["kind"], "Approval requested");
        assert!(!later.to_string().contains("PRIVATE"));
        assert!(!signal.exists());
        let repeat = serde_json::to_value(restarted.scan(SystemTime::now(), None)).unwrap();
        assert_eq!(later["journal"], repeat["journal"]);
    }

    #[test]
    fn subagent_completion_and_new_turn_update_presence_status() {
        let mut session = Session {
            id: "codex:sub".into(),
            provider: "Codex",
            account: "Codex".into(),
            project: "Project".into(),
            detected_projects: Vec::new(),
            project_inferred: false,
            status: Status::Working,
            parent: Some("codex:parent".into()),
            updated_at: 0,
            status_since: None,
            shells: Vec::new(),
            attention: None,
            progress_at: None,
            activity: Vec::new(),
        };
        let turn = |kind| json!({"timestamp": "2026-11-28T12:00:00Z", "payload": {"type": kind}});
        apply_event(&mut session, &turn("turn_completed"), 0);
        assert_eq!(session.status, Status::Done);
        apply_event(&mut session, &turn("turn_started"), 1);
        assert_eq!(session.status, Status::Working);
        session.parent = None;
        apply_event(&mut session, &turn("turn_completed"), 2);
        assert_eq!(session.status, Status::Idle);
        assert_eq!(Snapshot::default().version, env!("CARGO_PKG_VERSION"));
    }

    #[test]
    fn codex_attention_requires_new_evidence_and_ends_on_the_answer() {
        let dir = std::env::temp_dir().join(format!("bitbuddies-attention-{}", std::process::id()));
        let project = dir.join("Project");
        fs::create_dir_all(&project).unwrap();
        let root = dir.canonicalize().unwrap();
        let path = dir.join("rollout.jsonl");
        let id = "01800000-0000-7000-8000-000000000090";
        let at = |second| format!("2026-11-28T12:00:{second:02}Z");
        let mut events = vec![
            json!({"type":"session_meta","payload":{"id":id,"cwd":project}}),
            json!({"type":"event_msg","timestamp":at(0),"payload":{"type":"turn_started"}}),
        ];
        let parse = |events: &Vec<Value>| {
            fs::write(
                &path,
                events
                    .iter()
                    .map(|line| format!("{line}\n"))
                    .collect::<String>(),
            )
            .unwrap();
            parse_rollout(&path, id, &root, SystemTime::now(), true).unwrap()
        };
        let mut waiting = parse(&events);
        waiting.observe_permission(millis(&at(0)).unwrap());
        assert_eq!(waiting.status, Status::Working);
        waiting.observe_permission(millis(&at(1)).unwrap());
        assert!(matches!(waiting.attention, Some(Attention::Permission)));
        events.push(json!({"type":"response_item","timestamp":at(2),"payload":{"type":"function_call","name":"request_user_input","call_id":"question","arguments":"private"}}));
        let question = parse(&events);
        assert!(matches!(question.attention, Some(Attention::Question)));
        assert!(
            !serde_json::to_string(&question)
                .unwrap()
                .contains("private")
        );
        events.push(json!({"type":"response_item","timestamp":at(3),"payload":{"type":"function_call_output","call_id":"other"}}));
        assert_eq!(parse(&events).status, Status::Waiting);
        events.push(json!({"type":"response_item","timestamp":at(4),"payload":{"type":"function_call_output","call_id":"question","output":"private"}}));
        let mut resumed = parse(&events);
        resumed.observe_permission(millis(&at(1)).unwrap());
        assert_eq!(resumed.status, Status::Working);
        assert!(resumed.attention.is_none());
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn activity_uses_stable_rollout_offsets_and_only_public_labels() {
        let dir = std::env::temp_dir().join(format!("bitbuddies-activity-{}", std::process::id()));
        let project = dir.join("Projects/Project");
        fs::create_dir_all(&project).unwrap();
        let projects = dir.join("Projects").canonicalize().unwrap();
        let path = dir.join("rollout.jsonl");
        let id = "01800000-0000-7000-8000-000000000002";
        let event = |item: Value| {
            json!({
                "type": "event_msg", "timestamp": "2026-11-28T12:00:00Z",
                "payload": { "type": "item_completed", "item": item }
            })
        };
        let lines = [
            json!({"type":"session_meta","payload":{"id":id,"cwd":project}}),
            event(
                json!({"type":"CommandExecution","exit_code":130,"status":"interrupted","command":"private"}),
            ),
            event(json!({"type":"CommandExecution","exit_code":1,"aggregated_output":"private"})),
            event(
                json!({"type":"CommandExecution","exit_code":0,"parsed_cmd":[{"type":"read","path":"private"}]}),
            ),
            event(
                json!({"type":"Extension","kind":"web.search","action":{"type":"search","query":"private"}}),
            ),
            event(
                json!({"type":"McpToolCall","server":"chrome-devtools","tool":"navigate_page","arguments":{"url":"private"}}),
            ),
            event(json!({"type":"SubAgentActivity","kind":"started","agent_thread_id":"private"})),
            event(json!({"type":"Reasoning","raw_content":"private"})),
            event(
                json!({"type":"AgentMessage","content":[{"type":"Text","text":"private"}],
                "questions":[{"title":"private","options":[]}]}),
            ),
        ];
        fs::write(&path, lines.map(|line| format!("{line}\n")).concat()).unwrap();
        let initial = parse_rollout(&path, id, &projects, SystemTime::now(), true).unwrap();
        let mut file = fs::OpenOptions::new().append(true).open(&path).unwrap();
        use std::io::Write;
        writeln!(
            file,
            "{}",
            event(json!({"type":"UserMessage","content":"private"}))
        )
        .unwrap();
        let later = parse_rollout(&path, id, &projects, SystemTime::now(), true).unwrap();

        let labels: Vec<_> = later
            .activity
            .iter()
            .map(|event| event.kind.as_str())
            .collect();
        assert_eq!(
            labels,
            [
                "Command interrupted",
                "Command failed",
                "Reading files",
                "Web search",
                "Browser navigation",
                "Subagent started",
                "Agent response",
                "Question for the user",
                "Request received",
            ]
        );
        let offsets = |session: &Session| {
            session
                .activity
                .iter()
                .map(|entry| entry.offset)
                .collect::<Vec<_>>()
        };
        assert!(offsets(&later).starts_with(&offsets(&initial)));
        assert!(
            later
                .activity
                .windows(2)
                .all(|pair| { (pair[0].offset, pair[0].part) < (pair[1].offset, pair[1].part) })
        );
        assert!(!serde_json::to_string(&later).unwrap().contains("private"));
        drop(file);
        fs::remove_file(path).unwrap();
    }

    #[test]
    fn claude_activity_reads_local_commands_and_structured_tool_errors() {
        let fixture = crate::tests::Fixture::new();
        let project = fixture.root.join("Project");
        fs::create_dir(&project).unwrap();
        let path = fixture.root.join("session.jsonl");
        let id = "01800000-0000-7000-8000-000000000022";
        let events = [
            json!({"type":"system","subtype":"local_command","sessionId":id,"cwd":project,
                "timestamp":"2026-12-01T10:00:00Z","content":"private","commandRun":"private"}),
            json!({"type":"assistant","sessionId":id,"timestamp":"2026-12-01T10:00:01Z",
                "message":{"content":[{"type":"tool_use","id":"tool-1","name":"Bash","input":{"command":"private"}}]}}),
            json!({"type":"user","sessionId":id,"timestamp":"2026-12-01T10:00:02Z",
            "message":{"content":[{"type":"tool_result","tool_use_id":"tool-1","is_error":true,"content":[
                {"type":"image","source":"private"},
                {"type":"text","text":"The user rejected private"}
            ]}]}}),
        ];
        fs::write(&path, events.map(|event| format!("{event}\n")).concat()).unwrap();
        let root = fixture.root.canonicalize().unwrap();
        let session = parse_claude_transcript(&path, id, &root, SystemTime::now(), None).unwrap();
        let labels: Vec<_> = session
            .activities()
            .iter()
            .map(|event| event.kind.as_str())
            .collect();
        assert_eq!(
            labels,
            ["Local command", "Command started", "Approval denied"]
        );
        assert!(!serde_json::to_string(&session).unwrap().contains("private"));
    }

    #[test]
    fn codex_presence_follows_locks_and_reopening_cancels_room_grace() {
        let fixture = crate::tests::Fixture::new();
        let path = &fixture.root;
        let root = path.join("Projects");
        let project = root.join("Project");
        let home = path.join("codex");
        let locks = home.join("thread-writer-locks");
        let rollouts = home.join("sessions/2026/11/28");
        for dir in [&project, &locks, &rollouts] {
            fs::create_dir_all(dir).unwrap();
        }
        let id = "01800000-0000-7000-8000-000000000001";
        let rollout = rollouts.join(format!("rollout-2026-11-28T12-00-00-{id}.jsonl"));
        fs::write(rollout, format!("{}\n{}\n{}\n",
            json!({"type":"session_meta","payload":{"id":id,"cwd":project,"source":"cli"}}),
            json!({"type":"event_msg","timestamp":"2026-11-28T12:00:00Z","payload":{"type":"task_started"}}),
            json!({"type":"event_msg","timestamp":"2026-11-28T12:00:01Z","payload":{"type":"user_message","message":"private"}}),
        )).unwrap();
        let lock = locks.join(format!("{id}.lock"));
        fs::write(&lock, "").unwrap();
        let lock_ready = |path: &Path| {
            let metadata = fs::metadata(path).unwrap();
            metadata.created().or_else(|_| metadata.modified()).unwrap() + Duration::from_secs(5)
        };
        let now = lock_ready(&lock);
        let mut engine =
            Presence::new(root, Some(home), None, Some(path.join("state/hidden.json")));
        let snapshot = engine.scan(now, None);
        assert_eq!(snapshot.projects[0].sessions[0].status, Status::Working);
        assert!(
            !serde_json::to_string(&snapshot)
                .unwrap()
                .contains("private")
        );
        assert!(engine.set_visible("Project", false).unwrap());
        assert!(engine.set_visible("Project", true).unwrap());
        fs::remove_file(&lock).unwrap();
        let closing = engine.scan(now + Duration::from_secs(1), None);
        assert!(closing.projects[0].closing);
        assert!(closing.projects[0].sessions.is_empty());
        fs::write(&lock, "").unwrap();
        // The reopened lock must be measured from its own creation timestamp.
        // A parallel test can consume more real time than the simulated scan gap.
        let reopened_at = lock_ready(&lock).max(now + Duration::from_secs(2));
        let reopened = engine.scan(reopened_at, None);
        assert!(!reopened.projects[0].closing);
        assert_eq!(reopened.projects[0].sessions.len(), 1);
        fs::remove_file(&lock).unwrap();
        assert!(!engine.scan(reopened_at + ROOM_GRACE, None).projects[0].closing);
    }
}
#[test]
fn claude_shells_survive_the_tail_and_resolve_across_subagent_transcripts() {
    use serde_json::json;
    use std::io::Write;

    let root =
        std::env::temp_dir().join(format!("bitbuddies-shell-{}", crate::office::unique_id()));
    let projects = root.join("projects");
    let project = projects.join("Workshop");
    let home = root.join("claude");
    let id = "01800000-0000-7000-8000-000000000033";
    let folder = home.join("projects/encoded");
    let parent = folder.join(format!("{id}.jsonl"));
    let subagents = folder.join(id).join("subagents");
    let child = subagents.join("agent-child.jsonl");
    fs::create_dir_all(&project).unwrap();
    fs::create_dir_all(&subagents).unwrap();
    fs::create_dir_all(home.join("sessions")).unwrap();
    let now = SystemTime::now();
    let stamp = |seconds| {
        let at = time::OffsetDateTime::from_unix_timestamp(
            (epoch(now - Duration::from_secs(seconds)) / 1000) as i64,
        )
        .unwrap();
        format!(
            "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}Z",
            at.year(),
            u8::from(at.month()),
            at.day(),
            at.hour(),
            at.minute(),
            at.second()
        )
    };
    let registration = json!({
        "pid":321, "sessionId":id, "cwd":project, "version":"2.1.322", "status":"busy",
        "startedAt":epoch(now - Duration::from_secs(60))
    });
    fs::write(home.join("sessions/321.json"), registration.to_string()).unwrap();
    let host = HashSet::from([ClaudeRegistration::from_record(&registration).unwrap()]);
    let append = |path: &Path, event: Value| {
        writeln!(
            fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(path)
                .unwrap(),
            "{event}"
        )
        .unwrap();
    };
    let start = json!({"type":"assistant","agentId":"child","sessionId":id,"cwd":project,"timestamp":stamp(25),
            "message":{"content":[{"type":"tool_use","id":"bash_call","name":"Bash","input":{"command":"PRIVATE_COMMAND"}}]}});
    append(
        &parent,
        json!({"type":"user","sessionId":id,"cwd":project,"timestamp":stamp(30),"message":{"content":"PRIVATE"}}),
    );
    append(&child, start);
    append(
        &child,
        json!({"type":"file-history-snapshot","padding":"x".repeat(MAX_TAIL as usize + 100)}),
    );
    let mut presence = Presence::new(projects.clone(), None, Some(home), None).with_docker(true);
    let active = presence.scan(now, Some(&host));
    let child_in = |snapshot: Snapshot| {
        snapshot
            .projects
            .into_iter()
            .flat_map(|project| project.sessions)
            .find(|session| session.parent.is_some())
            .unwrap()
    };
    let session = child_in(active);
    assert_eq!(
        session.parent.as_deref(),
        Some(format!("claude:{id}").as_str())
    );
    assert_eq!(session.status, Status::Working);
    assert_eq!(session.shells.len(), 1);
    assert!(epoch(now) - session.shells[0].started_at >= 10_000);
    assert!(!session.shells[0].background);
    append(
        &child,
        json!({"type":"user","agentId":"child","sessionId":id,"timestamp":stamp(10),
        "message":{"content":[{"type":"tool_result","tool_use_id":"bash_call","content":[
            {"type":"text","text":"Command running in background with ID: bg_shell. Output is being written to: PRIVATE_PATH"}
        ]}]}}),
    );
    append(
        &child,
        json!({"type":"assistant","agentId":"child","sessionId":id,"timestamp":stamp(9),
            "message":{"stop_reason":"end_turn","content":[]}}),
    );
    let detached = child_in(presence.scan(now, Some(&host)));
    assert_eq!(detached.status, Status::Done);
    assert!(detached.shells[0].background);
    let done = json!({"type":"queue-operation","operation":"enqueue","timestamp":stamp(5),
            "content":"<task-notification><task-id>bg_shell</task-id><status>completed</status><result>PRIVATE_OUTPUT</result></task-notification>"});
    let mut file = fs::OpenOptions::new().append(true).open(&parent).unwrap();
    write!(file, "{done}").unwrap();
    assert_eq!(child_in(presence.scan(now, Some(&host))).shells.len(), 1);
    writeln!(file).unwrap();
    drop(file);
    append(
        &parent,
        json!({"type":"file-history-snapshot","padding":"x".repeat(MAX_TAIL as usize + 100)}),
    );
    let completed = presence.scan(now, Some(&host));
    assert!(
        !serde_json::to_string(&completed)
            .unwrap()
            .contains("PRIVATE")
    );
    assert!(child_in(completed).shells.is_empty());
    let unverified = presence.scan(now, None);
    assert!(
        unverified
            .projects
            .iter()
            .all(|project| project.sessions.is_empty())
    );
    fs::remove_dir_all(root).unwrap();
}
