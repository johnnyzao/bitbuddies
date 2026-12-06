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

const KEEP: usize = 200;
const MAX_TASK: usize = 8_000;
const MAX_REPLY: usize = 6_000;
const MAX_BODY: usize = 32 * 1024;
const PER_HOUR: usize = 20;
const MAX_ACTIVE: usize = 3;
const THREAD_WAIT: Duration = Duration::from_secs(25);
const PROTOCOLS: [&str; 3] = ["2025-03-26", "2025-06-18", "2025-11-25"];
const DEFAULT_TUNNEL: &str = "http://bitbuddies-dot-tunnel:2000";

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Link {
    id: String,
    dot: String,
    token_sha256: String,
    created_at: u64,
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
}

#[derive(Default, Deserialize, Serialize)]
struct Store {
    link: Option<Link>,
    #[serde(default)]
    requests: Vec<Request>,
}

pub(crate) struct Registry {
    path: PathBuf,
    store: Store,
    /// Changes whenever the request links change, so the office can copy them once.
    revision: u64,
}

impl Registry {
    pub(crate) fn load(path: PathBuf) -> Self {
        let store = fs::read(&path)
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        Self { path, store, revision: 1 }
    }

    fn save(&mut self) -> Result<(), ApiError> {
        self.revision += 1;
        atomic_json(&self.path, &json!(self.store))
            .map_err(|_| error(StatusCode::INTERNAL_SERVER_ERROR, "could not save data"))
    }

    fn link_for(&self, token: &str) -> Option<Link> {
        let link = self.store.link.as_ref()?;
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

/// Copies the thread and status of open tabs into the registry, so the link outlives the tab.
pub(crate) fn sync(app: &App) {
    let pending: Vec<(usize, String)> = {
        let registry = app.dot.lock().expect("dot lock");
        registry
            .store
            .requests
            .iter()
            .enumerate()
            .filter(|(_, request)| request.thread.is_none() || is_active(&request.status))
            .map(|(index, request)| (index, request.tab.clone()))
            .collect()
    };
    if pending.is_empty() {
        share(app);
        return;
    }
    let states: Vec<_> = pending
        .into_iter()
        .map(|(index, tab)| (index, codex_workspace::tab_state(app, &tab)))
        .collect();
    let mut registry = app.dot.lock().expect("dot lock");
    let mut changed = false;
    for (index, state) in states {
        let Some(request) = registry.store.requests.get_mut(index) else {
            continue;
        };
        let status = match &state {
            Some(state) if state.error.is_some() => "failed",
            Some(state) if state.status == "idle" && state.thread.is_some() => "completed",
            Some(state) if state.status == "idle" => "failed",
            Some(state) => state.status,
            None => "closed",
        };
        let thread = state.and_then(|state| state.thread);
        if (thread.is_some() && request.thread.is_none()) || request.status != status {
            if request.thread.is_none() {
                request.thread = thread;
            }
            request.status = status.into();
            changed = true;
        }
    }
    if changed {
        let _ = registry.save();
    }
    drop(registry);
    share(app);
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
    matches!(status, "working" | "queued" | "waiting")
}

// --- Local office API -------------------------------------------------------------------

pub(crate) fn local_routes() -> Router<Arc<App>> {
    Router::new()
        .route("/api/dot", get(overview))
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
        "tunnel": tunnel,
        "requests": registry.store.requests.iter().rev().map(|request| json!({
            "requestId": request.id, "dot": request.dot, "project": request.project,
            "sessionId": request.thread, "tab": request.tab, "status": request.status,
            "createdAt": request.created_at,
        })).collect::<Vec<_>>(),
    })))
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
    };
    {
        let mut registry = app.dot.lock().expect("dot lock");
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
    let mut registry = app.dot.lock().expect("dot lock");
    registry.store.link = None;
    registry.save()?;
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
                     Call get_delegation with the request_id to follow the session and read its result.",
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
            "description": "Read the status, Codex session_id and latest Codex reply of a request made with delegate_to_codex.",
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
    let request_id = {
        let registry = app.dot.lock().expect("dot lock");
        let at = now();
        let recent = registry
            .store
            .requests
            .iter()
            .filter(|request| at.saturating_sub(request.created_at) < 3_600_000)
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
        format!("dot_{}", random_hex(12))
    };
    let origin = Origin {
        kind: "dot",
        dot: link.dot.clone(),
        request_id: request_id.clone(),
    };
    let tab = codex_workspace::start_for(app.clone(), project, task, origin)
        .map_err(|_| "BitBuddies could not start the Codex session.")?;
    {
        let mut registry = app.dot.lock().expect("dot lock");
        registry.store.requests.push(Request {
            id: request_id.clone(),
            link: link.id.clone(),
            dot: link.dot.clone(),
            project: project.to_owned(),
            tab,
            thread: None,
            status: "queued".into(),
            created_at: now(),
        });
        let excess = registry.store.requests.len().saturating_sub(KEEP);
        registry.store.requests.drain(..excess);
        registry
            .save()
            .map_err(|_| "BitBuddies could not record the request.")?;
    }
    let until = tokio::time::Instant::now() + THREAD_WAIT;
    loop {
        sync(app);
        let thread = find(app, link, &request_id).and_then(|request| request.thread);
        if thread.is_some() || tokio::time::Instant::now() >= until {
            break;
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
    follow(app, link, &json!({"request_id": request_id}))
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
    let state = codex_workspace::tab_state(app, &request.tab);
    let reply = state.as_ref().and_then(|state| state.reply.clone()).map(|text| {
        if text.len() <= MAX_REPLY {
            text
        } else {
            let mut end = MAX_REPLY;
            while !text.is_char_boundary(end) {
                end -= 1;
            }
            format!("{}…", &text[..end])
        }
    });
    Ok(json!({
        "request_id": request.id,
        "dot": request.dot,
        "project": request.project,
        "session_id": request.thread,
        "status": request.status,
        "error": state.and_then(|state| state.error),
        "reply": reply,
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
        });
        assert_eq!(registry.link_for(&token).map(|link| link.dot), Some("Salazar".into()));
        assert!(registry.link_for(&random_hex(32)).is_none());
    }

    #[test]
    fn origins_are_keyed_by_recorded_thread_only() {
        let mut registry = Registry::load(PathBuf::from("unused.json"));
        for (id, thread) in [("a", Some("thread-a")), ("b", None)] {
            registry.store.requests.push(Request {
                id: id.into(), link: "link".into(), dot: "Salazar".into(), project: "quinas".into(),
                tab: id.into(), thread: thread.map(Into::into), status: "completed".into(), created_at: 1,
            });
        }
        let origins = registry.origins();
        assert_eq!(origins.len(), 1);
        assert_eq!(origins["thread-a"]["requestId"], "a");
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
        assert_eq!(office_post("/api/dot/unlink", json!({})).await.status(), StatusCode::OK);
        assert_eq!(public(path, list).await.status(), StatusCode::NOT_FOUND);
    }
}
