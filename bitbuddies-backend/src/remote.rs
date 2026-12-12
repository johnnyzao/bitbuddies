use crate::{
    api::{ApiError, error, json_body_type, matches_origin, outside_browser_origin},
    circuit::{Action, OfficeConnection, OfficeSignIn, remote_binding},
    sources::now,
};
use axum::{
    Json, Router,
    body::to_bytes,
    extract::{Request, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header, uri::Authority},
    middleware::{self, Next},
    response::{IntoResponse, Redirect, Response},
};
use hyper::server::conn::http1;
use hyper_util::{rt::TokioIo, service::TowerToHyperService};
use native_tls::{Identity, Protocol, TlsAcceptor};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    fs, io,
    net::{IpAddr, SocketAddr},
    path::{Path, PathBuf},
    sync::{Arc, Mutex, RwLock, Weak},
    time::Duration,
};
use tokio::{net::TcpListener, sync::{Semaphore, watch}, time::timeout};

mod session;
mod web;
pub(crate) mod managed;
pub(crate) mod control;
use session::{LIFETIME_MS, Sessions};
use web::WebOffice;

pub(crate) const COOKIE: &str = "bitbuddies_remote";
const LOGIN_PAGE: &str = "/circuit/login/";
const CHALLENGE_COOKIE: &str = "bitbuddies_circuit_challenge";
const OWNER_PROOF_TTL_MS: u64 = 60_000;

pub(crate) fn reserved_cookie(name: &str) -> bool {
    matches!(name, COOKIE | CHALLENGE_COOKIE | web::OFFICE_COOKIE | web::CHALLENGE_COOKIE | web::PREVIEW_PROOF)
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) struct PreviewOwner([u8; 32]);

impl PreviewOwner {
    pub(crate) fn from_gateway(proof: &[u8]) -> Self {
        use sha2::{Digest, Sha256};
        Self(Sha256::digest(proof).into())
    }
}

#[derive(Clone)]
pub struct Access {
    pub permissions: bool,
    pub terminal: bool,
    pub messages: bool,
    pub spawn: bool,
    /// The office owner working from another machine: every browser route, but never the
    /// routes that the host machine and its local agents call.
    pub full: bool,
}

impl Access {
    pub(crate) fn full() -> Self {
        Self { permissions: true, terminal: true, messages: true, spawn: true, full: true }
    }

    /// Whether the request comes from the office owner: a browser on the host itself or a
    /// remote session with full access.
    pub(crate) fn owner(remote: Option<&Self>) -> bool {
        remote.is_none_or(|access| access.full)
    }

    /// Whether the request is a remote session with full access.
    pub(crate) fn remote_owner(remote: Option<&Self>) -> bool {
        remote.is_some_and(|access| access.full)
    }

    pub(crate) fn allows(&self, path: &str, method: &Method) -> bool {
        let read = matches!(*method, Method::GET | Method::HEAD);
        if self.full {
            return !host_only(path);
        }
        if !path.starts_with("/api/") {
            return read;
        }
        let route: Vec<_> = path.trim_start_matches('/').split('/').collect();
        match route.as_slice() {
            ["api", "mod", "summary"] => read,
            [
                "api",
                "access" | "health" | "snapshot" | "stream" | "updates",
            ] => read,
            ["api", "stats" | "timeline", ..] => read,
            ["api", "agents", _] => read,
            ["api", "agents", _, "terminal"] | ["api", "sessions" | "deliveries", ..] => {
                self.terminal && read
            }
            ["api", "permissions", _] | ["api", "permissions", _, "receipt"] => self.permissions && read,
            ["api", "permissions", _, "decision"] => self.permissions && *method == Method::POST,
            ["api", "messages", ..] => self.messages,
            ["api", "dictation", ..] => {
                (self.messages || self.spawn) && (read || *method == Method::POST)
            }
            ["api", "spawn", ..] => self.spawn && (read || *method == Method::POST),
            _ => false,
        }
    }
}

/// Routes called by the host helper, hooks and local agents. A browser never needs them, so
/// no remote session reaches them, whatever its access.
fn host_only(path: &str) -> bool {
    let route: Vec<_> = path.trim_start_matches('/').split('/').collect();
    matches!(
        route.as_slice(),
        ["api", "host", ..]
            | ["api", "codex", "events" | "bridge", ..]
            | ["api", "mod", "inbox", ..]
            | ["api", "antigravity", "inbox"]
            | ["api", "permissions"]
            | ["dot", ..]
    )
}

pub struct Remote {
    app: Weak<crate::api::App>,
    verified_owner: Mutex<Option<([u8; 32], u64)>>,
    #[cfg(test)]
    fixture_binding: Option<[u8; 32]>,
    sessions: Sessions,
    addrs: SocketAddr,
    http_addr: Option<SocketAddr>,
    public_port: u16,
    access: Access,
    hosts: HashSet<String>,
    cert: Option<PathBuf>,
    web: Option<WebOffice>,
    connector: Option<managed::Connector>,
    revocation: watch::Sender<()>,
    attempts: Mutex<HashMap<IpAddr, (u64, u8)>>,
    login_slots: Semaphore,
    audit: Audit,
}

impl Remote {
    pub fn load(app: &Arc<crate::api::App>) -> io::Result<Option<Arc<Self>>> {
        if !configured() {
            return Ok(None);
        }
        if !app.config.local {
            return Err(invalid("Remote Circuit access needs a loopback-only office."));
        }
        let state = &app.config.data;
        let host: IpAddr = crate::config::setting("BITBUDDIES_REMOTE_HOST")
            .or_else(|_| crate::config::setting("BITBUDDIES_REMOTE_BIND"))
            .unwrap_or_else(|_| "0.0.0.0".to_owned())
            .parse()
            .map_err(|_| invalid("Invalid BITBUDDIES_REMOTE_HOST."))?;
        let port = crate::config::setting("BITBUDDIES_REMOTE_PORT")
            .ok()
            .map(|v| v.parse::<u16>())
            .transpose()
            .map_err(|_| invalid("Invalid BITBUDDIES_REMOTE_PORT."))?
            .unwrap_or(4748);
        let public_port = crate::config::setting("BITBUDDIES_REMOTE_PUBLIC_PORT")
            .ok()
            .and_then(|value| value.parse().ok())
            .filter(|number| *number != 0)
            .unwrap_or(port);
        let http_addr = crate::config::setting("BITBUDDIES_REMOTE_HTTP_PORT")
            .ok()
            .and_then(|value| value.parse::<u16>().ok())
            .filter(|number| *number != 0 && *number != port)
            .map(|number| SocketAddr::new(host, number));
        let user_tls = crate::config::setting_os("HOME")
            .or_else(|| crate::config::setting_os("USERPROFILE"))
            .map(PathBuf::from)
            .map(|home| home.join(".bitbuddies/remote-tls/server"));
        let default_tls = state.join("remote-tls/server");
        let cert = crate::config::setting_os("BITBUDDIES_REMOTE_TLS_DIR")
            .map(PathBuf::from)
            .or_else(|| default_tls.is_dir().then_some(default_tls.clone()))
            .or(user_tls)
            .unwrap_or(default_tls);
        let tls = cert.join("server.crt").is_file() && cert.join("server.key").is_file();
        let plain = crate::config::setting("BITBUDDIES_REMOTE_INSECURE_HTTP")
            .ok()
            .is_some_and(|v| v.trim() == "1");
        if !tls && !(plain && host.is_loopback()) {
            return Err(invalid(
                "Remote access requires an HTTPS certificate and its key.",
            ));
        }
        let allow = crate::config::setting("BITBUDDIES_REMOTE_ALLOW").unwrap_or_default();
        let capabilities: HashSet<_> = allow
            .split(',')
            .map(|feature| feature.trim().to_ascii_lowercase())
            .collect();
        let web = crate::config::setting_os("BITBUDDIES_REMOTE_WEB_HOST")
            .map(|value| {
                let private = matches!(host, IpAddr::V4(address) if address.is_private());
                let bind_allowed = if app.config.docker { docker_web_configured() && private } else { host.is_loopback() };
                if !bind_allowed || !tls || http_addr.is_some()
                    || !capabilities.contains("full")
                {
                    return Err(invalid("Browser gateway requires a private TLS listener with full access."));
                }
                let mut office = value.into_string().ok().and_then(WebOffice::parse)
                    .ok_or_else(|| invalid("BITBUDDIES_REMOTE_WEB_HOST must name an office under a dedicated DNS suffix."))?;
                if app.config.docker || crate::config::setting_os("BITBUDDIES_REMOTE_PREVIEW_MAP").is_some() {
                    crate::config::setting("BITBUDDIES_REMOTE_PREVIEW_MAP").ok()
                        .and_then(|ports| office.set_preview_ports(&ports))
                        .ok_or_else(|| invalid("Set BITBUDDIES_REMOTE_PREVIEW_MAP to unique local and public port pairs."))?;
                }
                if app.config.docker {
                    office.restore_preference(state.join("remote-web-preference.json"), crate::circuit::remote_binding(app))?;
                }
                Ok(office)
            }).transpose()?;
        let hosts = crate::config::setting("BITBUDDIES_ALLOWED_HOSTS")
            .unwrap_or_default()
            .split(',')
            .map(|host| host.trim().to_ascii_lowercase())
            .filter(|h| !h.is_empty())
            .collect();
        let secret = secret(&state.join("remote-secret"))?;
        let sessions = Sessions::load(state, &secret, now());
        Ok(Some(Arc::new(Self {
            app: Arc::downgrade(app),
            verified_owner: Mutex::default(),
            #[cfg(test)]
            fixture_binding: None,
            sessions,
            addrs: SocketAddr::new(host, port),
            http_addr: tls.then_some(http_addr).flatten(),
            public_port: if web.is_some() { 443 } else { public_port },
            access: if capabilities.contains("full") {
                Access::full()
            } else {
                Access {
                    permissions: allow.trim().is_empty() || capabilities.contains("permissions"),
                    terminal: capabilities.contains("terminal"),
                    messages: capabilities.contains("messages"),
                    spawn: capabilities.contains("spawn"),
                    full: false,
                }
            },
            audit: Audit::new(state.join("remote-audit.jsonl")),
            hosts,
            cert: tls.then_some(cert),
            web,
            connector: None,
            revocation: watch::Sender::new(()),
            attempts: Mutex::new(HashMap::new()),
            login_slots: Semaphore::new(2),
        })))
    }

    /// Where previews listen and how they answer TLS, matching this listener.
    pub(crate) fn preview_listener(&self) -> (IpAddr, u16, Option<tokio_native_tls::TlsAcceptor>) {
        let tls = self.cert.as_deref().and_then(|dir| identity(dir).ok());
        (self.addrs.ip(), self.public_port, tls)
    }

    pub(crate) fn preview_owner(&self, headers: &HeaderMap, secure: bool, port: Option<u16>) -> Option<PreviewOwner> {
        let host: Authority = headers.get(header::HOST)?.to_str().ok()?.parse().ok()?;
        if !self.access.full || secure != self.https() {
            return None;
        }
        if let (Some(web), Some(port)) = (&self.web, port) {
            if !secure || web.preview_host(port).as_deref() != Some(host.as_str()) {
                return None;
            }
            return self.active_preview_proof(cookie(headers, web::PREVIEW_PROOF)?);
        }
        if !self.allowed_host(&host) {
            return None;
        }
        self.active_session(headers).map(PreviewOwner)
    }

    pub(crate) fn active_preview_proof(&self, proof: &str) -> Option<PreviewOwner> {
        let (binding, at) = self.confirmed_binding()?;
        self.sessions.preview_proof(&binding, proof, at).map(PreviewOwner)
    }

    pub(crate) fn preview_ticket(&self, headers: &HeaderMap) -> Option<(PreviewOwner, String)> {
        self.web.as_ref()?;
        let host: Authority = headers.get(header::HOST)?.to_str().ok()?.parse().ok()?;
        if !self.access.full || !self.allowed_host(&host) { return None; }
        let (binding, at) = self.confirmed_binding()?;
        let cookie = cookie(headers, self.office_cookie())?;
        let audience = PreviewOwner(self.sessions.active_proof(&binding, cookie, at)?);
        Some((audience, self.sessions.preview_ticket(&binding, cookie, at)?))
    }

    pub(crate) fn preview_proof_cookie(&self, proof: &str, age: u64) -> HeaderValue {
        web::proof_cookie(proof, age)
    }

    pub(crate) fn accepts_web_preview(&self, headers: &HeaderMap, port: u16) -> bool {
        self.web.as_ref().filter(|web| self.access.full && web.enabled())
            .and_then(|web| web.preview_host(port))
            .is_some_and(|name| headers.get(header::HOST).is_some_and(|host| *host == name.as_str()))
    }

    pub(crate) fn office_web_origin(&self) -> Option<String> {
        self.web.as_ref().map(WebOffice::origin)
    }

    pub(crate) fn https(&self) -> bool {
        self.cert.is_some() || self.connector.is_some()
    }

    pub(crate) fn preview_web_origin(&self, port: u16) -> Option<String> {
        self.web.as_ref()?.preview_host(port).map(|name| format!("https://{name}"))
    }

    pub(crate) async fn until_invalid(&self, valid: impl Fn() -> bool) {
        let mut revocation = self.revocation.subscribe();
        while valid() {
            tokio::select! {
                _ = revocation.changed() => {}
                _ = tokio::time::sleep(Duration::from_secs(1)) => {}
            }
        }
    }

    fn office_cookie(&self) -> &'static str {
        if self.web.is_some() { web::OFFICE_COOKIE } else { COOKIE }
    }

    fn challenge_cookie(&self) -> &'static str {
        if self.web.is_some() { web::CHALLENGE_COOKIE } else { CHALLENGE_COOKIE }
    }

    fn binding(&self) -> Option<[u8; 32]> {
        #[cfg(test)]
        if self.fixture_binding.is_some() {
            return self.fixture_binding;
        }
        remote_binding(self.app.upgrade()?.as_ref())
            .filter(|binding| self.connector.as_ref().is_none_or(|connector| connector.owns(*binding)))
    }

    fn confirm(&self, binding: [u8; 32]) {
        if self.binding() == Some(binding) {
            *self.verified_owner.lock().expect("Circuit owner validation") = Some((binding, now()));
        }
    }

    fn confirmed_binding(&self) -> Option<([u8; 32], u64)> {
        let at = now();
        let binding = self.binding()?;
        let (confirmed, verified_at) = (*self.verified_owner.lock().expect("Circuit owner validation"))?;
        if binding != confirmed || at.saturating_sub(verified_at) >= OWNER_PROOF_TTL_MS {
            return None;
        }
        Some((self.session_binding(binding)?, at))
    }

    fn session_binding(&self, account: [u8; 32]) -> Option<[u8; 32]> {
        match &self.web {
            Some(web) => web.session_binding(account),
            None => Some(account),
        }
    }

    fn active_session(&self, headers: &HeaderMap) -> Option<[u8; 32]> {
        let (binding, at) = self.confirmed_binding()?;
        self.sessions.active_proof(&binding, cookie(headers, self.office_cookie())?, at)
    }

    fn allowed_host(&self, host: &Authority) -> bool {
        if let Some(web) = &self.web {
            return web.office(host);
        }
        let name = host
            .host()
            .trim_matches(['[', ']'])
            .trim_end_matches('.')
            .to_ascii_lowercase();
        self.hosts.contains(&name)
            || name == "localhost"
            || name.ends_with(".local")
            || name.parse::<IpAddr>().is_ok_and(|ip| {
                ip == self.addrs.ip()
                    || ip.is_loopback()
                    || matches!(ip,IpAddr::V4(ip) if ip.is_private() || ip.is_link_local() ||
                    matches!(ip.octets(),[100,64..=127,_,_]))
            })
    }
}

pub(crate) fn configured() -> bool {
    let active = |key| crate::config::setting(key).is_ok_and(|value| !value.trim().is_empty());
    match crate::config::setting("BITBUDDIES_REMOTE_ENABLED").as_deref().map(str::trim) {
        Ok("1") => true,
        // Existing TLS installations stay configured, but their old password is never used.
        Ok("") | Err(_) => active("BITBUDDIES_REMOTE_USER") && active("BITBUDDIES_REMOTE_PASSWORD_HASH"),
        Ok(_) => false,
    }
}

pub(crate) fn web_configured() -> bool {
    configured() && crate::config::setting_os("BITBUDDIES_REMOTE_WEB_HOST").is_some()
}

pub(crate) fn docker_web_configured() -> bool {
    crate::config::setting("BITBUDDIES_IN_DOCKER").as_deref() == Ok("1")
        && crate::config::setting("BITBUDDIES_REMOTE_DOCKER").as_deref() == Ok("1")
}

fn invalid(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, message)
}

fn secret(path: &Path) -> io::Result<[u8; 32]> {
    if let Ok(text) = fs::read_to_string(path) {
        let text = text.trim();
        if text.len() != 64 || !text.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(invalid("Invalid remote secret."));
        }
        let mut result = [0; 32];
        for (index, item) in result.iter_mut().enumerate() {
            *item = u8::from_str_radix(&text[index * 2..index * 2 + 2], 16)
                .map_err(|_| invalid("Invalid remote secret."))?;
        }
        return Ok(result);
    }
    use std::io::Write;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let mut result = [0; 32];
    getrandom::fill(&mut result)
        .map_err(|_| io::Error::other("Random number generator unavailable."))?;
    let mut opts = fs::OpenOptions::new();
    opts.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    opts.open(path)?.write_all(
        result
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
            .as_bytes(),
    )?;
    Ok(result)
}

pub async fn start(remote: Arc<Remote>, app: Router) -> io::Result<()> {
    let tls = remote
        .cert
        .as_ref()
        .map(|path| identity(path))
        .transpose()?;
    let listener = TcpListener::bind(remote.addrs).await?;
    let mut listeners = vec![listener];
    if let Some(address) = remote.http_addr {
        listeners.push(TcpListener::bind(address).await?);
    }
    // On restart, claim the origin before letting the connector forward any traffic.
    if let Some(connector) = &remote.connector && remote.web.as_ref().is_some_and(WebOffice::enabled) {
        connector.change(true).await?;
    }
    let connections = Arc::new(Semaphore::new(128));
    let validation = Arc::downgrade(&remote);
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(20));
        loop {
            interval.tick().await;
            let Some(remote) = validation.upgrade() else { break; };
            let Some(app) = remote.app.upgrade() else { break; };
            if let Some(connection) = OfficeConnection::linked(&app).await && connection.validate().await {
                remote.confirm(connection.binding);
            }
        }
    });
    println!(
        "BitBuddies Rust remote access at {} ({})",
        listeners[0].local_addr()?,
        if tls.is_some() { "HTTPS" } else { "HTTP local" }
    );
    let tls = Arc::new(RwLock::new(tls));
    if let Some(cert) = remote.cert.clone() {
        let tls = tls.clone();
        tokio::spawn(async move {
            let updated = |name: &str| {
                fs::metadata(cert.join(name))
                    .and_then(|meta| meta.modified())
                    .ok()
            };
            let stamp = || (updated("server.crt"), updated("server.key"));
            let mut previous = stamp();
            loop {
                tokio::time::sleep(Duration::from_secs(15)).await;
                let next = stamp();
                if next != previous
                    && let Ok(acceptor) = identity(&cert)
                {
                    *tls.write().expect("TLS configuration") = Some(acceptor);
                    previous = next;
                }
            }
        });
    }
    for listener in listeners {
        let connections = connections.clone();
        let app = app.clone();
        let tls = tls.clone();
        let remote = remote.clone();
        tokio::spawn(async move {
            while let Ok((tcp, peer)) = listener.accept().await {
                let Ok(permit) = connections.clone().try_acquire_owned() else {
                    continue;
                };
                let app = app.clone().layer(middleware::from_fn_with_state(
                    (remote.clone(), peer.ip()),
                    gate,
                ));
                let tls = tls.read().expect("TLS configuration").clone();
                let redirect = remote.clone();
                tokio::spawn(async move {
                    let _permit = permit;
                    let mut http = http1::Builder::new();
                    http.timer(hyper_util::rt::TokioTimer::new())
                        .header_read_timeout(Duration::from_secs(15));
                    let service = TowerToHyperService::new(app);
                    if let Some(tls) = tls {
                        let mut first = [0; 1];
                        let Ok(Ok(1)) =
                            timeout(Duration::from_secs(15), tcp.peek(&mut first)).await
                        else {
                            return;
                        };
                        if first[0] != 0x16 {
                            let service = hyper::service::service_fn(
                                move |request: hyper::Request<hyper::body::Incoming>| {
                                    let redirect = redirect.clone();
                                    async move {
                                        Ok::<_, std::convert::Infallible>(redirect_http(
                                            &redirect,
                                            request.headers(),
                                            request.uri(),
                                        ))
                                    }
                                },
                            );
                            let _ = http.serve_connection(TokioIo::new(tcp), service).await;
                            return;
                        }
                        if let Ok(Ok(stream)) =
                            timeout(Duration::from_secs(15), tls.accept(tcp)).await
                        {
                            let _ = http.serve_connection(TokioIo::new(stream), service).await;
                        }
                    } else if redirect.connector.is_some() {
                        let routed = hyper::service::service_fn(move |request: hyper::Request<hyper::body::Incoming>| {
                            let service = service.clone();
                            let remote = redirect.clone();
                            async move {
                                if request.headers().get(header::HOST).is_some_and(|host| host.as_bytes().starts_with(b"p"))
                                    && let Some(app) = remote.app.upgrade()
                                {
                                    return Ok(app.previews.managed_request(&remote, request).await);
                                }
                                hyper::service::Service::call(&service, request).await
                            }
                        });
                        let _ = http.serve_connection(TokioIo::new(tcp), routed).with_upgrades().await;
                    } else {
                        let _ = http.serve_connection(TokioIo::new(tcp), service).await;
                    }
                });
            }
        });
    }
    Ok(())
}

fn redirect_http(remote: &Remote, headers: &HeaderMap, uri: &Uri) -> Response {
    let Some(host) = headers
        .get(header::HOST)
        .and_then(|value| value.to_str().ok())
        .and_then(|host| host.parse::<Authority>().ok())
        .filter(|host| remote.allowed_host(host))
    else {
        return failure(StatusCode::FORBIDDEN, "Remote host not allowed");
    };
    if remote.web.as_ref().is_some_and(|web| !web.enabled()) {
        return failure(StatusCode::SERVICE_UNAVAILABLE, "remote access is off at the office");
    }
    if retired_login(uri.path()) {
        return StatusCode::NOT_FOUND.into_response();
    }
    let path = uri
        .path_and_query()
        .map(|path| path.as_str())
        .unwrap_or("/");
    let domain = host.host();
    let location = match remote.public_port {
        0 => format!("https://{host}{path}"),
        443 => format!("https://{domain}{path}"),
        port => format!("https://{domain}:{port}{path}"),
    };
    let mut response = StatusCode::PERMANENT_REDIRECT.into_response();
    if let Ok(value) = HeaderValue::from_str(&location) {
        response.headers_mut().insert(header::LOCATION, value);
    }
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

fn identity(dir: &Path) -> io::Result<tokio_native_tls::TlsAcceptor> {
    let cert = fs::read(dir.join("server.crt"))?;
    let key = fs::read(dir.join("server.key"))?;
    let identity = Identity::from_pkcs8(&cert, &key).map_err(io::Error::other)?;
    let acceptor = TlsAcceptor::builder(identity)
        .min_protocol_version(Some(Protocol::Tlsv12))
        .build()
        .map_err(io::Error::other)?;
    Ok(acceptor.into())
}

enum RemoteRoute {
    SignIn,
    SignOut,
    SignInInfo,
    LoginWithoutSlash,
    LoginPage,
    Certificate,
    PublicAsset,
    Office,
}

fn retired_login(path: &str) -> bool {
    matches!(path, "/login" | "/login/")
}

// Only the visual dependencies of the shared sign-in page are public, not the street,
// the other account pages, or any of the Circuit API.
fn circuit_login_asset(path: &str) -> bool {
    matches!(
        path,
        "/circuit/account.css"
            | "/circuit/return-office.css"
            | "/circuit/return-office.js"
            | "/circuit/map-art.js"
            | "/circuit/layout.js"
            | "/circuit/environment-layout.js"
            | "/circuit/blocks-layout.js"
            | "/circuit/extension-art.js"
            | "/circuit/blocks-art.js"
            | "/circuit/landscape-art.js"
            | "/circuit/street-art.js"
            | "/circuit/blocks-world.js"
            | "/circuit/ambience.js"
            | "/circuit/actors.js"
            | "/circuit/motion.js"
            | "/circuit/account-stage.js"
            | "/circuit/account.js"
            | "/circuit/account-page.js"
            | "/circuit/assets/icon-32.png"
            | "/circuit/assets/animated.png"
            | "/circuit/assets/google-g.png"
            | "/circuit/assets/return-office-01.png"
            | "/circuit/assets/pixelifysans.ttf"
            | "/circuit/assets/jersey15.ttf"
    )
}

impl RemoteRoute {
    fn for_request(method: &Method, path: &str) -> Self {
        match (method, path) {
            (&Method::POST, "/api/remote/login") => Self::SignIn,
            (&Method::POST, "/api/remote/logout") => Self::SignOut,
            (&Method::GET, "/api/remote/login") => Self::SignInInfo,
            (&Method::GET | &Method::HEAD, "/circuit/login") => Self::LoginWithoutSlash,
            (&Method::GET | &Method::HEAD, LOGIN_PAGE | "/circuit/google/") => Self::LoginPage,
            (&Method::GET | &Method::HEAD, "/remote/ca.crt") => Self::Certificate,
            (&Method::GET | &Method::HEAD, "/manifest.webmanifest" | "/favicon.ico") => Self::PublicAsset,
            (&Method::GET | &Method::HEAD, asset) if asset.starts_with("/assets/brand/") => Self::PublicAsset,
            (&Method::GET | &Method::HEAD, asset) if circuit_login_asset(asset) => Self::PublicAsset,
            _ => Self::Office,
        }
    }
}

async fn gate(
    State((remote, peer)): State<(Arc<Remote>, IpAddr)>,
    mut request: Request,
    next: Next,
) -> Response {
    let Some(host) = request
        .headers()
        .get(header::HOST)
        .and_then(|h| h.to_str().ok())
        .and_then(|h| h.parse::<Authority>().ok())
        .filter(|h| remote.allowed_host(h))
    else {
        return failure(StatusCode::FORBIDDEN, "Remote host not allowed");
    };
    if remote.web.as_ref().is_some_and(|web| !web.enabled()) {
        return failure(StatusCode::SERVICE_UNAVAILABLE, "remote access is off at the office");
    }
    let scheme = if remote.https() { "https" } else { "http" };
    let path = request.uri().path();
    // The retired entry must not fall through to the guest authentication redirect.
    if retired_login(path) {
        return StatusCode::NOT_FOUND.into_response();
    }
    let api = path.starts_with("/api/");
    let headers = request.headers();
    let write = !matches!(*request.method(), Method::GET | Method::HEAD | Method::OPTIONS);
    if api && (outside_browser_origin(headers) || !matches_origin(headers, scheme, Some(&host))
        || (remote.web.is_some() && write && !headers.contains_key(header::ORIGIN)))
    {
        return failure(StatusCode::FORBIDDEN, "remote origin not allowed");
    }

    match RemoteRoute::for_request(request.method(), path) {
        RemoteRoute::SignIn => return login(remote, peer, &format!("{scheme}://{host}/circuit/google/"), request).await,
        RemoteRoute::SignOut => return logout(&remote, headers),
        RemoteRoute::SignInInfo => return (
            [(header::CACHE_CONTROL, "no-store")],
            Json(json!({ "remote": true, "localCertificate": remote.web.is_none() && remote.cert.is_some() })),
        ).into_response(),
        RemoteRoute::LoginWithoutSlash => return Redirect::to(LOGIN_PAGE).into_response(),
        RemoteRoute::Certificate => return if remote.web.is_some() {
            StatusCode::NOT_FOUND.into_response()
        } else {
            ca_certificate(&remote)
        },
        RemoteRoute::PublicAsset => {}
        RemoteRoute::LoginPage => {
            if remote.active_session(headers).is_some() {
                return Redirect::to("/").into_response();
            }
            request.extensions_mut().insert(remote.access.clone());
            let mut response = next.run(request).await;
            response.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
            response.headers_mut().remove(header::LAST_MODIFIED);
            return response;
        }
        RemoteRoute::Office => {
            if remote.active_session(headers).is_none() {
                return if api {
                    failure(StatusCode::UNAUTHORIZED, "log in to the office")
                } else {
                    Redirect::to(LOGIN_PAGE).into_response()
                };
            }
        }
    }
    if !remote.access.allows(path, request.method()) {
        return failure(StatusCode::FORBIDDEN, "action unavailable in remote access");
    }
    let entry = (remote.access.full && write)
        .then(|| (request.method().to_string(), path.to_owned()));
    let stream_headers = (api && !write).then(|| headers.clone());
    request.extensions_mut().insert(remote.access.clone());
    let mut response = next.run(request).await;
    if let Some((method, path)) = entry {
        remote.audit.record(peer, &method, &path, response.status());
    }
    if remote.web.is_some() {
        response.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("private, no-store"));
    }
    if let Some(headers) = stream_headers
        && response.headers().get(header::CONTENT_TYPE).is_some_and(|value| value.as_bytes().starts_with(b"text/event-stream"))
    {
        use futures_util::StreamExt;
        let (parts, body) = response.into_parts();
        let body = axum::body::Body::from_stream(async_stream::stream! {
            let mut chunks = body.into_data_stream();
            let closed = remote.until_invalid(|| remote.active_session(&headers).is_some());
            tokio::pin!(closed);
            loop {
                tokio::select! {
                    biased;
                    _ = &mut closed => break,
                    chunk = chunks.next() => match chunk {
                        Some(chunk) => yield chunk,
                        None => break,
                    },
                }
            }
        });
        return Response::from_parts(parts, body);
    }
    response
}

/// An append-only record of what a full-access remote session changed: who, from where, which
/// route and the outcome. Request bodies stay out, since they may hold prompts or code.
struct Audit {
    path: PathBuf,
    lock: Mutex<()>,
}

const AUDIT_LIMIT: u64 = 1024 * 1024;

impl Audit {
    fn new(path: PathBuf) -> Self {
        Self { path, lock: Mutex::new(()) }
    }

    fn record(&self, peer: IpAddr, method: &str, path: &str, status: StatusCode) {
        let line = json!({"at":now(),"peer":peer.to_string(),"method":method,"path":path,
            "status":status.as_u16()});
        let _guard = self.lock.lock().expect("remote audit");
        if fs::metadata(&self.path).is_ok_and(|meta| meta.len() > AUDIT_LIMIT) {
            let _ = fs::rename(&self.path, self.path.with_extension("jsonl.1"));
        }
        let written = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&self.path)
            .and_then(|mut file| {
                use io::Write;
                writeln!(file, "{line}")
            });
        if let Err(problem) = written {
            eprintln!("BitBuddies could not write the remote audit: {problem}");
        }
    }
}

fn logout(remote: &Remote, headers: &HeaderMap) -> Response {
    if !json_body_type(headers) {
        return failure(StatusCode::UNSUPPORTED_MEDIA_TYPE, "envie JSON");
    }
    if let Some(binding) = remote.binding().and_then(|binding| remote.session_binding(binding))
        && let Some(encoded) = cookie(headers, remote.office_cookie())
    {
        let result = remote.sessions.end(&binding, encoded, now());
        remote.revocation.send_replace(());
        if result.is_err() {
            return failure(StatusCode::INTERNAL_SERVER_ERROR, "could not save revocation");
        }
    }
    cookie_response(remote.office_cookie(), "", 0, remote.https(), json!({ "ok": true }))
}

fn ca_certificate(remote: &Remote) -> Response {
    let certificate = remote.cert.as_deref()
        .and_then(|directory| fs::read(directory.join("ca.crt")).ok())
        .filter(|data| data.starts_with(b"-----BEGIN CERTIFICATE-----"));
    match certificate {
        Some(data) => (
            [
                ("content-type", "application/x-x509-ca-cert"),
                ("cache-control", "no-store"),
                ("content-disposition", "attachment; filename=bitbuddies-ca.crt"),
            ],
            data,
        )
            .into_response(),
        None => failure(StatusCode::NOT_FOUND, "CA certificate unavailable"),
    }
}

fn cookie<'a>(headers: &'a HeaderMap, key: &str) -> Option<&'a str> {
    let mut values = headers.get_all(header::COOKIE).iter().filter_map(|line| line.to_str().ok())
        .flat_map(|line| line.split(';'))
        .filter_map(|part| {
            let (name, value) = part.trim().split_once('=')?;
            (name == key).then_some(value)
        });
    let value = values.next()?;
    values.next().is_none().then_some(value)
}

async fn login(remote: Arc<Remote>, peer: IpAddr, redirect: &str, request: Request) -> Response {
    if !json_body_type(request.headers()) {
        return failure(StatusCode::UNSUPPORTED_MEDIA_TYPE, "envie JSON");
    }
    let challenge_name = remote.challenge_cookie();
    let challenge = cookie(request.headers(), challenge_name).map(str::to_owned);
    let authenticated = remote.active_session(request.headers()).is_some();
    let Ok(Ok(body)) = timeout(Duration::from_secs(10), to_bytes(request.into_body(), 8192)).await
    else {
        return failure(StatusCode::BAD_REQUEST, "invalid login data");
    };
    let Ok(action) = serde_json::from_slice::<Action>(&body) else {
        return failure(StatusCode::BAD_REQUEST, "circuit_invalid_login");
    };
    if matches!(action, Action::Status) {
        return ([(header::CACHE_CONTROL, "no-store")], Json(if authenticated {
            json!({ "state": "signed_in" })
        } else if remote.binding().is_some() {
            json!({ "state": "signed_out" })
        } else {
            json!({ "state": "remote_unlinked" })
        })).into_response();
    }
    if authenticated {
        return failure(StatusCode::CONFLICT, "circuit_signed_in");
    }
    let at = now();
    let Ok(_permit) = remote.login_slots.try_acquire() else {
        return slow_down();
    };
    if matches!(action, Action::RequestCode { .. } | Action::GoogleStart { .. }) {
        let mut attempts = remote.attempts.lock().expect("login timing");
        attempts.retain(|_, (start, _)| at.saturating_sub(*start) < 60_000);
        if attempts.len() > 4096 {
            return slow_down();
        }
        let entry = attempts.entry(peer).or_insert((at, 0));
        if entry.1 >= 5 {
            return slow_down();
        }
        entry.1 += 1;
    }
    let Some(app) = remote.app.upgrade() else {
        return failure(StatusCode::SERVICE_UNAVAILABLE, "circuit_remote_unavailable");
    };
    let Some(connection) = OfficeConnection::linked(&app).await else {
        return failure(StatusCode::FORBIDDEN, "circuit_remote_unavailable");
    };
    let Some(binding) = remote.session_binding(connection.binding) else {
        return failure(StatusCode::FORBIDDEN, "circuit_remote_unavailable");
    };
    let secure = remote.https();
    let response = match connection.sign_in(action, challenge.as_deref(), redirect).await {
        Ok(OfficeSignIn::CodeSent(challenge)) =>
            cookie_response(challenge_name, &challenge, 600, secure, json!({ "state": "code_sent" })),
        Ok(OfficeSignIn::GoogleAvailable(enabled, google_only)) => Json(if google_only {
            json!({ "enabled": enabled, "googleOnly": true })
        } else { json!({ "enabled": enabled }) }).into_response(),
        Ok(OfficeSignIn::GoogleStarted(url)) => Json(json!({ "url": url })).into_response(),
        Ok(OfficeSignIn::Verified) if remote.binding() == Some(connection.binding)
            && remote.session_binding(connection.binding) == Some(binding) => {
            remote.confirm(connection.binding);
            remote.attempts.lock().expect("login timing").remove(&peer);
            let at = now();
            match remote.sessions.issue(&binding, at) {
                Ok(token) => {
                    let mut response = cookie_response(remote.office_cookie(), &token, LIFETIME_MS / 1000, secure, json!({ "state": "signed_in" }));
                    response.headers_mut().append(header::SET_COOKIE, login_cookie(challenge_name, "", 0, secure));
                    response
                }
                Err(_) => failure(StatusCode::INTERNAL_SERVER_ERROR, "could not create a session"),
            }
        }
        Ok(OfficeSignIn::Verified) => failure(StatusCode::FORBIDDEN, "circuit_remote_unavailable"),
        Err(problem) => problem.into_response(),
    };
    let mut response = response;
    response.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

fn login_cookie(name: &str, token: &str, max_age: u64, secure: bool) -> HeaderValue {
    let path = if name == CHALLENGE_COOKIE { "/api/remote/login" } else { "/" };
    let value = format!(
        "{name}={token}; Max-Age={max_age}; Path={path}; HttpOnly; SameSite=Strict{}",
        if secure { "; Secure" } else { "" }
    );
    HeaderValue::from_str(&value).expect("safe cookie")
}

fn cookie_response(name: &str, token: &str, max_age: u64, secure: bool, body: Value) -> Response {
    (
        [
            (
                header::SET_COOKIE,
                login_cookie(name, token, max_age, secure),
            ),
            (header::CACHE_CONTROL, HeaderValue::from_static("no-store")),
        ],
        Json(body),
    )
        .into_response()
}

fn failure(status: StatusCode, message: &'static str) -> Response {
    let value: ApiError = error(status, message);
    let mut response = value.into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

fn slow_down() -> Response {
    let mut response = failure(StatusCode::TOO_MANY_REQUESTS, "circuit_code_rate_limited");
    response
        .headers_mut()
        .insert(header::RETRY_AFTER, HeaderValue::from_static("60"));
    response
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::{Fixture, json_body, request};
    use axum::body::Body;
    use base64::Engine;
    use tower::ServiceExt;
    const BINDING: [u8; 32] = [83; 32];

    #[tokio::test]
    async fn preview_access_stays_with_the_browser_that_requested_the_link() {
        let fixture = Fixture::new();
        let (state, local) = fixture.app();
        let remote = Arc::new(Remote {
            app: Weak::new(),
            verified_owner: Mutex::new(Some((BINDING, now()))),
            fixture_binding: Some(BINDING),
            sessions: Sessions::load(&fixture.root, &[71; 32], now()),
            addrs: "127.0.0.1:5480".parse().unwrap(),
            http_addr: None,
            public_port: 5480,
            access: Access::full(),
            audit: Audit::new(fixture.root.join("remote-audit.jsonl")),
            hosts: HashSet::new(),
            cert: None,
            web: None,
            connector: None,
            revocation: watch::Sender::new(()),
            attempts: Mutex::default(),
            login_slots: Semaphore::new(2),
        });
        state.previews.serve_remote(remote.clone());
        let first = format!("{COOKIE}={}", remote.sessions.issue(&BINDING, now()).unwrap());
        let other = format!("{COOKIE}={}", remote.sessions.issue(&BINDING, now()).unwrap());
        let fixture_page = base64::engine::general_purpose::STANDARD.encode("<h1>Signed preview fixture</h1>");
        let local_publish = Request::builder().method(Method::POST).uri("/api/host/previews/static")
            .header(header::HOST, format!("127.0.0.1:{}", fixture.config.port))
            .header(header::CONTENT_TYPE, "application/json")
            .header(crate::previews::HOST_HEADER, "1")
            .body(Body::from(json!({"name":"access","project":"fixture","files":{"index.html":fixture_page}}).to_string()))
            .unwrap();
        let published = local.clone().oneshot(local_publish).await.unwrap();
        assert_eq!(published.status(), StatusCode::CREATED);
        let published = json_body(published).await;
        let id = published["id"].as_str().unwrap();
        let owner = local.layer(middleware::from_fn_with_state(
            (remote, "127.0.0.1".parse::<IpAddr>().unwrap()), gate,
        ));
        let call = |path: &str, cookie: &str| Request::builder().method(Method::POST).uri(path)
            .header(header::HOST, "127.0.0.1:5480")
            .header(header::ORIGIN, "http://127.0.0.1:5480")
            .header(header::COOKIE, cookie)
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from("{}")).unwrap();
        let link = owner.clone().oneshot(call(&format!("/api/previews/{id}/link"), &first)).await.unwrap();
        assert_eq!(link.status(), StatusCode::OK);
        let link = json_body(link).await;
        let url = link["url"].as_str().unwrap();
        let base = format!("http://127.0.0.1:{}", published["port"].as_u64().unwrap());
        let client = reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).build().unwrap();
        for cookie in ["", other.as_str()] {
            let refused = client.get(url).header(header::COOKIE, cookie).send().await.unwrap();
            assert_eq!(refused.headers()[header::LOCATION], "http://127.0.0.1:5480/");
            assert!(!refused.headers().contains_key(header::SET_COOKIE));
        }
        let valid = client.get(url).header(header::COOKIE, &first).send().await.unwrap();
        assert_eq!(valid.headers()[header::LOCATION], "/");
        let preview = valid.headers()[header::SET_COOKIE].to_str().unwrap().split(';').next().unwrap();
        let signed_in = format!("{first}; {preview}");
        let page = client.get(&base).header(header::COOKIE, &signed_in).send().await.unwrap();
        assert!(page.text().await.unwrap().contains("Signed preview fixture"));
        let replay = client.get(url).header(header::COOKIE, &first).send().await.unwrap();
        assert!(!replay.headers().contains_key(header::SET_COOKIE));
        let signed_out = owner.clone().oneshot(call("/api/remote/logout", &first)).await.unwrap();
        assert_eq!(signed_out.status(), StatusCode::OK);
        let expired = client.get(&base).header(header::COOKIE, &signed_in).send().await.unwrap();
        assert_eq!(expired.headers()[header::LOCATION], "http://127.0.0.1:5480/");
        let closed = owner.oneshot(call(&format!("/api/previews/{id}/close"), &other)).await.unwrap();
        assert_eq!(closed.status(), StatusCode::NO_CONTENT);
    }

    #[tokio::test]
    async fn remote_without_permission_access_cannot_read_or_resolve_a_pending_request() {
        let fixture = Fixture::new();
        let (_, local) = fixture.app();
        let viewer = request(&local, Method::GET, "/api/stream", None).await;
        let snapshot = json_body(request(&local, Method::GET, "/api/snapshot", None).await).await;
        let session = &snapshot["agents"][0]["sessionId"];
        let registered = request(&local, Method::POST, "/api/permissions", Some(json!({
            "provider":"codex", "session_id":session, "tool_name":"exec_command",
            "tool_input":{"cmd":"synthetic private detail"}
        }))).await;
        assert_eq!(registered.status(), StatusCode::CREATED);
        let registered = json_body(registered).await;
        let detail = format!("/api/permissions/{}", registered["id"].as_str().unwrap());
        let decide = format!("{detail}/decision");
        let remote = Arc::new(Remote {
            app: Weak::new(),
            verified_owner: Mutex::new(Some((BINDING, now()))),
            fixture_binding: Some(BINDING),
            sessions: Sessions::load(&fixture.root, &[71; 32], now()),
            addrs: "127.0.0.1:5480".parse().unwrap(),
            http_addr: None,
            public_port: 5480,
            access: Access { permissions: false, messages: false, terminal: true, spawn: false, full: false },
            audit: Audit::new(fixture.root.join("remote-audit.jsonl")),
            hosts: HashSet::new(),
            cert: None,
            web: None,
            connector: None,
            revocation: watch::Sender::new(()),
            attempts: Mutex::default(),
            login_slots: Semaphore::new(2),
        });
        let token = remote.sessions.issue(&BINDING, now()).unwrap();
        let restricted = local.clone().layer(middleware::from_fn_with_state(
            (remote, "127.0.0.1".parse::<IpAddr>().unwrap()), gate,
        ));
        let wait = format!("{detail}/wait?timeout=0.05");
        let remote_request = |method, path: &str| {
            Request::builder().method(method).uri(path)
                .header(header::HOST, "127.0.0.1:5480")
                .header(header::ORIGIN, "http://127.0.0.1:5480")
                .header(header::COOKIE, format!("{COOKIE}={token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(r#"{"behavior":"allow"}"#)).unwrap()
        };
        let access = restricted.clone().oneshot(remote_request(Method::GET, "/api/access")).await.unwrap();
        assert_eq!(access.status(), StatusCode::OK);
        let access = json_body(access).await;
        assert_eq!(access["terminal"], true);
        assert_eq!(access["permissions"], false);
        let receipt = format!("{detail}/receipt");
        for (method, path) in [(Method::GET, &receipt), (Method::GET, &detail), (Method::HEAD, &detail), (Method::POST, &decide), (Method::GET, &wait)] {
            assert_eq!(restricted.clone().oneshot(remote_request(method, path)).await.unwrap().status(), StatusCode::FORBIDDEN, "{path}");
        }
        let snapshot = restricted.oneshot(remote_request(Method::GET, "/api/snapshot")).await.unwrap();
        assert_eq!(snapshot.status(), StatusCode::OK);
        assert!(!json_body(snapshot).await.to_string().contains("synthetic private detail"));
        let allowed = json_body(request(&local, Method::GET, &detail, None).await).await;
        assert_eq!(allowed["input"], "synthetic private detail");
        let pending = json_body(request(&local, Method::GET, &wait, None).await).await;
        assert_eq!(pending["status"], "pending");
        assert_eq!(json_body(request(&local, Method::GET, &receipt, None).await).await, json!({"status":"open"}));
        let decision = json!({"behavior":"allow"});
        assert_eq!(request(&local, Method::POST, &decide, Some(decision.clone())).await.status(), StatusCode::OK);
        assert_eq!(request(&local, Method::POST, &decide, Some(decision)).await.status(), StatusCode::CONFLICT);
        assert_eq!(json_body(request(&local, Method::GET, &receipt, None).await).await, json!({"status":"received"}));
        drop(viewer);
    }

    fn owner_browser(fixture: &Fixture, local: axum::Router) -> (axum::Router, String) {
        let audit = fixture.root.join("remote-audit.jsonl");
        let remote = Arc::new(Remote {
            app: Weak::new(),
            verified_owner: Mutex::new(Some((BINDING, now()))),
            fixture_binding: Some(BINDING),
            sessions: Sessions::load(&fixture.root, &[71; 32], now()),
            addrs: "127.0.0.1:5480".parse().unwrap(),
            http_addr: None,
            public_port: 5480,
            access: Access::full(),
            audit: Audit::new(audit.clone()),
            hosts: HashSet::new(),
            cert: None,
            web: None,
            connector: None,
            revocation: watch::Sender::new(()),
            attempts: Mutex::default(),
            login_slots: Semaphore::new(2),
        });
        let token = remote.sessions.issue(&BINDING, now()).unwrap();
        let owner = local.layer(middleware::from_fn_with_state(
            (remote, "100.64.0.7".parse::<IpAddr>().unwrap()), gate,
        ));
        (owner, token)
    }

    #[tokio::test]
    async fn owner_browser_decides_once_and_local_office_keeps_the_receipt_after_logout() {
        let fixture = Fixture::new();
        let (_, local) = fixture.app();
        let viewer = request(&local, Method::GET, "/api/stream", None).await;
        let snapshot = json_body(request(&local, Method::GET, "/api/snapshot", None).await).await;
        let session = &snapshot["agents"][0]["sessionId"];
        let registered = request(&local, Method::POST, "/api/permissions", Some(json!({
            "provider":"codex", "session_id":session, "tool_name":"exec_command",
            "tool_input":{"cmd":"fixture only"}
        }))).await;
        assert_eq!(registered.status(), StatusCode::CREATED);
        let ticket = json_body(registered).await;
        let id = ticket["id"].as_str().unwrap();
        let detail = format!("/api/permissions/{id}");
        let decide = format!("{detail}/decision");
        let receipt = format!("{detail}/receipt");
        let (owner, token) = owner_browser(&fixture, local.clone());
        let call = |method, path: &str, body: Value| {
            Request::builder().method(method).uri(path)
                .header(header::HOST, "home.local:5480")
                .header(header::ORIGIN, "http://home.local:5480")
                .header(header::COOKIE, format!("{COOKIE}={token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(body.to_string())).unwrap()
        };
        let second = owner.clone().oneshot(call(Method::GET, "/api/snapshot", json!({}))).await.unwrap();
        let second = json_body(second).await;
        let agent = second["agents"].as_array().unwrap().iter().find(|a| a["sessionId"] == *session).unwrap();
        assert_eq!(agent["permission"]["id"], id);
        let result = owner.clone().oneshot(call(Method::POST, &decide,
            json!({"behavior":"deny","message":"fixture refusal"}))).await.unwrap();
        assert_eq!(result.status(), StatusCode::OK);
        let original = request(&local, Method::GET, &format!("{detail}/wait?timeout=0.05"), None).await;
        assert_eq!(json_body(original).await["behavior"], "deny");
        assert_eq!(request(&local, Method::POST, &decide, Some(json!({"behavior":"allow"}))).await.status(), StatusCode::CONFLICT);
        let logout = owner.clone().oneshot(call(Method::POST, "/api/remote/logout", json!({}))).await.unwrap();
        assert_eq!(logout.status(), StatusCode::OK);
        let stale = owner.oneshot(call(Method::GET, &receipt, json!({}))).await.unwrap();
        assert_eq!(stale.status(), StatusCode::UNAUTHORIZED);
        let local_receipt = request(&local, Method::GET, &receipt, None).await;
        assert_eq!(json_body(local_receipt).await, json!({"status":"received"}));
        drop(viewer);
    }

    #[tokio::test]
    async fn full_remote_access_reaches_owner_routes_but_never_host_routes() {
        let fixture = Fixture::new();
        let (_, local) = fixture.app();
        let audit = fixture.root.join("remote-audit.jsonl");
        let (owner, token) = owner_browser(&fixture, local);
        let call = |method, path: &str| {
            Request::builder().method(method).uri(path)
                .header(header::HOST, "home.local:5480")
                .header(header::ORIGIN, "http://home.local:5480")
                .header(header::COOKIE, format!("{COOKIE}={token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from("{}")).unwrap()
        };
        let access = json_body(owner.clone().oneshot(call(Method::GET, "/api/access")).await.unwrap()).await;
        assert_eq!(access["owner"], true);
        assert_eq!(access["onHost"], false);
        assert_eq!(access["terminal"], true);
        for (method, path) in [
            (Method::GET, "/api/pty"),
            (Method::GET, "/api/bitbuddies/codex/overview"),
            (Method::GET, "/api/previews"),
            (Method::POST, "/api/agents/missing/dismiss"),
        ] {
            let status = owner.clone().oneshot(call(method, path)).await.unwrap().status();
            assert_ne!(status, StatusCode::FORBIDDEN, "{path}");
            assert_ne!(status, StatusCode::UNAUTHORIZED, "{path}");
        }
        for (method, path) in [
            (Method::POST, "/api/host/files/poll"),
            (Method::POST, "/api/host/previews"),
            (Method::POST, "/api/host/claude/poll"),
            (Method::POST, "/api/host/bitbuddies-codex/poll"),
            (Method::POST, "/api/codex/events"),
            (Method::POST, "/api/codex/bridge/poll"),
            (Method::POST, "/api/permissions"),
            (Method::POST, "/api/mod/inbox"),
            (Method::POST, "/api/antigravity/inbox"),
        ] {
            let status = owner.clone().oneshot(call(method, path)).await.unwrap().status();
            assert_eq!(status, StatusCode::FORBIDDEN, "{path}");
        }
        let recorded = fs::read_to_string(&audit).unwrap();
        assert!(recorded.contains("\"path\":\"/api/agents/missing/dismiss\""));
        assert!(recorded.contains("\"peer\":\"100.64.0.7\""));
        assert!(!recorded.contains("/api/pty"), "reads stay out of the audit");
        assert!(!recorded.contains("/api/host/"), "refused routes never ran");
    }

    #[tokio::test]
    async fn authenticated_remote_listener_preserves_local_only_boundaries() {
        let fixture = Fixture::new();
        let circuit = fixture.config.client.join("circuit");
        fs::create_dir_all(circuit.join("login")).unwrap();
        fs::write(circuit.join("login/index.html"), "<title>Circuit login fixture</title>").unwrap();
        fs::write(circuit.join("account.css"), ".account-card {}").unwrap();
        let (_, local) = fixture.app();
        let remote = Arc::new(Remote {
            app: Weak::new(),
            verified_owner: Mutex::new(Some((BINDING, now()))),
            fixture_binding: Some(BINDING),
            sessions: Sessions::load(&fixture.root, &[71; 32], now()),
            addrs: "127.0.0.1:5480".parse().unwrap(),
            http_addr: None,
            public_port: 5480,
            access: Access {
                permissions: true,
                messages: false,
                terminal: false,
                spawn: false,
                full: false,
            },
            audit: Audit::new(fixture.root.join("remote-audit.jsonl")),
            hosts: HashSet::new(),
            cert: None,
            web: None,
            connector: None,
            revocation: watch::Sender::new(()),
            attempts: Mutex::default(),
            login_slots: Semaphore::new(2),
        });
        let mut headers = HeaderMap::new();
        headers.insert(header::HOST, HeaderValue::from_static("127.0.0.1:5080"));
        let redirect = redirect_http(&remote, &headers, &"/?mobile=1".parse().unwrap());
        assert_eq!(redirect.status(), StatusCode::PERMANENT_REDIRECT);
        assert_eq!(
            redirect.headers()[header::LOCATION],
            "https://127.0.0.1:5480/?mobile=1"
        );
        assert_eq!(
            redirect_http(&remote, &headers, &"/login".parse().unwrap()).status(),
            StatusCode::NOT_FOUND
        );
        headers.insert(header::HOST, HeaderValue::from_static("untrusted.example"));
        assert_eq!(
            redirect_http(&remote, &headers, &"/".parse().unwrap()).status(),
            StatusCode::FORBIDDEN
        );
        let app = local.layer(middleware::from_fn_with_state(
            (remote.clone(), "127.0.0.1".parse::<IpAddr>().unwrap()),
            gate,
        ));
        let req =
            |method, path, cookie: Option<&str>, origin: Option<&str>, body: Option<Value>| {
                let mut r = Request::builder()
                    .method(method)
                    .uri(path)
                    .header(header::HOST, "127.0.0.1:5480");
                if let Some(cookie) = cookie {
                    r = r.header(header::COOKIE, cookie);
                }
                if let Some(origin) = origin {
                    r = r.header(header::ORIGIN, origin);
                }
                let body = if let Some(body) = body {
                    r = r.header(header::CONTENT_TYPE, "application/json");
                    Body::from(body.to_string())
                } else {
                    Body::empty()
                };
                r.body(body).unwrap()
            };
        assert_eq!(
            app.clone()
                .oneshot(req(Method::GET, "/api/snapshot", None, None, None))
                .await
                .unwrap()
                .status(),
            401
        );
        let page = app.clone()
            .oneshot(req(Method::GET, LOGIN_PAGE, None, None, None)).await.unwrap();
        assert_eq!(page.status(), StatusCode::OK);
        assert_eq!(page.headers()[header::CACHE_CONTROL], "no-store");
        assert_eq!(page.headers()[header::X_FRAME_OPTIONS], "DENY");
        assert_eq!(page.headers()[header::REFERRER_POLICY], "no-referrer");
        let body = to_bytes(page.into_body(), 100).await.unwrap();
        assert_eq!(body.as_ref(), b"<title>Circuit login fixture</title>");
        let asset = app.clone()
            .oneshot(req(Method::GET, "/circuit/account.css", None, None, None)).await.unwrap();
        assert_eq!(asset.status(), StatusCode::OK);
        for path in ["/login", "/login/"] {
            let response = app.clone()
                .oneshot(req(Method::GET, path, None, None, None)).await.unwrap();
            assert_eq!(response.status(), StatusCode::NOT_FOUND, "{path}");
            assert!(!response.headers().contains_key(header::LOCATION));
        }
        for path in ["/circuit/login", "/circuit/", "/circuit/login/index.html", "/circuit/register/", "/bundle/app.js"] {
            let response = app.clone()
                .oneshot(req(Method::GET, path, None, None, None)).await.unwrap();
            assert_eq!(response.headers()[header::LOCATION], LOGIN_PAGE, "{path}");
        }
        let account = app.clone()
            .oneshot(req(Method::POST, "/api/circuit/account", None, None, Some(json!({"action":"status"})))).await.unwrap();
        assert_eq!(account.status(), StatusCode::UNAUTHORIZED);
        let style = app.clone()
            .oneshot(req(Method::GET, "/manifest.webmanifest", None, None, None)).await.unwrap();
        assert_eq!(style.status(), StatusCode::NOT_FOUND); // Reached static serving without a cookie.
        let root = app.clone()
            .oneshot(req(Method::GET, "/", None, None, None)).await.unwrap();
        assert_eq!(root.headers()[header::LOCATION], LOGIN_PAGE);
        let wrong_scheme = app.clone()
            .oneshot(req(Method::GET, "/api/access", None, Some("https://127.0.0.1:5480"), None))
            .await.unwrap();
        assert_eq!(wrong_scheme.status(), StatusCode::FORBIDDEN);
        let login = app
            .clone()
            .oneshot(req(
                Method::POST,
                "/api/remote/login",
                None,
                Some("http://127.0.0.1:5480"),
                Some(json!({"user":"test","password":"private test password"})),
            ))
            .await
            .unwrap();
        assert_eq!(login.status(), StatusCode::BAD_REQUEST);
        assert!(!login.headers().contains_key(header::SET_COOKIE));
        let cookie = &format!("{COOKIE}={}", remote.sessions.issue(&BINDING, now()).unwrap());
        let signed_in = app.clone()
            .oneshot(req(Method::GET, LOGIN_PAGE, Some(cookie), None, None)).await.unwrap();
        assert_eq!(signed_in.headers()[header::LOCATION], "/");
        let access = app
            .clone()
            .oneshot(req(Method::GET, "/api/access", Some(cookie), None, None))
            .await
            .unwrap();
        let access = json_body(access).await;
        assert_eq!(access["remote"], true);
        assert_eq!(access["local"], false);
        assert_eq!(access["permissions"], true);
        assert_eq!(access["terminal"], false);
        for (method, path) in [
            (Method::GET, "/api/sessions/recent"),
            (Method::GET, "/api/world/status"),
            (Method::POST, "/api/permissions"),
            (Method::GET, "/api/permissions/test/wait"),
            (Method::POST, "/api/codex/events"),
            (Method::POST, "/api/pty"),
            (Method::POST, "/api/demo"),
        ] {
            let response = app
                .clone()
                .oneshot(req(method, path, Some(cookie), None, Some(json!({}))))
                .await
                .unwrap();
            assert_eq!(response.status(), 403, "{path}");
        }
        let cross = app
            .clone()
            .oneshot(req(
                Method::POST,
                "/api/remote/logout",
                Some(cookie),
                Some("https://example.invalid"),
                Some(json!({})),
            ))
            .await
            .unwrap();
        assert_eq!(cross.status(), 403);
        assert!(
            remote.sessions.active_proof(&BINDING, cookie.trim_start_matches("bitbuddies_remote="), now()).is_some()
        );
        let logout = app
            .clone()
            .oneshot(req(
                Method::POST,
                "/api/remote/logout",
                Some(cookie),
                None,
                Some(json!({})),
            ))
            .await
            .unwrap();
        assert_eq!(logout.status(), 200);
        assert!(fixture.root.join("remote-revoked.json").is_file());
        let stale = app
            .oneshot(req(Method::GET, "/api/snapshot", Some(cookie), None, None))
            .await
            .unwrap();
        assert_eq!(stale.status(), 401);
    }
}
