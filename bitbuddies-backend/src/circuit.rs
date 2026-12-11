use crate::{
    api::{ApiError, App, error, not_found},
    host_tls,
    office::atomic_json,
    remote,
};
use axum::{
    Extension, Json,
    extract::{ConnectInfo, State},
    http::{HeaderMap, StatusCode, header, uri::Authority},
};
use serde::{Deserialize, Serialize};
use std::{
    fs, io,
    net::{Ipv4Addr, SocketAddr},
    path::Path,
    sync::Arc,
    time::Duration,
};
use tokio::sync::{OnceCell, Semaphore};

mod account;
pub(crate) use account::{Action, OfficeConnection, OfficeSignIn, account, remote_binding};
mod visit;
pub(crate) use visit::{AppearanceParts, publish};

const PROTOCOL_VERSION: u8 = 1;
const INITIAL_OFFICES: usize = 11;
const MAX_OFFICES: usize = 100;
const HEALTH_REPLY_LIMIT: usize = 1024;
const REPLY_LIMIT: usize = 256 * 1024;

pub(crate) struct Circuit {
    client: reqwest::Client,
    url: reqwest::Url,
    base_url: String,
    local_ca: bool,
    credential: Option<String>,
    account: account::LocalAccount,
    inflight: Semaphore,
    protocol: OnceCell<()>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct LocalBridge {
    url: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    token: Option<String>,
    #[serde(default)]
    local_ca: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Health {
    ok: bool,
    protocol: u8,
    max_offices: usize,
    initial_offices: usize,
}

impl Health {
    fn compatible(&self) -> bool {
        self.ok
            && self.protocol == PROTOCOL_VERSION
            && self.max_offices == MAX_OFFICES
            && self.initial_offices == INITIAL_OFFICES
    }
}

impl Circuit {
    pub(crate) fn load(data: &Path) -> io::Result<Option<Self>> {
        let url = std::env::var("BITBUDDIES_CIRCUIT_URL")
            .ok()
            .filter(|value| !value.is_empty());
        let invalid = || io::Error::other("Invalid Circuit pilot configuration");
        let token = std::env::var("BITBUDDIES_CIRCUIT_TOKEN")
            .ok()
            .filter(|value| !value.is_empty());
        let token_file =
            std::env::var_os("BITBUDDIES_CIRCUIT_TOKEN_FILE").filter(|value| !value.is_empty());
        let (url, credential, local_ca) = match (url, token, token_file) {
            (None, None, None) => match std::fs::read(data.join("circuit-bridge.json")) {
                Ok(bytes) if bytes.len() <= 4096 => {
                    let bridge: LocalBridge =
                        serde_json::from_slice(&bytes).map_err(|_| invalid())?;
                    (Some(bridge.url), bridge.token, bridge.local_ca)
                }
                Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
                _ => return Err(invalid()),
            },
            (_, Some(_), Some(_)) => return Err(invalid()),
            (url, None, Some(path)) => (
                url,
                Some(std::fs::read_to_string(path)?.trim().to_owned()),
                false,
            ),
            (url, token, None) => (url, token, false),
        };
        let url = match url.filter(|url| !url.is_empty()) {
            None if credential.is_none() => return Ok(None),
            None => return Err(invalid()),
            Some(url) => frame_url(&url).ok_or_else(invalid)?,
        };
        if credential
            .as_deref()
            .is_some_and(|token| !valid_token(token))
            || ((credential.is_some() || url.scheme() == "http") && !loopback_url(&url))
        {
            return Err(invalid());
        }
        let mut builder = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(1))
            .timeout(Duration::from_secs(6));
        if local_ca {
            if url.scheme() != "https" || credential.is_some() {
                return Err(invalid());
            }
            let pem = std::fs::read(data.join("circuit-local-ca.pem"))?;
            if pem.len() > 16 * 1024 {
                return Err(invalid());
            }
            let ca = reqwest::Certificate::from_pem(&pem).map_err(|_| invalid())?;
            builder = builder
                .tls_built_in_root_certs(false)
                .add_root_certificate(ca);
        }
        let base_url = origin_of(&url);
        let client = builder.build().map_err(io::Error::other)?;
        Ok(Some(Self {
            account: account::LocalAccount::load(data, &url)?,
            client,
            url,
            base_url,
            local_ca,
            credential,
            inflight: Semaphore::new(1),
            protocol: OnceCell::new(),
        }))
    }

    fn from_remote_url(data: &Path, raw_url: &str) -> io::Result<Self> {
        let invalid = || io::Error::other("Invalid Circuit server URL");
        let url = frame_url(raw_url).ok_or_else(invalid)?;
        if url.scheme() == "http" && !loopback_url(&url) {
            return Err(invalid());
        }
        let client = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(2))
            .timeout(Duration::from_secs(6))
            .build()
            .map_err(io::Error::other)?;
        let base_url = origin_of(&url);
        Ok(Self {
            account: account::LocalAccount::load(data, &url)?,
            client,
            url,
            base_url,
            local_ca: false,
            credential: None,
            inflight: Semaphore::new(1),
            protocol: OnceCell::new(),
        })
    }

    async fn ensure_protocol(&self) -> Result<(), ApiError> {
        self.protocol
            .get_or_try_init(|| async {
                let url = self.url.join("/health").map_err(|_| unavailable())?;
                let reply = self
                    .client
                    .get(url)
                    .timeout(Duration::from_secs(4))
                    .send()
                    .await
                    .map_err(|_| unavailable())?;
                if reply.status() != StatusCode::OK {
                    return Err(unavailable());
                }
                let is_json = reply
                    .headers()
                    .get(header::CONTENT_TYPE)
                    .and_then(|value| value.to_str().ok())
                    .and_then(|value| value.split(';').next())
                    .is_some_and(|mime| mime.trim().eq_ignore_ascii_case("application/json"));
                if !is_json {
                    return Err(incompatible_protocol());
                }
                let bytes = read_reply(reply, HEALTH_REPLY_LIMIT)
                    .await
                    .map_err(|_| incompatible_protocol())?;
                let health: Health =
                    serde_json::from_slice(&bytes).map_err(|_| incompatible_protocol())?;
                if !health.compatible() {
                    return Err(incompatible_protocol());
                }
                Ok(())
            })
            .await
            .copied()
    }
}

fn loopback_url(url: &reqwest::Url) -> bool {
    url.host_str()
        .and_then(|host| host.parse::<Ipv4Addr>().ok())
        .is_some_and(|ip| ip.is_loopback())
}

fn origin_of(url: &reqwest::Url) -> String {
    let mut out = format!("{}://{}", url.scheme(), url.host_str().unwrap_or_default());
    if let Some(port) = url.port() {
        out.push(':');
        out.push_str(&port.to_string());
    }
    out
}

fn valid_token(value: &str) -> bool {
    value.len() == 43
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

fn frame_url(base: &str) -> Option<reqwest::Url> {
    let url = reqwest::Url::parse(base.trim()).ok()?;
    if !matches!(url.scheme(), "http" | "https")
        || url.path() != "/"
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return None;
    }
    let host = url.host_str()?;
    if let Ok(ip) = host.parse::<Ipv4Addr>() {
        if !(ip.is_loopback() || ip.is_private()) {
            return None;
        }
    } else {
        let lower = host.to_ascii_lowercase();
        if url.scheme() != "https"
            || !host_tls::valid_domain(&lower)
            || lower.ends_with(".localhost")
            || lower.ends_with(".local")
            || lower.ends_with(".internal")
        {
            return None;
        }
    }
    url.join("/v1/circuit/frame").ok()
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
enum Direction {
    Up,
    Down,
    Left,
    Right,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Position {
    x: f64,
    y: f64,
    dir: Direction,
    moving: bool,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
enum Command {
    Enter {
        #[serde(rename = "officeId")]
        office_id: String,
    },
    Leave,
    EnterOwn {},
    ReturnOwn {},
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Frame {
    v: u8,
    #[serde(skip_serializing_if = "Option::is_none")]
    position: Option<Position>,
    #[serde(skip_serializing_if = "Option::is_none")]
    interior: Option<Position>,
    #[serde(skip_serializing_if = "Option::is_none")]
    command: Option<Command>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Peer {
    id: String,
    position: Position,
    #[serde(skip_serializing_if = "Option::is_none")]
    appearance: Option<serde_json::Value>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct InteriorPeer {
    id: String,
    position: Position,
    #[serde(skip_serializing_if = "Option::is_none")]
    name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    owner: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    appearance: Option<serde_json::Value>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Office {
    id: String,
    address_id: String,
    visits_open: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    name: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct SelfState {
    id: String,
    address_id: String,
    position: Position,
    #[serde(skip_serializing_if = "Option::is_none")]
    appearance: Option<serde_json::Value>,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Visit {
    office_id: String,
    address_id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    interior: Option<visit::Interior>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
enum Notice {
    VisitUnavailable,
    VisitTooFar,
    OwnOfficeTooFar,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Snapshot {
    v: u8,
    #[serde(rename = "self")]
    own: SelfState,
    offices: Vec<Office>,
    peers: Vec<Peer>,
    corrected: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    visit: Option<Visit>,
    #[serde(rename = "ownOffice", skip_serializing_if = "Option::is_none")]
    own_office: Option<bool>,
    #[serde(rename = "interiorPeers", skip_serializing_if = "Option::is_none")]
    interior_peers: Option<Vec<InteriorPeer>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    notice: Option<Notice>,
}

fn docker_request_headers(headers: &HeaderMap, read_only: bool) -> bool {
    headers.contains_key(header::ORIGIN)
        || (read_only
            && headers
                .get("sec-fetch-site")
                .is_some_and(|site| site == "same-origin"))
}

fn require_local_request(
    app: &App,
    address: Option<Extension<ConnectInfo<SocketAddr>>>,
    remote: Option<Extension<remote::Access>>,
    headers: &HeaderMap,
    read_only: bool,
) -> Result<(), ApiError> {
    let loopback_host = headers
        .get(header::HOST)
        .and_then(|host| host.to_str().ok())
        .and_then(|host| host.parse::<Authority>().ok())
        .is_some_and(|host| {
            host.host().eq_ignore_ascii_case("localhost")
                || host.host().eq_ignore_ascii_case("bitbuddies.localhost")
                || host
                    .host()
                    .trim_matches(['[', ']'])
                    .parse::<std::net::IpAddr>()
                    .is_ok_and(|ip| ip.is_loopback())
        });
    if remote::Access::remote_owner(remote.as_deref()) && app.config.local {
        return Ok(());
    }
    if remote.is_some()
        || !app.config.local
        || !address.is_some_and(|Extension(ConnectInfo(peer))| {
            peer.ip().is_loopback()
                || (docker_request_headers(headers, read_only)
                    && crate::bitbuddies_office::from_docker_host(&app.config, peer, headers))
        })
        || !loopback_host
    {
        return Err(error(StatusCode::FORBIDDEN, "circuit_local_only"));
    }
    Ok(())
}

fn local_circuit(
    app: &App,
    address: Option<Extension<ConnectInfo<SocketAddr>>>,
    remote: Option<Extension<remote::Access>>,
    headers: &HeaderMap,
) -> Result<Arc<Circuit>, ApiError> {
    require_local_request(app, address, remote, headers, false)?;
    app.circuit
        .read()
        .expect("circuit lock")
        .clone()
        .ok_or_else(not_found)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct HostPublicInfo {
    url: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ConfigView {
    configured: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    url: Option<String>,
    local_ca: bool,
    managed_by_env: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    host_public_url: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct SetConfig {
    url: String,
}

fn host_public_url(data: &Path) -> Option<String> {
    let bytes = fs::read(data.join("circuit-host-public.json")).ok()?;
    let info: HostPublicInfo = serde_json::from_slice(&bytes).ok()?;
    let parsed = frame_url(&info.url)?;
    if parsed.scheme() == "https" {
        Some(origin_of(&parsed))
    } else {
        None
    }
}

fn env_configured() -> bool {
    std::env::var("BITBUDDIES_CIRCUIT_URL")
        .ok()
        .is_some_and(|v| !v.is_empty())
}

fn config_view(app: &App) -> ConfigView {
    let current = app.circuit.read().expect("circuit lock").clone();
    ConfigView {
        configured: current.is_some(),
        url: current.as_ref().map(|c| c.base_url.clone()),
        local_ca: current.as_ref().is_some_and(|c| c.local_ca),
        managed_by_env: env_configured(),
        host_public_url: host_public_url(&app.config.data),
    }
}

pub(crate) async fn get_config(
    State(app): State<Arc<App>>,
    address: Option<Extension<ConnectInfo<SocketAddr>>>,
    remote: Option<Extension<remote::Access>>,
    headers: HeaderMap,
) -> Result<Json<ConfigView>, ApiError> {
    require_local_request(&app, address, remote, &headers, true)?;
    Ok(Json(config_view(&app)))
}

pub(crate) async fn set_config(
    State(app): State<Arc<App>>,
    address: Option<Extension<ConnectInfo<SocketAddr>>>,
    remote: Option<Extension<remote::Access>>,
    headers: HeaderMap,
    Json(body): Json<SetConfig>,
) -> Result<Json<ConfigView>, ApiError> {
    if remote.is_some() {
        return Err(error(StatusCode::FORBIDDEN, "circuit_account_on_host_only"));
    }
    require_local_request(&app, address, remote, &headers, false)?;
    if env_configured() {
        return Err(error(StatusCode::CONFLICT, "circuit_managed_by_env"));
    }
    let circuit = Circuit::from_remote_url(&app.config.data, &body.url)
        .map_err(|_| error(StatusCode::BAD_REQUEST, "circuit_invalid_url"))?;
    circuit.ensure_protocol().await?;
    let bridge = LocalBridge {
        url: circuit.base_url.clone(),
        token: None,
        local_ca: false,
    };
    let payload = serde_json::to_value(&bridge)
        .map_err(|_| error(StatusCode::INTERNAL_SERVER_ERROR, "circuit_config_storage"))?;
    atomic_json(&app.config.data.join("circuit-bridge.json"), &payload)
        .map_err(|_| error(StatusCode::INTERNAL_SERVER_ERROR, "circuit_config_storage"))?;
    *app.circuit.write().expect("circuit lock") = Some(Arc::new(circuit));
    Ok(Json(config_view(&app)))
}

pub(crate) async fn delete_config(
    State(app): State<Arc<App>>,
    address: Option<Extension<ConnectInfo<SocketAddr>>>,
    remote: Option<Extension<remote::Access>>,
    headers: HeaderMap,
) -> Result<Json<ConfigView>, ApiError> {
    if remote.is_some() {
        return Err(error(StatusCode::FORBIDDEN, "circuit_account_on_host_only"));
    }
    require_local_request(&app, address, remote, &headers, false)?;
    if env_configured() {
        return Err(error(StatusCode::CONFLICT, "circuit_managed_by_env"));
    }
    match fs::remove_file(app.config.data.join("circuit-bridge.json")) {
        Ok(()) => {}
        Err(err) if err.kind() == io::ErrorKind::NotFound => {}
        Err(_) => return Err(error(StatusCode::INTERNAL_SERVER_ERROR, "circuit_config_storage")),
    }
    *app.circuit.write().expect("circuit lock") = None;
    Ok(Json(config_view(&app)))
}

fn unavailable() -> ApiError {
    error(StatusCode::BAD_GATEWAY, "circuit_unavailable")
}

fn incompatible_protocol() -> ApiError {
    error(StatusCode::BAD_GATEWAY, "circuit_incompatible_protocol")
}

async fn read_reply(mut reply: reqwest::Response, limit: usize) -> Result<Vec<u8>, ApiError> {
    if reply
        .content_length()
        .is_some_and(|length| length > limit as u64)
    {
        return Err(unavailable());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = reply.chunk().await.map_err(|_| unavailable())? {
        if chunk.len() > limit - bytes.len() {
            return Err(unavailable());
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

async fn bounded_reply<T: serde::de::DeserializeOwned>(reply: reqwest::Response) -> Result<T, ApiError> {
    let bytes = read_reply(reply, REPLY_LIMIT).await?;
    serde_json::from_slice(&bytes).map_err(|_| unavailable())
}

pub(crate) async fn frame(
    State(app): State<Arc<App>>,
    address: Option<Extension<ConnectInfo<SocketAddr>>>,
    remote: Option<Extension<remote::Access>>,
    headers: HeaderMap,
    Json(frame): Json<Frame>,
) -> Result<Json<Snapshot>, ApiError> {
    let circuit = local_circuit(&app, address, remote, &headers)?;
    let bad_target = if let Some(Command::Enter { office_id }) = &frame.command {
        let mut bytes = office_id.bytes();
        office_id.len() > 24
            || !bytes.next().is_some_and(|b| b.is_ascii_lowercase())
            || !bytes.all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
    } else {
        false
    };
    if frame.v != PROTOCOL_VERSION || bad_target {
        return Err(error(StatusCode::BAD_REQUEST, "circuit_invalid_frame"));
    }
    let _permit = circuit
        .inflight
        .try_acquire()
        .map_err(|_| error(StatusCode::TOO_MANY_REQUESTS, "circuit_busy"))?;
    circuit.ensure_protocol().await?;
    let credential = match &circuit.credential {
        Some(credential) => credential.clone(),
        None => circuit
            .account
            .token()
            .await
            .ok_or_else(|| error(StatusCode::UNAUTHORIZED, "circuit_sign_in_required"))?,
    };
    let reply = circuit
        .client
        .post(circuit.url.clone())
        .bearer_auth(&credential)
        .timeout(Duration::from_secs(2))
        .json(&frame)
        .send()
        .await
        .map_err(|_| unavailable())?;
    match reply.status() {
        StatusCode::OK => {}
        StatusCode::UNAUTHORIZED => {
            if circuit.credential.is_none() {
                circuit.account.clear_if(&credential).await?;
                return Err(error(StatusCode::UNAUTHORIZED, "circuit_sign_in_required"));
            }
            return Err(error(StatusCode::FORBIDDEN, "circuit_invalid_credential"));
        }
        StatusCode::CONFLICT => return Err(error(StatusCode::CONFLICT, "circuit_no_address")),
        _ => return Err(unavailable()),
    }
    let snapshot: Snapshot = bounded_reply(reply).await?;
    if snapshot.v != PROTOCOL_VERSION {
        return Err(incompatible_protocol());
    }
    if snapshot.offices.len() > MAX_OFFICES
        || snapshot.peers.len() + snapshot.interior_peers.as_ref().map_or(0, Vec::len) >= MAX_OFFICES
        || snapshot
            .visit
            .as_ref()
            .and_then(|visit| visit.interior.as_ref())
            .is_some_and(|office| !office.valid())
    {
        return Err(unavailable());
    }
    Ok(Json(snapshot))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Router, body::Body, response::IntoResponse, routing::get};
    use serde_json::{Value, json};
    use std::sync::atomic::{AtomicUsize, Ordering};

    async fn serve(routes: Router) -> (String, tokio::task::JoinHandle<()>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let task = tokio::spawn(async move { axum::serve(listener, routes).await.unwrap() });
        (url, task)
    }

    #[tokio::test]
    async fn only_compatible_health_metadata_is_cached() {
        let replies = Arc::new(AtomicUsize::new(0));
        let routes = Router::new().route("/health", get({
            let replies = replies.clone();
            move || {
                let replies = replies.clone();
                async move {
                    match replies.fetch_add(1, Ordering::Relaxed) {
                        0 => Json(json!({"ok": true})).into_response(),
                        1 => Json(json!({"ok": true, "protocol": 2, "maxOffices": 100, "initialOffices": 11})).into_response(),
                        2 => Json(json!({"ok": true, "protocol": 1, "maxOffices": 38, "initialOffices": 11})).into_response(),
                        3 => Json(json!({"ok": true, "protocol": 1, "maxOffices": 100, "initialOffices": 12})).into_response(),
                        4 => Json(json!({"ok": false, "protocol": 1, "maxOffices": 100, "initialOffices": 11})).into_response(),
                        5 => Json(json!({"ok": true, "protocol": 1, "maxOffices": 100, "initialOffices": 11, "padding": "x".repeat(1024)})).into_response(),
                        6 => "plain text".into_response(),
                        _ => Json(json!({"ok": true, "protocol": 1, "maxOffices": 100, "initialOffices": 11})).into_response(),
                    }
                }
            }
        }));
        let (url, task) = serve(routes).await;
        let circuit = Circuit::from_remote_url(Path::new(".runtime/no-circuit-test-state"), &url).unwrap();
        for _ in 0..7 {
            let response = circuit.ensure_protocol().await.unwrap_err().into_response();
            assert_eq!(response.status(), StatusCode::BAD_GATEWAY);
            let bytes = axum::body::to_bytes(response.into_body(), 1024).await.unwrap();
            assert_eq!(serde_json::from_slice::<Value>(&bytes).unwrap()["error"], "circuit_incompatible_protocol");
        }
        circuit.ensure_protocol().await.unwrap();
        circuit.ensure_protocol().await.unwrap();
        assert_eq!(replies.load(Ordering::Relaxed), 8);
        task.abort();
    }

    #[tokio::test]
    async fn the_reply_limit_accepts_256_kib_and_rejects_larger_replies() {
        let routes = Router::new()
            .route("/at-limit", get(|| async { format!("\"{}\"", "x".repeat(REPLY_LIMIT - 2)) }))
            .route("/over-limit", get(|| async { format!("\"{}\"", "x".repeat(REPLY_LIMIT - 1)) }))
            .route("/chunked", get(|| async {
                Body::from_stream(async_stream::stream! {
                    yield Ok::<_, io::Error>(b"\"".to_vec());
                    yield Ok("x".repeat(REPLY_LIMIT).into_bytes());
                    yield Ok(b"\"".to_vec());
                })
            }));
        let (url, task) = serve(routes).await;
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let get_reply = |route| client.get(format!("{url}/{route}")).send();
        let at_limit = bounded_reply::<String>(get_reply("at-limit").await.unwrap()).await.unwrap();
        assert_eq!(at_limit.len(), REPLY_LIMIT - 2);
        assert!(128 * 1024 < at_limit.len());
        let too_large = get_reply("over-limit").await.unwrap();
        assert_eq!(too_large.content_length(), Some(REPLY_LIMIT as u64 + 1));
        assert!(bounded_reply::<String>(too_large).await.is_err());
        let streamed = get_reply("chunked").await.unwrap();
        assert_eq!(streamed.content_length(), None);
        assert!(bounded_reply::<String>(streamed).await.is_err());
        task.abort();
    }

    #[test]
    fn docker_browser_reads_do_not_need_the_origin_header_required_for_writes() {
        let mut headers = HeaderMap::new();
        assert!(!docker_request_headers(&headers, true));
        for site in ["cross-site", "same-site", "none"] {
            headers.insert("sec-fetch-site", site.parse().unwrap());
            assert!(!docker_request_headers(&headers, true));
        }
        headers.insert("sec-fetch-site", "same-origin".parse().unwrap());
        assert!(docker_request_headers(&headers, true));
        assert!(!docker_request_headers(&headers, false));
        headers.insert(header::ORIGIN, "http://127.0.0.1:5847".parse().unwrap());
        assert!(docker_request_headers(&headers, false));
    }

    #[test]
    fn only_a_private_or_public_https_service_root_is_accepted() {
        for root in [
            "http://127.0.0.1:5910",
            "http://192.168.10.5:5910",
            "https://10.0.0.4:5910/",
            "https://circuit.example.net/",
            "https://porto-azul-4821.trycloudflare.com",
        ] {
            assert_eq!(frame_url(root).unwrap().path(), "/v1/circuit/frame");
        }
        for root in [
            "http://circuit.example.net/",
            "https://host.local/",
            "https://host.localhost/",
            "http://8.8.8.8:5910/",
            "http://0.0.0.0/",
            "http://localhost/",
            "http://user@192.168.1.1/",
            "http://127.0.0.1/x",
            "http://127.0.0.1/?x",
            "http://127.0.0.1/#x",
        ] {
            assert!(frame_url(root).is_none());
        }
    }

    #[test]
    fn the_bridge_cannot_serialize_office_data() {
        let payload = r#"{"v":1,"position":{"x":44,"y":244,"dir":"right","moving":false}}"#;
        let frame: Frame = serde_json::from_str(payload).unwrap();
        assert_eq!(serde_json::to_value(frame).unwrap()["position"]["x"], 44.0);
        assert!(serde_json::from_str::<Frame>(r#"{"v":1,"office":{"cwd":"private"}}"#).is_err());
        assert!(
            serde_json::from_str::<Frame>(
                r#"{"v":1,"position":{"x":44,"y":244,"dir":"right","moving":false,"id":"b"}}"#
            )
            .is_err()
        );
        assert!(
            serde_json::from_str::<Frame>(
                r#"{"v":1,"command":{"type":"set_visits","open":true,"officeId":"b"}}"#
            )
            .is_err()
        );
        assert!(
            serde_json::from_str::<Frame>(
                r#"{"v":1,"command":{"type":"enter","officeId":"b","agentId":"private"}}"#
            )
            .is_err()
        );
        assert!(
            serde_json::from_str::<Frame>(
                r#"{"v":1,"command":{"type":"enter_own","officeId":"b"}}"#
            )
            .is_err()
        );
        assert!(
            serde_json::from_str::<Frame>(
                r#"{"v":1,"command":{"type":"return_own","x":500,"y":244}}"#
            )
            .is_err()
        );
    }
}
