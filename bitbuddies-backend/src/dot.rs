//! Requests that a person's Dot (ChatGPT) delegates to Codex through BitBuddies.
//!
//! The Dot reaches a small MCP endpoint at `/dot/mcp/{token}`. The token is issued once by
//! the local office and stored only as a SHA-256 digest. Each delegation opens a Project
//! Center tab, so Codex starts in the project folder chosen from the host catalog, and the
//! registry keeps the link between the request, the Dot, the project and the Codex session.
//! The office marks a session as requested by the Dot only when that link exists here.

use crate::{
    api::{ApiError, ApiResult, App, bad_input, error},
    codex_workspace::{self, Origin},
    office::atomic_json,
    sources::now,
};
use axum::{
    Json, Router,
    body::Bytes,
    extract::{DefaultBodyLimit, Path, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs,
    path::PathBuf,
    sync::Arc,
    time::Duration,
};
use subtle::ConstantTimeEq;

pub(crate) mod relay;
pub(crate) mod maintenance;

const KEEP: usize = 200;
const MAX_TASK: usize = 8_000;
const MAX_REPLY: usize = 6_000;
const MAX_BODY: usize = 32 * 1024;
const PER_HOUR: usize = 20;
const MAX_ACTIVE: usize = 3;
const THREAD_WAIT: Duration = Duration::from_secs(25);
const INTERRUPTED: &str = "The BitBuddies office restarted before this request finished. It was not repeated. Ask the person before submitting it again, and check for partial changes if the task could have changed anything.";
const PROTOCOLS: [&str; 3] = ["2025-03-26", "2025-06-18", "2025-11-25"];
const DEFAULT_TUNNEL: &str = "http://bitbuddies-dot-tunnel:2000";

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Link {
    id: String,
    dot: String,
    token_sha256: String,
    created_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    profile_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    relay_key: Option<String>,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
enum DotAppearance {
    Neutral,
    Salazar,
    Custom { body: DotBody },
    Imported { pixels: String, #[serde(default, skip_serializing_if = "Option::is_none")] body: Option<DotBody> },
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
struct DotBody {
    look: String,
    parts: crate::circuit::AppearanceParts,
}

impl DotBody {
    fn valid(&self) -> bool { matches!(self.look.as_str(), "f" | "m") && self.parts.valid() }
}

impl DotAppearance {
    fn valid(&self) -> bool {
        let pixels = match self {
            Self::Custom { body } => return body.valid(),
            Self::Imported { pixels, body } if body.as_ref().is_none_or(DotBody::valid) => pixels,
            Self::Imported { .. } => return false,
            _ => return true,
        };
        const SIZE: usize = 16 * 16 * 4;
        if pixels.len() != SIZE.div_ceil(3) * 4 {
            return false;
        }
        let Ok(raw) = STANDARD.decode(pixels) else { return false };
        let mut opaque = 0;
        raw.len() == SIZE && raw.chunks_exact(4).all(|p| {
            if p[3] == 255 { opaque += 1; true } else { p == [0, 0, 0, 0] }
        }) && opaque >= 4
    }
}

impl Link {
    fn appearance_key(&self) -> &str {
        self.profile_id.as_deref().unwrap_or("legacy-local")
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Request {
    pub(crate) id: String,
    link: String,
    pub(crate) dot: String,
    pub(crate) project: String,
    tab: String,
    #[serde(default)]
    thread: Option<String>,
    status: String,
    created_at: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    reply: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[derive(Default, Deserialize, Serialize)]
struct Store {
    link: Option<Link>,
    #[serde(default)]
    requests: Vec<Request>,
    #[serde(default)]
    appearances: HashMap<String, DotAppearance>,
}

impl Store {
    fn appearance(&self, link: &Link) -> DotAppearance {
        self.appearances.get(link.appearance_key()).filter(|style| style.valid()).cloned()
            .unwrap_or(if link.profile_id.is_some() { DotAppearance::Neutral } else { DotAppearance::Salazar })
    }
}

pub(crate) struct Registry {
    path: PathBuf,
    store: Store,
    /// Changes whenever the request links change, so the office can copy them once.
    revision: u64,
    pairing: Option<relay::Pending>,
    maintenance: Option<maintenance::Lease>,
    dirty: bool,
}

impl Registry {
    pub(crate) fn load(path: PathBuf) -> Self {
        let store = fs::read(&path)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        let mut registry = Self {
            path, store, revision: 1, pairing: None, maintenance: None, dirty: false,
        };
        for request in &mut registry.store.requests {
            if is_active(&request.status) {
                request.status = "interrupted".into();
                request.error = Some(INTERRUPTED.into());
                registry.dirty = true;
            }
        }
        registry
    }

    fn save(&mut self) -> Result<(), ApiError> {
        self.revision += 1;
        self.dirty = true;
        atomic_json(&self.path, &json!(self.store))
            .map_err(|_| error(StatusCode::INTERNAL_SERVER_ERROR, "could not save data"))?;
        self.dirty = false;
        Ok(())
    }

    fn link_for(&self, token: &str) -> Option<Link> {
        let link = self.store.link.as_ref()?;
        if link.relay_key.is_some() { return None; }
        let digest = digest(token);
        bool::from(digest.as_bytes().ct_eq(link.token_sha256.as_bytes())).then(|| link.clone())
    }

    /// The Dot request behind each Codex session, keyed by thread ID.
    pub(crate) fn origins(&self) -> HashMap<String, Value> {
        self.store
            .requests
            .iter()
            .filter_map(|request| {
                let origin = json!({"name": request.dot, "requestId": request.id});
                Some((request.thread.clone()?, origin))
            })
            .collect()
    }
}

fn digest(token: &str) -> String {
    Sha256::digest(token.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn random_hex(bytes: usize) -> String {
    let mut buffer = vec![0; bytes];
    getrandom::fill(&mut buffer).expect("system random source");
    buffer.iter().map(|byte| format!("{byte:02x}")).collect()
}

/// Refreshes active requests and retries disk writes before maintenance can proceed.
pub(crate) fn sync(app: &App) {
    let pending: Vec<(String, String)> = {
        let registry = app.dot.lock().expect("dot lock");
        registry
            .store
            .requests
            .iter()
            .filter(|request| !request.tab.is_empty() && is_active(&request.status))
            .map(|request| (request.id.clone(), request.tab.clone()))
            .collect()
    };
    for (id, tab) in pending {
        codex_workspace::sync_dot_tab(app, &id, &tab);
    }
    let mut registry = app.dot.lock().expect("dot lock");
    if registry.dirty {
        let _ = registry.save();
    }
    drop(registry);
    share(app);
}

/// Called with the workspace lock held, so a newer completion cannot be overwritten by a stale tab snapshot.
pub(crate) fn record_tab(app: &App, id: &str, tab: &str, state: Option<codex_workspace::TabState>) {
    let mut registry = app.dot.lock().expect("dot lock");
    let Some(request) = registry.store.requests.iter_mut()
        .find(|request| request.id == id && request.tab == tab && is_active(&request.status)) else { return };
    let (status, thread, reply, error) = match state {
        Some(state) => {
            let status = match (state.status, state.thread.is_some(), state.error.is_some()) {
                (_, _, true) | ("idle", false, _) => "failed",
                ("idle", true, _) => "completed",
                (status, _, _) => status,
            };
            let reply = (status == "completed").then_some(state.reply).flatten().map(bounded_reply);
            (status, state.thread, reply, state.error)
        }
        None => ("closed", None, None, Some("The Codex session was closed before the request finished. It was not repeated.".into())),
    };
    if request.status != status || (request.thread.is_none() && thread.is_some()) {
        request.status = status.into();
        if request.thread.is_none() { request.thread = thread; }
        request.reply = reply;
        request.error = error;
        let _ = registry.save();
    }
}

fn bounded_reply(mut text: String) -> String {
    if text.len() > MAX_REPLY {
        let mut end = MAX_REPLY - '…'.len_utf8();
        while !text.is_char_boundary(end) { end -= 1; }
        text.truncate(end);
        text.push('…');
    }
    text
}

/// Copies the request links into the office, which marks the agents in its snapshot.
/// The Dot and office locks are never held together.
fn share(app: &App) {
    let current = app.office.lock().expect("office lock").dot_revision;
    let (revision, origins) = {
        let registry = app.dot.lock().expect("dot lock");
        if current == registry.revision {
            return;
        }
        (registry.revision, registry.origins())
    };
    let mut office = app.office.lock().expect("office lock");
    if office.dot_revision < revision {
        office.dot_origins = origins;
        office.dot_revision = revision;
    }
}

fn is_active(status: &str) -> bool {
    matches!(status, "starting" | "working" | "queued" | "waiting" | "closing")
}

// --- Local office API -------------------------------------------------------------------

pub(crate) fn local_routes() -> Router<Arc<App>> {
    Router::new()
        .route("/api/dot", get(overview))
        .route("/api/dot/appearance", post(update_appearance).layer(DefaultBodyLimit::max(3 * 1024)))
        .merge(relay::routes())
        .route("/api/dot/link", post(create_link))
        .route("/api/dot/unlink", post(unlink))
}

async fn overview(State(app): State<Arc<App>>) -> ApiResult {
    sync(&app);
    let tunnel = tunnel_host(&app).await;
    let registry = app.dot.lock().expect("dot lock");
    let link = registry.store.link.as_ref();
    Ok(Json(json!({
        "linked": link.is_some(),
        "dot": link.map(|link| &link.dot),
        "linkedAt": link.map(|link| link.created_at),
        "appearanceBinding": link.map(|link| &link.id),
        "appearance": link.map(|link| registry.store.appearance(link)),
        "pairingAvailable": relay::configuration().is_some(),
        "pluginUrl": relay::plugin_url(),
        "connection": link.map(|link| if link.relay_key.is_some() { "paired" } else { "manual" }),
        "tunnel": tunnel,
        "requests": registry.store.requests.iter().rev().filter(|request| link.is_some_and(|link| request.link == link.id)).map(|request| json!({
            "requestId": request.id, "dot": request.dot, "project": request.project,
            "sessionId": request.thread, "tab": request.tab, "status": request.status,
            "createdAt": request.created_at,
        })).collect::<Vec<_>>(),
    })))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AppearanceBody {
    binding: String,
    appearance: DotAppearance,
}

async fn update_appearance(State(app): State<Arc<App>>, Json(body): Json<AppearanceBody>) -> ApiResult {
    let style = body.appearance;
    if !style.valid() {
        return Err(bad_input());
    }
    let mut registry = app.dot.lock().expect("dot lock");
    let link = registry.store.link.as_ref()
        .ok_or_else(|| error(StatusCode::CONFLICT, "no Dot connected"))?;
    if link.id != body.binding {
        return Err(error(StatusCode::CONFLICT, "Dot connection changed"));
    }
    let key = link.appearance_key().to_owned();
    let saved = registry.store.appearances.insert(key.clone(), style.clone());
    if let Err(failure) = registry.save() {
        if let Some(saved) = saved { registry.store.appearances.insert(key, saved); }
        else { registry.store.appearances.remove(&key); }
        return Err(failure);
    }
    Ok(Json(json!({"appearance": style})))
}

#[derive(Deserialize)]
struct LinkBody {
    dot: String,
}

async fn create_link(State(app): State<Arc<App>>, Json(body): Json<LinkBody>) -> ApiResult {
    let name = body.dot.trim();
    if name.is_empty() || name.chars().count() > 40 || name.chars().any(char::is_control) {
        return Err(bad_input());
    }
    let token = random_hex(32);
    let link = Link {
        id: random_hex(8),
        dot: name.to_owned(),
        token_sha256: digest(&token),
        created_at: now(),
        profile_id: None,
        relay_key: None,
    };
    {
        let mut registry = app.dot.lock().expect("dot lock");
        if registry.store.link.as_ref().is_some_and(|active| active.relay_key.is_some()) {
            return Err(error(StatusCode::CONFLICT, "disconnect the paired Dot first"));
        }
        if registry.store.link.is_none() {
            registry.store.appearances.entry("legacy-local".into()).or_insert(DotAppearance::Neutral);
        }
        registry.store.link = Some(link.clone());
        registry.save()?;
    }
    let path = format!("/dot/mcp/{token}");
    let tunnel = tunnel_host(&app).await;
    Ok(Json(json!({
        "dot": link.dot,
        "path": path,
        "connectorUrl": tunnel.map(|host| format!("https://{host}{path}")),
    })))
}

async fn unlink(State(app): State<Arc<App>>) -> ApiResult {
    relay::revoke(&app).await?;
    Ok(Json(json!({"linked": false})))
}

/// The public host name of the quick tunnel, read from the cloudflared metrics server.
async fn tunnel_host(app: &App) -> Option<String> {
    let base = std::env::var("BITBUDDIES_DOT_TUNNEL_METRICS")
        .ok()
        .or_else(|| app.config.docker.then(|| DEFAULT_TUNNEL.to_owned()))?;
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(2))
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .ok()?;
    let reply: Value = client
        .get(format!("{}/quicktunnel", base.trim_end_matches('/')))
        .send()
        .await
        .ok()?
        .json()
        .await
        .ok()?;
    let host = reply["hostname"].as_str()?.trim().to_ascii_lowercase();
    (host.ends_with(".trycloudflare.com")
        && host
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.'))
        .then_some(host)
}

// --- Public MCP endpoint ----------------------------------------------------------------

pub(crate) fn public_routes() -> Router<Arc<App>> {
    Router::new()
        .route("/dot/mcp/{token}", post(mcp).get(method_not_allowed))
        .layer(DefaultBodyLimit::max(MAX_BODY))
}

async fn method_not_allowed() -> Response {
    plain(StatusCode::METHOD_NOT_ALLOWED, json!({"error": "POST only"}))
}

fn plain(code: StatusCode, body: Value) -> Response {
    let mut response = (code, Json(body)).into_response();
    let headers = response.headers_mut();
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    headers.insert("referrer-policy", HeaderValue::from_static("no-referrer"));
    response
}

async fn mcp(
    State(app): State<Arc<App>>,
    Path(token): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let link = (token.len() == 64)
        .then(|| app.dot.lock().expect("dot lock").link_for(&token))
        .flatten();
    let Some(link) = link else {
        return plain(StatusCode::NOT_FOUND, json!({"error": "Not found"}));
    };
    if !headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| value.starts_with("application/json"))
    {
        return plain(StatusCode::UNSUPPORTED_MEDIA_TYPE, json!({"error": "Send JSON-RPC"}));
    }
    let Ok(call) = serde_json::from_slice::<Value>(&body) else {
        return plain(StatusCode::BAD_REQUEST, json!({"error": "Invalid JSON-RPC"}));
    };
    if call["jsonrpc"] != "2.0" || !call["method"].is_string() {
        return plain(StatusCode::BAD_REQUEST, json!({"error": "Invalid JSON-RPC"}));
    }
    let Some(id) = call.get("id").cloned().filter(|id| !id.is_null()) else {
        return StatusCode::ACCEPTED.into_response();
    };
    let reply = match dispatch(&app, &link, &call).await {
        Ok(result) => json!({"jsonrpc": "2.0", "id": id, "result": result}),
        Err((code, message)) => json!({"jsonrpc": "2.0", "id": id, "error": {"code": code, "message": message}}),
    };
    plain(StatusCode::OK, reply)
}

type RpcResult = Result<Value, (i32, &'static str)>;

async fn dispatch(app: &Arc<App>, link: &Link, call: &Value) -> RpcResult {
    let params = &call["params"];
    match call["method"].as_str().unwrap_or_default() {
        "initialize" => {
            let asked = params["protocolVersion"].as_str().unwrap_or_default();
            let version = PROTOCOLS.iter().find(|v| **v == asked).unwrap_or(&PROTOCOLS[2]);
            Ok(json!({
                "protocolVersion": version,
                "serverInfo": {"name": "bitbuddies-office", "version": env!("CARGO_PKG_VERSION")},
                "capabilities": {"tools": {}},
                "instructions": format!(
                    "This connector belongs to the Dot {} and to the person's BitBuddies office. \
                     When they ask you to have Codex work on one of their projects, call \
                     delegate_to_codex instead of editing files yourself. BitBuddies opens the \
                     Codex session in that project's folder and shows it in the project's room. \
                     Call get_delegation with the request_id to follow the session and read its result. \
                     If a request was interrupted, explain that the office restarted and ask the person \
                     whether to submit it again. Never repeat an interrupted request automatically.",
                    link.dot),
            }))
        }
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({"tools": tools(app)})),
        "tools/call" => {
            let arguments = &params["arguments"];
            let result = match params["name"].as_str().unwrap_or_default() {
                "delegate_to_codex" => delegate(app, link, arguments).await,
                "get_delegation" => follow(app, link, arguments),
                _ => return Err((-32602, "Unknown tool")),
            };
            Ok(match result {
                Ok(data) => json!({
                    "content": [{"type": "text", "text": data.to_string()}],
                    "structuredContent": data,
                }),
                Err(reason) => json!({"isError": true, "content": [{"type": "text", "text": reason}]}),
            })
        }
        _ => Err((-32601, "Method not found")),
    }
}

fn tools(app: &App) -> Value {
    let mut project = json!({"type": "string", "description": "Project folder name from the BitBuddies catalog."});
    if let Some(projects) = codex_workspace::projects(app).filter(|projects| !projects.is_empty()) {
        project["enum"] = json!(projects);
    }
    json!([
        {
            "name": "delegate_to_codex",
            "title": "Delegate to Codex in BitBuddies",
            "description": "Start a new local Codex session in one BitBuddies project with the person's task. \
                The session runs in that project's folder on their computer and appears in the project's \
                room in the BitBuddies office. Returns the request_id and the Codex session_id.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "project": project,
                    "task": {"type": "string", "description": "The task for Codex, as the person asked for it.", "maxLength": MAX_TASK},
                },
                "required": ["project", "task"],
                "additionalProperties": false,
            },
            "annotations": {"readOnlyHint": false, "destructiveHint": true, "idempotentHint": false, "openWorldHint": false},
        },
        {
            "name": "get_delegation",
            "title": "Follow a BitBuddies delegation",
            "description": "Read the status, Codex session_id and saved reply for a request. If interrupted, share the error and ask before submitting it again.",
            "inputSchema": {
                "type": "object",
                "properties": {"request_id": {"type": "string"}},
                "required": ["request_id"],
                "additionalProperties": false,
            },
            "annotations": {"readOnlyHint": true, "destructiveHint": false, "idempotentHint": true, "openWorldHint": false},
        },
    ])
}

async fn delegate(app: &Arc<App>, link: &Link, arguments: &Value) -> Result<Value, &'static str> {
    let project = arguments["project"].as_str().unwrap_or_default().trim();
    let task = arguments["task"].as_str().unwrap_or_default().trim();
    if task.is_empty() || task.len() > MAX_TASK || task.contains('\0') {
        return Err("The task must be between 1 and 8000 characters.");
    }
    let Some(projects) = codex_workspace::projects(app) else {
        return Err("Codex is not available in BitBuddies right now. Ask the person to open BitBuddies on their computer.");
    };
    if !projects.iter().any(|name| name == project) {
        return Err("That project is not in the BitBuddies catalog. Use one of the names listed for the project field.");
    }
    sync(app);
    let request_id = format!("dot_{}", random_hex(12));
    launch(app, link, &request_id, project, task)?;
    let until = tokio::time::Instant::now() + THREAD_WAIT;
    loop {
        sync(app);
        let awaiting_thread = find(app, link, &request_id)
            .is_some_and(|request| request.thread.is_none() && is_active(&request.status));
        if !awaiting_thread || tokio::time::Instant::now() >= until {
            break;
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
    follow(app, link, &json!({"request_id": request_id}))
}

fn launch(app: &Arc<App>, link: &Link, id: &str, project: &str, task: &str) -> Result<(), &'static str> {
    {
        let mut registry = app.dot.lock().expect("dot lock");
        if registry.store.link.as_ref().is_none_or(|current| current.id != link.id) {
            return Err("This Dot is no longer linked to the office.");
        }
        if let Some(request) = registry.store.requests.iter().find(|request| request.id == id) {
            return if request.link == link.id { Ok(()) } else { Err("The request belongs to a different link.") };
        }
        if registry.maintenance.as_ref().is_some_and(maintenance::Lease::active) {
            return Err(maintenance::UNAVAILABLE);
        }
        let recent = registry
            .store
            .requests
            .iter()
            .filter(|request| now().saturating_sub(request.created_at) < 3_600_000)
            .count();
        let active = registry
            .store
            .requests
            .iter()
            .filter(|request| is_active(&request.status))
            .count();
        if recent >= PER_HOUR {
            return Err("Too many delegations in the last hour. Try again later.");
        }
        if active >= MAX_ACTIVE {
            return Err("Three delegations are still running. Wait for one to finish.");
        }
        let evicted = (registry.store.requests.len() >= KEEP)
            .then(|| registry.store.requests.iter().position(|request| !is_active(&request.status)))
            .flatten()
            .map(|index| (index, registry.store.requests.remove(index)));
        registry.store.requests.push(Request {
            id: id.into(), link: link.id.clone(), dot: link.dot.clone(), project: project.into(),
            tab: String::new(), thread: None, status: "starting".into(), created_at: now(),
            reply: None, error: None,
        });
        if registry.save().is_err() {
            registry.store.requests.pop();
            if let Some((index, old)) = evicted { registry.store.requests.insert(index, old); }
            return Err("BitBuddies could not record the request.");
        }
    }
    let origin = Origin {
        kind: "dot",
        dot: link.dot.clone(),
        request_id: id.into(),
    };
    if codex_workspace::start_for(app.clone(), project, task, origin).is_err() {
        const FAILED: &str = "BitBuddies could not start the Codex session.";
        let mut registry = app.dot.lock().expect("dot lock");
        if let Some(request) = registry.store.requests.iter_mut().find(|request| request.id == id && request.status == "starting") {
            request.tab.clear();
            request.status = "failed".into();
            request.error = Some(FAILED.into());
            let _ = registry.save();
        }
        return Err(FAILED);
    }
    Ok(())
}

/// Bind the durable reservation before the workspace makes the task executable.
pub(crate) fn bind_tab(app: &App, request_id: &str, tab: &str) -> Result<(), ApiError> {
    let mut registry = app.dot.lock().expect("dot lock");
    let link = registry.store.link.as_ref().map(|link| link.id.clone());
    let request = registry.store.requests.iter_mut()
        .find(|request| request.id == request_id && request.status == "starting" && Some(&request.link) == link.as_ref())
        .ok_or_else(|| error(StatusCode::CONFLICT, "The Dot request is no longer reserved."))?;
    request.tab = tab.into();
    if let Err(failure) = registry.save() {
        return Err(failure);
    }
    Ok(())
}

fn find(app: &App, link: &Link, id: &str) -> Option<Request> {
    let registry = app.dot.lock().expect("dot lock");
    registry
        .store
        .requests
        .iter()
        .find(|request| request.id == id && request.link == link.id)
        .cloned()
}

fn follow(app: &App, link: &Link, arguments: &Value) -> Result<Value, &'static str> {
    sync(app);
    let id = arguments["request_id"].as_str().unwrap_or_default();
    let request = find(app, link, id).ok_or("No request with that request_id for this Dot.")?;
    Ok(json!({
        "request_id": request.id,
        "dot": request.dot,
        "project": request.project,
        "session_id": request.thread,
        "status": request.status,
        "error": request.error,
        "reply": request.reply,
        "office": format!("The Codex session is in the {} room of the BitBuddies office.", request.project),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_digest_matches_only_the_issued_token() {
        let mut registry = Registry::load(PathBuf::from("unused.json"));
        let token = random_hex(32);
        registry.store.link = Some(Link {
            id: "link".into(),
            dot: "Salazar".into(),
            token_sha256: digest(&token),
            created_at: 1,
            profile_id: None,
            relay_key: None,
        });
        assert_eq!(registry.link_for(&token).map(|link| link.dot), Some("Salazar".into()));
        assert!(registry.link_for(&random_hex(32)).is_none());
    }

    #[test]
    fn dot_appearance_does_not_follow_another_profile() {
        let link = |id: &str| Link { id: id.into(), dot: "Same name".into(), token_sha256: String::new(),
            created_at: 1, profile_id: Some(id.into()), relay_key: None };
        let (one, two) = (link("profile-one"), link("profile-two"));
        let mut store = Store::default();
        assert_eq!(store.appearance(&one), DotAppearance::Neutral);
        let mut raster = [0; 16 * 16 * 4];
        raster[..16].fill(255);
        let style = DotAppearance::Imported { pixels: STANDARD.encode(raster), body: None };
        assert!(style.valid());
        store.appearances.insert(one.appearance_key().into(), style.clone());
        assert_eq!(store.appearance(&one), style);
        assert_eq!(store.appearance(&two), DotAppearance::Neutral);
        raster[3] = 128;
        assert!(!DotAppearance::Imported { pixels: STANDARD.encode(raster), body: None }.valid());
    }

    #[test]
    fn origins_are_keyed_by_recorded_thread_only() {
        let mut registry = Registry::load(PathBuf::from("unused.json"));
        for (id, thread) in [("a", Some("thread-a")), ("b", None)] {
            registry.store.requests.push(Request {
                id: id.into(), link: "link".into(), dot: "Salazar".into(), project: "quinas".into(),
                tab: id.into(), thread: thread.map(Into::into), status: "completed".into(), created_at: 1,
                reply: None, error: None,
            });
        }
        let origins = registry.origins();
        assert_eq!(origins.len(), 1);
        assert_eq!(origins["thread-a"]["requestId"], "a");
    }

    #[tokio::test]
    async fn maintenance_drains_saved_results_and_restart_never_relaunches_a_request() {
        use crate::tests::{Fixture, PORT, json_body};
        use axum::{Extension, body::Body, extract::ConnectInfo, http::Request as HttpRequest};
        use std::net::SocketAddr;
        use tower::ServiceExt;

        fn post(
            router: &Router, path: &str, body: Value, peer: &str, mode: &str,
        ) -> tower::util::Oneshot<Router, HttpRequest<Body>> {
            let request = HttpRequest::post(path)
                .header(header::HOST, format!("127.0.0.1:{PORT}"))
                .header(header::CONTENT_TYPE, "application/json");
            let request = match mode {
                "bridge" => request.header(codex_workspace::BRIDGE_HEADER, "synthetic-bridge"),
                "browser" => request.header(header::ORIGIN, format!("http://127.0.0.1:{PORT}")),
                _ => request,
            };
            router.clone().layer(Extension(ConnectInfo(peer.parse::<SocketAddr>().unwrap())))
                .oneshot(request.body(Body::from(body.to_string())).unwrap())
        }

        let mut fixture = Fixture::new();
        fixture.config.docker = true;
        let (app, router) = fixture.app();
        let peer = "127.0.0.1:5000";
        let owner = "a".repeat(48);
        let lease = json!({"owner":owner});
        let poll = "/api/host/bitbuddies-codex/poll";
        let ack = "/api/host/bitbuddies-codex/ack";
        let catalog = json!({"projects":["Team"]});
        let done = "dot_000000000000000000000001";
        let interrupted = "dot_000000000000000000000002";
        let refusal = "dot_000000000000000000000003";
        let linked = json_body(post(&router, "/api/dot/link", json!({"dot":"Salazar"}), peer, "browser").await.unwrap()).await;
        let link = app.dot.lock().unwrap().store.link.clone().unwrap();
        let path = linked["path"].as_str().unwrap();
        let other_owner = json!({"owner":"b".repeat(48)});

        assert_eq!(post(&router, maintenance::PATH, lease.clone(), peer, "browser").await.unwrap().status(), StatusCode::FORBIDDEN);
        assert_eq!(post(&router, maintenance::PATH, lease.clone(), "192.0.2.1:5000", "").await.unwrap().status(), StatusCode::FORBIDDEN);
        assert!(!app.dot.lock().unwrap().maintenance.as_ref().is_some_and(maintenance::Lease::active));

        assert_eq!(post(&router, poll, catalog.clone(), peer, "bridge").await.unwrap().status(), StatusCode::OK);
        launch(&app, &link, done, "Team", "Read the roadmap").unwrap();
        let wait = json_body(post(&router, maintenance::PATH, lease.clone(), peer, "").await.unwrap()).await;
        assert_eq!(wait, json!({"active":1, "saved":true, "chatActive":false}));
        for route in ["/api/messages", "/api/spawn", "/api/bitbuddies/codex", "/api/bitbuddies/codex/example/turn"] {
            assert_eq!(post(&router, route, json!({}), peer, "browser").await.unwrap().status(),
                StatusCode::SERVICE_UNAVAILABLE, "{route}");
        }
        assert_eq!(post(&router, maintenance::PATH, other_owner, peer, "").await.unwrap().status(), StatusCode::CONFLICT);
        assert_eq!(launch(&app, &link, refusal, "Team", "Do not run"), Err(maintenance::UNAVAILABLE));
        let delegated = json!({"jsonrpc":"2.0","id":1,"method":"tools/call",
            "params":{"name":"delegate_to_codex","arguments":{"project":"Team","task":"Do not run"}}});
        let refused = json_body(post(&router, path, delegated, peer, "").await.unwrap()).await;
        assert_eq!(refused["result"]["content"][0]["text"], maintenance::UNAVAILABLE);

        let work = json_body(post(&router, poll, catalog.clone(), peer, "bridge").await.unwrap()).await;
        assert_eq!(work["work"].as_array().unwrap().len(), 1);
        let job = &work["work"][0];
        let result = json!({"id":job["id"], "tab":job["tab"],
            "result":{"thread":"b159489a-9c2c-4c4a-af67-371dc8fe3dff","reply":"Saved roadmap result"}});
        assert_eq!(post(&router, ack, result, peer, "bridge").await.unwrap().status(), StatusCode::OK);
        let ready = json_body(post(&router, maintenance::PATH, lease, peer, "").await.unwrap()).await;
        assert_eq!(ready, json!({"active":0,"saved":true,"chatActive":false}));
        let released = post(&router, maintenance::PATH, json!({"owner":owner,"release":true}), peer, "").await.unwrap();
        assert_eq!(released.status(), StatusCode::OK);
        launch(&app, &link, interrupted, "Team", "A request that may change files").unwrap();

        drop(router);
        drop(app);
        let (restarted, router) = fixture.app();
        let get = |id| json!({"jsonrpc":"2.0","id":2,"method":"tools/call",
            "params":{"name":"get_delegation","arguments":{"request_id":id}}});
        let recovered = json_body(post(&router, path, get(done), peer, "").await.unwrap()).await;
        assert_eq!(recovered["result"]["structuredContent"]["status"], "completed");
        assert_eq!(recovered["result"]["structuredContent"]["reply"], "Saved roadmap result");
        let stopped = json_body(post(&router, path, get(interrupted), peer, "").await.unwrap()).await;
        assert_eq!(stopped["result"]["structuredContent"]["status"], "interrupted");
        assert_eq!(stopped["result"]["structuredContent"]["error"], INTERRUPTED);
        let again = json_body(post(&router, poll, catalog.clone(), peer, "bridge").await.unwrap()).await;
        assert_eq!(again["work"], json!([]));
        launch(&restarted, &link, interrupted, "Team", "A request that may change files").unwrap();
        let again = json_body(post(&router, poll, catalog, peer, "bridge").await.unwrap()).await;
        assert_eq!(again["work"], json!([]), "a repeated transport delivery must not launch an interrupted task");
    }

    #[tokio::test]
    async fn public_connector_needs_the_token_and_opens_no_other_route() {
        use crate::tests::{Fixture, PORT, json_body, request};
        use axum::{Extension, body::Body, extract::ConnectInfo, http::{Method, Request as HttpRequest}};
        use std::net::SocketAddr;
        use tower::ServiceExt;

        let fixture = Fixture::new();
        let (_, router) = fixture.app();
        let local = router.clone().layer(Extension(ConnectInfo("127.0.0.1:5000".parse::<SocketAddr>().unwrap())));
        let office_post = |path: &'static str, body: Value| {
            let local = local.clone();
            async move {
                local.oneshot(HttpRequest::post(path)
                    .header(header::HOST, format!("127.0.0.1:{PORT}"))
                    .header(header::ORIGIN, format!("http://127.0.0.1:{PORT}"))
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(body.to_string())).unwrap()).await.unwrap()
            }
        };
        let created = office_post("/api/dot/link", json!({"dot": "Salazar"})).await;
        assert_eq!(created.status(), StatusCode::OK);
        let link = json_body(created).await;
        assert_eq!(link["dot"], "Salazar");
        let path = link["path"].as_str().unwrap().to_owned();
        let token = path.rsplit('/').next().unwrap().to_owned();
        let stored = fs::read_to_string(fixture.config.data.join("dot.json")).unwrap();
        assert!(!stored.contains(&token), "the token itself must not be stored");

        let public = |path: String, body: Value| {
            let router = router.clone();
            async move {
                router.oneshot(HttpRequest::post(path)
                    .header(header::HOST, "sample.trycloudflare.com")
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(body.to_string())).unwrap()).await.unwrap()
            }
        };
        let list = json!({"jsonrpc": "2.0", "id": 1, "method": "tools/list"});
        let listed = public(path.clone(), list.clone()).await;
        assert_eq!(listed.status(), StatusCode::OK);
        let tools = json_body(listed).await;
        let names: Vec<_> = tools["result"]["tools"].as_array().unwrap().iter().map(|tool| tool["name"].clone()).collect();
        assert_eq!(names, [json!("delegate_to_codex"), json!("get_delegation")]);

        let wrong = format!("/dot/mcp/{}", random_hex(32));
        assert_eq!(public(wrong, list.clone()).await.status(), StatusCode::NOT_FOUND);
        let office = router.clone().oneshot(HttpRequest::get("/api/dot")
            .header(header::HOST, "sample.trycloudflare.com").body(Body::empty()).unwrap()).await.unwrap();
        assert_eq!(office.status(), StatusCode::FORBIDDEN);

        let call = json!({"jsonrpc": "2.0", "id": 2, "method": "tools/call",
            "params": {"name": "delegate_to_codex", "arguments": {"project": "quinas", "task": "Review"}}});
        let refused = json_body(public(path.clone(), call).await).await;
        assert_eq!(refused["result"]["isError"], true, "Codex is not ready in the fixture");
        let follow = json!({"jsonrpc": "2.0", "id": 3, "method": "tools/call",
            "params": {"name": "get_delegation", "arguments": {"request_id": "dot_unknown"}}});
        assert_eq!(json_body(public(path.clone(), follow).await).await["result"]["isError"], true);

        let overview = json_body(request(&local, Method::GET, "/api/dot", None).await).await;
        assert_eq!(overview["linked"], true);
        assert_eq!(overview["requests"], json!([]));
        assert_eq!(overview["appearance"], json!({"kind":"neutral"}));
        assert_eq!(public("/api/dot/appearance".into(), json!({"kind":"neutral"})).await.status(), StatusCode::FORBIDDEN);
        let binding = &overview["appearanceBinding"];
        assert_eq!(office_post("/api/dot/appearance", json!({"binding":binding,"appearance":{"kind":"imported","pixels":"not raster"}})).await.status(), StatusCode::BAD_REQUEST);
        assert_eq!(office_post("/api/dot/appearance", json!({"binding":"old link","appearance":{"kind":"neutral"}})).await.status(), StatusCode::CONFLICT);
        assert_eq!(office_post("/api/dot/appearance", json!({"binding":binding,"appearance":{"kind":"custom","body":{"look":"other","parts":{}}}})).await.status(), StatusCode::BAD_REQUEST);
        assert_eq!(office_post("/api/dot/appearance", json!({"binding":binding,"appearance":{"kind":"salazar"}})).await.status(), StatusCode::OK);
        let changed = json_body(request(&local, Method::GET, "/api/dot", None).await).await;
        assert_eq!(changed["appearance"], json!({"kind":"salazar"}));
        assert_eq!(office_post("/api/dot/unlink", json!({})).await.status(), StatusCode::OK);
        assert_eq!(public(path, list).await.status(), StatusCode::NOT_FOUND);
    }
}
