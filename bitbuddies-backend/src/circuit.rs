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
use tokio::sync::Semaphore;

mod account;
pub(crate) use account::account;
mod visit;
pub(crate) use visit::publish;

const REPLY_LIMIT: usize = 128 * 1024;
const MAX_OFFICES: usize = 38;

pub(crate) struct Circuit {
    client: reqwest::Client,
    url: reqwest::Url,
    base_url: String,
    local_ca: bool,
    credential: Option<String>,
    account: account::LocalAccount,
    inflight: Semaphore,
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
            || (credential.is_none()
                && url.scheme() == "http"
                && !url
                    .host_str()
                    .and_then(|host| host.parse::<Ipv4Addr>().ok())
                    .is_some_and(|ip| ip.is_loopback()))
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
        }))
    }

    fn from_remote_url(data: &Path, raw_url: &str) -> io::Result<Self> {
        let invalid = || io::Error::other("Invalid Circuit server URL");
        let url = frame_url(raw_url).ok_or_else(invalid)?;
        if url.scheme() == "http"
            && !url
                .host_str()
                .and_then(|host| host.parse::<Ipv4Addr>().ok())
                .is_some_and(|ip| ip.is_loopback())
        {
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
        })
    }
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
    require_local_request(&app, address, remote, &headers, false)?;
    if env_configured() {
        return Err(error(StatusCode::CONFLICT, "circuit_managed_by_env"));
    }
    let circuit = Circuit::from_remote_url(&app.config.data, &body.url)
        .map_err(|_| error(StatusCode::BAD_REQUEST, "circuit_invalid_url"))?;
    let health_url = circuit
        .url
        .join("/health")
        .map_err(|_| error(StatusCode::BAD_REQUEST, "circuit_invalid_url"))?;
    let reply = circuit
        .client
        .get(health_url)
        .timeout(Duration::from_secs(4))
        .send()
        .await
        .map_err(|_| unavailable())?;
    if !reply.status().is_success() {
        return Err(unavailable());
    }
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

async fn bounded_reply<T: serde::de::DeserializeOwned>(
    mut reply: reqwest::Response,
) -> Result<T, ApiError> {
    if reply
        .content_length()
        .is_some_and(|length| length > REPLY_LIMIT as u64)
    {
        return Err(unavailable());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = reply.chunk().await.map_err(|_| unavailable())? {
        if bytes.len() + chunk.len() > REPLY_LIMIT {
            return Err(unavailable());
        }
        bytes.extend_from_slice(&chunk);
    }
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
    if frame.v != 1 || bad_target {
        return Err(error(StatusCode::BAD_REQUEST, "circuit_invalid_frame"));
    }
    let _permit = circuit
        .inflight
        .try_acquire()
        .map_err(|_| error(StatusCode::TOO_MANY_REQUESTS, "circuit_busy"))?;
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
    if snapshot.v != 1
        || snapshot.offices.len() > MAX_OFFICES
        || snapshot.peers.len() >= MAX_OFFICES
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
