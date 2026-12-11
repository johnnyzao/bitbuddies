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
    let registry = app.dot.lock().expect("dot lock");
    let active = registry
        .store
        .requests
        .iter()
        .filter(|request| super::is_active(&request.status))
        .count();
    Ok(Json(json!({"active": active, "saved": !registry.dirty})))
}
