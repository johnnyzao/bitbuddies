use crate::bitbuddies_office::{ShellJob, ShellLog, Shells};
use crate::{
    config::{Profile, Provider},
    github,
    quota::QuotaObservation,
};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet, VecDeque},
    fs::{self, File, Metadata},
    io::{self, Read},
    path::{Path, PathBuf},
    sync::LazyLock,
    time::{SystemTime, UNIX_EPOCH},
};
use time::{OffsetDateTime, format_description::well_known::Rfc3339};
mod claude_context;
mod claude_fork;
#[cfg(test)]
mod claude_history_tests;
mod claude_tasks;
mod codex_github;
mod codex_output;
mod codex_presence;
mod context_usage;
pub(crate) mod file_changes;
#[cfg(test)]
mod github_history_tests;
mod history_records;
mod history_window;
mod shell_events;
pub(crate) use claude_fork::ForkContext;
pub(crate) use codex_output::{CommandOutput, Process};
pub(crate) use codex_presence::CodexPresence;
use history_records::{ClaudeEntry, ClaudeRecord, CodexItem, CodexRecord};
use file_changes::FileChanges;
pub(crate) use context_usage::ContextUsage;
use history_window::{claude_checkpoint, read_parts};
pub use shell_events::shell_outcome;
pub(crate) use shell_events::{claude_background_id, exit_status_text};
pub const HISTORY_DAYS: u64 = 7;
const HISTORY_WINDOW: u64 = HISTORY_DAYS * 86_400_000;
const LOCK_WINDOW: u64 = 12 * 3_600_000;
const RECENT_WINDOW: u64 = 30 * 60_000;
const LOCK_SETTLE: u64 = 3_000;
const FILE_INDEX_REFRESH: u64 = 10_000;
const TAIL_BYTES: u64 = 4 * 1024 * 1024;
const DELIVERY_TAIL_BYTES: u64 = 6 * 1024 * 1024;
const HEAD_BYTES: u64 = 256 * 1024;
const CODEX_META_BYTES: u64 = 1024 * 1024;
const CODEX_PROMPT_BYTES: u64 = 128 * 1024;
// Paginated sessions can record tools and application state before the first request.
const CODEX_PROJECT_PROMPT_BYTES: u64 = 4 * 1024 * 1024;
pub const MAX_HISTORY: usize = 150;
pub(crate) const RECENT_ACTIVITIES: usize = 30;
const ACTIVITY_HISTORY: usize = 200;
const TERMINAL_RESULT_CHARS: usize = 4_000;
const TERMINAL_RESULT_LINES: usize = 120;
const TERMINAL_DIFF_CHARS: usize = 2_000;

static SECRET: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
    r#"(?i)(?:sk-(?:proj-|ant-)?[a-z0-9_-]{16,}|gh[pousr]_[a-z0-9]{20,}|github_pat_[a-z0-9_]{20,}|AKIA[A-Z0-9]{16}|bearer\s+[a-z0-9._~-]{16,}|(?:password|secret|api[_-]?key|(?:access[_-]?)?token)\s*["']?\s*[:=]\s*["']?[^\s"';,}\]]{4,})"#
).unwrap()
});

pub fn now() -> u64 {
    epoch(SystemTime::now())
}

fn epoch(time: SystemTime) -> u64 {
    time.duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn mtime(meta: &Metadata) -> u64 {
    meta.modified().map(epoch).unwrap_or_default()
}

pub(crate) fn time(row: &Value, fallback: u64) -> u64 {
    row["timestamp"]
        .as_str()
        .and_then(|s| OffsetDateTime::parse(s, &Rfc3339).ok())
        .and_then(|ts| u64::try_from(ts.unix_timestamp_nanos() / 1_000_000).ok())
        .or_else(|| row["timestamp"].as_u64())
        .unwrap_or(fallback)
}

pub fn clean(text: &str, limit: usize) -> String {
    let input: String = text
        .chars()
        .take(65_536)
        .filter(|c| !c.is_control() || matches!(c, '\n' | '\t'))
        .collect();
    SECRET
        .replace_all(&input, "[redigido]")
        .chars()
        .take(limit)
        .collect()
}

#[derive(Clone, Debug, PartialEq, serde::Serialize)]
pub(crate) struct CompletedCodexTurn {
    pub id: String,
    pub reply: String,
}

#[derive(Clone, Debug, Default)]
pub struct Transcript {
    pub cwd: String,
    pub(crate) project_evidence: crate::project_association::Evidence,
    project_room: Option<String>,
    pub title: Option<String>,
    pub(crate) last_prompt: Option<String>,
    first_prompt: Option<String>,
    pub role: Option<String>,
    pub parent: Option<String>,
    pub internal: bool,
    pub start: u64,
    pub last: u64,
    pub status: &'static str,
    pub status_since: u64,
    pub registry_status: Option<&'static str>,
    pub(crate) claude_job_id: Option<String>,
    /// Questions a Claude background job is blocked on; they reach neither hooks nor the transcript.
    pub(crate) job_questions: Option<Vec<Value>>,
    pub model: Option<String>,
    pub branch: Option<String>,
    pub entries: Vec<Value>,
    pub(crate) response_ends: HashMap<String, bool>,
    pub(crate) completed_codex_turn: Option<CompletedCodexTurn>,
    /// Native turn containing the latest visible user message, when the engine reported it.
    pub(crate) codex_prompt_turn: Option<String>,
    pub(crate) completed_codex_at: u64,
    pub activities: Vec<Value>,
    pub(crate) file_changes: FileChanges,
    /// Local command directories are kept out of the published activity stream.
    push_workdirs: HashMap<String, String>,
    pub(crate) usage: Option<QuotaObservation>,
    pub plan: Option<String>,
    pub(crate) shells: Vec<Shell>,
    projected_shells: Option<Vec<ShellJob>>,
    pub(crate) shell_notifications: Vec<ShellNotification>,
    pub tasks: Vec<Value>,
    pub tokens_in: u64,
    pub tokens_out: u64,
    pub tool_calls: usize,
    pub subagents: usize,
    pub cost_usd: Option<f64>,
    pub truncated: bool,
    /// An Antigravity session run by BitBuddies over ACP.
    pub(crate) acp: bool,
    pub(crate) skills: Vec<Value>,
    /// The context window occupancy of the last model call.
    pub(crate) context: ContextUsage,
}

impl Transcript {
    pub fn recent_activities(&self) -> &[Value] {
        &self.activities[self.activities.len().saturating_sub(RECENT_ACTIVITIES)..]
    }

    fn assign_push_rooms(&mut self, root: &str, projects: &[String]) {
        use crate::project_association as association;
        if self.push_workdirs.is_empty() {
            return;
        }
        for activity in &mut self.activities {
            let Some(workdir) = activity["id"]
                .as_str()
                .and_then(|id| self.push_workdirs.get(id))
            else {
                continue;
            };
            if let Some(project) = association::known_for(root, workdir, projects) {
                activity["github"]["roomId"] = json!(association::absolute(root, project));
            } else if let Some(room) = association::project_for(root, workdir)
                && let Some(project) = room.rsplit('/').next()
            {
                activity["github"]["roomId"] = json!(association::absolute(root, project));
            }
        }
    }

    pub fn shell_jobs(&self, at: u64) -> Vec<Value> {
        if let Some(jobs) = &self.projected_shells {
            return jobs
                .iter()
                .filter(|job| job.active(at))
                .map(ShellJob::summary_view)
                .collect();
        }
        self.shells
            .iter()
            .filter(|job| job.visible(self.status, at))
            .map(Shell::view)
            .collect()
    }

    pub fn waiting_shell(&self, at: u64) -> bool {
        if let Some(jobs) = &self.projected_shells {
            return jobs
                .iter()
                .any(|job| job.active(at) && job.background && !job.monitor);
        }
        self.shells
            .iter()
            .any(|job| job.background && !job.monitor && at.saturating_sub(job.at) < LOCK_WINDOW)
    }
}

#[derive(Clone, Debug)]
pub struct Session {
    pub account: String,
    pub provider: Provider,
    pub id: String,
    pub agent: Option<String>,
    pub file: Option<PathBuf>,
    pub size: u64,
    pub data: Transcript,
}

impl Session {
    pub(crate) fn claude_permission_tail(&self) -> Option<(Vec<u8>, u64)> {
        // The session index, not the hook payload, is the authority for the path.
        let path = self.file.as_deref()?;
        if self.provider != Provider::Claude || path.canonicalize().ok()?.as_path() != path {
            return None;
        }
        let (_, tail, start) = read_parts(path, 0, 512 * 1024).ok()?;
        Some((tail, start))
    }

    pub(crate) fn display_cwd(&self) -> &str {
        self.data
            .project_evidence
            .inferred()
            .or(self.data.project_room.as_deref())
            .unwrap_or(&self.data.cwd)
    }

    pub fn title(&self) -> Option<&String> {
        self.data.title.as_ref().or(match self.provider {
            Provider::Claude => self.data.last_prompt.as_ref(),
            Provider::Codex => self.data.first_prompt.as_ref(),
            Provider::Antigravity => None,
        })
    }

    pub fn history(&self) -> Value {
        let mut value = json!({
            "account": self.account, "provider": self.provider.name(), "sessionId": self.id,
            "projectDir": self.data.cwd, "lastAt": self.data.last, "size": self.size,
            "open": self.agent.is_some(), "firstAt": self.data.start,
        });
        if !self.data.cwd.is_empty() {
            value["project"] = json!(self.data.cwd);
        }
        if let Some(title) = self.title() {
            value["title"] = json!(title);
        }
        if let Some(agent) = &self.agent {
            value["agentId"] = json!(agent);
        }
        if !self.data.file_changes.paths().is_empty() {
            value["changedFiles"] = json!(self.data.file_changes.paths());
        }
        value
    }
}

#[derive(Default)]
pub struct Scanner {
    cache: HashMap<PathBuf, (u64, u64, Transcript)>,
    catalog: (Option<String>, Vec<String>),
    shell_logs: HashMap<PathBuf, ShellLog>,
    files: HashMap<(PathBuf, bool), FileIndex>,
}

#[derive(Clone)]
pub(crate) struct FileEntry {
    pub id: String,
    pub path: PathBuf,
    pub size: u64,
    pub modified: u64,
    archived: bool,
}

pub(crate) struct HistoryFile {
    provider: Provider,
    entry: FileEntry,
    contents: Option<Transcript>,
}

impl HistoryFile {
    pub fn open(profiles: &[Profile], account: &str, id: &str) -> Option<Self> {
        if !valid_id(id) {
            return None;
        }
        let profile = profiles.iter().find(|profile| profile.id == account)?;
        let entry = files(&profile.path, profile.provider)
            .into_iter()
            .find(|entry| {
                if profile.provider == Provider::Codex {
                    entry.id.eq_ignore_ascii_case(id)
                } else {
                    entry.id == id
                }
            })?;
        Some(Self {
            provider: profile.provider,
            entry,
            contents: None,
        })
    }

    pub fn read(&mut self) -> Option<(Vec<Value>, bool)> {
        let path = &self.entry.path;
        if path.canonicalize().ok()?.as_path() != path {
            return None;
        }
        let meta = path.metadata().ok()?;
        if !meta.is_file() {
            return None;
        }
        let (size, modified) = (meta.len(), mtime(&meta));
        if self.contents.is_none() || size != self.entry.size || modified != self.entry.modified {
            self.contents = parse(path, self.provider, modified, &self.entry.id).ok();
            self.entry.size = size;
            self.entry.modified = modified;
        }
        let data = self.contents.as_ref()?;
        (!data.internal).then(|| (data.entries.clone(), data.truncated))
    }
}

fn regular_files(dir: &Path, depth: u8, output: &mut Vec<(PathBuf, Metadata)>) {
    for entry in fs::read_dir(dir)
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
    {
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        if kind.is_dir() && depth > 0 {
            regular_files(&entry.path(), depth - 1, output);
        } else if kind.is_file()
            && let Ok(meta) = entry.metadata()
        {
            output.push((entry.path(), meta));
        }
    }
}

fn codex_rollout_id(name: &str) -> Option<String> {
    let name = name.to_ascii_lowercase();
    let name = name.strip_prefix("rollout-")?;
    let stem = name
        .strip_suffix(".zst")
        .unwrap_or(name)
        .strip_suffix(".jsonl")?;
    let (stamp, stamp_and_id) = stem.split_at_checked(20)?;
    let stamp_shape = b"0000-00-00t00-00-00-";
    if !stamp.bytes().zip(stamp_shape).all(|(byte, expected)| {
        if *expected == b'0' {
            byte.is_ascii_digit()
        } else {
            byte == *expected
        }
    }) {
        return None;
    }
    let thread = match stamp_and_id.split_once('_') {
        Some((thread, revision))
            if revision.len() == 36
                && revision.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-') =>
        {
            thread
        }
        Some(_) => return None,
        None => stamp_and_id,
    };
    let mut groups = thread.split('-');
    if ![8, 4, 4, 4, 12].into_iter().all(|size| {
        groups.next().is_some_and(|group| {
            group.len() == size && group.bytes().all(|b| b.is_ascii_hexdigit())
        })
    }) || groups.next().is_some()
    {
        return None;
    }
    Some(thread.to_owned())
}

fn files(home: &Path, provider: Provider) -> Vec<FileEntry> {
    let mut result = Vec::new();
    let codex = provider == Provider::Codex;
    let mut directories = if codex {
        vec![
            (home.join("sessions"), 3, false),
            (home.join("archived_sessions"), 0, true),
        ]
    } else {
        vec![(home.join("projects"), 1, false)]
    };
    while let Some((directory, depth, archived)) = directories.pop() {
        let Ok(entries) = fs::read_dir(directory) else {
            continue;
        };
        for entry in entries.flatten() {
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if kind.is_dir() && depth > 0 {
                directories.push((entry.path(), depth - 1, archived));
                continue;
            }
            if !kind.is_file() {
                continue;
            }
            let name = entry.file_name();
            let Some(name) = name.to_str() else {
                continue;
            };
            let id = if codex {
                codex_rollout_id(name)
            } else {
                name.strip_suffix(".jsonl")
                    .filter(|id| valid_id(id))
                    .map(str::to_owned)
            };
            if let Some(file) = id.and_then(|id| transcript_entry(home, &entry, id, archived)) {
                result.push(file);
            }
        }
    }
    sort_files(&mut result);
    result
}

fn transcript_entry(
    home: &Path,
    entry: &fs::DirEntry,
    id: String,
    archived: bool,
) -> Option<FileEntry> {
    let path = entry.path().canonicalize().ok()?;
    if !path.starts_with(home) {
        return None;
    }
    let meta = path.metadata().ok().filter(Metadata::is_file)?;
    Some(FileEntry {
        id,
        path,
        size: meta.len(),
        modified: mtime(&meta),
        archived,
    })
}

fn recent_codex_transcripts(home: &Path, at: u64, pending: &HashSet<&str>) -> Vec<FileEntry> {
    let sessions = home.join("sessions");
    let mut directories = vec![sessions.clone()];
    if let Ok(now) = OffsetDateTime::from_unix_timestamp((at / 1_000) as i64) {
        let day = now.date();
        // Rollouts are filed by the writer's calendar, which can differ from UTC.
        for day in [day.previous_day(), Some(day), day.next_day()]
            .into_iter()
            .flatten()
        {
            directories.push(
                sessions
                    .join(format!("{:04}", day.year()))
                    .join(format!("{:02}", u8::from(day.month())))
                    .join(format!("{:02}", day.day())),
            );
        }
    }
    let mut found = Vec::new();
    for directory in directories {
        if directory.canonicalize().ok().as_deref() != Some(directory.as_path()) {
            continue;
        }
        for entry in fs::read_dir(&directory).into_iter().flatten().flatten() {
            if let Some(id) = entry.file_name().to_str().and_then(codex_rollout_id)
                && pending.contains(id.as_str())
                && entry.file_type().is_ok_and(|kind| kind.is_file())
                && let Some(file) = transcript_entry(home, &entry, id, false)
            {
                found.push(file);
            }
        }
    }
    found
}

fn sort_files(files: &mut [FileEntry]) {
    files.sort_unstable_by(|a, b| {
        b.modified
            .cmp(&a.modified)
            .then_with(|| a.path.cmp(&b.path))
    });
}

/// Reconcile the archive periodically. Between passes, only check live transcripts
/// and the recent history shown by the office.
#[derive(Default)]
pub(crate) struct FileIndex {
    refreshed: Option<u64>,
    entries: Vec<FileEntry>,
    by_id: HashMap<String, Vec<usize>>,
    missing: HashMap<String, u64>,
}

impl FileIndex {
    fn index_live_files(&mut self) {
        self.by_id.clear();
        for (position, file) in self
            .entries
            .iter()
            .enumerate()
            .filter(|(_, file)| !file.archived)
        {
            self.by_id.entry(file.id.clone()).or_default().push(position);
        }
    }

    pub(crate) fn candidates(
        &mut self,
        home: &Path,
        provider: Provider,
        at: u64,
        live_ids: Option<HashSet<&str>>,
        include_history: bool,
    ) -> Vec<FileEntry> {
        let new_id = live_ids
            .iter()
            .flatten()
            .any(|id| !self.by_id.contains_key(*id) && !self.missing.contains_key(*id));
        if new_id
            || self
                .refreshed
                .is_none_or(|last| at < last || at - last >= FILE_INDEX_REFRESH)
        {
            self.refreshed = Some(at);
            self.entries = files(home, provider);
            self.index_live_files();
        } else if provider == Provider::Codex && !self.missing.is_empty() {
            // Codex can publish the writer lock before creating the first rollout. Retry just
            // those IDs in the recent session folders, without walking the archive again.
            let pending = live_ids
                .iter()
                .flatten()
                .copied()
                .filter(|id| {
                    self.missing
                        .get(*id)
                        .and_then(|first| at.checked_sub(*first))
                        .is_some_and(|age| age < FILE_INDEX_REFRESH)
                })
                .collect::<HashSet<_>>();
            if !pending.is_empty() {
                let found = recent_codex_transcripts(home, at, &pending);
                if !found.is_empty() {
                    self.entries.extend(found);
                    sort_files(&mut self.entries);
                    self.index_live_files();
                }
            }
        }
        self.missing = live_ids
            .iter()
            .flatten()
            .filter(|id| !self.by_id.contains_key(**id))
            .map(|id| ((*id).to_owned(), self.missing.get(*id).copied().unwrap_or(at)))
            .collect();

        let mut positions = HashSet::new();
        if let Some(ids) = live_ids {
            for id in ids {
                positions.extend(self.by_id.get(id).into_iter().flatten().copied());
            }
        } else {
            positions.extend(
                self.entries
                    .iter()
                    .enumerate()
                    .take_while(|(_, file)| {
                        at.saturating_sub(file.modified) < RECENT_WINDOW + FILE_INDEX_REFRESH
                    })
                    .filter(|(_, file)| !file.archived)
                    .map(|(i, _)| i),
            );
        }
        if include_history {
            // Keep the most recent closed candidates. The caller applies the final
            // history limit after combining profiles and checking lock expiry.
            let mut ids = HashSet::new();
            for (position, file) in self.entries.iter().enumerate() {
                if at.saturating_sub(file.modified) > HISTORY_WINDOW || ids.len() == MAX_HISTORY {
                    break;
                }
                if !positions.contains(&position) && ids.insert(&file.id) {
                    positions.insert(position);
                }
            }
        }
        let mut results: Vec<_> = positions
            .into_iter()
            .filter_map(|position| {
                let file = &self.entries[position];
                // Reject renamed, replaced with a link, or removed transcripts on the fast path.
                if file.path.canonicalize().ok()?.as_path() != file.path {
                    return None;
                }
                let meta = file.path.metadata().ok().filter(Metadata::is_file)?;
                let mut result = file.clone();
                result.size = meta.len();
                result.modified = mtime(&meta);
                Some(result)
            })
            .collect();
        sort_files(&mut results);
        results
    }
}

fn valid_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && value
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
}

pub fn read_json(path: &Path, limit: u64) -> Option<Value> {
    let file = File::open(path).ok()?;
    if file.metadata().ok()?.len() > limit {
        return None;
    }
    serde_json::from_reader(file.take(limit + 1)).ok()
}

impl Scanner {
    pub(crate) fn project_shells(
        &mut self,
        sessions: &mut [Session],
        at: u64,
        mut codex_jobs: impl FnMut(&str, &Shells) -> Vec<ShellJob>,
    ) {
        let mut finishes = HashMap::<_, HashMap<String, u64>>::new();
        for session in sessions.iter().filter(|session| session.agent.is_some()) {
            let Some(path) = session
                .file
                .as_ref()
                .filter(|path| path.extension().is_some_and(|ext| ext == "jsonl"))
            else {
                continue;
            };
            let owner = session
                .agent
                .as_deref()
                .filter(|_| session.data.parent.is_some())
                .and_then(|id| id.rsplit_once(':').map(|(_, owner)| owner));
            let log = self.shell_logs.entry(path.clone()).or_default();
            if log
                .read(path, at, |shells, event, time| match session.provider {
                    Provider::Antigravity => {}
                    Provider::Codex => {
                        if event["payload"]["thread_id"]
                            .as_str()
                            .is_none_or(|id| id == session.id)
                        {
                            shells.codex(event, time);
                        }
                    }
                    Provider::Claude => {
                        if event["sessionId"]
                            .as_str()
                            .is_none_or(|id| id == session.id)
                            && event["agentId"].as_str().is_none_or(|id| Some(id) == owner)
                        {
                            shells.claude(event, time);
                        }
                    }
                })
                .is_err()
            {
                continue;
            }
            if session.provider == Provider::Claude {
                let finished = finishes
                    .entry((session.account.clone(), session.id.clone()))
                    .or_default();
                for (id, time) in log.shells.finishes() {
                    let known = finished.entry(id.to_owned()).or_default();
                    *known = (*known).max(time);
                }
            }
        }
        let empty = HashMap::new();
        for session in sessions
            .iter_mut()
            .filter(|session| session.agent.is_some())
        {
            let Some(log) = session
                .file
                .as_ref()
                .and_then(|path| self.shell_logs.get(path))
            else {
                continue;
            };
            let mut jobs = match session.provider {
                Provider::Antigravity => continue,
                Provider::Codex => codex_jobs(&session.id, &log.shells),
                Provider::Claude => log.shells.jobs(
                    finishes
                        .get(&(session.account.clone(), session.id.clone()))
                        .unwrap_or(&empty),
                ),
            };
            jobs.retain(|job| {
                job.active(at)
                    && (session.provider != Provider::Claude
                        || job.started_at.saturating_add(2_000) >= session.data.start)
            });
            if matches!(session.data.status, "idle" | "done")
                && jobs.iter().any(|job| !job.background)
            {
                session.data.status = "working";
            }
            session.data.projected_shells = Some(jobs);
        }
        self.shell_logs
            .retain(|_, log| std::mem::take(&mut log.seen));
    }

    pub fn scan(
        &mut self,
        profiles: &[Profile],
        at: u64,
        docker: bool,
        catalog: (Option<String>, Vec<String>),
        host_claude: Option<&HashSet<ClaudeRegistration>>,
    ) -> Vec<Session> {
        use crate::project_association as projects;
        let catalog_changed = self.catalog != catalog;
        self.catalog = catalog;
        let (root, folders) = &self.catalog;
        let mut sessions = Vec::new();
        let mut retained = HashMap::new();
        for profile in profiles {
            let mut registry = HashMap::new();
            let codex = if profile.provider == Provider::Codex {
                Some(CodexPresence::at_home(&profile.path))
            } else {
                for (key, value) in claude_records(&profile.path) {
                    let live = if docker {
                        host_claude.is_some_and(|sessions| sessions.contains(&key))
                    } else {
                        process_exists(&key)
                    };
                    if live {
                        registry
                            .entry(key.session_id)
                            .or_insert_with(Vec::new)
                            .push(value);
                    }
                }
                None
            };
            let live_ids = match &codex {
                Some(presence) => presence.indexed_threads(),
                None => Some(registry.keys().map(String::as_str).collect()),
            };
            let mut index = self
                .files
                .entry((profile.path.clone(), profile.provider == Provider::Codex))
                .or_default()
                .candidates(&profile.path, profile.provider, at, live_ids, true);
            let mut seen = HashSet::new();
            index.retain(|f| seen.insert(f.id.clone()));
            let mut closed = 0;
            for entry in index {
                let registers = registry.remove(&entry.id).unwrap_or_default();
                let open = !entry.archived
                    && codex
                        .as_ref()
                        .is_some_and(|presence| presence.shows(&entry.id, entry.modified, at));
                if !open && registers.is_empty() {
                    if closed >= MAX_HISTORY || at.saturating_sub(entry.modified) > HISTORY_WINDOW {
                        continue;
                    }
                    closed += 1;
                }
                let cached = self.cache.remove(&entry.path);
                let mut data = match cached {
                    Some((size, modified, transcript))
                        if size == entry.size && modified == entry.modified =>
                    {
                        transcript
                    }
                    _ => parse(&entry.path, profile.provider, entry.modified, &entry.id)
                        .unwrap_or_default(),
                };
                if catalog_changed {
                    data.project_evidence = Default::default();
                }
                data.project_room = root.as_deref().and_then(|root| {
                    let name = projects::known_for(root, &data.cwd, folders)?;
                    Some(projects::absolute(root, name))
                });
                if (open || !registers.is_empty())
                    && profile.provider == Provider::Codex
                    && !data.project_evidence.scanned
                    && let Some(root) = root
                    && projects::path_eq(&data.cwd, root)
                {
                    data.project_evidence = codex_project_evidence(&entry.path, root, folders);
                }
                retained.insert(
                    entry.path.clone(),
                    (entry.size, entry.modified, data.clone()),
                );
                if data.internal {
                    continue;
                }
                if profile.provider == Provider::Codex && let Some(root) = root {
                    data.assign_push_rooms(root, folders);
                }
                let session = Session {
                    account: profile.id.clone(),
                    provider: profile.provider,
                    id: entry.id,
                    agent: None,
                    file: Some(entry.path),
                    size: entry.size,
                    data,
                };
                if registers.is_empty() {
                    let mut session = session;
                    if open && !session.data.cwd.is_empty() {
                        session.agent = Some(format!("{}:{}", profile.id, session.id));
                    }
                    sessions.push(session);
                } else {
                    for record in registers {
                        sessions.push(apply_claude_registration(session.clone(), &record, &profile.path));
                    }
                }
            }
            for (id, records) in registry {
                for record in records {
                    let session = Session {
                        account: profile.id.clone(),
                        provider: profile.provider,
                        id: id.clone(),
                        agent: None,
                        file: None,
                        size: 0,
                        data: Transcript::default(),
                    };
                    sessions.push(apply_claude_registration(session, &record, &profile.path));
                }
            }
        }
        let mut subagents = Vec::new();
        for session in sessions
            .iter()
            .filter(|session| session.provider == Provider::Claude && session.agent.is_some())
        {
            let Some(transcript) = &session.file else {
                continue;
            };
            let folder = transcript.with_extension("").join("subagents");
            let mut entries = Vec::new();
            regular_files(&folder, 2, &mut entries);
            for (path, meta) in entries.into_iter().take(200) {
                let Some(name) = path
                    .file_stem()
                    .and_then(|part| part.to_str())
                    .and_then(|stem| stem.strip_prefix("agent-"))
                    .filter(|id| valid_id(id))
                    .map(str::to_owned)
                else {
                    continue;
                };
                if path.extension().is_none_or(|ext| ext != "jsonl") {
                    continue;
                }
                let Some(path) = path
                    .canonicalize()
                    .ok()
                    .filter(|path| path.starts_with(&folder))
                else {
                    continue;
                };
                let size = meta.len();
                let modified = mtime(&meta);
                if at.saturating_sub(modified) > 24 * 3_600_000
                    || modified.saturating_add(2_000) < session.data.start
                {
                    continue;
                }
                let data = match self.cache.remove(&path) {
                    Some((old_size, old_modified, data))
                        if old_size == size && old_modified == modified =>
                    {
                        data
                    }
                    _ => parse(&path, Provider::Claude, modified, &name).unwrap_or_default(),
                };
                retained.insert(path.clone(), (size, modified, data.clone()));
                let mut data = data;
                if data.status == "idle" {
                    data.status = "done";
                }
                data.cwd = session.data.cwd.clone();
                data.parent = session
                    .agent
                    .as_ref()
                    .and_then(|id| id.rsplit_once(':').map(|pair| pair.1.to_owned()));
                subagents.push(Session {
                    account: session.account.clone(),
                    provider: Provider::Claude,
                    id: session.id.clone(),
                    agent: Some(format!("{}:{name}", session.id)),
                    file: Some(path),
                    size,
                    data,
                });
            }
        }
        sessions.extend(subagents);
        let mut notifications = HashMap::<_, Vec<_>>::new();
        for session in sessions
            .iter()
            .filter(|session| session.provider == Provider::Claude && session.agent.is_some())
        {
            notifications
                .entry((session.account.clone(), session.id.clone()))
                .or_default()
                .extend(session.data.shell_notifications.iter().cloned());
        }
        for session in &mut sessions {
            if let Some(events) = notifications.get(&(session.account.clone(), session.id.clone()))
            {
                session.data.resolve_shells(events);
            }
        }
        self.cache = retained;
        sessions.sort_by(|a, b| {
            b.data
                .last
                .cmp(&a.data.last)
                .then_with(|| a.account.cmp(&b.account))
                .then_with(|| a.id.cmp(&b.id))
        });
        let mut closed = 0;
        sessions.retain(|session| {
            if session.agent.is_some() {
                return true;
            }
            closed += 1;
            closed <= MAX_HISTORY
        });
        sessions
    }
}

#[derive(Debug, Deserialize, Eq, Hash, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ClaudeRegistration {
    pid: u32,
    session_id: String,
    started_at: Option<u64>,
    proc_start: Option<String>,
}

impl ClaudeRegistration {
    pub(crate) fn process_exists(&self) -> bool {
        process_exists(self)
    }

    pub(crate) fn from_record(value: &Value) -> Option<Self> {
        let key = Self {
            pid: u32::try_from(value["pid"].as_u64()?).ok()?,
            session_id: value["sessionId"].as_str()?.to_owned(),
            started_at: value["startedAt"].as_u64(),
            proc_start: value["procStart"].as_str().map(str::to_owned),
        };
        (key.valid() && !value["cwd"].as_str()?.trim().is_empty()).then_some(key)
    }

    pub(crate) fn valid(&self) -> bool {
        self.pid > 0
            && valid_id(&self.session_id)
            && self
                .proc_start
                .as_ref()
                .is_none_or(|start| start.len() <= 20)
    }
}

fn claude_records(path: &Path) -> impl Iterator<Item = (ClaudeRegistration, Value)> {
    let mut entries = Vec::new();
    regular_files(&path.join("sessions"), 0, &mut entries);
    entries.into_iter().filter_map(|(path, _)| {
        if path.extension()?.to_str()? != "json" {
            return None;
        }
        let value = read_json(&path, 32_768)?;
        Some((ClaudeRegistration::from_record(&value)?, value))
    })
}

pub(crate) fn live_host_claude(profiles: &[PathBuf]) -> impl Iterator<Item = ClaudeRegistration> {
    profiles
        .iter()
        .flat_map(|path| claude_records(path))
        .map(|(key, _)| key)
        .filter(process_exists)
}

#[cfg(windows)]
fn process_exists(session: &ClaudeRegistration) -> bool {
    use windows_sys::Win32::{
        Foundation::{CloseHandle, FILETIME},
        System::Threading::{GetProcessTimes, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION},
    };
    // The handle is released after querying four initialized FILETIME values.
    unsafe {
        let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, session.pid);
        if process.is_null() {
            return false;
        }
        let mut creation = FILETIME::default();
        let mut exit = FILETIME::default();
        let mut kernel = FILETIME::default();
        let mut user = FILETIME::default();
        let ok = GetProcessTimes(process, &mut creation, &mut exit, &mut kernel, &mut user);
        CloseHandle(process);
        let ticks = (u64::from(creation.dwHighDateTime) << 32) | u64::from(creation.dwLowDateTime);
        let millis = ticks / 10_000;
        let started_at = millis.saturating_sub(11_644_473_600_000);
        ok != 0
            && exit.dwLowDateTime == 0
            && exit.dwHighDateTime == 0
            && session
                .proc_start
                .as_ref()
                .is_none_or(|expected| expected.parse::<u64>() == Ok(ticks))
            && session
                .started_at
                .is_none_or(|expected| started_at <= expected.saturating_add(2_000))
    }
}

#[cfg(unix)]
fn process_exists(session: &ClaudeRegistration) -> bool {
    let Ok(pid) = i32::try_from(session.pid) else {
        return false;
    };
    // Signal 0 checks process existence and does not deliver a signal.
    (unsafe { libc::kill(pid, 0) }) == 0
        || io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
}

/// Reads the questions a Claude background job shows in its own view while it waits for the person.
fn job_questions(home: &Path, job: &str) -> Option<Vec<Value>> {
    let path = home.join("jobs").join(job).join("state.json");
    path.metadata().ok().filter(|meta| meta.is_file() && meta.len() <= 512 * 1024)?;
    let state: Value = serde_json::from_slice(&fs::read(path).ok()?).ok()?;
    crate::permissions::questions(&state["block"]["questions"])
}

fn apply_claude_registration(mut session: Session, record: &Value, home: &Path) -> Session {
    session.agent = Some(format!("{}:{}", session.account, record["pid"]));
    session.data.claude_job_id = record["jobId"]
        .as_str()
        .filter(|id| crate::jobs::valid_job_id(id))
        .map(str::to_owned);
    session.data.cwd = record["cwd"].as_str().unwrap_or_default().to_owned();
    session.data.start = record["startedAt"].as_u64().unwrap_or(session.data.start);
    session.data.last = session
        .data
        .last
        .max(record["updatedAt"].as_u64().unwrap_or(session.data.start));
    let status = match record["status"].as_str() {
        Some("busy") => Some("working"),
        Some("idle") => Some("idle"),
        Some("waiting") => Some("waiting"),
        Some("shell") => Some("shell"),
        _ => None,
    };
    if let Some(status) = status {
        session.data.registry_status = Some(status);
        session.data.status = status;
        session.data.status_since = record["statusUpdatedAt"]
            .as_u64()
            .unwrap_or(session.data.last);
    }
    session.data.job_questions = match (&session.data.claude_job_id, session.data.status) {
        (Some(job), "waiting") => job_questions(home, job),
        _ => None,
    };
    session.data.shells.retain(|job| {
        let stale_process = job.requested.saturating_add(2_000) < session.data.start;
        let idle_without_shell = status == Some("idle")
            && job.background
            && !job.monitor
            && record["version"]
                .as_str()
                .and_then(|raw| semver::Version::parse(raw).ok())
                .is_some_and(|version| version >= semver::Version::new(2, 1, 292));
        !stale_process && !idle_without_shell
    });
    if let Some(name) = record["name"].as_str().or_else(|| record["agent"].as_str()) {
        session.data.title = Some(clean(name, 120));
    }
    session
}

fn row_id(row: &Value, session: &str, offset: u64) -> String {
    row["ordinal"]
        .as_u64()
        .map(|n| format!("{session}:o{n}"))
        .unwrap_or_else(|| format!("{session}:{offset}"))
}

fn history_title(text: &str) -> Option<String> {
    let text = clean(text, 1_000)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if text.is_empty() {
        return None;
    }
    if text.chars().count() <= 90 {
        return Some(text);
    }
    let prefix: String = text.chars().take(89).collect();
    Some(format!("{}…", prefix.trim_end()))
}

fn injected_codex_prompt(raw: &str) -> bool {
    let Some(opening) = raw.trim_start().strip_prefix('<') else {
        return false;
    };
    let is_identifier = |ch: char| ch.is_ascii_alphanumeric() || ch == '_';
    let mut tag = opening.splitn(2, |ch| !is_identifier(ch));
    match tag.next().unwrap_or_default() {
        "environment_context"
        | "user_instructions"
        | "turn_aborted"
        | "subagent_notification"
        | "user_shell_command_output"
        | "collaboration_mode" => true,
        "permissions" => opening
            .strip_prefix("permissions instructions")
            .is_some_and(|rest| rest.chars().next().is_none_or(|ch| !is_identifier(ch))),
        _ => false,
    }
}

fn codex_content_text(content: &Value) -> String {
    content.as_str().map(str::to_owned).unwrap_or_else(|| {
        content
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|block| {
                block["text"]
                    .as_str()
                    .or_else(|| block["Text"]["text"].as_str())
            })
            .collect::<String>()
    })
}

fn codex_first_prompt(head: &[u8], prompt_bytes: u64) -> Option<String> {
    let newline = head.iter().position(|byte| *byte == b'\n')?;
    if newline as u64 >= CODEX_META_BYTES {
        return None;
    }
    let meta: Value = serde_json::from_slice(&head[..newline]).ok()?;
    let paginated = meta["payload"]["history_mode"] == "paginated";
    let start = newline + 1;
    let end = head.len().min(start + prompt_bytes as usize);
    head[start..end]
        .split(|&b| b == b'\n')
        .filter_map(|line| serde_json::from_slice::<Value>(line).ok())
        .find_map(|row| {
            if row["type"] != "event_msg" {
                return None;
            }
            let text = match CodexRecord::from_row(&row, paginated) {
                CodexRecord::Message("user", text, _) => text.into_owned(),
                CodexRecord::Item(item) if item["type"] == "UserMessage" => {
                    let content = &item["content"];
                    let text = codex_content_text(content);
                    if text.trim().is_empty()
                        && content.as_array().is_some_and(|blocks| {
                            blocks.iter().any(|item| {
                                matches!(
                                    item["type"].as_str(),
                                    Some("image" | "local_image" | "input_image")
                                )
                            })
                        })
                    {
                        "[image]".to_owned()
                    } else {
                        text
                    }
                }
                _ => return None,
            };
            (!injected_codex_prompt(&text) && !text.trim().is_empty()).then_some(text)
        })
}

pub(crate) fn codex_project_evidence(
    file: &Path,
    root: &str,
    folders: &[String],
) -> crate::project_association::Evidence {
    use crate::project_association as projects;
    let mut head = Vec::new();
    let hint = File::open(file)
        .and_then(|file| {
            file.take(CODEX_META_BYTES + CODEX_PROJECT_PROMPT_BYTES)
                .read_to_end(&mut head)
        })
        .ok()
        .and_then(|_| codex_first_prompt(&head, CODEX_PROJECT_PROMPT_BYTES))
        .map(|prompt| projects::prompt_evidence(&prompt, root, folders))
        .unwrap_or_default();
    if hint.scanned {
        hint
    } else {
        projects::edits_in(file, root, root, folders)
    }
}

pub fn capture_images(
    session: &Session,
    result_ids: &HashSet<&str>,
) -> HashMap<String, Vec<(&'static str, Vec<u8>)>> {
    use base64::{Engine, engine::general_purpose::STANDARD};
    let mut captures = HashMap::new();
    let Some(file) = session.file.as_deref().filter(|path| {
        session.provider == Provider::Claude
            && !result_ids.is_empty()
            && path
                .canonicalize()
                .is_ok_and(|canonical| canonical == *path)
    }) else {
        return captures;
    };
    let Ok((_, tail, mut offset)) = read_parts(file, 0, DELIVERY_TAIL_BYTES) else {
        return captures;
    };
    for line in tail.split(|&b| b == b'\n') {
        let position = offset;
        offset += line.len() as u64 + 1;
        if !line.windows(7).any(|word| word == b"\"image\"") {
            continue;
        }
        let Ok(row) = serde_json::from_slice::<Value>(line) else {
            continue;
        };
        if row["type"] != "user" {
            continue;
        }
        let id = row_id(&row, &session.id, position);
        for (index, block) in row["message"]["content"]
            .as_array()
            .into_iter()
            .flatten()
            .enumerate()
        {
            let id = format!("{id}:{index}");
            if block["type"] != "tool_result" || !result_ids.contains(id.as_str()) {
                continue;
            }
            let mut images = block["content"]
                .as_array()
                .into_iter()
                .flatten()
                .rev()
                .filter_map(|part| {
                    let source = &part["source"];
                    if part["type"] != "image" || source["type"] != "base64" {
                        return None;
                    }
                    let mime = match source["media_type"].as_str()? {
                        "image/png" => "image/png",
                        "image/jpeg" => "image/jpeg",
                        "image/webp" => "image/webp",
                        "image/gif" => "image/gif",
                        _ => return None,
                    };
                    let bytes = STANDARD.decode(source["data"].as_str()?).ok()?;
                    (!bytes.is_empty()).then_some((mime, bytes))
                })
                .take(2)
                .collect::<Vec<_>>();
            images.reverse();
            if !images.is_empty() {
                captures.insert(id, images);
            }
        }
    }
    captures
}

pub fn parse(
    path: &Path,
    provider: Provider,
    modified: u64,
    session: &str,
) -> io::Result<Transcript> {
    parse_window(path, provider, modified, session, TAIL_BYTES, 500)
}

pub(crate) fn delivery_transcript(session: &Session) -> Option<Transcript> {
    let path = session.file.as_deref()?;
    if !session.data.truncated || path.canonicalize().ok()?.as_path() != path {
        return None;
    }
    let modified = mtime(&path.metadata().ok()?);
    parse_window(
        path,
        session.provider,
        modified,
        &session.id,
        DELIVERY_TAIL_BYTES,
        32_768,
    )
    .ok()
}

fn parse_window(
    path: &Path,
    provider: Provider,
    modified: u64,
    session: &str,
    tail_bytes: u64,
    entry_limit: usize,
) -> io::Result<Transcript> {
    let head_bytes = if provider == Provider::Codex {
        CODEX_META_BYTES + CODEX_PROMPT_BYTES
    } else {
        HEAD_BYTES
    };
    let (head, tail, offset) = read_parts(path, head_bytes, tail_bytes)?;
    let mut parser = Parser {
        current_codex_turn: None,
        data: Transcript {
            status: "idle",
            last: modified,
            truncated: offset > 0,
            ..Transcript::default()
        },
        entries: VecDeque::new(),
        entry_limit,
        title_priority: 0,
        activities: VecDeque::new(),
        claude_edits: HashMap::new(),
        paginated: false,
        shells: HashMap::new(),
        github: HashMap::new(),
        published_github: HashSet::new(),
        codex_github: codex_github::Continuations::default(),
        stops: HashMap::new(),
        tasks: claude_tasks::TaskLedger::default(),
        fork: ForkContext::default(),
        usage_messages: HashMap::new(),
    };
    for row in head
        .split(|&b| b == b'\n')
        .filter_map(|l| serde_json::from_slice::<Value>(l).ok())
    {
        parser.metadata(&row, provider, time(&row, modified));
    }
    if provider == Provider::Codex {
        parser.data.first_prompt = codex_first_prompt(
            if head.is_empty() { &tail } else { &head },
            CODEX_PROMPT_BYTES,
        )
        .and_then(|text| history_title(&text));
    }
    if provider == Provider::Claude {
        claude_checkpoint(path, &head, offset, |line, position| {
            let Ok(json) = std::str::from_utf8(line) else {
                return;
            };
            if !["fork-context-ref", "assistant", "user", "last-prompt", "local_command", "compact_boundary"]
                .iter()
                .any(|marker| json.contains(marker))
            {
                return;
            }
            if let Ok(row) = serde_json::from_slice::<Value>(line) {
                parser.data.context.claude_detail_event(&row, time(&row, modified));
                let key = row_id(&row, session, position);
                parser.resume_claude(&row, &key);
            }
        });
    }
    let mut line_at = offset;
    for line in tail.split(|&b| b == b'\n') {
        let position = line_at;
        line_at += line.len() as u64 + 1;
        if let Ok(row) = serde_json::from_slice::<Value>(line) {
            let at = time(&row, modified);
            let id = row_id(&row, session, position);
            parser.metadata(&row, provider, at);
            parser.line(&row, provider, &id, at);
        }
    }
    let visible: HashSet<_> = parser
        .entries
        .iter()
        .filter_map(|entry| entry["id"].as_str())
        .collect();
    parser
        .data
        .response_ends
        .retain(|id, _| visible.contains(id.as_str()));
    parser.data.entries = parser.entries.into();
    parser.data.activities = parser.activities.into();
    parser.data.tasks = parser.tasks.publish();
    parser.data.shells = parser
        .shells
        .into_values()
        .map(|mut job| {
            if job.github.is_none() {
                job.github = parser.github.remove(&job.id);
            }
            job
        })
        .collect();
    parser.data.shells.sort_by(|a, b| {
        a.at.cmp(&b.at).then_with(|| {
            a.task
                .as_ref()
                .unwrap_or(&a.id)
                .cmp(b.task.as_ref().unwrap_or(&b.id))
        })
    });
    Ok(parser.data)
}

struct Parser {
    data: Transcript,
    current_codex_turn: Option<String>,
    entries: VecDeque<Value>,
    entry_limit: usize,
    title_priority: u8,
    activities: VecDeque<Value>,
    claude_edits: HashMap<String, String>,
    paginated: bool,
    shells: HashMap<String, Shell>,
    github: HashMap<String, github::Call>,
    published_github: HashSet<(String, String)>,
    codex_github: codex_github::Continuations,
    stops: HashMap<String, String>,
    tasks: claude_tasks::TaskLedger,
    fork: ForkContext,
    usage_messages: HashMap<String, (u64, u64)>,
}

#[derive(Clone, Debug)]
pub(crate) struct Shell {
    id: String,
    task: Option<String>,
    label: String,
    command: Option<String>,
    at: u64,
    requested: u64,
    background: bool,
    monitor: bool,
    timeout: Option<u64>,
    github: Option<github::Call>,
}

impl Shell {
    fn visible(&self, status: &str, at: u64) -> bool {
        at.saturating_sub(self.requested) <= 24 * 3_600_000
            && self
                .timeout
                .is_none_or(|timeout| at <= self.at.saturating_add(timeout))
            && (self.background || !matches!(status, "waiting" | "idle" | "done" | "offline"))
    }

    fn github_completion(&self, event: &ShellNotification, branch: &str) -> Option<Value> {
        let result =
            github::notification(self.github.as_ref()?, &event.status, &event.summary, branch)?;
        Some(github_activity(result, &self.id, event.at))
    }

    fn view(&self) -> Value {
        let mut result = json!({
            "id":self.task.as_deref().unwrap_or(&self.id),"label":self.label,"startedAt":self.at,
            "background":self.background,"kind":if self.monitor {"monitor"} else {"shell"},
        });
        if let Some(command) = &self.command {
            result["command"] = json!(command);
        }
        result
    }
}

#[derive(Clone, Debug)]
pub(crate) struct ShellNotification {
    call: Option<String>,
    task: Option<String>,
    status: String,
    summary: String,
    at: u64,
}

impl ShellNotification {
    fn matches(&self, shell: &Shell) -> bool {
        self.at >= shell.requested
            && (self.call.as_ref() == Some(&shell.id)
                || self
                    .task
                    .as_ref()
                    .is_some_and(|task| task == &shell.id || Some(task) == shell.task.as_ref()))
    }
}

impl Transcript {
    fn resolve_shells(&mut self, events: &[ShellNotification]) {
        self.shells.retain(|job| {
            let Some((event, outcome)) = events
                .iter()
                .filter(|event| event.matches(job))
                .filter_map(|event| {
                    Some((
                        event,
                        shell_outcome(job.monitor, &event.status, &event.summary)?,
                    ))
                })
                .min_by_key(|(event, _)| event.at)
            else {
                return true;
            };
            if job.background && !job.monitor {
                self.activities
                    .push(shell_activity(job, outcome, &event.summary, event.at));
            }
            if let Some(activity) =
                job.github_completion(event, self.branch.as_deref().unwrap_or_default())
            {
                self.activities.push(activity);
            }
            false
        });
        self.activities
            .sort_by_key(|activity| activity["at"].as_u64());
        let excess = self.activities.len().saturating_sub(ACTIVITY_HISTORY);
        self.activities.drain(..excess);
    }
}

fn notification_text(text: &str, at: u64) -> Option<ShellNotification> {
    let [call, task, status, summary] = shell_events::notification_fields(text)?;
    Some(ShellNotification {
        call: call.map(str::to_owned),
        task: task.map(str::to_owned),
        status: status.unwrap_or_default().to_owned(),
        summary: summary.unwrap_or_default().to_owned(),
        at,
    })
}

fn tool_text(output: &Value) -> String {
    output.as_str().map(str::to_owned).unwrap_or_else(|| {
        output
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|part| part["text"].as_str())
            .collect::<Vec<_>>()
            .join("\n")
    })
}

fn terminal_diff(old: &str, new: &str, budget: usize) -> String {
    let new_cost = (new.chars().take(budget).count() * 11 / 10 + 8).min(budget);
    let before_limit = if new.is_empty() {
        budget
    } else {
        (budget / 2).max(budget - new_cost)
    };
    let mut output = String::new();
    let before_used = write_diff_side(&mut output, old, '-', before_limit);
    let after_limit = budget.saturating_sub(before_used).max(budget / 4);
    write_diff_side(&mut output, new, '+', after_limit);
    output
}

fn write_diff_side(output: &mut String, input: &str, sign: char, limit: usize) -> usize {
    let input = clean(input, limit + 1);
    let mut remaining = limit;
    for (row, line) in input.lines().enumerate() {
        // The separator between sides does not use either side's budget.
        let edge = 2 + usize::from(row > 0);
        let Some(room) = remaining.checked_sub(edge).filter(|room| *room > 0) else {
            break;
        };
        if !output.is_empty() {
            output.push('\n');
        }
        output.push(sign);
        output.push(' ');
        let mut chars = line.char_indices();
        let end = chars.nth(room - 1);
        match (end, chars.next()) {
            (Some((clip, _)), Some(_)) => {
                output.push_str(&line[..clip]);
                output.push('…');
                return limit;
            }
            _ => {
                output.push_str(line);
                remaining = room - line.chars().count();
            }
        }
    }
    limit - remaining
}

fn shell_activity(shell: &Shell, outcome: &str, summary: &str, at: u64) -> Value {
    let (icon, prefix) = match outcome {
        "failed" => ("❌", "Command failed"),
        "killed" => ("🛑", "Command interrupted"),
        _ => ("✅", "Command finished"),
    };
    let elapsed = at.saturating_sub(shell.at);
    let seconds = elapsed / 1_000;
    let suffix = if outcome != "ok" || seconds == 0 {
        String::new()
    } else if seconds < 60 {
        format!(" ({seconds}s)")
    } else if seconds < 3_600 {
        format!(" ({}m {}s)", seconds / 60, seconds % 60)
    } else {
        format!(" ({}h {}m)", seconds / 3_600, seconds / 60 % 60)
    };
    let label = clean(
        &shell.label,
        120usize.saturating_sub(prefix.len() + suffix.len() + 2),
    );
    let id = shell.task.as_deref().unwrap_or(&shell.id);
    let mut activity = json!({"id":format!("shell-done:{id}"),"kind":"run","icon":icon,
        "text":format!("{prefix}: {label}{suffix}"),"at":at,"tool":"ShellDone"});
    let exit = shell_events::exit_status_text(summary).map(|code| format!("Exit code {code}"));
    let detail = [exit.as_deref(), shell.command.as_deref()]
        .into_iter()
        .flatten()
        .collect::<Vec<_>>()
        .join(" — ");
    let detail = if detail.is_empty() { summary } else { &detail };
    if !detail.is_empty() {
        activity["detail"] = json!(clean(detail, 300));
    }
    if outcome != "ok" {
        activity["error"] = json!(true);
    } else {
        activity["durationMs"] = json!(elapsed);
    }
    activity
}

impl Parser {
    fn metadata(&mut self, row: &Value, provider: Provider, at: u64) {
        self.data.last = self.data.last.max(at);
        if self.data.start == 0 {
            self.data.start = at;
        }
        let p = &row["payload"];
        let row_type = row["type"].as_str();
        if provider == Provider::Codex && row_type == Some("session_meta") {
            self.paginated = p["history_mode"] == "paginated";
        }
        let metadata = match (provider, row_type) {
            (Provider::Codex, Some("session_meta")) => Some(p),
            (Provider::Claude, _) => Some(row),
            _ => None,
        };
        if let Some(metadata) = metadata {
            if let Some(cwd) = metadata["cwd"].as_str().filter(|text| !text.is_empty()) {
                self.data.cwd = cwd.to_owned();
            }
            if provider == Provider::Codex {
                let source = &metadata["source"];
                let sub = loose_field(source, "subagent");
                let spawn = sub
                    .and_then(|sub| loose_field(sub, "threadspawn"))
                    .filter(|v| v.is_object());
                self.data.internal = loose_field(source, "internal").is_some()
                    || sub.is_some() && spawn.is_none()
                    || matches!(
                        metadata["thread_source"].as_str(),
                        Some("guardian_review" | "memory_consolidation")
                    );
                let id = metadata["id"].as_str();
                let session_id = metadata["session_id"].as_str();
                if let Some(parent) = spawn
                    .and_then(|value| loose_field(value, "parentthreadid"))
                    .and_then(Value::as_str)
                    .or_else(|| metadata["parent_thread_id"].as_str())
                    .or_else(|| {
                        (!self.data.internal && id.is_some() && session_id != id)
                            .then_some(session_id)
                            .flatten()
                    })
                    .filter(|parent| valid_id(parent) && Some(*parent) != id)
                {
                    self.data.parent = Some(parent.to_owned());
                }
                if let Some(role) = spawn
                    .and_then(|value| {
                        loose_field(value, "agentrole").or_else(|| loose_field(value, "agenttype"))
                    })
                    .and_then(Value::as_str)
                    .or_else(|| metadata["agent_role"].as_str())
                {
                    self.data.role = Some(clean(role, 60));
                }
            }
        }
        let model = match provider {
            Provider::Codex if row_type == Some("turn_context") => p["model"].as_str(),
            Provider::Claude => row.pointer("/message/model").and_then(Value::as_str),
            _ => None,
        };
        if let Some(model) = model {
            self.data.model = Some(clean(model, 80));
        }
        if let Some(branch) = row["gitBranch"]
            .as_str()
            .or_else(|| p.pointer("/git/branch").and_then(Value::as_str))
        {
            self.data.branch = Some(clean(branch, 120));
        }
        let (title, priority) = match row_type {
            Some("agent-name") => (row["agentName"].as_str(), 2),
            Some("ai-title") => (row["aiTitle"].as_str(), 1),
            Some("last-prompt") => {
                if let Some(prompt) = row["lastPrompt"]
                    .as_str()
                    .filter(|p| !p.trim_start().starts_with('<'))
                {
                    self.data.last_prompt = history_title(prompt);
                }
                (None, 0)
            }
            _ => (row["customTitle"].as_str(), 3),
        };
        if priority >= self.title_priority
            && let Some(title) = title.and_then(history_title)
        {
            self.title_priority = priority;
            self.data.title = Some(title);
        }
    }

    fn status(&mut self, status: &'static str, at: u64) {
        if self.data.status != status {
            self.data.status = status;
            self.data.status_since = at;
        }
    }

    fn activity(
        &mut self,
        kind: &str,
        icon: &str,
        text: &str,
        id: &str,
        at: u64,
        detail: Option<&str>,
    ) {
        let mut value = json!({"id": id, "kind": kind, "icon": icon, "text": text, "at": at});
        if let Some(detail) = detail {
            value["detail"] = json!(clean(detail, 300));
        }
        self.push_activity(value);
    }

    fn push_activity(&mut self, value: Value) {
        self.activities.push_back(value);
        if self.activities.len() > ACTIVITY_HISTORY
            && let Some(old) = self.activities.pop_front()
            && let Some(id) = old["id"].as_str()
        {
            self.data.push_workdirs.remove(id);
        }
    }

    fn entry(&mut self, value: Value) {
        self.entries.push_back(value);
        if self.entries.len() > self.entry_limit {
            self.entries.pop_front();
            self.data.truncated = true;
        }
    }

    fn message(&mut self, kind: &str, text: &str, id: &str, at: u64) {
        if kind == "user" {
            if let Some(notification) = notification_text(text, at) {
                self.shell_finished(notification);
                return;
            }
            if text
                .trim_start()
                .starts_with("[Request interrupted by user")
            {
                self.turn_end(at);
                return;
            }
        }
        if text.trim().is_empty()
            || text.starts_with("<environment_context>")
            || text.starts_with("<user_instructions>")
            || text.starts_with("<permissions instructions>")
        {
            return;
        }
        if kind == "user" {
            self.data.last_prompt = history_title(text);
            self.data.codex_prompt_turn.clone_from(&self.current_codex_turn);
            self.status("working", at);
            self.activity("prompt", "💬", "New instruction", id, at, Some(text));
        } else {
            self.activity("respond", "✍️", "Writing a response", id, at, None);
        }
        self.entry(json!({"kind":kind,"id":id,"at":at,"text":clean(text, 20_000)}));
    }

    fn tool(&mut self, name: &str, input: &Value, id: &str, at: u64) {
        let rendered = input
            .as_str()
            .map(str::to_owned)
            .unwrap_or_else(|| input.to_string());
        let command = input["command"].as_str().or_else(|| input["cmd"].as_str());
        let is_command = matches!(
            name,
            "Bash" | "PowerShell" | "exec_command" | "shell_command" | "shell"
        );
        if let Some(call) = github::Call::of(name, input) {
            self.github.insert(id.to_owned(), call);
        }
        if matches!(name, "Bash" | "Monitor") {
            let monitor = name == "Monitor";
            let command = command
                .or_else(|| input["ws"]["url"].as_str())
                .map(|line| clean(line, 300));
            let label = input["description"]
                .as_str()
                .filter(|label| !label.trim().is_empty())
                .or_else(|| (!monitor).then_some(command.as_deref()).flatten())
                .unwrap_or(if monitor {
                    "Tracking a process"
                } else {
                    "Terminal command"
                });
            self.shells.insert(
                id.to_owned(),
                Shell {
                    id: id.to_owned(),
                    task: None,
                    at,
                    requested: at,
                    monitor,
                    background: monitor
                        || input["run_in_background"] == true
                        || input["run_in_background"] == "true",
                    label: clean(label, 120),
                    command,
                    timeout: monitor.then(|| {
                        input["timeout_ms"]
                            .as_u64()
                            .unwrap_or(300_000)
                            .min(3_600_000)
                            + 60_000
                    }),
                    github: None,
                },
            );
        }
        if matches!(name, "TaskStop" | "KillShell" | "KillBash")
            && let Some(task) = ["task_id", "shell_id", "bash_id", "taskId"]
                .iter()
                .find_map(|key| input[key].as_str())
        {
            self.stops.insert(id.to_owned(), task.to_owned());
        }
        self.tasks.call(name, input, id);
        if name == "update_plan" {
            self.tasks.plan(input);
        }
        let (kind, icon, label) = match name {
            "Read" | "read_file" => ("read", "📖", "Reading a file"),
            "Edit" | "Write" | "apply_patch" => ("edit", "📝", "Editing a file"),
            "Grep" | "Glob" | "search" => ("search", "🔎", "Searching"),
            "Agent" | "spawn_agent" => ("delegate", "👥", "Delegating a task"),
            "AskUserQuestion" | "request_user_input" | "ask_question" => ("ask", "❓", "Asking for an answer"),
            _ if is_command => ("run", "⚙️", "Running a command"),
            _ => ("other", "🔧", "Using a tool"),
        };
        self.status(if kind == "ask" { "waiting" } else { "working" }, at);
        self.data.tool_calls += 1;
        if matches!(name, "Agent" | "Task" | "spawn_agent") {
            self.data.subagents += 1;
        }
        self.activity(kind, icon, label, id, at, Some(command.unwrap_or(name)));
        let mut entry = json!({"kind":"tool","id":id,"at":at,"tool":clean(name, 100),
            "title":clean(name, 100),"input":clean(command.unwrap_or(&rendered), 8_000),
            "inputKind": if is_command { "command" } else { "json" }});
        if name == "AskUserQuestion"
            && let Some(questions) = crate::permissions::questions(&input["questions"])
        {
            entry["questions"] = json!(questions);
        }
        if matches!(name, "Edit" | "MultiEdit" | "Write" | "NotebookEdit") {
            let path = input["file_path"]
                .as_str()
                .or_else(|| input["notebook_path"].as_str())
                .unwrap_or_default();
            if !path.is_empty() {
                let relative = Path::new(path)
                    .strip_prefix(&self.data.cwd)
                    .ok()
                    .and_then(Path::to_str)
                    .unwrap_or(path);
                entry["title"] = json!(format!("{name}({})", clean(relative, 100)));
            }
            let edit_diff = |edit: &Value, budget| {
                terminal_diff(
                    edit["old_string"].as_str().unwrap_or_default(),
                    edit["new_string"].as_str().unwrap_or_default(),
                    budget,
                )
            };
            let diff = match name {
                "Edit" => edit_diff(input, TERMINAL_DIFF_CHARS),
                "Write" => terminal_diff(
                    "",
                    input["content"].as_str().unwrap_or_default(),
                    TERMINAL_DIFF_CHARS,
                ),
                "NotebookEdit" => terminal_diff(
                    "",
                    input["new_source"].as_str().unwrap_or_default(),
                    TERMINAL_DIFF_CHARS,
                ),
                _ => input["edits"]
                    .as_array()
                    .filter(|list| !list.is_empty())
                    .map(|edits| {
                        let budget = (TERMINAL_DIFF_CHARS / edits.len()).max(200);
                        edits
                            .iter()
                            .take(12)
                            .map(|edit| edit_diff(edit, budget))
                            .filter(|diff| !diff.is_empty())
                            .collect::<Vec<_>>()
                            .join("\n@@\n")
                    })
                    .unwrap_or_default(),
            };
            if diff.is_empty() {
                let entry = entry.as_object_mut().expect("tool entry");
                entry.remove("input");
                entry.remove("inputKind");
            } else {
                entry["inputKind"] = json!("diff");
                entry["input"] = json!(clean(&diff, TERMINAL_DIFF_CHARS));
            }
        }
        self.entry(entry);
    }

    fn result(&mut self, row: &Value, id: &str, call_id: &str, at: u64, error: bool) {
        let rendered = match row {
            Value::String(message) => message.clone(),
            Value::Array(parts) if parts.iter().any(|part| part["type"] == "image") => parts
                .iter()
                .filter_map(|part| match part["type"].as_str()? {
                    "text" => part["text"].as_str(),
                    "image" => Some("[image]"),
                    _ => None,
                })
                .collect::<Vec<_>>()
                .join("\n"),
            other => other.to_string(),
        };
        let sanitized = clean(&rendered, TERMINAL_RESULT_CHARS + 1);
        let mut lines = sanitized.lines();
        let text = lines
            .by_ref()
            .take(TERMINAL_RESULT_LINES)
            .collect::<Vec<_>>()
            .join("\n");
        let truncated = lines.next().is_some()
            || sanitized.chars().count() > TERMINAL_RESULT_CHARS
            || rendered.chars().nth(TERMINAL_RESULT_CHARS).is_some();
        let text = clean(text.trim_end(), TERMINAL_RESULT_CHARS);
        self.entry(json!({"kind":"result","id":id,"at":at,"toolUseId":call_id,
            "text":if text.is_empty() {"(no output)"} else {&text},"error":error,"truncated":truncated}));
    }

    fn turn_end(&mut self, at: u64) {
        self.shells.retain(|_, job| job.background);
        self.status("idle", at);
    }

    fn shell_result(
        &mut self,
        id: &str,
        result: &Value,
        content: &Value,
        at: u64,
        error: bool,
    ) -> bool {
        if let Some(task) = self.stops.remove(id).filter(|_| !error) {
            self.shell_finished(ShellNotification {
                call: None,
                task: Some(task),
                status: "stopped".into(),
                summary: String::new(),
                at,
            });
        }
        let Some(shell) = self.shells.get_mut(id) else {
            return false;
        };
        let task = [
            "backgroundTaskId",
            "backgroundId",
            "shellId",
            "bash_id",
            "monitorId",
            "taskId",
            "task_id",
        ]
        .into_iter()
        .filter(|key| shell.monitor || !matches!(*key, "taskId" | "task_id"))
        .find_map(|key| {
            result[key]
                .as_str()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_owned)
        })
        .or_else(|| {
            let text = tool_text(content);
            claude_background_id(&text, shell.monitor).map(str::to_owned)
        });
        if error || !shell.background && task.is_none() {
            self.shells.remove(id);
            return false;
        }
        shell.background = true;
        shell.at = at;
        shell.task = task;
        if shell.github.is_none() {
            shell.github = self.github.remove(id);
        }
        true
    }

    fn shell_finished(&mut self, notification: ShellNotification) {
        let id = notification
            .call
            .as_ref()
            .filter(|id| self.shells.contains_key(*id))
            .cloned()
            .or_else(|| {
                notification.task.as_ref().and_then(|task| {
                    self.shells
                        .iter()
                        .find(|(id, job)| *id == task || job.task.as_ref() == Some(task))
                        .map(|(id, _)| id.clone())
                })
            });
        let Some(id) = id else {
            self.data.shell_notifications.push(notification);
            return;
        };
        let job = &self.shells[&id];
        if !notification.matches(job) {
            return;
        }
        let Some(outcome) = shell_outcome(job.monitor, &notification.status, &notification.summary)
        else {
            return;
        };
        let job = self.shells.remove(&id).expect("tracked shell");
        if job.background && !job.monitor {
            self.push_activity(shell_activity(
                &job,
                outcome,
                &notification.summary,
                notification.at,
            ));
        }
        let mut job = job;
        job.github = job.github.or_else(|| self.github.remove(&id));
        if let Some(activity) = job.github_completion(
            &notification,
            self.data.branch.as_deref().unwrap_or_default(),
        ) {
            self.push_github(activity, &id, None);
        }
    }

    fn resume_claude(&mut self, row: &Value, id: &str) {
        let frame = self.fork.observe(row);
        let record = ClaudeRecord::from_row(row);
        if row["type"] == "last-prompt" {
            if let Some(text) = row["lastPrompt"]
                .as_str()
                .filter(|text| !text.trim_start().starts_with('<'))
            {
                self.data.last_prompt = history_title(text);
            }
        }
        for (index, entry) in record.entries() {
            if index.is_some() && index == frame.copy {
                continue;
            }
            match entry {
                ClaudeEntry::Text(text) if record.speaker == Some("user") => {
                    let text = if frame.receipt {
                        frame
                            .instruction
                            .filter(|(i, _)| Some(*i) == index)
                            .map(|(_, text)| text)
                            .unwrap_or_default()
                    } else {
                        text
                    };
                    if !text.trim_start().starts_with('<')
                        && !text.trim().is_empty()
                        && !text.starts_with("[Request interrupted by user")
                    {
                        self.data.last_prompt = history_title(text);
                    }
                }
                ClaudeEntry::Call {
                    name,
                    id: call,
                    input,
                } => {
                    let synthesized =
                        || index.map_or_else(|| id.to_owned(), |i| format!("{id}:{i}"));
                    if let Some(call) = call {
                        self.tasks.call(name, input, call);
                    } else {
                        self.tasks.call(name, input, &synthesized());
                    }
                }
                ClaudeEntry::Result {
                    call,
                    output,
                    failed,
                } if record.speaker == Some("user") => {
                    self.tasks
                        .receipt(call, &row["toolUseResult"], output, failed);
                }
                _ => {}
            }
        }
    }

    fn line(&mut self, row: &Value, provider: Provider, id: &str, at: u64) {
        if provider == Provider::Codex {
            self.codex_line(row, id, at);
            return;
        }
        let frame = self.fork.observe(row);
        let record = ClaudeRecord::from_row(row);
        if let Some(notification) = record.queued.and_then(|text| notification_text(text, at)) {
            self.shell_finished(notification);
        }
        for (index, entry) in record.entries() {
            if index.is_some() && index == frame.copy {
                continue;
            }
            let key = index.map_or_else(
                || std::borrow::Cow::Borrowed(id),
                |n| format!("{id}:{n}").into(),
            );
            match entry {
                ClaudeEntry::Text(text) => {
                    let text = if frame.receipt {
                        let Some((_, instruction)) =
                            frame.instruction.filter(|(i, _)| Some(*i) == index)
                        else {
                            continue;
                        };
                        instruction
                    } else {
                        text
                    };
                    let speaker = record.speaker.expect("text belongs to a message");
                    self.message(speaker, text, &key, at);
                    if let ("assistant", Some(ended)) = (speaker, record.ended) {
                        self.data.response_ends.insert(key.into_owned(), ended);
                    }
                }
                ClaudeEntry::Call { name, id, input } => {
                    if record.speaker == Some("assistant")
                        && matches!(name, "Edit" | "MultiEdit" | "Write" | "NotebookEdit")
                        && self.claude_edits.len() < 128
                        && let Some(id) = id.filter(|id| id.len() <= 200)
                        && let Some(path) = input[if name == "NotebookEdit" { "notebook_path" } else { "file_path" }]
                            .as_str().filter(|path| path.len() <= 2_000)
                    {
                        self.claude_edits.insert(id.to_owned(), path.to_owned());
                    }
                    self.tool(name, input, id.unwrap_or(&key), at)
                }
                ClaudeEntry::Result {
                    call,
                    output,
                    failed,
                } => {
                    if record.speaker == Some("user") {
                        if let Some(path) = self.claude_edits.remove(call).filter(|_| !failed) {
                            self.data.file_changes.record(&self.data.cwd, &path);
                        }
                        let fields = &row["toolUseResult"];
                        self.tasks.receipt(call, fields, output, failed);
                        if !self.shell_result(call, fields, output, at, failed) {
                            self.github_result(
                                fields,
                                output,
                                call,
                                at,
                                failed,
                                github::ExitSource::Envelope,
                            );
                        }
                    }
                    self.result(output, &key, call, at, failed);
                }
                ClaudeEntry::Thinking => self.entry(json!({"kind":"thinking","id":key,"at":at})),
            }
        }
        if frame.copy.is_some() && !frame.receipt {
            return;
        }
        let message = record.message;
        if let Some(usage) = message["usage"].as_object() {
            let input = [
                "input_tokens",
                "cache_read_input_tokens",
                "cache_creation_input_tokens",
            ]
            .into_iter()
            .filter_map(|field| usage.get(field).and_then(Value::as_u64))
            .fold(0u64, u64::saturating_add);
            let output = usage
                .get("output_tokens")
                .and_then(Value::as_u64)
                .unwrap_or(0);
            let key = message["id"].as_str().unwrap_or(id);
            let highest = self.usage_messages.entry(key.to_owned()).or_default();
            self.data.tokens_in = self
                .data
                .tokens_in
                .saturating_add(input.saturating_sub(highest.0));
            self.data.tokens_out = self
                .data
                .tokens_out
                .saturating_add(output.saturating_sub(highest.1));
            *highest = (highest.0.max(input), highest.1.max(output));
            if record.speaker == Some("assistant") {
                self.data.context.claude_usage(usage, at);
            }
        }
        if row["type"] == "system" && row["subtype"] == "compact_boundary" {
            self.data.context.claude_compaction(&row["compactMetadata"], at);
        }
        self.data.context.claude_detail_event(row, at);
        if let Some(cost) = row["totalCostUSD"].as_f64().filter(|cost| *cost >= 0.0) {
            self.data.cost_usd = Some((cost * 10_000.0).round() / 10_000.0);
        }
        match row["subtype"].as_str() {
            Some("task_notification") => self.shell_finished(ShellNotification {
                call: row["toolUseId"]
                    .as_str()
                    .or_else(|| row["tool_use_id"].as_str())
                    .map(str::to_owned),
                task: row["taskId"]
                    .as_str()
                    .or_else(|| row["task_id"].as_str())
                    .map(str::to_owned),
                status: row["status"].as_str().unwrap_or_default().to_owned(),
                summary: row["summary"].as_str().unwrap_or_default().to_owned(),
                at,
            }),
            Some("turn_duration" | "stop_hook_summary") => self.turn_end(at),
            _ if record.speaker == Some("assistant") && record.ended == Some(true) => {
                self.turn_end(at)
            }
            _ => {}
        }
    }

    fn github_result(
        &mut self,
        fields: &Value,
        output: &Value,
        call_id: &str,
        at: u64,
        error: bool,
        exit: github::ExitSource,
    ) {
        let Some(call) = self.github.remove(call_id) else {
            return;
        };
        let mut output = tool_text(output.get("content").unwrap_or(output));
        if output.is_empty()
            && let Some(stdout) = fields["stdout"].as_str()
        {
            output = format!(
                "{stdout}\n{}",
                fields["stderr"].as_str().unwrap_or_default()
            );
        }
        let output = output
            .get(..output.floor_char_boundary(200_000))
            .unwrap_or(&output);
        let branch = self.data.branch.as_deref().unwrap_or_default();
        let Some(event) =
            github::detect(&call, &fields["gitOperation"], output, error, exit, branch)
        else {
            return;
        };
        self.push_github(github_activity(event, call_id, at), call_id, call.workdir());
    }

    fn codex_output(&mut self, payload: &Value, id: &str, at: u64) {
        let call_id = payload["call_id"].as_str().unwrap_or_default();
        let value = &payload["output"];
        let text = tool_text(value.get("content").unwrap_or(value));
        if let Some(done) = self.codex_github.complete(call_id, &text, at)
            && let Some(event) = github::detect(
                &done.call,
                &Value::Null,
                &done.output,
                false,
                github::ExitSource::Field(Some(done.code)),
                &done.branch,
            )
        {
            self.push_github(github_activity(event, &done.id, at), &done.id, done.call.workdir());
        }
        let launch = self
            .codex_github
            .was_launch(call_id, at)
            .then(|| CommandOutput::read(&text))
            .flatten();
        if let Some(CommandOutput {
            process: Process::Running(process),
            body,
        }) = launch
        {
            let call = self.github.remove(call_id);
            if let Some(process) = process {
                if let Some(call) = call {
                    self.codex_github.start(
                        process,
                        call,
                        call_id,
                        self.data.branch.as_deref().unwrap_or_default(),
                        body,
                        at,
                    );
                } else {
                    self.codex_github.displace(process, at);
                }
            }
        } else if !self.paginated {
            self.github_result(
                &Value::Null,
                value,
                call_id,
                at,
                false,
                github::ExitSource::Envelope,
            );
        } else {
            self.github.remove(call_id);
        }
        if !self.paginated {
            self.result(value, id, call_id, at, false);
        }
    }

    fn push_github(&mut self, activity: Value, call_id: &str, workdir: Option<&str>) {
        // The same completed call may appear in both Codex streams during a format transition.
        let kind = activity["github"]["kind"].as_str().unwrap_or_default();
        if self.published_github.insert((call_id.to_owned(), kind.to_owned())) {
            if kind == "push"
                && let Some(workdir) = workdir.and_then(crate::project_association::command_path)
                && let Some(id) = activity["id"].as_str()
            {
                self.data.push_workdirs.insert(id.to_owned(), workdir);
            }
            self.push_activity(activity);
        }
    }

    fn codex_line(&mut self, row: &Value, id: &str, at: u64) {
        if row["type"] == "compacted" {
            self.data.context.compacted(at, None, None, None);
        }
        let payload = &row["payload"];
        if row["type"] == "event_msg" {
            match payload["type"].as_str() {
                Some("task_started" | "turn_started") => {
                    self.current_codex_turn = payload["turn_id"].as_str().filter(|id| valid_id(id)).map(str::to_owned);
                    self.data.completed_codex_turn = None;
                }
                Some("turn_aborted") => {
                    self.current_codex_turn = None;
                    self.data.completed_codex_turn = None;
                }
                Some("task_complete" | "turn_complete" | "turn_completed") => {
                    self.current_codex_turn = None;
                    self.data.completed_codex_turn = completed_codex_turn(payload);
                    self.data.completed_codex_at = at;
                }
                _ => {}
            }
        }
        if row["type"] == "event_msg" && payload["type"] == "patch_apply_end" && payload["success"] == true {
            self.codex_changed_files(&payload["changes"]);
        }
        match CodexRecord::from_row(row, self.paginated) {
            CodexRecord::Plan(payload) => self.tasks.plan(payload),
            CodexRecord::Item(item) => {
                self.paginated = true;
                self.codex_item(item, id, at);
            }
            CodexRecord::Turn(true) => self.status("working", at),
            CodexRecord::Turn(false) => {
                let status = if self.data.parent.is_some() {
                    "done"
                } else {
                    "idle"
                };
                self.status(status, at);
                self.activity("done", "✅", "Turn completed", id, at, None);
            }
            CodexRecord::Message(speaker, text, key) => {
                let text = if speaker == "user" {
                    text.trim()
                } else {
                    &text
                };
                self.message(speaker, text, key.unwrap_or(id), at);
            }
            CodexRecord::Usage(payload) => {
                self.data.context.codex_usage(&payload["info"], at);
                let usage = &payload["info"]["total_token_usage"];
                if let Some(tokens) = usage["input_tokens"].as_u64() {
                    self.data.tokens_in = tokens;
                }
                if let Some(tokens) = usage["output_tokens"].as_u64() {
                    self.data.tokens_out = tokens;
                }
                let rate = &payload["rate_limits"];
                if let Some(usage) = QuotaObservation::codex(at, rate)
                    && self
                        .data
                        .usage
                        .as_ref()
                        .is_none_or(|previous| previous.measured_at() <= at)
                {
                    if let Some(plan) = rate["plan_type"].as_str().filter(|s| !s.trim().is_empty())
                    {
                        self.data.plan = Some(clean(plan, 40));
                    }
                    self.data.usage = Some(usage);
                }
            }
            CodexRecord::Call(payload) => {
                let input = if payload["arguments"].is_object() {
                    payload["arguments"].clone()
                } else {
                    payload["arguments"]
                        .as_str()
                        .and_then(|a| serde_json::from_str(a).ok())
                        .unwrap_or_else(|| payload["input"].clone())
                };
                let name = payload["name"].as_str().unwrap_or("Tool");
                let call_id = payload["call_id"].as_str().unwrap_or(id);
                if matches!(name, "exec_command" | "shell_command" | "shell") {
                    self.codex_github.expect_launch(call_id, at);
                    if self.paginated
                        && let Some(call) = github::Call::of(name, &input)
                    {
                        self.github.insert(call_id.to_owned(), call);
                    }
                }
                if name == "write_stdin" {
                    self.codex_github.link(call_id, &input, at);
                }
                if self.paginated {
                    if name == "update_plan" {
                        self.tasks.plan(&input);
                    }
                    if (name == "mcp__functions__send_message_to_user_async"
                        || name.ends_with("__send_message_to_user_async"))
                        && let Some(text) = input["message"].as_str()
                    {
                        self.message(
                            "assistant",
                            text,
                            payload["call_id"].as_str().unwrap_or(id),
                            at,
                        );
                    }
                    return;
                }
                self.tool(name, &input, payload["call_id"].as_str().unwrap_or(id), at);
            }
            CodexRecord::Output(payload) => self.codex_output(payload, id, at),
            CodexRecord::Thinking => self.entry(json!({"kind":"thinking","id":id,"at":at})),
            CodexRecord::Ignore => {}
        }
    }

    fn codex_item(&mut self, item: &Value, id: &str, at: u64) {
        let id = item["id"].as_str().unwrap_or(id);
        if matches!(item["type"].as_str(), Some("FileChange" | "file_change")) && item["status"] == "completed" {
            self.codex_changed_files(&item["changes"]);
        }
        match CodexItem::from_item(item) {
            CodexItem::Message(speaker, text) => {
                let text = if speaker == "user" {
                    text.trim()
                } else {
                    &text
                };
                self.message(speaker, text, id, at);
            }
            CodexItem::Thinking => self.entry(json!({"kind":"thinking","id":id,"at":at})),
            CodexItem::Command {
                input,
                output,
                exit,
                failed,
                declined,
            } => {
                self.tool("exec_command", &input, id, at);
                if !declined && item["source"] != "unified_exec_interaction" {
                    self.github_result(
                        &Value::Null,
                        output,
                        id,
                        at,
                        failed,
                        github::ExitSource::Field(exit),
                    );
                }
                self.github.remove(id);
                self.result(output, &format!("{id}:r"), id, at, failed);
            }
            CodexItem::Tool {
                name,
                input,
                result,
            } => {
                self.tool(&name, &input, id, at);
                if let Some((result, failed)) = result {
                    self.github_result(
                        &Value::Null,
                        result,
                        id,
                        at,
                        failed,
                        github::ExitSource::Envelope,
                    );
                    self.result(result, &format!("{id}:r"), id, at, failed);
                }
            }
            CodexItem::Compaction => {
                self.entry(json!({"kind":"system","text":"Conversa compactada","id":id,"at":at}));
            }
            CodexItem::Plan(value) => self.tasks.plan(value),
            CodexItem::Ignore => {}
        }
    }

    fn codex_changed_files(&mut self, changes: &Value) {
        if let Some(changes) = changes.as_object() {
            for path in changes.keys().take(128) {
                self.data.file_changes.record(&self.data.cwd, path);
            }
        } else if let Some(changes) = changes.as_array() {
            for path in changes.iter().take(128).filter_map(|change| change["path"].as_str()) {
                self.data.file_changes.record(&self.data.cwd, path);
            }
        }
    }
}

fn completed_codex_turn(payload: &Value) -> Option<CompletedCodexTurn> {
    let id = payload["turn_id"].as_str().filter(|id| valid_id(id))?;
    if payload["root_turn_id"].as_str().is_some_and(|root| root != id)
        || payload["status"].as_str().is_some_and(|status| status != "completed")
        || !payload["error"].is_null()
    {
        return None;
    }
    let reply = clean(payload["last_agent_message"].as_str()?, 5_000);
    (!reply.trim().is_empty()).then(|| CompletedCodexTurn { id: id.into(), reply })
}

#[test]
fn codex_prompt_and_completion_keep_the_native_turn_id_across_windows() {
    let fixture = crate::tests::Fixture::new();
    let path = fixture.root.join("native-turn.jsonl");
    let start = [
        json!({"type":"event_msg","payload":{"type":"task_started","turn_id":"root-1"}}),
        json!({"type":"event_msg","payload":{"type":"item_completed","item":{"type":"UserMessage","id":"u","content":[{"Text":{"text":"[BitBuddies turn demo]\nTask"}}]}}}),
    ];
    let end = [
        json!({"type":"event_msg","payload":{"type":"agent_message","message":"Final"}}),
        json!({"type":"event_msg","payload":{"type":"task_complete","turn_id":"root-1","last_agent_message":"Final"}}),
    ];
    let lines = |rows: &[Value]| rows.iter().map(|row| format!("{row}\n")).collect::<String>();
    std::fs::write(&path, lines(&start)).unwrap();
    let working = parse(&path, Provider::Codex, 100, "session").unwrap();
    assert_eq!(working.codex_prompt_turn.as_deref(), Some("root-1"));
    assert_eq!(working.status, "working");
    let tail = lines(&end);
    std::fs::write(&path, format!("{}{}\n{tail}", lines(&start), " ".repeat(120))).unwrap();
    let done = parse_window(&path, Provider::Codex, 200, "session", tail.len() as u64 + 10, 4).unwrap();
    assert!(done.truncated);
    assert_eq!(done.entries.len(), 1);
    assert_eq!(done.completed_codex_turn.unwrap().id, working.codex_prompt_turn.unwrap());
}

#[test]
fn codex_suggestion_requires_a_completed_root_reply() {
    let event = json!({"turn_id":"root-1","root_turn_id":"root-1","last_agent_message":"Final text"});
    assert_eq!(
        completed_codex_turn(&event),
        Some(CompletedCodexTurn { id: "root-1".into(), reply: "Final text".into() })
    );
    for (key, value) in [
        ("root_turn_id", json!("other-turn")),
        ("status", json!("aborted")),
        ("error", json!("failed")),
        ("last_agent_message", json!(" \n ")),
    ] {
        let mut rejected = event.clone();
        rejected[key] = value;
        assert!(completed_codex_turn(&rejected).is_none());
    }
}

fn codex_command(value: &Value) -> String {
    if let Some(script) = value.as_str() {
        return script.trim().to_owned();
    }
    let words: Vec<_> = value
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .collect();
    if let [program, args @ ..] = words.as_slice()
        && let Some(program) = program.rsplit(['/', '\\']).next()
        && matches!(program.to_ascii_lowercase().as_str(), "pwsh" | "pwsh.exe" | "powershell" | "powershell.exe")
    {
        let mut args = args.iter().copied();
        while let Some(flag) = args.next() {
            match flag.to_ascii_lowercase().as_str() {
                "-command" | "-c" => return args.collect::<Vec<_>>().join(" "),
                "-nologo" | "-noprofile" | "-noninteractive" | "-login" => {}
                "-executionpolicy" => { args.next(); }
                _ => break,
            }
        }
    }
    if let [program, flag, rest @ ..] = words.as_slice()
        && !rest.is_empty()
        && program.rsplit(['/', '\\']).next().is_some_and(|program| {
            matches!(program, "sh" | "bash" | "zsh" | "dash" | "ksh" | "fish")
        })
        && flag.starts_with('-')
        && flag.ends_with('c')
        && flag[1..].bytes().all(|c| c.is_ascii_lowercase())
    {
        return rest.join(" ");
    }
    shell_words::join(words)
}

fn github_activity(event: github::Event, call: &str, at: u64) -> Value {
    let mut activity = json!({"id":format!("github:{call}:{}", event.kind),"kind":"git",
        "icon":event.icon,"text":event.title,"at":at,"tool":"GitHub",
        "github":{"kind":event.kind,"subject":event.subject}});
    if let Some(detail) = event.url {
        activity["detail"] = json!(clean(&detail, 300));
    }
    if let Some(target) = event.target {
        let github = &mut activity["github"];
        github["branch"] = json!(target.branch);
        if let Some(repo) = target.repo {
            github["repo"] = json!(clean(&repo, 200));
        }
        if let Some(commit) = target.commit {
            github["commit"] = json!(clean(&commit, 40));
        }
    }
    if event.kind == "ci_failed" {
        activity["error"] = json!(true);
    }
    activity
}

fn loose_field<'a>(value: &'a Value, field: &str) -> Option<&'a Value> {
    value
        .as_object()?
        .iter()
        .find(|(key, _)| key.replace('_', "").eq_ignore_ascii_case(field))
        .map(|(_, value)| value)
}

#[cfg(test)]
mod index_tests {
    use super::*;

    #[test]
    fn terminal_diff_preserves_unshortened_lines_and_both_sides_of_a_tight_preview() {
        assert_eq!(
            terminal_diff("one\ntwo", "three", 50),
            "- one\n- two\n+ three"
        );
        assert_eq!(terminal_diff("", "three", 50), "+ three");
        assert_eq!(terminal_diff("one", "", 50), "- one");
        assert_eq!(
            terminal_diff("😀😀😀😀😀😀😀😀", "éééééééé", 12),
            "- 😀😀😀…\n+ ééé…"
        );
        assert_eq!(terminal_diff("first\nsecond", "", 9), "- first");
    }

    #[test]
    fn skips_codex_protocol_markers_without_dropping_similar_user_prompts() {
        for marker in [
            "  <environment_context>synthetic</environment_context>",
            "<permissions instructions>synthetic",
            "<user_shell_command_output id='fixture'>synthetic",
        ] {
            assert!(injected_codex_prompt(marker), "{marker}");
        }
        for prompt in [
            "Explain <environment_context> in this synthetic fixture",
            "<environment_context_example> is the element name",
            "<permissions instructions2> is the element name",
            "<permissions> is not the legacy marker",
        ] {
            assert!(!injected_codex_prompt(prompt), "{prompt}");
        }
    }

    #[test]
    fn indexes_provider_names_and_keeps_archives_distinct() {
        let fixture = crate::tests::Fixture::new();
        let home = fixture.root.canonicalize().unwrap();
        let id = "07fd108f-991d-4c45-8b04-a34413623cda";
        let archive_id = "4cc7d92d-936e-4be4-a8c0-0ff4d235a7b0";
        let revised = format!(
            "rollout-2026-12-01T10-00-00-{}_{id}.jsonl.zst",
            id.to_uppercase()
        );
        let mut paths = vec![
            home.join("sessions/2026/12/01").join(revised),
            home.join("archived_sessions")
                .join(format!("rollout-2026-12-01T10-00-00-{archive_id}.jsonl")),
            home.join("sessions/2026/12/01/extra")
                .join(format!("rollout-2026-12-01T10-00-00-{archive_id}.jsonl")),
            home.join("sessions/2026/12/01")
                .join(format!("rollout-2026-12-01T10-00-00-{id}_short.jsonl")),
            home.join("projects/example/claude_fixture.jsonl"),
        ];
        for path in &paths {
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, b"synthetic metadata fixture").unwrap();
        }
        paths.truncate(2);
        let indexed = files(&home, Provider::Codex);
        assert_eq!(indexed.len(), 2);
        for (path, expected_id, archived) in [(&paths[0], id, false), (&paths[1], archive_id, true)]
        {
            let entry = indexed
                .iter()
                .find(|entry| entry.id == expected_id)
                .unwrap();
            assert_eq!(entry.path, path.canonicalize().unwrap());
            assert_eq!(entry.archived, archived);
        }
        let claude = files(&home, Provider::Claude);
        assert_eq!(claude.len(), 1);
        assert_eq!(claude[0].id, "claude_fixture");
        assert!(codex_rollout_id(&format!("rollout-٢026-12-01T10-00-00-{id}.jsonl")).is_none());
    }

    #[test]
    fn refreshes_live_metadata_and_reconciles_closed_files_periodically() {
        let fixture = crate::tests::Fixture::new();
        let home = fixture.root.canonicalize().unwrap();
        let archive = home.join("archived_sessions");
        let sessions = home.join("sessions");
        fs::create_dir(&archive).unwrap();
        fs::create_dir(&sessions).unwrap();
        let id = "07fd108f-991d-4c45-8b04-a34413623cda";
        let live = sessions.join(format!("rollout-2026-12-01T10-00-00-{id}.jsonl"));
        let historical =
            archive.join("rollout-2026-12-01T10-00-01-4cc7d92d-936e-4be4-a8c0-0ff4d235a7b0.jsonl");
        let at = now();
        let mut index = FileIndex::default();
        let scan = |index: &mut FileIndex, at, ids| {
            index.candidates(&home, Provider::Codex, at, Some(ids), true)
        };
        assert!(scan(&mut index, at, HashSet::new()).is_empty());
        fs::write(&live, b"live").unwrap();
        assert_eq!(scan(&mut index, at + 1, HashSet::from([id]))[0].size, 4);
        fs::write(&live, b"live update").unwrap();
        fs::write(&historical, b"history").unwrap();
        let rows = scan(&mut index, at + 2, HashSet::from([id]));
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].size, 11);
        assert_eq!(
            scan(&mut index, at + 1 + FILE_INDEX_REFRESH, HashSet::from([id])).len(),
            2
        );
    }

    #[test]
    fn discovers_a_codex_rollout_written_after_its_lock_without_rescanning_history() {
        let fixture = crate::tests::Fixture::new();
        let home = fixture.root.canonicalize().unwrap();
        let sessions = home.join("sessions");
        let archives = home.join("archived_sessions");
        fs::create_dir_all(sessions.join("2026/12/01")).unwrap();
        fs::create_dir(&archives).unwrap();
        let id = "07fd108f-991d-4c45-8b04-a34413623cda";
        let live = sessions.join(format!("2026/12/01/rollout-2026-12-01T00-00-00-{id}.jsonl"));
        let archived_id = "4cc7d92d-936e-4be4-a8c0-0ff4d235a7b0";
        let historical = archives.join(format!("rollout-2026-11-30T00-00-00-{archived_id}.jsonl"));
        // The host is already on December 1 while the scanner is still on November 30.
        let at = OffsetDateTime::parse("2026-11-30T23:59:58Z", &Rfc3339)
            .unwrap()
            .unix_timestamp() as u64
            * 1_000;
        let mut index = FileIndex::default();
        let scan = |index: &mut FileIndex, at| {
            index.candidates(&home, Provider::Codex, at, Some(HashSet::from([id])), false)
        };
        assert!(scan(&mut index, at).is_empty());
        assert!(scan(&mut index, at + 850).is_empty());
        fs::write(&live, b"first turn").unwrap();
        fs::write(&historical, b"history").unwrap();
        let rows = scan(&mut index, at + 1_700);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].id, id);
        assert_eq!(scan(&mut index, at + 2_550)[0].id, id);
        assert_eq!(index.refreshed, Some(at));
        assert_eq!(index.entries.len(), 1);
        scan(&mut index, at + FILE_INDEX_REFRESH);
        assert!(index.entries.iter().any(|entry| entry.archived && entry.id == archived_id));
    }
}
