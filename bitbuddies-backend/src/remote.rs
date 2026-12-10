use crate::{
    api::{ApiError, error, json_body_type, matches_origin, outside_browser_origin},
    office::str_at,
    sources::now,
};
use axum::{
    Json, Router,
    body::to_bytes,
    extract::{Request, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header, uri::Authority},
    middleware::{self, Next},
    response::{Html, IntoResponse, Redirect, Response},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use hyper::server::conn::http1;
use hyper_util::{rt::TokioIo, service::TowerToHyperService};
use native_tls::{Identity, Protocol, TlsAcceptor};
use scrypt::{Params, scrypt};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs, io,
    net::{IpAddr, SocketAddr},
    path::{Path, PathBuf},
    sync::{Arc, Mutex, RwLock},
    time::Duration,
};
use subtle::ConstantTimeEq;
use tokio::{net::TcpListener, sync::Semaphore, time::timeout};
use unicode_normalization::UnicodeNormalization;

mod session;
use session::{LIFETIME_MS, Sessions};

pub(crate) const COOKIE: &str = "bitbuddies_remote";
const LOGIN: &str = include_str!("assets/login.html");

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
            ["api", "permissions", _] => self.permissions && read,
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

struct Password {
    params: Params,
    salt: Vec<u8>,
    hash: [u8; 32],
}

impl Password {
    fn parse(raw: &str) -> Option<Self> {
        let parts: Vec<_> = raw.split(':').collect();
        let ["scrypt", n, r, p, salt, hash] = parts.as_slice() else {
            return None;
        };
        let n: u8 = n.parse().ok()?;
        let r: u32 = r.parse().ok()?;
        let p: u32 = p.parse().ok()?;
        if !(10..=20).contains(&n)
            || !(1..=32).contains(&r)
            || !(1..=16).contains(&p)
            || (128u64 << n) * u64::from(r) > 128 * 1024 * 1024
            || (1u64 << n) * u64::from(r) * u64::from(p) > (1 << 21)
        {
            return None;
        }
        let salt = URL_SAFE_NO_PAD.decode(salt).ok()?;
        if !(12..=128).contains(&salt.len()) {
            return None;
        }
        Some(Self {
            params: Params::new(n, r, p, 32).ok()?,
            salt,
            hash: URL_SAFE_NO_PAD.decode(hash).ok()?.try_into().ok()?,
        })
    }

    fn verify(&self, password: &str) -> bool {
        let password: String = password.nfc().collect();
        let mut actual = [0; 32];
        scrypt(password.as_bytes(), &self.salt, &self.params, &mut actual).is_ok()
            && bool::from(actual.ct_eq(&self.hash))
    }
}

pub struct Remote {
    user: String,
    password: Password,
    sessions: Sessions,
    addrs: SocketAddr,
    http_addr: Option<SocketAddr>,
    public_port: u16,
    access: Access,
    hosts: HashSet<String>,
    cert: Option<PathBuf>,
    attempts: Mutex<HashMap<IpAddr, (u64, u8)>>,
    login_slots: Semaphore,
    audit: Audit,
}

impl Remote {
    pub fn load(state: &Path) -> io::Result<Option<Arc<Self>>> {
        let user = crate::config::setting("BITBUDDIES_REMOTE_USER").unwrap_or_default();
        let hash = crate::config::setting("BITBUDDIES_REMOTE_PASSWORD_HASH").unwrap_or_default();
        if user.trim().is_empty() && hash.trim().is_empty() {
            return Ok(None);
        }
        if user.trim().is_empty() {
            return Err(invalid("Remote user configuration incomplete."));
        }
        let password = Password::parse(hash.trim())
            .ok_or_else(|| invalid("Invalid remote password hash."))?;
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
        let hosts = crate::config::setting("BITBUDDIES_ALLOWED_HOSTS")
            .unwrap_or_default()
            .split(',')
            .map(|host| host.trim().to_ascii_lowercase())
            .filter(|h| !h.is_empty())
            .collect();
        let secret = secret(&state.join("remote-secret"))?;
        let sessions = Sessions::load(state, &secret, user.trim(), hash.trim(), now());
        Ok(Some(Arc::new(Self {
            user: user.trim().to_owned(),
            password,
            sessions,
            addrs: SocketAddr::new(host, port),
            http_addr: tls.then_some(http_addr).flatten(),
            public_port,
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
            attempts: Mutex::new(HashMap::new()),
            login_slots: Semaphore::new(2),
        })))
    }

    /// Where previews listen and how they answer TLS, matching this listener.
    pub(crate) fn preview_listener(&self) -> (IpAddr, u16, Option<tokio_native_tls::TlsAcceptor>) {
        let tls = self.cert.as_deref().and_then(|dir| identity(dir).ok());
        (self.addrs.ip(), self.public_port, tls)
    }

    pub(crate) fn preview_owner(&self, headers: &HeaderMap, secure: bool) -> Option<PreviewOwner> {
        let host: Authority = headers.get(header::HOST)?.to_str().ok()?.parse().ok()?;
        if !self.access.full || !self.allowed_host(&host) || secure != self.cert.is_some() {
            return None;
        }
        self.sessions.active_proof(token(headers)?, now()).map(PreviewOwner)
    }

    fn allowed_host(&self, host: &Authority) -> bool {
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
    let connections = Arc::new(Semaphore::new(128));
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
    LoginPage,
    Certificate,
    PublicAsset,
    Office,
}

impl RemoteRoute {
    fn for_request(method: &Method, path: &str) -> Self {
        match (method, path) {
            (&Method::POST, "/api/remote/login") => Self::SignIn,
            (&Method::POST, "/api/remote/logout") => Self::SignOut,
            (&Method::GET | &Method::HEAD, "/login") => Self::LoginPage,
            (&Method::GET | &Method::HEAD, "/remote/ca.crt") => Self::Certificate,
            (&Method::GET | &Method::HEAD, "/manifest.webmanifest" | "/favicon.ico") => Self::PublicAsset,
            (&Method::GET | &Method::HEAD, asset) if asset.starts_with("/assets/brand/") => Self::PublicAsset,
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
    let scheme = if remote.cert.is_some() { "https" } else { "http" };
    let path = request.uri().path();
    let api = path.starts_with("/api/");
    let headers = request.headers();
    if api && (outside_browser_origin(headers) || !matches_origin(headers, scheme, Some(&host))) {
        return failure(StatusCode::FORBIDDEN, "remote origin not allowed");
    }

    match RemoteRoute::for_request(request.method(), path) {
        RemoteRoute::SignIn => return login(remote, peer, request).await,
        RemoteRoute::SignOut => return logout(&remote, headers),
        RemoteRoute::Certificate => return ca_certificate(&remote),
        RemoteRoute::PublicAsset => {}
        route => {
            let authenticated = token(headers)
                .is_some_and(|cookie| remote.sessions.is_active(cookie, now()));
            if matches!(route, RemoteRoute::LoginPage) {
                return if authenticated {
                    Redirect::to("/").into_response()
                } else {
                    (
                        [
                            ("cache-control", "no-store"),
                            ("x-frame-options", "DENY"),
                            ("referrer-policy", "no-referrer"),
                        ],
                        Html(LOGIN),
                    )
                        .into_response()
                };
            }
            if !authenticated {
                return if api {
                    failure(StatusCode::UNAUTHORIZED, "log in to the office")
                } else {
                    Redirect::to("/login").into_response()
                };
            }
        }
    }
    if !remote.access.allows(path, request.method()) {
        return failure(StatusCode::FORBIDDEN, "action unavailable in remote access");
    }
    let changes = !matches!(*request.method(), Method::GET | Method::HEAD | Method::OPTIONS);
    let entry = (remote.access.full && changes)
        .then(|| (request.method().to_string(), path.to_owned()));
    request.extensions_mut().insert(remote.access.clone());
    let response = next.run(request).await;
    if let Some((method, path)) = entry {
        remote.audit.record(peer, &method, &path, response.status());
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
    if remote.sessions.end(token(headers).unwrap_or_default(), now()).is_err() {
        return failure(StatusCode::INTERNAL_SERVER_ERROR, "could not save revocation");
    }
    cookie_response("", 0, remote.cert.is_some())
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

fn token(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(header::COOKIE)?
        .to_str()
        .ok()?
        .split(';')
        .find_map(|part| {
            let (name, value) = part.trim().split_once('=')?;
            (name == COOKIE).then_some(value)
        })
}

async fn login(remote: Arc<Remote>, peer: IpAddr, request: Request) -> Response {
    if !json_body_type(request.headers()) {
        return failure(StatusCode::UNSUPPORTED_MEDIA_TYPE, "envie JSON");
    }
    let Ok(Ok(body)) = timeout(Duration::from_secs(10), to_bytes(request.into_body(), 8192)).await
    else {
        return failure(StatusCode::BAD_REQUEST, "invalid login data");
    };
    let Ok(json) = serde_json::from_slice::<Value>(&body) else {
        return failure(StatusCode::BAD_REQUEST, "invalid login data");
    };
    let at = now();
    let Ok(permit) = remote.login_slots.try_acquire() else {
        return slow_down();
    };
    {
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
    let verify = remote.clone();
    let user = str_at(&json, "user").trim().to_owned();
    let password = str_at(&json, "password").to_owned();
    let ty = tokio::task::spawn_blocking(move || {
        let name = Sha256::digest(user);
        let expected = Sha256::digest(&verify.user);
        verify.password.verify(&password) & bool::from(name.ct_eq(&expected))
    })
    .await
    .unwrap_or(false);
    drop(permit);
    if !ty {
        return failure(
            StatusCode::UNAUTHORIZED,
            "incorrect username or password",
        );
    }
    remote.attempts.lock().expect("login timing").remove(&peer);
    match remote.sessions.issue(now()) {
        Ok(token) => cookie_response(&token, LIFETIME_MS / 1000, remote.cert.is_some()),
        Err(_) => failure(
            StatusCode::INTERNAL_SERVER_ERROR,
            "could not create a session",
        ),
    }
}

fn cookie_response(token: &str, max_age: u64, secure: bool) -> Response {
    let value = format!(
        "{COOKIE}={token}; Max-Age={max_age}; Path=/; HttpOnly; SameSite=Strict{}",
        if secure { "; Secure" } else { "" }
    );
    (
        [
            (
                header::SET_COOKIE,
                HeaderValue::from_str(&value).expect("safe cookie"),
            ),
            (header::CACHE_CONTROL, HeaderValue::from_static("no-store")),
        ],
        Json(json!({"ok":true})),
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
    let mut response = failure(StatusCode::TOO_MANY_REQUESTS, "too many login attempts");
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
    use tower::ServiceExt;

    #[tokio::test]
    async fn preview_access_stays_with_the_browser_that_requested_the_link() {
        let fixture = Fixture::new();
        let (state, local) = fixture.app();
        let remote = Arc::new(Remote {
            user: "fixture".into(),
            password: Password { params: Params::new(10, 8, 1, 32).unwrap(), salt: vec![0; 16], hash: [0; 32] },
            sessions: Sessions::load(&fixture.root, &[71; 32], "fixture", "fixture-hash", now()),
            addrs: "127.0.0.1:5480".parse().unwrap(),
            http_addr: None,
            public_port: 5480,
            access: Access::full(),
            audit: Audit::new(fixture.root.join("remote-audit.jsonl")),
            hosts: HashSet::new(),
            cert: None,
            attempts: Mutex::default(),
            login_slots: Semaphore::new(2),
        });
        state.previews.serve_remote(remote.clone());
        let first = format!("{COOKIE}={}", remote.sessions.issue(now()).unwrap());
        let other = format!("{COOKIE}={}", remote.sessions.issue(now()).unwrap());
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
            user: "test".into(),
            password: Password { params: Params::new(10, 8, 1, 32).unwrap(), salt: vec![0; 16], hash: [0; 32] },
            sessions: Sessions::load(&fixture.root, &[71; 32], "test", "synthetic-hash", now()),
            addrs: "127.0.0.1:5480".parse().unwrap(),
            http_addr: None,
            public_port: 5480,
            access: Access { permissions: false, messages: false, terminal: true, spawn: false, full: false },
            audit: Audit::new(fixture.root.join("remote-audit.jsonl")),
            hosts: HashSet::new(),
            cert: None,
            attempts: Mutex::default(),
            login_slots: Semaphore::new(2),
        });
        let token = remote.sessions.issue(now()).unwrap();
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
        for (method, path) in [(Method::GET, &detail), (Method::HEAD, &detail), (Method::POST, &decide), (Method::GET, &wait)] {
            assert_eq!(restricted.clone().oneshot(remote_request(method, path)).await.unwrap().status(), StatusCode::FORBIDDEN, "{path}");
        }
        let snapshot = restricted.oneshot(remote_request(Method::GET, "/api/snapshot")).await.unwrap();
        assert_eq!(snapshot.status(), StatusCode::OK);
        assert!(!json_body(snapshot).await.to_string().contains("synthetic private detail"));
        let allowed = json_body(request(&local, Method::GET, &detail, None).await).await;
        assert_eq!(allowed["input"], "synthetic private detail");
        let pending = json_body(request(&local, Method::GET, &wait, None).await).await;
        assert_eq!(pending["status"], "pending");
        drop(viewer);
    }

    #[tokio::test]
    async fn full_remote_access_reaches_owner_routes_but_never_host_routes() {
        let fixture = Fixture::new();
        let (_, local) = fixture.app();
        let audit = fixture.root.join("remote-audit.jsonl");
        let remote = Arc::new(Remote {
            user: "test".into(),
            password: Password { params: Params::new(10, 8, 1, 32).unwrap(), salt: vec![0; 16], hash: [0; 32] },
            sessions: Sessions::load(&fixture.root, &[71; 32], "test", "synthetic-hash", now()),
            addrs: "127.0.0.1:5480".parse().unwrap(),
            http_addr: None,
            public_port: 5480,
            access: Access::full(),
            audit: Audit::new(audit.clone()),
            hosts: HashSet::new(),
            cert: None,
            attempts: Mutex::default(),
            login_slots: Semaphore::new(2),
        });
        let token = remote.sessions.issue(now()).unwrap();
        let owner = local.layer(middleware::from_fn_with_state(
            (remote, "100.64.0.7".parse::<IpAddr>().unwrap()), gate,
        ));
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
        let (_, local) = fixture.app();
        let salt = vec![77; 16];
        let params = Params::new(10, 8, 1, 32).unwrap();
        let mut hash = [0; 32];
        scrypt(b"private test password", &salt, &params, &mut hash).unwrap();
        let remote = Arc::new(Remote {
            user: "test".into(),
            password: Password { params, salt, hash },
            sessions: Sessions::load(&fixture.root, &[71; 32], "test", "synthetic-hash", now()),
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
            .oneshot(req(Method::GET, "/login", None, None, None)).await.unwrap();
        assert_eq!(page.status(), StatusCode::OK);
        let style = app.clone()
            .oneshot(req(Method::GET, "/manifest.webmanifest", None, None, None)).await.unwrap();
        assert_eq!(style.status(), StatusCode::NOT_FOUND); // Reached static serving without a cookie.
        let root = app.clone()
            .oneshot(req(Method::GET, "/", None, None, None)).await.unwrap();
        assert_eq!(root.headers()[header::LOCATION], "/login");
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
        assert_eq!(login.status(), 200);
        let set_cookie = login.headers()[header::SET_COOKIE].to_str().unwrap();
        assert!(set_cookie.contains("HttpOnly"));
        let cookie = set_cookie.split(';').next().unwrap();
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
            remote.sessions.is_active(cookie.trim_start_matches("bitbuddies_remote="), now())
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
