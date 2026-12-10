mod external;
pub(crate) mod models;
pub(crate) mod questions;

pub(crate) use external::DOCKER_BRAIN;

use crate::{
    config::{Config, Provider, setting_os},
    host_hooks::home,
    office::{atomic_json, display_path, unique_id},
    quota::quota_time,
    sources::{Session, Transcript, now, read_json},
};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    fs,
    io::{self, Read},
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};
use std::collections::HashMap;

pub(crate) const ACCOUNT: &str = ".antigravity";
const PRESENCE_MS: u64 = 15 * 60_000;
const LEASE_MS: u64 = 45_000;
const QUOTA_MS: u64 = 7 * 24 * 60 * 60_000;
const RECORD_BYTES: u64 = 8_192;
const QUOTA_FILE: &str = "quota.json";
const TRANSCRIPT_BYTES: u64 = 4 * 1024 * 1024;

#[derive(Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Presence {
    id: String,
    cwd: String,
    state: AgentState,
    model: Option<String>,
    started_at: u64,
    changed_at: u64,
    #[serde(default)]
    managed: bool,
    /// Started by BitBuddies over ACP: it accepts messages and keeps its own transcript.
    #[serde(default)]
    acp: bool,
    /// Originally started outside BitBuddies and resumed over ACP so its brain transcript stays authoritative.
    #[serde(default)]
    external: bool,
}

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "snake_case")]
enum AgentState {
    Idle,
    Working,
    Waiting,
}

impl AgentState {
    fn status(self) -> &'static str {
        match self {
            Self::Idle => "idle",
            Self::Working => "working",
            Self::Waiting => "waiting",
        }
    }

    fn read(value: &Value) -> Option<Self> {
        Some(match value["agent_state"].as_str()? {
            "working" | "tool_use" => Self::Working,
            "reviewing" | "idle" | "error" => Self::Idle,
            _ => return None,
        })
        .map(|state| {
            if value["tool_confirmation_pending"] == true {
                Self::Waiting
            } else {
                state
            }
        })
    }
}

fn usage_dir(data: Option<&Path>) -> Option<PathBuf> {
    let configured = if data.is_some() {
        setting_os("BITBUDDIES_USAGE_DIR")
    } else {
        // The CLI can run from any project, so do not read that project's dotenv.
        std::env::var_os("BITBUDDIES_USAGE_DIR")
    };
    configured
        .map(PathBuf::from)
        .or_else(|| home().map(|home| home.join(".bitbuddies/usage")))
        .or_else(|| data.map(|data| data.join("usage")))
        .map(|root| root.join("antigravity"))
}

pub(crate) fn transcript_root(home: &Path) -> Option<PathBuf> {
    let path = home.canonicalize().ok()?;
    let expected = external::brain(&path);
    let root = expected.canonicalize().ok()?;
    (root.is_dir() && expected == root).then_some(root)
}

fn windows_status_command(exe: &str) -> String {
    windows_command(exe, "antigravity statusline")
}

/// `exe` followed by fixed `arguments` (plain words), runnable by Antigravity and Codex on Windows.
pub(crate) fn windows_command(exe: &str, arguments: &str) -> String {
    // The Antigravity Windows wrapper passes embedded quotes through cmd as escaped literals.
    if exe
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b':' | b'\\' | b'/' | b'.' | b'_' | b'-'))
    {
        return format!("{exe} {arguments}");
    }
    let exe = exe.replace('\'', "''");
    let command = format!(
        "$data = [Console]::In.ReadToEnd(); $OutputEncoding = [Text.UTF8Encoding]::new($false); $data | & '{exe}' {arguments}"
    );
    let utf16: Vec<u8> = command.encode_utf16().flat_map(u16::to_le_bytes).collect();
    format!(
        "powershell.exe -NoProfile -NonInteractive -EncodedCommand {}",
        STANDARD.encode(utf16),
    )
}

fn text(value: &Value, max: usize) -> Option<String> {
    let value = value.as_str()?;
    (!value.is_empty() && value.len() <= max && !value.chars().any(char::is_control))
        .then(|| value.to_owned())
}

fn valid_key(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= 128
        && key
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn absolute_cwd(cwd: &str) -> bool {
    let b = cwd.as_bytes();
    cwd.starts_with('/')
        || cwd.starts_with("\\\\")
        || matches!(b, [drive, b':', b'/' | b'\\', ..] if drive.is_ascii_alphabetic())
}

fn read_bucket(bucket: &Value) -> Option<Value> {
    if bucket["disabled"] == true {
        return None;
    }
    let fraction = bucket["remaining_fraction"]
        .as_f64()
        .filter(|v| (0.0..=1.0).contains(v))?;
    let mut reading = json!({"utilization": (1.0 - fraction) * 100.0});
    if let Some(reset) = quota_time(&bucket["reset_time"]).filter(|&reset| reset > 0) {
        reading["resetsAt"] = json!(reset);
    }
    Some(reading)
}

fn quota_window_slot(key: &str) -> Option<(String, &'static str)> {
    let lower = key.to_ascii_lowercase();
    for (suffix, window) in [
        ("-5h", "fiveHour"),
        ("_5h", "fiveHour"),
        ("-five-hour", "fiveHour"),
        ("_five_hour", "fiveHour"),
        ("-weekly", "sevenDay"),
        ("_weekly", "sevenDay"),
        ("-7d", "sevenDay"),
        ("_7d", "sevenDay"),
    ] {
        if let Some(prefix) = lower.strip_suffix(suffix)
            && !prefix.is_empty()
        {
            return Some((prefix.to_owned(), window));
        }
    }
    None
}

fn quota_group_meta(prefix: &str) -> (&'static str, String) {
    match prefix {
        "claude"
        | "claude-gpt"
        | "claude_gpt"
        | "claude-and-gpt"
        | "claude_and_gpt"
        | "3p"
        | "g3p"
        | "third-party"
        | "third_party"
        | "partner"
        | "external"
        | "non-gemini"
        | "non_gemini"
        | "other"
        | "anthropic"
        | "gpt" => ("claude", "Claude & GPT".to_owned()),
        _ => {
            let label = prefix
                .split(['-', '_'])
                .filter(|part| !part.is_empty())
                .map(|part| {
                    let mut chars = part.chars();
                    match chars.next() {
                        Some(first) => format!("{}{}", first.to_ascii_uppercase(), chars.as_str()),
                        None => String::new(),
                    }
                })
                .collect::<Vec<_>>()
                .join(" ");
            ("other", if label.is_empty() { "Other".to_owned() } else { label })
        }
    }
}

fn quota(input: &Value) -> Option<Value> {
    let buckets = input["quota"].as_object()?;
    let mut result = json!({"source":"antigravity","via":"tap"});
    let mut found = false;
    for (key, window) in [("gemini-weekly", "sevenDay"), ("gemini-5h", "fiveHour")] {
        if let Some(reading) = buckets.get(key).and_then(read_bucket) {
            result[window] = reading;
            found = true;
        }
    }
    let mut extra: std::collections::BTreeMap<String, (String, Option<Value>, Option<Value>)> =
        std::collections::BTreeMap::new();
    for (key, bucket) in buckets {
        let Some((prefix, window)) = quota_window_slot(key) else {
            continue;
        };
        if prefix == "gemini" {
            continue;
        }
        let Some(reading) = read_bucket(bucket) else {
            continue;
        };
        let (canonical_id, label) = quota_group_meta(&prefix);
        let id = if canonical_id == "other" {
            prefix
        } else {
            canonical_id.to_owned()
        };
        let entry = extra.entry(id).or_insert_with(|| (label, None, None));
        if window == "fiveHour" && entry.1.is_none() {
            entry.1 = Some(reading);
        } else if window == "sevenDay" && entry.2.is_none() {
            entry.2 = Some(reading);
        }
    }
    if !extra.is_empty() {
        let groups: Vec<Value> = extra
            .into_iter()
            .filter_map(|(id, (label, five, week))| {
                (five.is_some() || week.is_some()).then(|| {
                    let mut group = json!({"id":id,"label":label});
                    if let Some(reading) = five {
                        group["fiveHour"] = reading;
                    }
                    if let Some(reading) = week {
                        group["sevenDay"] = reading;
                    }
                    group
                })
            })
            .collect();
        if !groups.is_empty() {
            result["groups"] = json!(groups);
            found = true;
        }
    }
    found.then_some(result)
}

fn report(dir: &Path, input: &Value, at: u64, launcher: Option<&str>) -> io::Result<()> {
    if input["product"] != "antigravity" {
        return Ok(());
    }
    if let Some(usage) = quota(input) {
        let path = dir.join(QUOTA_FILE);
        let next = json!({"plan":text(&input["plan_tier"], 60),"usage":usage});
        if read_json(&path, RECORD_BYTES).as_ref() != Some(&next)
            || modified(&path).is_none_or(|last| at.saturating_sub(last) >= 60_000)
        {
            atomic_json(&path, &next)?;
        }
    }
    let key = launcher.filter(|id| valid_key(id));
    let Some(id) = input["conversation_id"].as_str().filter(|id| valid_key(id)) else {
        if let Some(key) = key
            && input["agent_state"] == "idle"
        {
            let _ = fs::remove_file(dir.join(format!("session-{key}.json")));
        }
        return Ok(());
    };
    let Some(state) = AgentState::read(input) else {
        return Ok(());
    };
    let Some(cwd) = text(&input["workspace"]["current_dir"], 4_096)
        .or_else(|| text(&input["cwd"], 4_096))
        .filter(|cwd| absolute_cwd(cwd))
    else {
        return Ok(());
    };
    let path = dir.join(format!("session-{}.json", key.unwrap_or(id)));
    let previous = read_json(&path, RECORD_BYTES)
        .and_then(|value| serde_json::from_value::<Presence>(value).ok())
        .filter(|value| {
            value.id == id
                && (key.is_some()
                    || modified(&path).is_some_and(|last| at.saturating_sub(last) < PRESENCE_MS))
        });
    let next = Presence {
        id: id.into(),
        cwd,
        state,
        model: text(&input["model"]["display_name"], 100)
            .or_else(|| text(&input["model"]["id"], 100)),
        started_at: previous.as_ref().map_or(at, |row| row.started_at),
        changed_at: previous
            .as_ref()
            .filter(|row| row.state == state)
            .map_or(at, |row| row.changed_at),
        managed: key.is_some(),
        acp: false,
        external: false,
    };
    if previous.as_ref() != Some(&next)
        || modified(&path).is_none_or(|last| at.saturating_sub(last) >= 30_000)
    {
        atomic_json(&path, &json!(next))?;
        if previous.is_none() {
            prune(&dir, at);
        }
    }
    Ok(())
}

fn modified(path: &Path) -> Option<u64> {
    let metadata = fs::symlink_metadata(path).ok()?;
    if !metadata.file_type().is_file() || metadata.len() > RECORD_BYTES {
        return None;
    }
    Some(
        metadata
            .modified()
            .ok()?
            .duration_since(UNIX_EPOCH)
            .ok()?
            .as_millis() as u64,
    )
}

pub(crate) fn sessions(config: &Config, at: u64) -> Vec<Session> {
    let Some(dir) = usage_dir(Some(&config.data)) else {
        return vec![];
    };
    let brain = if !config.terminal {
        None
    } else if config.docker {
        PathBuf::from(DOCKER_BRAIN).canonicalize().ok()
    } else {
        home().and_then(|home| transcript_root(&home))
    };
    read_sessions_with_brain(&dir, at, brain.as_deref())
}

#[cfg(test)]
fn read_sessions(dir: &Path, at: u64) -> Vec<Session> {
    read_sessions_with_brain(dir, at, None)
}

fn session_key(path: &Path) -> Option<&str> {
    path.file_name()?
        .to_str()?
        .strip_prefix("session-")?
        .strip_suffix(".json")
        .filter(|key| valid_key(key))
}

fn prune(dir: &Path, at: u64) {
    for entry in fs::read_dir(dir)
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
    {
        let path = entry.path();
        if session_key(&path).is_some_and(|key| {
            modified(&lease(dir, key)).is_none_or(|last| at.saturating_sub(last) >= LEASE_MS)
        }) && modified(&path).is_some_and(|last| at.saturating_sub(last) >= QUOTA_MS)
        {
            let _ = fs::remove_file(path);
        }
    }
}

fn lease(dir: &Path, key: &str) -> PathBuf {
    dir.join(format!("lease-{key}"))
}

pub(crate) struct ManagedPresence {
    done: Option<std::sync::mpsc::Sender<()>>,
    worker: Option<std::thread::JoinHandle<()>>,
}

impl ManagedPresence {
    pub(crate) fn start(key: String) -> Self {
        let Some(dir) = usage_dir(None) else {
            return Self {
                done: None,
                worker: None,
            };
        };
        let (done, stop) = std::sync::mpsc::channel();
        let worker = std::thread::spawn(move || {
            let lease = lease(&dir, &key);
            let _ = fs::create_dir_all(&dir);
            loop {
                let _ = fs::write(&lease, b"1");
                if stop.recv_timeout(std::time::Duration::from_secs(12))
                    != Err(std::sync::mpsc::RecvTimeoutError::Timeout)
                {
                    break;
                }
            }
            let _ = fs::remove_file(lease);
            let _ = fs::remove_file(dir.join(format!("session-{key}.json")));
        });
        Self {
            done: Some(done),
            worker: Some(worker),
        }
    }
}

impl Drop for ManagedPresence {
    fn drop(&mut self) {
        self.done.take();
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

pub(crate) fn managed_agent(config: &Config, key: &str, at: u64) -> Option<String> {
    if !valid_key(key) {
        return None;
    }
    let dir = usage_dir(Some(&config.data))?;
    if at.saturating_sub(modified(&lease(&dir, key))?) >= LEASE_MS {
        return None;
    }
    let row: Presence = serde_json::from_value(read_json(
        &dir.join(format!("session-{key}.json")),
        RECORD_BYTES,
    )?)
    .ok()?;
    (row.managed && valid_key(&row.id)).then(|| format!("{ACCOUNT}:{}", row.id))
}

fn active_presence(dir: &Path, at: u64) -> std::collections::BTreeMap<String, (u64, Presence, String)> {
    let mut current = std::collections::BTreeMap::new();
    for entry in fs::read_dir(dir)
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
    {
        let path = entry.path();
        let Some(key) = session_key(&path) else {
            continue;
        };
        let Some(last) = modified(&path) else {
            continue;
        };
        let Some(row) = read_json(&path, RECORD_BYTES)
            .and_then(|value| serde_json::from_value::<Presence>(value).ok())
            .filter(|row| valid_key(&row.id) && row.cwd.len() <= 4_096 && absolute_cwd(&row.cwd))
        else {
            continue;
        };
        let active = if row.managed {
            modified(&lease(dir, key))
                .is_some_and(|at_lease| at.saturating_sub(at_lease) < LEASE_MS)
        } else {
            at.saturating_sub(last) < PRESENCE_MS
        };
        if !active {
            continue;
        }
        if current.get(&row.id).is_none_or(|(seen, _, _)| last >= *seen) {
            current.insert(row.id.clone(), (last, row, key.to_owned()));
        }
    }
    current
}

fn read_sessions_with_brain(dir: &Path, at: u64, brain: Option<&Path>) -> Vec<Session> {
    active_presence(dir, at)
        .into_values()
        .map(|(last, row, key)| {
            let mut data = Transcript::default();
            data.cwd = row.cwd;
            data.status = row.state.status();
            data.start = row.started_at.min(last);
            data.status_since = row.changed_at.min(last);
            // A repeated status-line invocation is a presence refresh, not agent work.
            data.last = data.status_since;
            data.model = row.model;
            if let Some((input, output)) = brain.and_then(|brain| external::tokens(brain, &row.id)) {
                data.tokens_in = input;
                data.tokens_out = output;
            }
            let mut size = 0;
            if row.acp {
                data.acp = true;
                let external_log = row
                    .external
                    .then(|| brain.and_then(|brain| external::read(brain, &row.id, data.start)))
                    .flatten();
                if let Some((log, bytes)) = external_log {
                    data.entries = log["entries"].as_array().cloned().unwrap_or_default();
                    data.truncated = log["truncated"] == true;
                    data.title = text(&log["title"], 500);
                    size = bytes;
                }
                if let Some(log) = acp_transcript(&transcript_path(dir, &key)) {
                    if !row.external || data.entries.is_empty() {
                        data.entries = log["entries"].as_array().cloned().unwrap_or_default();
                        data.truncated = log["truncated"] == true;
                    }
                    data.skills = log["skills"].as_array().cloned().unwrap_or_default();
                    data.last_prompt = text(&log["prompt"], 200);
                    if let Some(paths) = log["changedFiles"].as_array() {
                        for path in paths.iter().take(12).rev().filter_map(Value::as_str) {
                            data.file_changes.record(&data.cwd, path);
                        }
                    }
                    if log["activity"].is_object() {
                        data.activities = vec![log["activity"].clone()];
                    }
                }
            } else if let Some((log, bytes)) = brain
                .and_then(|brain| external::read(brain, &row.id, data.start))
            {
                data.entries = log["entries"].as_array().cloned().unwrap_or_default();
                data.truncated = log["truncated"] == true;
                data.title = text(&log["title"], 500);
                size = bytes;
            }
            Session {
                account: ACCOUNT.into(),
                provider: Provider::Antigravity,
                agent: Some(format!("{ACCOUNT}:{}", row.id)),
                id: row.id,
                file: None,
                size,
                data,
            }
        })
        .collect()
}

fn transcript_path(dir: &Path, key: &str) -> PathBuf {
    dir.join(format!("transcript-{key}.json"))
}

/// Reads an ACP transcript, reusing the last parse while the file is unchanged.
fn acp_transcript(path: &Path) -> Option<Value> {
    static CACHE: LazyLock<Mutex<HashMap<PathBuf, (SystemTime, u64, Value)>>> =
        LazyLock::new(Mutex::default);
    let meta = fs::symlink_metadata(path)
        .ok()
        .filter(|meta| meta.is_file() && meta.len() <= TRANSCRIPT_BYTES)?;
    let stamp = (meta.modified().ok()?, meta.len());
    let mut cache = CACHE.lock().expect("transcript cache");
    if let Some((modified, len, value)) = cache.get(path)
        && (*modified, *len) == stamp
    {
        return Some(value.clone());
    }
    let value = read_json(path, TRANSCRIPT_BYTES)?;
    cache.retain(|known, _| known.exists());
    cache.insert(path.to_owned(), (stamp.0, stamp.1, value.clone()));
    Some(value)
}

/// Presence and transcript of a session that BitBuddies runs over ACP.
pub(crate) struct AcpRecord {
    dir: PathBuf,
    row: Presence,
    _lease: ManagedPresence,
}

impl AcpRecord {
    pub(crate) fn open(id: &str, cwd: &str, model: Option<String>) -> Option<Self> {
        Self::open_with_origin(id, cwd, model, false)
    }

    pub(crate) fn open_external(id: &str, cwd: &str, model: Option<String>) -> Option<Self> {
        Self::open_with_origin(id, cwd, model, true)
    }

    fn open_with_origin(id: &str, cwd: &str, model: Option<String>, external: bool) -> Option<Self> {
        if !valid_key(id) || !absolute_cwd(cwd) || cwd.len() > 4_096 {
            return None;
        }
        let dir = usage_dir(None)?;
        fs::create_dir_all(&dir).ok()?;
        let at = now();
        let record = Self {
            row: Presence {
                id: id.to_owned(),
                cwd: cwd.to_owned(),
                state: AgentState::Idle,
                model: model.filter(|model| !model.is_empty() && model.len() <= 100),
                started_at: at,
                changed_at: at,
                managed: true,
                acp: true,
                external,
            },
            _lease: ManagedPresence::start(id.to_owned()),
            dir,
        };
        record.write().ok()?;
        Some(record)
    }

    fn write(&self) -> io::Result<()> {
        atomic_json(
            &self.dir.join(format!("session-{}.json", self.row.id)),
            &json!(self.row),
        )
    }

    /// Records `idle`, `working` or `waiting`.
    pub(crate) fn state(&mut self, state: &str) {
        let state = match state {
            "working" => AgentState::Working,
            "waiting" => AgentState::Waiting,
            _ => AgentState::Idle,
        };
        if self.row.state != state {
            self.row.state = state;
            self.row.changed_at = now();
            let _ = self.write();
        }
    }

    /// Updates the displayed model name for the active ACP session.
    pub(crate) fn set_model(&mut self, model: Option<String>) {
        let next = model.filter(|model| !model.is_empty() && model.len() <= 100);
        if self.row.model != next {
            self.row.model = next;
            let _ = self.write();
        }
    }

    pub(crate) fn transcript(&self, value: &Value) -> io::Result<()> {
        atomic_json(&transcript_path(&self.dir, &self.row.id), value)
    }
}

pub(crate) fn session_turn_options(config: &Config, session_id: &str) -> Option<Value> {
    if !valid_key(session_id) {
        return None;
    }
    let dir = usage_dir(Some(&config.data))?;
    let log = acp_transcript(&transcript_path(&dir, session_id))?;
    let options = log.get("turnOptions")?;
    options["models"]
        .as_array()
        .is_some_and(|models| !models.is_empty())
        .then(|| options.clone())
}

pub(crate) fn cached_models(config: &Config) -> Option<(models::ModelCatalog, bool)> {
    let dir = usage_dir(Some(&config.data))?;
    models::read_cached(&dir, now())
}

pub(crate) async fn refresh_models(bin: &Path) -> Option<models::ModelCatalog> {
    let dir = usage_dir(None)?;
    models::refresh_from_cli(bin, &dir).await
}

pub(crate) fn spawn_models_refresh(bin: PathBuf) {
    static LAST_START: LazyLock<Mutex<u64>> = LazyLock::new(|| Mutex::new(0));
    let at = now();
    {
        let mut last = LAST_START.lock().expect("antigravity models refresh lock");
        if at.saturating_sub(*last) < 60_000 {
            return;
        }
        *last = at;
    }
    tokio::spawn(async move {
        let _ = refresh_models(&bin).await;
    });
}

impl Drop for AcpRecord {
    fn drop(&mut self) {
        let _ = fs::remove_file(transcript_path(&self.dir, &self.row.id));
    }
}

pub(crate) fn account(config: &Config, sessions: usize, at: u64) -> Option<Value> {
    let dir = usage_dir(Some(&config.data))?;
    let path = dir.join(QUOTA_FILE);
    let record = modified(&path)
        .filter(|last| at.saturating_sub(*last) < QUOTA_MS)
        .and_then(|last| read_json(&path, RECORD_BYTES).map(|row| (last, row)));
    if sessions == 0 && record.is_none() {
        return None;
    }
    let mut account = json!({
        "id":ACCOUNT,"provider":Provider::Antigravity.name(),"short":"G","name":"Antigravity",
        "color":crate::account_palette::antigravity(),"configDir":"","sessions":sessions,"usageStatus":"disabled"
    });
    if let Some((last, row)) = record {
        if let Some(plan) = text(&row["plan"], 60) {
            account["plan"] = json!(plan);
        }
        if let Some(mut usage) = row["usage"].as_object().cloned() {
            for window in ["fiveHour", "sevenDay"] {
                if let Some(obj) = usage.get_mut(window).and_then(Value::as_object_mut)
                    && obj.get("resetsAt").and_then(Value::as_u64) == Some(0)
                {
                    obj.remove("resetsAt");
                }
            }
            usage.retain(|key, window| {
                key == "groups"
                    || window["resetsAt"]
                        .as_u64()
                        .filter(|&reset| reset > 0)
                        .is_none_or(|reset| reset > at)
            });
            if let Some(groups) = usage.get_mut("groups").and_then(Value::as_array_mut) {
                groups.retain_mut(|group| {
                    let Some(obj) = group.as_object_mut() else {
                        return false;
                    };
                    for window in ["fiveHour", "sevenDay"] {
                        if let Some(win) = obj.get_mut(window).and_then(Value::as_object_mut)
                            && win.get("resetsAt").and_then(Value::as_u64) == Some(0)
                        {
                            win.remove("resetsAt");
                        }
                        if obj
                            .get(window)
                            .and_then(|w| w["resetsAt"].as_u64())
                            .is_some_and(|reset| reset > 0 && reset <= at)
                        {
                            obj.remove(window);
                        }
                    }
                    obj.contains_key("fiveHour") || obj.contains_key("sevenDay")
                });
                if groups.is_empty() {
                    usage.remove("groups");
                }
            }
            let has_groups = usage
                .get("groups")
                .and_then(Value::as_array)
                .is_some_and(|groups| !groups.is_empty());
            if usage.contains_key("fiveHour") || usage.contains_key("sevenDay") || has_groups {
                usage
                    .entry("source".to_owned())
                    .or_insert_with(|| json!("antigravity"));
                usage.insert("fetchedAt".into(), json!(last.min(at)));
                account["usageStatus"] = json!(if at.saturating_sub(last) > 30 * 60_000 {
                    "stale"
                } else {
                    "ok"
                });
                account["usage"] = json!(usage);
            }
        }
    }
    Some(account)
}

fn status_command(exe: &str) -> String {
    if cfg!(windows) {
        windows_status_command(exe)
    } else {
        format!("{} antigravity statusline", shell_words::quote(exe))
    }
}

fn is_bitbuddies_status_command(command: &str) -> bool {
    let trimmed = command.trim();
    if trimmed.ends_with(" antigravity statusline")
        && trimmed.to_ascii_lowercase().contains("bitbuddies")
    {
        return true;
    }
    if let Some(encoded) =
        trimmed.strip_prefix("powershell.exe -NoProfile -NonInteractive -EncodedCommand ")
        && let Ok(bytes) = STANDARD.decode(encoded.trim())
        && bytes.len().is_multiple_of(2)
    {
        let utf16: Vec<u16> = bytes
            .chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        if let Ok(decoded) = String::from_utf16(&utf16) {
            return decoded.ends_with(" antigravity statusline")
                && decoded.to_ascii_lowercase().contains("bitbuddies");
        }
    }
    false
}

#[derive(Debug, Eq, PartialEq)]
enum InstallOutcome {
    Installed,
    AlreadyInstalled,
    CustomCommand,
}

fn install_into(
    settings: &Path,
    exe: &str,
    backup_existing: bool,
) -> Result<InstallOutcome, Box<dyn std::error::Error>> {
    let prefix = status_command(exe);
    let mut config = match fs::read(settings) {
        Ok(bytes) => serde_json::from_slice::<Value>(&bytes)?,
        Err(error) if error.kind() == io::ErrorKind::NotFound => json!({}),
        Err(error) => return Err(error.into()),
    };
    if !config.is_object() {
        return Err("Antigravity settings must be a JSON object.".into());
    }
    let line = &config["statusLine"];
    if line["command"].as_str() == Some(&prefix) && line["enabled"] != false {
        return Ok(InstallOutcome::AlreadyInstalled);
    }
    let existing_is_bitbuddies = line["command"]
        .as_str()
        .is_some_and(|command| command == prefix || is_bitbuddies_status_command(command));
    if line["command"].as_str().is_some() && !existing_is_bitbuddies {
        return Ok(InstallOutcome::CustomCommand);
    }
    if backup_existing && settings.is_file() && !existing_is_bitbuddies {
        fs::copy(
            settings,
            settings.with_extension(format!("json.{}.bak", unique_id())),
        )?;
    }
    let stack = line["stack_with_default"].as_bool().unwrap_or(true);
    config["statusLine"] = json!({
        "type": "command",
        "command": prefix,
        "enabled": true,
        "stack_with_default": stack,
    });
    atomic_json(settings, &config)?;
    Ok(InstallOutcome::Installed)
}

const HOOK_NAME: &str = "bitbuddies";
const HOOK_COMMAND: &str = "bitbuddies-antigravity-hook";
const HOOK_CONFIG: &str = ".bitbuddies/antigravity-hook.json";

/// Stores the active BitBuddies port for the Antigravity hook, matching Codex's hook config.
fn write_hook_config(path: &Path, port: u16) -> Result<(), Box<dyn std::error::Error>> {
    let mut config = match fs::read(path) {
        Ok(bytes) => {
            let text = bytes.strip_prefix("\u{feff}".as_bytes()).unwrap_or(&bytes);
            serde_json::from_slice::<Value>(text).unwrap_or_else(|_| json!({}))
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => json!({}),
        Err(error) => return Err(error.into()),
    };
    if !config.is_object() {
        config = json!({});
    }
    if config["port"] == json!(port) {
        return Ok(());
    }
    config["port"] = json!(port);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    atomic_json(path, &config)?;
    Ok(())
}

/// The named hook BitBuddies keeps in the shared `~/.gemini/config/hooks.json`.
fn hook_spec(exe: &str) -> Value {
    let command = if cfg!(windows) {
        windows_command(exe, HOOK_COMMAND)
    } else {
        format!("{} {HOOK_COMMAND}", shell_words::quote(exe))
    };
    // Questions wait for an answer in the office; the message checks must stay quick.
    json!({
        "SessionStart": [{"type": "command", "command": command, "timeout": 5}],
        "PreToolUse": [{"matcher": questions::TOOL, "hooks": [{"type": "command", "command": command, "timeout": 86_430}]}],
        "PreInvocation": [{"type": "command", "command": command, "timeout": 5}],
        "Stop": [{"type": "command", "command": command, "timeout": 5}],
    })
}

/// Adds or updates the BitBuddies entry and leaves every other named hook as it was.
fn install_hooks_into(path: &Path, exe: &str) -> Result<bool, Box<dyn std::error::Error>> {
    let mut hooks = match fs::read(path) {
        Ok(bytes) => {
            let text = bytes.strip_prefix("\u{feff}".as_bytes()).unwrap_or(&bytes);
            serde_json::from_slice::<Value>(text)?
        }
        Err(error) if error.kind() == io::ErrorKind::NotFound => json!({}),
        Err(error) => return Err(error.into()),
    };
    let Some(entries) = hooks.as_object_mut() else {
        return Err("Antigravity hooks.json must be a JSON object.".into());
    };
    let wanted = hook_spec(exe);
    let current = entries.get(HOOK_NAME);
    // Someone who disabled the entry keeps it disabled.
    if current.is_some_and(|entry| entry["enabled"] == false) || current == Some(&wanted) {
        return Ok(false);
    }
    entries.insert(HOOK_NAME.into(), wanted);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    atomic_json(path, &hooks)?;
    Ok(true)
}

/// Ensures the BitBuddies status-line reporter and hooks are configured when Antigravity CLI is present on the host.
pub(crate) fn ensure_installed(port: u16) {
    let Some(home) = home() else {
        return;
    };
    let cli_dir = home.join(".gemini/antigravity-cli");
    let has_antigravity = cli_dir.is_dir()
        || crate::config::executable("BITBUDDIES_ANTIGRAVITY_BIN", "agy").is_some();
    if !has_antigravity {
        return;
    }
    let Ok(exe) = crate::host_install::binary() else {
        return;
    };
    match install_hooks_into(&home.join(".gemini/config/hooks.json"), &display_path(&exe)) {
        Ok(true) => println!(
            "BitBuddies can now send messages and questions to Antigravity CLI. Restart Antigravity CLI if it is already open."
        ),
        Ok(false) => {}
        Err(error) => eprintln!("Antigravity hooks: {error}"),
    }
    if let Err(error) = write_hook_config(&home.join(HOOK_CONFIG), port) {
        eprintln!("Antigravity hook config: {error}");
    }
    let settings = cli_dir.join("settings.json");
    match install_into(&settings, &display_path(&exe), true) {
        Ok(InstallOutcome::Installed) => {
            println!(
                "BitBuddies connected to Antigravity CLI. Restart Antigravity CLI if it is already open."
            );
        }
        Ok(InstallOutcome::AlreadyInstalled | InstallOutcome::CustomCommand) => {}
        Err(error) => {
            eprintln!("Antigravity status line: {error}");
        }
    }
}

pub(crate) fn run(args: impl Iterator<Item = String>) -> Result<(), Box<dyn std::error::Error>> {
    let mut args = args;
    match args.next().as_deref() {
        Some("statusline") => {
            let mut input = Vec::new();
            if io::stdin()
                .lock()
                .take(256 * 1024)
                .read_to_end(&mut input)
                .is_ok()
                && let Ok(value) = serde_json::from_slice::<Value>(&input)
                && let Some(dir) = usage_dir(None)
            {
                let key = std::env::var("BITBUDDIES_ANTIGRAVITY_LAUNCH").ok();
                let _ = report(&dir, &value, now(), key.as_deref());
            }
            Ok(())
        }
        Some("launch") => {
            let cli = args
                .next()
                .ok_or("Pass the Antigravity CLI executable after launch.")?;
            let key = unique_id();
            let dir = usage_dir(None);
            let lease_file = dir.as_ref().map(|dir| lease(dir, &key));
            let touch = move || {
                if let Some(file) = &lease_file {
                    if let Some(dir) = file.parent() {
                        let _ = fs::create_dir_all(dir);
                    }
                    let _ = fs::write(file, b"1");
                }
            };
            touch();
            let status = std::thread::scope(|scope| {
                let (done, stop) = std::sync::mpsc::channel::<()>();
                scope.spawn(move || {
                    while stop.recv_timeout(std::time::Duration::from_secs(12))
                        == Err(std::sync::mpsc::RecvTimeoutError::Timeout)
                    {
                        touch();
                    }
                });
                let status = std::process::Command::new(cli)
                    .args(args)
                    .env("BITBUDDIES_ANTIGRAVITY_LAUNCH", &key)
                    .status();
                drop(done);
                status
            });
            if let Some(dir) = dir {
                let _ = fs::remove_file(lease(&dir, &key));
                let _ = fs::remove_file(dir.join(format!("session-{key}.json")));
            }
            std::process::exit(status?.code().unwrap_or(1));
        }
        Some("install") => {
            let home = home().ok_or("Could not find the user home directory.")?;
            let settings = home.join(".gemini/antigravity-cli/settings.json");
            let exe = display_path(&crate::host_install::binary()?);
            let port = crate::config::setting("BITBUDDIES_PORT")
                .ok()
                .and_then(|value| value.trim().parse::<u16>().ok())
                .filter(|&port| port != 0)
                .unwrap_or(4747);
            if install_hooks_into(&home.join(".gemini/config/hooks.json"), &exe)? {
                println!(
                    "BitBuddies can now send messages and questions to Antigravity CLI. Restart Antigravity CLI if it is already open."
                );
            }
            write_hook_config(&home.join(HOOK_CONFIG), port)?;
            match install_into(&settings, &exe, true)? {
                InstallOutcome::AlreadyInstalled => {
                    println!("BitBuddies is already connected to Antigravity CLI.");
                }
                InstallOutcome::CustomCommand => {
                    return Err("Antigravity has a custom status-line command. Keep it or remove it before installing BitBuddies.".into());
                }
                InstallOutcome::Installed => {
                    println!("BitBuddies status line installed. Restart Antigravity CLI to connect.");
                }
            }
            Ok(())
        }
        _ => Err("Usage: bitbuddies-backend antigravity install | statusline | launch".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_reporter_command_avoids_literal_quotes() {
        assert_eq!(
            windows_status_command(r"C:\Tools\bitbuddies-backend.exe"),
            r"C:\Tools\bitbuddies-backend.exe antigravity statusline"
        );
        let command = windows_status_command(r"C:\My Tools\bitbuddies-backend.exe");
        assert!(command.starts_with("powershell.exe -NoProfile -NonInteractive -EncodedCommand "));
        assert!(!command.contains('"'));
    }

    #[test]
    fn hooks_install_keeps_other_entries_and_a_disabled_bitbuddies_entry() {
        let dir = std::env::temp_dir().join(format!("bitbuddies-agy-hooks-{}", unique_id()));
        let path = dir.join("config/hooks.json");
        let result = std::panic::catch_unwind(|| {
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, "\u{feff}{\"lint\":{\"Stop\":[]}}").unwrap();
            assert!(install_hooks_into(&path, "/opt/bitbuddies").unwrap());
            let saved: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
            assert_eq!(saved["lint"], json!({"Stop":[]}));
            assert_eq!(saved["bitbuddies"]["PreToolUse"][0]["matcher"], "ask_question");
            assert!(!install_hooks_into(&path, "/opt/bitbuddies").unwrap());
            let mut disabled = saved.clone();
            disabled["bitbuddies"]["enabled"] = json!(false);
            fs::write(&path, disabled.to_string()).unwrap();
            assert!(!install_hooks_into(&path, "/opt/other").unwrap());
        });
        let _ = fs::remove_dir_all(&dir);
        result.unwrap();
    }

    #[test]
    fn hook_config_records_active_port_and_preserves_other_fields() {
        let dir = std::env::temp_dir().join(format!("bitbuddies-agy-port-{}", unique_id()));
        let path = dir.join(".bitbuddies/antigravity-hook.json");
        let result = std::panic::catch_unwind(|| {
            write_hook_config(&path, 5847).unwrap();
            let saved: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
            assert_eq!(saved["port"], json!(5847));
            fs::write(&path, r#"{"extra":true,"port":4747}"#).unwrap();
            write_hook_config(&path, 5847).unwrap();
            let updated: Value = serde_json::from_slice(&fs::read(&path).unwrap()).unwrap();
            assert_eq!(updated, json!({"extra": true, "port": 5847}));
        });
        let _ = fs::remove_dir_all(&dir);
        result.unwrap();
    }

    #[test]
    fn reads_an_external_session_adopted_over_acp_without_losing_brain_history() {
        let root = std::env::temp_dir().join(format!("bitbuddies-agy-adopted-{}", unique_id()));
        fs::create_dir(&root).unwrap();
        let result = std::panic::catch_unwind(|| {
            let dir = root.join("usage");
            fs::create_dir(&dir).unwrap();
            let brain = root.join("brain");
            let id = "adopted-ext";
            let logs = brain.join(id).join(".system_generated").join("logs");
            fs::create_dir_all(&logs).unwrap();
            fs::write(logs.join("transcript.jsonl"), concat!(
                r#"{"step_index":1,"type":"USER_INPUT","source":"USER_EXPLICIT","content":"Earlier terminal message"}"#, "\n",
                r#"{"step_index":2,"type":"PLANNER_RESPONSE","source":"MODEL","content":"Earlier reply","input_tokens":25000,"cache_read_tokens":400000,"output_tokens":153}"#, "\n"
            )).unwrap();
            let row = json!({
                "id": id, "cwd": "C:/Projects/bitbuddies", "state": "working", "model": "Gemini",
                "startedAt": 1, "changedAt": 2, "managed": true, "acp": true, "external": true
            });
            fs::write(dir.join(format!("session-{id}.json")), row.to_string()).unwrap();
            fs::write(lease(&dir, id), b"1").unwrap();
            let acp_log = json!({
                "entries": [{"kind": "user", "id": "u1", "at": 3, "text": "Only ACP delta"}],
                "skills": [{"id": "fix", "name": "fix"}],
                "prompt": "Follow up",
                "activity": {"id": "a1", "kind": "prompt", "icon": "💬", "text": "Follow up", "at": 3}
            });
            fs::write(transcript_path(&dir, id), acp_log.to_string()).unwrap();

            let brain = brain.canonicalize().unwrap();
            let sessions = read_sessions_with_brain(&dir, now(), Some(&brain));
            assert_eq!(sessions.len(), 1);
            assert!(sessions[0].data.acp);
            assert_eq!(sessions[0].data.entries.len(), 2);
            assert_eq!(sessions[0].data.entries[0]["text"], "Earlier terminal message");
            assert_eq!((sessions[0].data.tokens_in, sessions[0].data.tokens_out), (425_000, 153));
            assert_eq!(sessions[0].data.skills.len(), 1);
            assert_eq!(sessions[0].data.last_prompt.as_deref(), Some("Follow up"));
            assert_eq!(sessions[0].data.activities.len(), 1);
        });
        let _ = fs::remove_dir_all(&root);
        result.unwrap();
    }

    #[test]
    fn reports_only_session_metadata_and_tracks_a_managed_session_until_its_lease_ends() {
        let dir = std::env::temp_dir().join(format!("bitbuddies-antigravity-{}", unique_id()));
        fs::create_dir(&dir).unwrap();
        let result = std::panic::catch_unwind(|| {
            let at = now();
            let mut input = json!({
                "product":"antigravity","conversation_id":"first-session","cwd":"C:/Projects/bitbuddies",
                "agent_state":"working","model":{"display_name":"Gemini"},
                "email":"personal@example.test","conversation_title":"private prompt",
                "transcript_path":"C:/private/conversation.jsonl"
            });
            let key = "test-launch";
            let path = dir.join("session-test-launch.json");
            let pulse = lease(&dir, key);
            fs::write(&pulse, b"1").unwrap();
            report(&dir, &input, at, Some(key)).unwrap();
            let stored = fs::read_to_string(&path).unwrap();
            assert!(!stored.contains("private") && !stored.contains("example.test"));
            let working = read_sessions(&dir, at).pop().unwrap();
            assert_eq!(working.provider, Provider::Antigravity);
            assert_eq!(working.data.cwd, "C:/Projects/bitbuddies");
            assert_eq!(working.data.status, "working");
            assert!(working.file.is_none());
            input["tool_confirmation_pending"] = json!(true);
            report(&dir, &input, now(), Some(key)).unwrap();
            assert_eq!(read_sessions(&dir, now())[0].data.status, "waiting");
            input["agent_state"] = json!("idle");
            input["tool_confirmation_pending"] = json!(false);
            input["conversation_id"] = json!("second-session");
            report(&dir, &input, now(), Some(key)).unwrap();
            let idle = read_sessions(&dir, now());
            assert_eq!(idle.len(), 1);
            assert_eq!(idle[0].id, "second-session");
            assert_eq!(idle[0].data.status, "idle");
            fs::remove_file(pulse).unwrap();
            assert!(read_sessions(&dir, now()).is_empty());
        });
        fs::remove_file(dir.join("session-test-launch.json")).unwrap();
        fs::remove_dir(dir).unwrap();
        if let Err(failure) = result {
            std::panic::resume_unwind(failure)
        }
    }

    #[test]
    fn reads_an_acp_session_with_its_transcript_while_the_lease_lasts() {
        let dir = std::env::temp_dir().join(format!("bitbuddies-acp-{}", unique_id()));
        fs::create_dir(&dir).unwrap();
        let result = std::panic::catch_unwind(|| {
            let key = "acp-session";
            let row = json!({"id":key,"cwd":"C:/Projects/bitbuddies","state":"working","model":null,
                "startedAt":1,"changedAt":2,"managed":true,"acp":true});
            fs::write(dir.join(format!("session-{key}.json")), row.to_string()).unwrap();
            fs::write(lease(&dir, key), b"1").unwrap();
            let log = json!({"entries":[{"kind":"user","id":"user-1","at":1,"text":"Hello"}],
                "changedFiles":["src/edited.txt","tests/edited.txt","../outside.txt"],
                "truncated":false,"prompt":"Hello","activity":{"id":"user-1","kind":"prompt","icon":"💬","text":"New instruction","at":1}});
            fs::write(transcript_path(&dir, key), log.to_string()).unwrap();
            let session = read_sessions(&dir, now()).pop().unwrap();
            assert!(session.data.acp);
            assert_eq!(session.data.status, "working");
            assert_eq!(session.data.entries.len(), 1);
            assert_eq!(session.data.last_prompt.as_deref(), Some("Hello"));
            assert_eq!(session.data.activities[0]["kind"], "prompt");
            assert_eq!(session.history()["changedFiles"], json!(["src/edited.txt", "tests/edited.txt"]));
            fs::remove_file(lease(&dir, key)).unwrap();
            assert!(read_sessions(&dir, now()).is_empty());
        });
        let _ = fs::remove_dir_all(&dir);
        if let Err(failure) = result {
            std::panic::resume_unwind(failure)
        }
    }

    #[test]
    fn reads_only_the_matching_active_external_conversation() {
        let root = std::env::temp_dir().join(format!("bitbuddies-agy-chat-{}", unique_id()));
        fs::create_dir(&root).unwrap();
        let result = std::panic::catch_unwind(|| {
            let dir = root.join("usage");
            fs::create_dir(&dir).unwrap();
            let brain = root.join("brain");
            let id = "external-test";
            let logs = brain.join(id).join(".system_generated").join("logs");
            fs::create_dir_all(&logs).unwrap();
            fs::write(logs.join("transcript.jsonl"), concat!(
                r#"{"step_index":1,"type":"USER_INPUT","source":"USER_EXPLICIT","content":"Hello"}"#, "\n",
                r#"{"step_index":2,"type":"PLANNER_RESPONSE","source":"MODEL","content":"Hi","input_tokens":100,"cache_read_tokens":300,"output_tokens":7}"#, "\n"
            )).unwrap();
            let at = now();
            report(&dir, &json!({
                "product":"antigravity","conversation_id":id,"cwd":"C:/Projects/bitbuddies",
                "agent_state":"idle","transcript_path":"C:/private/other-conversation.jsonl"
            }), at, None).unwrap();

            let brain = brain.canonicalize().unwrap();
            let sessions = read_sessions_with_brain(&dir, at, Some(&brain));
            assert_eq!(sessions.len(), 1);
            assert_eq!(sessions[0].agent.as_deref(), Some(".antigravity:external-test"));
            assert_eq!(sessions[0].data.entries[1]["text"], "Hi");
            assert_eq!(sessions[0].title().map(String::as_str), Some("Hello"));
            assert_eq!((sessions[0].data.tokens_in, sessions[0].data.tokens_out), (400, 7));
            assert!(!sessions[0].data.acp);

            use std::io::Write;
            let mut transcript = fs::OpenOptions::new()
                .append(true)
                .open(logs.join("transcript.jsonl"))
                .unwrap();
            writeln!(
                transcript,
                r#"{{"step_index":3,"type":"USER_INPUT","source":"USER_EXPLICIT","content":"Next"}}"#
            ).unwrap();
            writeln!(
                transcript,
                r#"{{"step_index":4,"type":"PLANNER_RESPONSE","source":"MODEL","content":"Next reply","input_tokens":120,"output_tokens":8}}"#
            ).unwrap();
            drop(transcript);
            let updated = read_sessions_with_brain(&dir, at, Some(&brain));
            assert_eq!(updated[0].data.entries[2]["text"], "Next");
            assert_eq!((updated[0].data.tokens_in, updated[0].data.tokens_out), (520, 15));

            assert!(read_sessions_with_brain(&dir, at + PRESENCE_MS + 5_000, Some(&brain)).is_empty());
        });
        fs::remove_dir_all(&root).unwrap();
        if let Err(failure) = result {
            std::panic::resume_unwind(failure)
        }
    }

    #[test]
    fn reports_gemini_and_claude_fractional_quota_windows() {
        let input = json!({"quota":{
            "gemini-weekly":{"remaining_fraction":0.75,"reset_time":"2026-12-05T00:00:00Z"},
            "gemini-5h":{"remaining_fraction":0.1,"disabled":true},
            "claude-weekly":{"remaining_fraction":0.6,"reset_time":"2026-12-06T00:00:00Z"},
            "claude-5h":{"remaining_fraction":1.0,"reset_time":"1970-01-01T00:00:00Z"},
            "claude":{"remaining_fraction":0.2},
            "credits":{"remaining_amount":20}
        }});
        let usage = quota(&input).unwrap();
        assert_eq!(usage["source"], "antigravity");
        assert_eq!(usage["sevenDay"]["utilization"], 25.0);
        assert_eq!(
            usage["sevenDay"]["resetsAt"],
            quota_time(&input["quota"]["gemini-weekly"]["reset_time"]).unwrap()
        );
        assert!(usage["fiveHour"].is_null());
        let groups = usage["groups"].as_array().unwrap();
        assert_eq!(groups.len(), 1);
        assert_eq!(groups[0]["id"], "claude");
        assert_eq!(groups[0]["label"], "Claude & GPT");
        assert_eq!(groups[0]["fiveHour"]["utilization"], 0.0);
        assert!(groups[0]["fiveHour"]["resetsAt"].is_null());
        assert_eq!(groups[0]["sevenDay"]["utilization"], 40.0);
        assert_eq!(
            groups[0]["sevenDay"]["resetsAt"],
            quota_time(&input["quota"]["claude-weekly"]["reset_time"]).unwrap()
        );
        assert!(quota(&json!({"quota":{"gemini-weekly":{"remaining_fraction":1.1}}})).is_none());
    }

    #[test]
    fn install_into_configures_reenables_updates_and_preserves_custom_commands() {
        let dir = std::env::temp_dir().join(format!("bitbuddies-agy-install-{}", unique_id()));
        fs::create_dir_all(&dir).unwrap();
        let result = std::panic::catch_unwind(|| {
            let settings = dir.join("settings.json");
            let first_exe = r"C:\Tools\v1\bitbuddies-backend.exe";
            let second_exe = r"C:\My Tools\v2\bitbuddies-backend.exe";

            assert_eq!(
                install_into(&settings, first_exe, true).unwrap(),
                InstallOutcome::Installed
            );
            assert_eq!(
                install_into(&settings, first_exe, true).unwrap(),
                InstallOutcome::AlreadyInstalled
            );

            // Re-enable when BitBuddies statusLine was disabled and migrate to a newer binary path.
            let mut disabled: Value =
                serde_json::from_str(&fs::read_to_string(&settings).unwrap()).unwrap();
            disabled["statusLine"]["enabled"] = json!(false);
            disabled["statusLine"]["stack_with_default"] = json!(false);
            fs::write(&settings, disabled.to_string()).unwrap();

            assert_eq!(
                install_into(&settings, second_exe, true).unwrap(),
                InstallOutcome::Installed
            );
            let updated: Value =
                serde_json::from_str(&fs::read_to_string(&settings).unwrap()).unwrap();
            assert_eq!(updated["statusLine"]["enabled"], true);
            assert_eq!(updated["statusLine"]["stack_with_default"], false);
            assert_eq!(
                updated["statusLine"]["command"].as_str().unwrap(),
                status_command(second_exe)
            );
            assert!(is_bitbuddies_status_command(
                updated["statusLine"]["command"].as_str().unwrap()
            ));

            // Keep third-party custom status-line commands untouched.
            let custom = json!({"statusLine":{"type":"command","command":"my-custom-statusline","enabled":true}});
            fs::write(&settings, custom.to_string()).unwrap();
            assert_eq!(
                install_into(&settings, second_exe, true).unwrap(),
                InstallOutcome::CustomCommand
            );
            let preserved: Value =
                serde_json::from_str(&fs::read_to_string(&settings).unwrap()).unwrap();
            assert_eq!(preserved["statusLine"]["command"], "my-custom-statusline");
        });
        let _ = fs::remove_dir_all(&dir);
        if let Err(failure) = result {
            std::panic::resume_unwind(failure)
        }
    }
}
