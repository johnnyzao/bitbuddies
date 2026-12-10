//! The MCP servers a session can reach, read from its provider's configuration.
//!
//! Runtime readings also carry a public state and tool names. Commands, arguments,
//! URLs, errors, schemas, headers and environment variables are never copied.

use crate::{
    api::{ApiError, ApiResult, App, error},
    config::Provider,
    office::{Office, path_key, str_at},
    remote,
    sources::{now, read_json},
};
use axum::{
    Extension, Json,
    extract::{Path as Route, State},
    http::{HeaderMap, StatusCode},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::{BTreeSet, HashMap},
    fs,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

/// Configuration is keyed by profile and project; runtime must be keyed by the exact thread.
pub(crate) type HostInventory = Mutex<Inventory>;
#[derive(Default)]
pub(crate) struct Inventory {
    configured: Option<(Instant, u64, HashMap<Target, Arc<Vec<Connector>>>)>,
    watched: HashMap<String, Instant>,
    runtime: HashMap<String, (Instant, u64, Vec<RuntimeServer>)>,
}
const HOST_REPORT_TTL: Duration = Duration::from_secs(60);
const RUNTIME_TTL: Duration = Duration::from_secs(25);
const WATCH_TTL: Duration = Duration::from_secs(40);

const CONFIG_LIMIT: u64 = 16 * 1024 * 1024;
const SMALL_LIMIT: u64 = 1024 * 1024;
pub(crate) const MAX_CONNECTORS: usize = 64;
pub(crate) const MAX_TARGETS: usize = 256;
pub(crate) const MAX_RUNTIME_THREADS: usize = 8;
const MAX_TOOL_NAMES: usize = 16;

/// The configuration a session reads: provider, profile folder on the host and project folder.
#[derive(Clone, Debug, Default, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub(crate) struct Target {
    pub provider: String,
    pub home: String,
    pub cwd: String,
}

impl Target {
    pub fn valid(&self) -> bool {
        matches!(self.provider.as_str(), "claude" | "codex" | "antigravity")
            && self.home.len() <= 1024
            && self.cwd.len() <= 1024
            && !self.home.contains('\0')
            && !self.cwd.contains('\0')
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Connector {
    pub name: String,
    /// `stdio`, `http`, `sse` or `ws`, when the configuration says.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub transport: Option<String>,
    /// `user` (every project), `local` (this project, private), `project` (shared file) or `plugin`.
    pub origin: String,
    /// The file name that declares it, never its full path.
    pub file: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plugin: Option<String>,
    pub enabled: bool,
}

impl Connector {
    pub fn valid(&self) -> bool {
        clean_name(&self.name).as_deref() == Some(self.name.as_str())
            && self.transport.as_deref().is_none_or(|transport| matches!(transport, "stdio" | "http" | "sse" | "ws"))
            && matches!(self.origin.as_str(), "user" | "local" | "project" | "plugin")
            && self.file.len() <= 40
            && self.plugin.as_deref().is_none_or(|plugin| clean_name(plugin).as_deref() == Some(plugin))
    }
}

fn clean_name(raw: &str) -> Option<String> {
    let name = raw.trim();
    ((1..=80).contains(&name.chars().count()) && !name.chars().any(char::is_control)).then(|| name.to_owned())
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum RuntimeState { Starting, Connected, AuthenticationRequired, Failed, Disabled }

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct RuntimeServer {
    name: String,
    state: RuntimeState,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    tool_count: Option<usize>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    tools: Vec<String>,
}

fn tool_name(name: &str) -> bool {
    (1..=128).contains(&name.len())
        && name.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-' | b'.'))
}

impl RuntimeServer {
    pub(crate) fn from_codex(row: &Value) -> Option<Self> {
        let name = clean_name(row["name"].as_str()?)?;
        let state = match row["runtimeStatus"].as_str()? {
            "starting" => RuntimeState::Starting,
            "connected" => RuntimeState::Connected,
            "authenticationRequired" => RuntimeState::AuthenticationRequired,
            "failed" => RuntimeState::Failed,
            "disabled" => RuntimeState::Disabled,
            _ => return None,
        };
        let catalog = (state == RuntimeState::Connected && row["toolsError"].is_null())
            .then(|| row["tools"].as_object()).flatten();
        Some(Self { name, state, tool_count: catalog.map(|tools| tools.len()),
            tools: catalog.into_iter().flat_map(|tools| tools.keys()).filter(|name| tool_name(name))
                .take(MAX_TOOL_NAMES).cloned().collect() })
    }

    fn valid(&self) -> bool {
        clean_name(&self.name).as_deref() == Some(self.name.as_str())
            && self.tools.len() <= MAX_TOOL_NAMES
            && self.tools.iter().all(|name| tool_name(name))
            && self.tool_count.is_none_or(|total| total >= self.tools.len() && self.state == RuntimeState::Connected)
            && (self.tool_count.is_some() || self.tools.is_empty())
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub(crate) struct ThreadRuntime {
    pub thread: String,
    pub servers: Vec<RuntimeServer>,
}

impl ThreadRuntime {
    fn valid(&self) -> bool {
        crate::codex_workspace::valid_thread(&self.thread) && self.servers.len() <= MAX_CONNECTORS
            && self.servers.iter().all(RuntimeServer::valid)
            && self.servers.iter().map(|server| &server.name).collect::<BTreeSet<_>>().len() == self.servers.len()
    }
}

impl Inventory {
    fn request(&mut self, thread: &str) {
        self.expire();
        if self.watched.len() < MAX_RUNTIME_THREADS || self.watched.contains_key(thread) {
            self.watched.insert(thread.to_owned(), Instant::now());
        }
    }

    fn expire(&mut self) {
        self.watched.retain(|_, at| at.elapsed() < WATCH_TTL);
        self.runtime.retain(|thread, (at, _, _)| at.elapsed() < RUNTIME_TTL && self.watched.contains_key(thread));
    }

    fn observe(&mut self, report: ThreadRuntime) {
        if self.watched.contains_key(&report.thread) {
            self.runtime.insert(report.thread, (Instant::now(), now(), report.servers));
        }
    }
}

fn reading(connectors: &[Connector], at: u64, runtime: Option<(u64, &[RuntimeServer])>) -> Value {
    let mut result = json!({"state":"ready","connectors":connectors,"readAt":at});
    if let Some((at, servers)) = runtime.filter(|(_, servers)| !servers.is_empty()) {
        result["runtime"] = json!({"readAt":at,"servers":servers});
    }
    result
}

pub(crate) fn collect(target: &Target) -> Vec<Connector> {
    let home = PathBuf::from(&target.home);
    let cwd = (!target.cwd.trim().is_empty()).then(|| PathBuf::from(&target.cwd));
    let mut connectors = match target.provider.as_str() {
        "claude" => claude(&home, cwd.as_deref()),
        "codex" => codex(&home, cwd.as_deref()),
        "antigravity" => antigravity(),
        _ => Vec::new(),
    };
    let mut seen = BTreeSet::new();
    connectors.retain(|connector| seen.insert((connector.origin.clone(), connector.plugin.clone(), connector.name.clone())));
    connectors.truncate(MAX_CONNECTORS);
    connectors
}

fn target(state: &App, office: &Office, id: &str) -> Option<Target> {
    let agent = office.agent(id)?;
    if agent["kind"] != "main" || matches!(str_at(agent, "status"), "offline" | "done") {
        return None;
    }
    let session = office
        .sessions
        .iter()
        .find(|session| session.agent.as_deref() == Some(id) && agent["sessionId"] == session.id)?;
    let home = match session.provider {
        Provider::Antigravity => String::new(),
        provider => state
            .config
            .profiles
            .iter()
            .find(|profile| profile.provider == provider && profile.id == session.account)?
            .host_path(),
    };
    Some(Target { provider: session.provider.name().to_owned(), home, cwd: session.data.cwd.clone() })
}

fn demo() -> Vec<Connector> {
    let connector = |name: &str, transport: &str, origin: &str, file: &str, enabled| Connector {
        name: name.into(),
        transport: Some(transport.into()),
        origin: origin.into(),
        file: file.into(),
        plugin: None,
        enabled,
    };
    vec![
        connector("browser", "stdio", "user", ".claude.json", true),
        connector("issues", "http", "project", ".mcp.json", true),
        connector("design-files", "http", "local", ".claude.json", false),
    ]
}

/// `GET /api/agents/{id}/connectors`: what the session's configuration declares, read now
/// outside Docker and from the host helper's last report inside it.
pub(crate) async fn for_agent(State(state): State<Arc<App>>, Route(id): Route<String>) -> ApiResult {
    if id.starts_with("demo:") {
        return Ok(Json(json!({"state":"ready","connectors":demo(),"readAt":now()})));
    }
    let (target, session_id) = {
        let office = state.office.lock().expect("office lock");
        let configuration = target(&state, &office, &id).ok_or_else(|| error(StatusCode::NOT_FOUND, "agent not found"))?;
        let thread = (configuration.provider == "codex").then(|| str_at(office.agent(&id).unwrap(), "sessionId"))
            .filter(|thread| crate::codex_workspace::valid_thread(thread)).map(str::to_owned);
        (configuration, thread)
    };
    if state.config.docker {
        let mut report = state.host_connectors.lock().expect("host connectors");
        if let Some(thread) = session_id.as_deref() { report.request(thread); }
        let runtime = session_id.as_ref().and_then(|thread| report.runtime.get(thread))
            .map(|(_, at, servers)| (*at, servers.as_slice()));
        let fresh = report.configured.as_ref().filter(|(at, _, _)| at.elapsed() < HOST_REPORT_TTL);
        return Ok(Json(match fresh.map(|(_, read_at, inventory)| (read_at, inventory.get(&target))) {
            Some((read_at, Some(connectors))) => reading(connectors, *read_at, runtime),
            _ if runtime.is_some() => reading(&[], now(), runtime),
            Some((_, None)) => json!({"state":"pending","connectors":[]}),
            None => json!({"state":"unavailable","connectors":[]}),
        }));
    }
    let connectors = tokio::task::spawn_blocking(move || collect(&target))
        .await
        .map_err(|_| error(StatusCode::INTERNAL_SERVER_ERROR, "could not read connectors"))?;
    let runtime = match session_id {
        Some(thread) => state.codex_processes.connector_readings(vec![thread]).await.pop(),
        None => None,
    };
    Ok(Json(reading(&connectors, now(), runtime.as_ref().map(|report| (now(), report.servers.as_slice())))))
}

#[derive(Deserialize)]
pub(crate) struct HostReport {
    #[serde(default)]
    reports: Vec<(Target, Vec<Connector>)>,
    #[serde(default)]
    runtime: Vec<ThreadRuntime>,
}

/// `POST /api/host/connectors`: the host helper sends what it read and learns what to read next.
pub(crate) async fn host_report(
    State(state): State<Arc<App>>,
    remote: Option<Extension<remote::Access>>,
    headers: HeaderMap,
    Json(body): Json<HostReport>,
) -> Result<Json<Value>, ApiError> {
    crate::api::host_helper_only(&state, remote.is_some(), &headers, "connectors")?;
    if body.reports.len() > MAX_TARGETS || body.runtime.len() > MAX_RUNTIME_THREADS
        || body.runtime.iter().any(|report| !report.valid())
        || body.reports.iter().any(|(target, connectors)| {
            !target.valid() || connectors.len() > MAX_CONNECTORS || connectors.iter().any(|connector| !connector.valid())
        })
    {
        return Err(crate::api::bad_input());
    }
    let targets: BTreeSet<Target> = {
        let office = state.office.lock().expect("office lock");
        office
            .snapshot["agents"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(|agent| target(&state, &office, str_at(agent, "id")))
            .take(MAX_TARGETS)
            .collect()
    };
    let mut host = state.host_connectors.lock().expect("host connectors");
    host.expire();
    if !body.reports.is_empty() {
        let inventory = body.reports.into_iter().map(|(target, connectors)| (target, Arc::new(connectors))).collect();
        host.configured = Some((Instant::now(), now(), inventory));
    }
    for report in body.runtime { host.observe(report); }
    let runtime_threads: BTreeSet<&str> = host.watched.keys().map(String::as_str).collect();
    Ok(Json(json!({"targets":targets,"runtimeThreads":runtime_threads})))
}

fn transport_of(entry: &serde_json::Value) -> Option<String> {
    match entry["type"].as_str() {
        Some(kind @ ("stdio" | "http" | "sse" | "ws")) => Some(kind.to_owned()),
        Some("streamable-http" | "streamableHttp") => Some("http".to_owned()),
        _ if entry.get("command").is_some() => Some("stdio".to_owned()),
        _ if entry.get("url").is_some() || entry.get("httpUrl").is_some() || entry.get("serverUrl").is_some() => Some("http".to_owned()),
        _ => None,
    }
}

fn json_servers(
    servers: &serde_json::Value,
    origin: &str,
    file: &str,
    plugin: Option<&str>,
    disabled: &dyn Fn(&str, &serde_json::Value) -> bool,
) -> Vec<Connector> {
    servers
        .as_object()
        .into_iter()
        .flatten()
        .filter(|(_, entry)| entry.is_object())
        .filter_map(|(name, entry)| {
            Some(Connector {
                name: clean_name(name)?,
                transport: transport_of(entry),
                origin: origin.to_owned(),
                file: file.to_owned(),
                plugin: plugin.map(str::to_owned),
                enabled: !disabled(name, entry),
            })
        })
        .collect()
}

fn strings(value: &serde_json::Value) -> BTreeSet<String> {
    value
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|item| item.as_str().map(str::to_owned))
        .collect()
}

/// Without `CLAUDE_CONFIG_DIR`, Claude Code reads `~/.claude.json`, beside `~/.claude`, even
/// when a stray copy sits inside the folder. Other profiles keep the file inside.
fn claude_state(home: &Path) -> Option<serde_json::Value> {
    let beside = home
        .file_name()
        .is_some_and(|name| name == ".claude")
        .then(|| home.parent().map(|parent| parent.join(".claude.json")))
        .flatten()
        .filter(|path| path.is_file());
    read_json(&beside.unwrap_or_else(|| home.join(".claude.json")), CONFIG_LIMIT)
}

/// The nearest `.mcp.json` from the session folder up to its repository root.
fn project_file(cwd: &Path, name: &str) -> Option<PathBuf> {
    for folder in cwd.ancestors().take(12) {
        let file = folder.join(name);
        if file.is_file() {
            return Some(file);
        }
        if folder.join(".git").exists() {
            break;
        }
    }
    None
}

fn claude(home: &Path, cwd: Option<&Path>) -> Vec<Connector> {
    let state = claude_state(home).unwrap_or_default();
    let project = cwd.and_then(|cwd| {
        let key = path_key(&cwd.to_string_lossy());
        state["projects"]
            .as_object()?
            .iter()
            .find(|(path, _)| path_key(path) == key)
            .map(|(_, project)| project.clone())
    });
    let project = project.unwrap_or_default();
    let switched_off = strings(&project["disabledMcpServers"]);
    let off = |name: &str, _: &serde_json::Value| switched_off.contains(name);
    let mut connectors = json_servers(&state["mcpServers"], "user", ".claude.json", None, &off);
    connectors.extend(json_servers(&project["mcpServers"], "local", ".claude.json", None, &off));
    if let Some(file) = cwd.and_then(|cwd| project_file(cwd, ".mcp.json")) {
        let rejected = strings(&project["disabledMcpjsonServers"]);
        let file = read_json(&file, SMALL_LIMIT).unwrap_or_default();
        connectors.extend(json_servers(&file["mcpServers"], "project", ".mcp.json", None, &|name, _| {
            rejected.contains(name) || switched_off.contains(name)
        }));
    }
    connectors.extend(claude_plugins(home, cwd, &switched_off));
    connectors
}

fn claude_plugins(home: &Path, cwd: Option<&Path>, switched_off: &BTreeSet<String>) -> Vec<Connector> {
    let enabled: BTreeSet<String> = read_json(&home.join("settings.json"), SMALL_LIMIT)
        .and_then(|settings| {
            Some(
                settings["enabledPlugins"]
                    .as_object()?
                    .iter()
                    .filter(|(_, on)| on.as_bool() == Some(true))
                    .map(|(id, _)| id.clone())
                    .collect(),
            )
        })
        .unwrap_or_default();
    let installed = read_json(&home.join("plugins/installed_plugins.json"), SMALL_LIMIT).unwrap_or_default();
    let cwd_key = cwd.map(|cwd| path_key(&cwd.to_string_lossy()));
    let mut connectors = Vec::new();
    for (id, installs) in installed["plugins"].as_object().into_iter().flatten() {
        if !enabled.contains(id) {
            continue;
        }
        let plugin = id.split('@').next().unwrap_or(id);
        let Some(install) = installs.as_array().into_iter().flatten().find(|install| {
            match install["scope"].as_str() {
                Some("user") | None => true,
                _ => install["projectPath"]
                    .as_str()
                    .is_some_and(|path| cwd_key.as_deref().is_some_and(|cwd| cwd.starts_with(&path_key(path)))),
            }
        }) else {
            continue;
        };
        let Some(root) = install["installPath"].as_str().map(PathBuf::from) else {
            continue;
        };
        let off = |name: &str, _: &serde_json::Value| {
            switched_off.contains(name) || switched_off.contains(&format!("plugin:{plugin}:{name}"))
        };
        let mut declared = Vec::new();
        if let Some(file) = read_json(&root.join(".mcp.json"), SMALL_LIMIT) {
            let servers = if file.get("mcpServers").is_some() { file["mcpServers"].clone() } else { file };
            declared.push(servers);
        }
        if let Some(manifest) = read_json(&root.join(".claude-plugin/plugin.json"), SMALL_LIMIT) {
            match &manifest["mcpServers"] {
                serde_json::Value::Object(_) => declared.push(manifest["mcpServers"].clone()),
                serde_json::Value::String(relative) if !relative.contains("..") => {
                    if let Some(file) = read_json(&root.join(relative.trim_start_matches("./")), SMALL_LIMIT) {
                        declared.push(if file.get("mcpServers").is_some() { file["mcpServers"].clone() } else { file });
                    }
                }
                _ => {}
            }
        }
        for servers in declared {
            connectors.extend(json_servers(&servers, "plugin", "plugin", Some(plugin), &off));
        }
    }
    connectors
}

fn codex(home: &Path, cwd: Option<&Path>) -> Vec<Connector> {
    let read = |path: &Path| {
        fs::metadata(path)
            .ok()
            .filter(|info| info.is_file() && info.len() <= SMALL_LIMIT)
            .and_then(|_| fs::read_to_string(path).ok())
    };
    let mut connectors = read(&home.join("config.toml"))
        .map(|text| toml_servers(&text, "user"))
        .unwrap_or_default();
    if let Some(file) = cwd.and_then(|cwd| project_file(cwd, ".codex/config.toml")) {
        connectors.extend(read(&file).map(|text| toml_servers(&text, "project")).unwrap_or_default());
    }
    connectors
}

fn antigravity() -> Vec<Connector> {
    let Some(home) = crate::host_hooks::home() else { return Vec::new() };
    let file = read_json(&home.join(".gemini/config/mcp_config.json"), SMALL_LIMIT).unwrap_or_default();
    json_servers(&file["mcpServers"], "user", "mcp_config.json", None, &|_, entry| entry["disabled"] == true)
}

/// Split a TOML dotted key, honouring quoted segments.
fn dotted(key: &str) -> Vec<String> {
    let mut parts = Vec::new();
    let mut current = String::new();
    let mut quote = None;
    for c in key.chars() {
        match (quote, c) {
            (None, '"' | '\'') => quote = Some(c),
            (Some(open), _) if c == open => quote = None,
            (None, '.') => parts.push(std::mem::take(&mut current).trim().to_owned()),
            (None, c) if c.is_whitespace() => {}
            _ => current.push(c),
        }
    }
    parts.push(current.trim().to_owned());
    parts
}

/// Reads `[mcp_servers.<name>]` tables and `[mcp_servers]` inline tables. Values other than
/// the transport keys and `enabled` are skipped without being stored.
fn toml_servers(text: &str, origin: &str) -> Vec<Connector> {
    let mut servers: Vec<Connector> = Vec::new();
    let mut current: Option<usize> = None;
    let mut inline_table = false;
    let entry = |servers: &mut Vec<Connector>, name: &str| -> Option<usize> {
        let name = clean_name(name)?;
        Some(servers.iter().position(|server| server.name == name).unwrap_or_else(|| {
            servers.push(Connector {
                name,
                transport: None,
                origin: origin.to_owned(),
                file: "config.toml".to_owned(),
                plugin: None,
                enabled: true,
            });
            servers.len() - 1
        }))
    };
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if let Some(header) = line.strip_prefix('[').filter(|_| !line.starts_with("[[")) {
            let header = header.split(']').next().unwrap_or_default();
            let parts = dotted(header);
            inline_table = parts.len() == 1 && parts[0] == "mcp_servers";
            current = None;
            if parts.len() >= 2 && parts[0] == "mcp_servers" {
                let index = entry(&mut servers, &parts[1]);
                if parts.len() == 2 {
                    current = index;
                }
            }
            continue;
        }
        let Some((key, value)) = line.split_once('=') else { continue };
        let key = dotted(key);
        let value = value.trim();
        if inline_table && key.len() == 1 && value.starts_with('{') {
            if let Some(index) = entry(&mut servers, &key[0]) {
                let fields: Vec<_> = value.trim_matches(['{', '}']).split(',').filter_map(|field| field.split_once('=')).map(|(k, v)| (k.trim().trim_matches('"').to_owned(), v.trim().to_owned())).collect();
                for (field, value) in fields {
                    apply(&mut servers[index], &field, &value);
                }
            }
        } else if let (Some(index), [field]) = (current, key.as_slice()) {
            apply(&mut servers[index], field, value);
        }
    }
    servers
}

fn apply(server: &mut Connector, field: &str, value: &str) {
    match field {
        "url" => server.transport = Some("http".to_owned()),
        "command" => server.transport = Some("stdio".to_owned()),
        "enabled" => server.enabled = !value.starts_with("false"),
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const SECRET: &str = "sk-live-do-not-leak";

    #[test]
    fn codex_runtime_exposes_only_known_states_and_public_tool_names() {
        let rows = [
            json!({"name":"good", "runtimeStatus":"connected", "httpUrl":SECRET,
                "tools":{"public_reader":{"description":SECRET,"inputSchema":{"secret":SECRET}},"https://s/?secret":{}}}),
            json!({"name":"bad", "runtimeStatus":"failed", "toolsError":SECRET, "tools":{"stale":{}}}),
            json!({"name":"off", "runtimeStatus":"disabled", "authStatus":"bearerToken"}),
            json!({"name":"waiting", "runtimeStatus":"starting"}),
            json!({"name":"external", "runtimeStatus":null, "tools":{"cached":{}}}),
        ];
        let servers: Vec<_> = rows.iter().filter_map(RuntimeServer::from_codex).collect();
        assert!(servers.iter().all(RuntimeServer::valid));
        assert_eq!(json!(servers), json!([
            {"name":"good","state":"connected","toolCount":2,"tools":["public_reader"]},
            {"name":"bad","state":"failed"},{"name":"off","state":"disabled"},{"name":"waiting","state":"starting"}
        ]));
    }

    #[test]
    fn reported_runtime_is_keyed_by_the_requested_thread_and_expires() {
        let one = "a0000000-0000-0000-0000-000000000001";
        let two = "a0000000-0000-0000-0000-000000000002";
        let reading = |thread: &str, state| ThreadRuntime { thread: thread.to_owned(), servers: vec![
            RuntimeServer { name: "same-project".into(), state, tool_count: None, tools: Vec::new() }
        ] };
        let mut inventory = Inventory::default();
        inventory.request(one);
        inventory.observe(reading(one, RuntimeState::Connected));
        inventory.observe(reading(two, RuntimeState::Failed));
        assert_eq!(inventory.runtime[one].2[0].state, RuntimeState::Connected);
        assert!(!inventory.runtime.contains_key(two));
        inventory.runtime.get_mut(one).unwrap().0 -= RUNTIME_TTL;
        inventory.expire();
        assert!(inventory.runtime.is_empty());
    }

    fn temp(label: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("bitbuddies-connectors-{label}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&root).unwrap();
        root
    }

    #[test]
    fn codex_tables_give_names_transport_and_state_only() {
        let text = format!(
            "model = \"x\"\n[mcp_servers.node_repl]\ncommand = \"node\"\nargs = [\"{SECRET}\"]\n\
             [mcp_servers.node_repl.env]\nTOKEN = \"{SECRET}\"\n[mcp_servers.\"chrome-devtools\"]\nurl = \"https://h/?k={SECRET}\"\n\
             enabled = false\n[mcp_servers.chrome-devtools.tools.click]\napproval = \"always\"\n\
             [mcp_servers.ghost.env]\nA = \"1\"\n[mcp_servers]\ninline = {{ command = \"x\", enabled = false }}\n[profile]\ncommand = \"no\"\n"
        );
        let servers = toml_servers(&text, "user");
        let view: Vec<_> = servers.iter().map(|s| (s.name.as_str(), s.transport.as_deref(), s.enabled)).collect();
        assert_eq!(
            view,
            [("node_repl", Some("stdio"), true), ("chrome-devtools", Some("http"), false), ("ghost", None, true), ("inline", Some("stdio"), false)]
        );
        assert!(!serde_json::to_string(&servers).unwrap().contains(SECRET));
    }

    #[test]
    fn claude_reads_user_local_project_and_plugin_servers_without_secrets() {
        let root = temp("claude");
        let home = root.join(".claude");
        let project = root.join("work/app");
        let plugin = root.join("plugin-cache/tools");
        fs::create_dir_all(&home).unwrap();
        fs::create_dir_all(project.join(".git")).unwrap();
        fs::create_dir_all(plugin.join(".claude-plugin")).unwrap();
        let project_key = project.to_string_lossy().replace('\\', "/");
        fs::write(
            root.join(".claude.json"),
            json!({
                "mcpServers": {"browser": {"type": "stdio", "command": "npx", "env": {"API_KEY": SECRET}}},
                "projects": {project_key: {
                    "mcpServers": {"db": {"url": format!("https://db/?token={SECRET}"), "headers": {"Authorization": SECRET}}},
                    "disabledMcpServers": ["browser"],
                    "disabledMcpjsonServers": ["shared-off"]
                }}
            })
            .to_string(),
        )
        .unwrap();
        // Claude Code ignores a copy inside the default profile folder.
        fs::write(home.join(".claude.json"), json!({"mcpServers": {"stray": {"command": "x"}}}).to_string()).unwrap();
        fs::write(
            project.join(".mcp.json"),
            json!({"mcpServers": {"shared": {"type": "sse", "url": "x"}, "shared-off": {"command": "y"}}}).to_string(),
        )
        .unwrap();
        fs::write(home.join("settings.json"), json!({"enabledPlugins": {"tools@market": true, "off@market": false}}).to_string()).unwrap();
        fs::create_dir_all(home.join("plugins")).unwrap();
        fs::write(
            home.join("plugins/installed_plugins.json"),
            json!({"plugins": {
                "tools@market": [{"scope": "user", "installPath": plugin.to_string_lossy()}],
                "off@market": [{"scope": "user", "installPath": plugin.to_string_lossy()}]
            }})
            .to_string(),
        )
        .unwrap();
        fs::write(plugin.join(".mcp.json"), json!({"search": {"command": "s", "env": {"K": SECRET}}}).to_string()).unwrap();
        let connectors = collect(&Target {
            provider: "claude".into(),
            home: home.to_string_lossy().into(),
            cwd: project.to_string_lossy().into(),
        });
        let view: Vec<_> = connectors
            .iter()
            .map(|c| (c.name.as_str(), c.origin.as_str(), c.transport.as_deref(), c.enabled, c.plugin.as_deref()))
            .collect();
        assert_eq!(
            view,
            [
                ("browser", "user", Some("stdio"), false, None),
                ("db", "local", Some("http"), true, None),
                ("shared", "project", Some("sse"), true, None),
                ("shared-off", "project", Some("stdio"), false, None),
                ("search", "plugin", Some("stdio"), true, Some("tools")),
            ]
        );
        let published = serde_json::to_string(&connectors).unwrap();
        assert!(!published.contains(SECRET) && !published.contains("npx") && !published.contains(&*root.to_string_lossy()));
        // A session in a subfolder still finds the project's `.mcp.json`, but not the folder's private servers.
        let nested = collect(&Target {
            provider: "claude".into(),
            home: home.to_string_lossy().into(),
            cwd: project.join("src").to_string_lossy().into(),
        });
        assert!(nested.iter().any(|c| c.name == "shared") && !nested.iter().any(|c| c.name == "db"));
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn reports_from_the_host_are_checked() {
        let good = Connector {
            name: "db".into(),
            transport: Some("http".into()),
            origin: "local".into(),
            file: ".claude.json".into(),
            plugin: None,
            enabled: true,
        };
        assert!(good.valid());
        assert!(!Connector { transport: Some("ftp".into()), ..good.clone() }.valid());
        assert!(!Connector { name: "a\nb".into(), ..good.clone() }.valid());
        assert!(!Connector { origin: "anywhere".into(), ..good }.valid());
    }
}
