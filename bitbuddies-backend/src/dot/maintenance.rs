use crate::{
    api::{ApiResult, App, bad_input, error},
    remote::Access,
};
use axum::{
    Extension, Json, Router,
    extract::{ConnectInfo, DefaultBodyLimit, State},
    http::{HeaderMap, StatusCode, header},
    routing::post,
};
use serde::Deserialize;
use serde_json::json;
use std::{
    net::SocketAddr,
    sync::Arc,
    time::{Duration, Instant},
};

pub(crate) const PATH: &str = "/api/host/dot-maintenance";
pub(super) const UNAVAILABLE: &str = "BitBuddies is preparing an update and did not start this request. Ask the person before submitting it again.";
const LEASE_TIME: Duration = Duration::from_secs(30);

pub(super) struct Lease {
    owner: String,
    expires: Instant,
}

impl Lease {
    pub(super) fn active(&self) -> bool {
        Instant::now() < self.expires
    }
}

pub(crate) fn routes() -> Router<Arc<App>> {
    Router::new().route(PATH, post(update).layer(DefaultBodyLimit::max(256)))
}

fn starts_work(path: &str) -> bool {
    matches!(path, "/api/messages" | "/api/spawn" | "/api/antigravity/sessions"
        | "/api/intelligence" | "/api/intelligence/{id}" | "/api/pty" | "/api/pty/antigravity"
        | "/api/bitbuddies/codex" | "/api/bitbuddies/claude-image-pilot"
        | "/api/bitbuddies/codex/{tab}/turn" | "/api/agents/{id}/takeover" | "/api/agents/{id}/attach")
}

struct Admission(Arc<App>);
impl Drop for Admission {
    fn drop(&mut self) {
        self.0.admissions.fetch_sub(1, std::sync::atomic::Ordering::SeqCst);
    }
}

pub(crate) async fn admit(
    State(app): State<Arc<App>>,
    request: axum::extract::Request,
    next: axum::middleware::Next,
) -> Result<axum::response::Response, crate::api::ApiError> {
    let _admission = if request.method() == axum::http::Method::POST &&
        request.extensions().get::<axum::extract::MatchedPath>().is_some_and(|path| starts_work(path.as_str())) {
        let registry = app.dot.lock().expect("dot lock");
        if registry.maintenance.as_ref().is_some_and(Lease::active) {
            return Err(error(StatusCode::SERVICE_UNAVAILABLE, UNAVAILABLE));
        }
        app.admissions.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
        Some(Admission(app.clone()))
    } else { None };
    Ok(next.run(request).await)
}

pub(crate) fn busy_snapshot(snapshot: &serde_json::Value) -> bool {
    snapshot["agents"].as_array().is_some_and(|agents| agents.iter().any(|agent|
        matches!(agent["status"].as_str(), Some("working" | "waiting" | "shell"))))
        || snapshot["ptys"].as_array().is_some_and(|sessions|
            sessions.iter().any(|session| session["exitedAt"].is_null()))
}

fn chat_busy(app: &App) -> bool {
    // Writers already admitted must finish registering their work before a swap.
    // Read each source separately to avoid reversing office/workspace lock order.
    if app.admissions.load(std::sync::atomic::Ordering::SeqCst) != 0 { return true; }
    if app.intelligence.lock().expect("intelligence").is_busy() { return true; }
    if app.codex_workspace.lock().expect("workspace").has_pending() { return true; }
    if app.jobs.lock().expect("jobs").has_pending() { return true; }
    if app.messages.lock().expect("messages").has_pending() { return true; }
    let office = app.office.lock().expect("office");
    busy_snapshot(&office.snapshot) || office.ptys.iter().any(|pty| pty["exitedAt"].is_null())
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Operation {
    owner: String,
    #[serde(default)]
    release: bool,
}

async fn update(
    State(app): State<Arc<App>>,
    peer: Option<Extension<ConnectInfo<SocketAddr>>>,
    remote: Option<Extension<Access>>,
    headers: HeaderMap,
    Json(op): Json<Operation>,
) -> ApiResult {
    // The deploy command runs curl inside the container, not through its published port.
    let local_address = peer.is_some_and(|peer| peer.0.0.ip().is_loopback());
    if !local_address
        || remote.is_some()
        || headers.contains_key(header::ORIGIN)
        || headers.contains_key("sec-fetch-site")
    {
        return Err(error(
            StatusCode::FORBIDDEN,
            "Only the local deployment command can drain Dot requests.",
        ));
    }
    if op.owner.len() != 48 || !op.owner.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err(bad_input());
    }
    {
        let mut registry = app.dot.lock().expect("dot lock");
        if registry
            .maintenance
            .as_ref()
            .is_some_and(|lease| lease.active() && lease.owner != op.owner)
        {
            return Err(error(
                StatusCode::CONFLICT,
                "Another update is draining Dot requests.",
            ));
        }
        registry.maintenance = (!op.release).then(|| Lease {
            owner: op.owner,
            expires: Instant::now() + LEASE_TIME,
        });
    }
    if op.release {
        return Ok(Json(json!({"released": true})));
    }
    super::sync(&app);
    let chat_active = chat_busy(&app);
    let registry = app.dot.lock().expect("dot lock");
    let active = registry
        .store
        .requests
        .iter()
        .filter(|request| super::is_active(&request.status))
        .count();
    Ok(Json(json!({"active": active.max(usize::from(chat_active)), "chatActive":chat_active, "saved": !registry.dirty})))
}
