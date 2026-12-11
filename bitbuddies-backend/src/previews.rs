//! Previews of the dev servers that agents run. Each registered server opens on a port of its own
//! in the office, so the person sees the page on whatever machine they use, and only registered
//! servers are reachable. A one-use link from the office turns into a cookie for that port.

use crate::{
    api::{ApiError, App, bad_input, error, not_found},
    remote::{Access, PreviewOwner, Remote},
    sources::now,
};
use axum::{
    Extension, Json,
    body::Body,
    extract::{Path, Query, State},
    http::{HeaderMap, HeaderValue, StatusCode, header, uri::Authority},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use futures_util::{StreamExt, stream};
use hyper::{Method, Request, Response, body::Incoming, server::conn::http1};
use hyper_util::rt::TokioIo;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    convert::Infallible,
    net::IpAddr,
    sync::{Arc, Mutex, RwLock},
    time::Duration,
};
use tokio::{
    io::{AsyncRead, AsyncWrite},
    net::TcpListener,
    task::AbortHandle,
    time::timeout,
};

pub(crate) mod tunnel;
pub(crate) mod static_site;

pub(crate) const HOST_HEADER: &str = "x-bitbuddies-preview";
const ENTER: &str = "/__bitbuddies/enter";
const FINISH: &str = "/__bitbuddies/finish";
const APPROVAL: &str = "/.well-known/bitbuddies/preview";
const FRAME: &str = "/__bitbuddies/frame.js";
const COOKIE_PREFIX: &str = "bitbuddies_preview_";
const WEB_COOKIE_PREFIX: &str = "__Host-bitbuddies_preview_";
const WEB_VERIFIER: &str = "__Host-bitbuddies_preview_verifier";
const LINK_TTL_MS: u64 = 60_000;
const SESSION_TTL_MS: u64 = 12 * 60 * 60 * 1000;
/// Tests keep away from the ports of an office running on the same machine.
const FIRST_PORT: u16 = if cfg!(test) { 14800 } else { 4800 };
const PORTS: u16 = 50;
const MAX_TOKENS: usize = 64;
/// How long a dev server that never answered still counts as starting.
const STARTING_MS: u64 = 90_000;

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Preview {
    pub id: String,
    /// The office port where the preview opens.
    pub port: u16,
    /// The port of the dev server on the machine where the agent runs.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target: Option<u16>,
    pub label: String,
    pub project: Option<String>,
    pub session: Option<String>,
    pub created: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub revision: Option<u64>,
}

/// What a link or a session allows, stored under the hash of its secret.
struct Grant {
    expiry: u64,
    /// The office page that asked for it: the only one that may show the preview in a frame.
    office: Option<String>,
    /// Where a link opens.
    path: String,
    audience: Audience,
    web: Option<WebGrant>,
}

struct WebGrant {
    verifier: [u8; 32],
    proof: String,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Audience {
    Local,
    Remote(PreviewOwner),
}

struct Entry {
    preview: Preview,
    listeners: Vec<AbortHandle>,
    site: Option<Arc<static_site::Site>>,
    /// Whether the dev server has answered since it was registered.
    answered: bool,
    links: HashMap<[u8; 32], Grant>,
    sessions: HashMap<[u8; 32], Grant>,
}

impl Drop for Entry {
    fn drop(&mut self) {
        for listener in &self.listeners {
            listener.abort();
        }
    }
}

/// Where the office itself answers, to send a visitor without a session back to it.
#[derive(Clone, Copy)]
struct OfficePorts {
    http: u16,
    remote: Option<(u16, bool)>,
}

pub(crate) struct Previews {
    entries: Mutex<HashMap<String, Entry>>,
    opening: tokio::sync::Mutex<()>,
    first: u16,
    count: u16,
    local_bind: IpAddr,
    remote_bind: RwLock<Option<IpAddr>>,
    tls: RwLock<Option<tokio_native_tls::TlsAcceptor>>,
    office: RwLock<OfficePorts>,
    remote: RwLock<Option<Arc<Remote>>>,
    gateway: RwLock<Option<crate::office_gateway::Gateway>>,
    docker: bool,
    pub(crate) tunnels: tunnel::Tunnels,
}

impl Previews {
    pub(crate) fn new(bind: IpAddr, office: u16, docker: bool) -> Arc<Self> {
        let range = crate::config::setting("BITBUDDIES_PREVIEW_PORTS").ok();
        let (first, count) = range.as_deref().and_then(parse_range).unwrap_or((FIRST_PORT, PORTS));
        // In Docker the office answers the browser on the published port, not the internal one.
        let office = docker
            .then(|| crate::config::setting("BITBUDDIES_DOCKER_PORT").ok()?.parse().ok())
            .flatten()
            .unwrap_or(office);
        Arc::new(Self {
            entries: Mutex::default(),
            opening: tokio::sync::Mutex::default(),
            first,
            count,
            local_bind: bind,
            remote_bind: RwLock::new(None),
            tls: RwLock::new(None),
            office: RwLock::new(OfficePorts { http: office, remote: None }),
            remote: RwLock::new(None),
            gateway: RwLock::new(None),
            docker,
            tunnels: tunnel::Tunnels::default(),
        })
    }

    pub(crate) fn managed_ports(&self) -> String {
        (self.first..self.first.saturating_add(self.count)).take(2).enumerate()
            .map(|(index, port)| format!("{port}:{}", 4800 + index)).collect::<Vec<_>>().join(",")
    }

    pub(crate) async fn managed_request(self: &Arc<Self>, remote: &Remote, request: Request<Incoming>) -> Response<Body> {
        let id = self.entries.lock().expect("previews").values()
            .find(|entry| remote.accepts_web_preview(request.headers(), entry.preview.port))
            .map(|entry| entry.preview.id.clone());
        match id {
            Some(id) => handle(self, &id, request, true).await,
            None => plain(StatusCode::NOT_FOUND, "Preview unavailable."),
        }
    }

    /// With remote access on, previews listen where the remote listener does and also answer TLS.
    pub(crate) fn serve_remote(&self, remote: Arc<Remote>) {
        let (bind, port, tls) = remote.preview_listener();
        *self.remote_bind.write().expect("preview bind") = Some(bind);
        self.office.write().expect("office ports").remote = Some((port, tls.is_some()));
        *self.tls.write().expect("preview TLS") = tls;
        *self.remote.write().expect("preview office session") = Some(remote);
    }

    pub(crate) fn serve_gateway(&self, gateway: crate::office_gateway::Gateway) {
        *self.remote_bind.write().expect("preview bind") = Some(IpAddr::V4(std::net::Ipv4Addr::UNSPECIFIED));
        *self.gateway.write().expect("preview gateway") = Some(gateway);
    }

    fn remote(&self) -> Option<Arc<Remote>> {
        self.remote.read().expect("preview office session").clone()
    }

    fn audience(&self, headers: &HeaderMap, secure: bool, port: u16) -> Option<Audience> {
        if let Some(owner) = self.remote().and_then(|remote| remote.preview_owner(headers, secure, Some(port))) {
            return Some(Audience::Remote(owner));
        }
        (!secure && loopback_host(headers)).then_some(Audience::Local)
    }

    pub(crate) fn list(&self) -> Vec<Preview> {
        let mut list: Vec<_> = self
            .entries
            .lock()
            .expect("previews")
            .values()
            .map(|entry| entry.preview.clone())
            .collect();
        list.sort_by_key(|preview| preview.created);
        list
    }

    fn reserved(&self, port: u16) -> bool {
        (self.first..self.first.saturating_add(self.count)).contains(&port)
    }

    async fn open(self: &Arc<Self>, request: Opening) -> Result<Preview, ApiError> {
        if self.reserved(request.target) || request.target < 1024 {
            return Err(error(StatusCode::BAD_REQUEST, "choose the dev server port"));
        }
        let _opening = self.opening.lock().await;
        if let Some(entry) = self
            .entries
            .lock()
            .expect("previews")
            .values_mut()
            .find(|entry| entry.preview.target == Some(request.target))
        {
            // The same port again: the last agent to register it says what runs there now.
            let preview = &mut entry.preview;
            if request.session.is_some() && request.session != preview.session {
                preview.created = now();
                preview.session = request.session;
                preview.project = request.project;
                entry.answered = false;
            }
            if let Some(label) = request.label {
                preview.label = label;
            }
            return Ok(preview.clone());
        }
        self.add(
            Some(request.target), None,
            request.label.unwrap_or_else(|| format!("localhost:{}", request.target)),
            request.project, request.session,
        ).await
    }

    async fn publish(self: &Arc<Self>, site: static_site::Site, label: Option<String>,
        project: String, session: Option<String>) -> Result<Preview, ApiError> {
        let _opening = self.opening.lock().await;
        {
            let mut entries = self.entries.lock().expect("previews");
            let total: usize = entries.values().filter_map(|entry| entry.site.as_ref().map(|site| site.bytes)).sum();
            let existing = entries.values_mut().find(|entry| entry.preview.project.as_ref() == Some(&project)
                && entry.preview.session == session && entry.site.as_ref().is_some_and(|old| old.name == site.name));
            let replaced = existing.as_ref().and_then(|entry| entry.site.as_ref()).map_or(0, |site| site.bytes);
            if total - replaced + site.bytes > static_site::TOTAL_BYTES {
                return Err(error(StatusCode::SERVICE_UNAVAILABLE, "static preview storage is full"));
            }
            if let Some(entry) = existing {
                entry.preview.label = label.unwrap_or_else(|| site.name.clone());
                entry.preview.revision = Some(now().max(entry.preview.revision.unwrap_or(0).saturating_add(1)));
                entry.site = Some(Arc::new(site));
                return Ok(entry.preview.clone());
            }
        }
        let label = label.unwrap_or_else(|| site.name.clone());
        self.add(None, Some(Arc::new(site)), label, Some(project), session).await
    }

    async fn add(self: &Arc<Self>, target: Option<u16>, site: Option<Arc<static_site::Site>>,
        label: String, project: Option<String>, session: Option<String>) -> Result<Preview, ApiError> {
        let binds = bindings(self.local_bind, *self.remote_bind.read().expect("preview bind"));
        let taken: Vec<u16> = self.list().iter().map(|preview| preview.port).collect();
        'ports: for port in (self.first..self.first.saturating_add(self.count)).filter(|p| !taken.contains(p)) {
            let mut sockets = Vec::new();
            for bind in &binds {
                let Ok(listener) = TcpListener::bind((*bind, port)).await else {
                    continue 'ports;
                };
                sockets.push(listener);
            }
            let at = now();
            let preview = Preview {
                id: token(9),
                port,
                target,
                label,
                project,
                session,
                created: at,
                revision: site.as_ref().map(|_| at),
            };
            let listeners = sockets.into_iter()
                .map(|socket| tokio::spawn(accept(self.clone(), preview.id.clone(), socket)).abort_handle())
                .collect();
            self.entries.lock().expect("previews").insert(
                preview.id.clone(),
                Entry {
                    preview: preview.clone(),
                    listeners,
                    site,
                    answered: false,
                    links: HashMap::new(),
                    sessions: HashMap::new(),
                },
            );
            return Ok(preview);
        }
        Err(error(StatusCode::SERVICE_UNAVAILABLE, "no preview port available"))
    }

    fn close(&self, id: &str) -> bool {
        self.entries.lock().expect("previews").remove(id).is_some()
    }

    /// Opens a connection to the dev server. In Docker it is on the host, behind the host bridge.
    async fn dial(&self, target: u16) -> Option<tunnel::Conn> {
        if self.docker {
            self.tunnels.open(target).await
        } else {
            tunnel::local(target).await.map(|stream| Box::new(stream) as tunnel::Conn)
        }
    }

    /// Asks the dev server for a connection, to say whether the page can open now.
    async fn state(&self, preview: &Preview) -> &'static str {
        let Some(target) = preview.target else {
            return if self.port_of(&preview.id).is_some() { "ready" } else { "offline" };
        };
        let online = self.dial(target).await.is_some();
        let mut entries = self.entries.lock().expect("previews");
        let Some(entry) = entries.get_mut(&preview.id) else {
            return "offline";
        };
        entry.answered |= online;
        if online {
            "ready"
        } else if !entry.answered && now().saturating_sub(entry.preview.created) < STARTING_MS {
            "starting"
        } else {
            "offline"
        }
    }

    /// A link that works once, for a minute, and only on this preview's port.
    fn link(&self, id: &str, office: Option<String>, path: String, audience: Audience) -> Option<(u16, String)> {
        let mut entries = self.entries.lock().expect("previews");
        let entry = entries.get_mut(id)?;
        let at = now();
        entry.links.retain(|_, grant| grant.expiry > at);
        if entry.links.len() >= MAX_TOKENS {
            return None;
        }
        let secret = token(32);
        entry.links.insert(digest(&secret), Grant { expiry: at + LINK_TTL_MS, office, path, audience, web: None });
        Some((entry.preview.port, secret))
    }

    /// Turns a link into a session, and gives the path where it opens.
    fn enter(&self, id: &str, secret: &str, audience: Audience) -> Option<(String, String)> {
        self.enter_bound(id, secret, audience, None)
    }

    fn enter_bound(&self, id: &str, secret: &str, audience: Audience, verifier: Option<[u8; 32]>) -> Option<(String, String)> {
        let mut entries = self.entries.lock().expect("previews");
        let entry = entries.get_mut(id)?;
        let at = now();
        let key = digest(secret);
        let link = entry.links.get(&key)?;
        if link.expiry <= at || link.audience != audience || link.web.as_ref().map(|web| web.verifier) != verifier {
            return None;
        }
        let link = entry.links.remove(&key)?;
        entry.sessions.retain(|_, grant| grant.expiry > at);
        if entry.sessions.len() >= MAX_TOKENS {
            let oldest = entry.sessions.iter().min_by_key(|(_, grant)| grant.expiry).map(|(key, _)| *key)?;
            entry.sessions.remove(&oldest);
        }
        let session = token(32);
        let grant = Grant { expiry: at + SESSION_TTL_MS, office: link.office, path: String::new(), audience, web: None };
        entry.sessions.insert(digest(&session), grant);
        Some((session, link.path))
    }

    fn web_can_approve(&self, id: &str, secret: &str) -> bool {
        self.entries.lock().expect("previews").get(id).and_then(|entry| entry.links.get(&digest(secret)))
            .is_some_and(|grant| grant.expiry > now() && grant.web.is_none() && matches!(grant.audience, Audience::Remote(_)))
    }

    fn web_approve(&self, id: &str, secret: &str, audience: Audience, grant: WebGrant) -> Option<(u16, String)> {
        let mut entries = self.entries.lock().expect("previews");
        let entry = entries.get_mut(id)?;
        let key = digest(secret);
        let link = entry.links.get(&key)?;
        if link.expiry <= now() || link.web.is_some() || link.audience != audience { return None; }
        let mut link = entry.links.remove(&key)?;
        link.web = Some(grant);
        let ticket = token(32);
        entry.links.insert(digest(&ticket), link);
        Some((entry.preview.port, ticket))
    }

    fn web_proof(&self, id: &str, secret: &str, verifier: [u8; 32]) -> Option<String> {
        let entries = self.entries.lock().expect("previews");
        let grant = entries.get(id)?.links.get(&digest(secret))?;
        let web = grant.web.as_ref()?;
        (grant.expiry > now() && web.verifier == verifier).then(|| web.proof.clone())
    }

    fn admitted(&self, id: &str, headers: &HeaderMap, audience: Audience, web: bool) -> Option<Admission> {
        let entries = self.entries.lock().expect("previews");
        let entry = entries.get(id)?;
        let name = preview_cookie(entry.preview.port, web);
        let at = now();
        let mut values = cookies(headers).filter(|(key, _)| *key == name);
        let (_, value) = values.next()?;
        if values.next().is_some() {
            return None;
        }
        let grant = entry.sessions.get(&digest(value)).filter(|grant| grant.expiry > at && grant.audience == audience)?;
        Some(Admission { target: entry.preview.target, office: grant.office.clone(), site: entry.site.clone() })
    }

    fn port_of(&self, id: &str) -> Option<u16> {
        self.entries.lock().expect("previews").get(id).map(|entry| entry.preview.port)
    }
}

/// A specific remote interface must not replace the address used by the local office.
pub(crate) fn bindings(local: IpAddr, remote: Option<IpAddr>) -> Vec<IpAddr> {
    let Some(remote) = remote else { return vec![local] };
    if remote.is_unspecified() || local == remote {
        return vec![remote];
    }
    let local = match local {
        IpAddr::V4(ip) if ip.is_unspecified() => IpAddr::V4(std::net::Ipv4Addr::LOCALHOST),
        IpAddr::V6(ip) if ip.is_unspecified() => IpAddr::V6(std::net::Ipv6Addr::LOCALHOST),
        ip => ip,
    };
    if local == remote { vec![remote] } else { vec![local, remote] }
}

struct Admission {
    target: Option<u16>,
    office: Option<String>,
    site: Option<Arc<static_site::Site>>,
}

#[derive(Clone)]
struct LivePreview {
    remote: Arc<Remote>,
    previews: Arc<Previews>,
    id: String,
    headers: HeaderMap,
    port: u16,
    secure: bool,
    web: bool,
    audience: Audience,
}

impl LivePreview {
    async fn revoked(&self) {
        self.remote.until_invalid(|| {
            self.remote.preview_owner(&self.headers, self.secure, Some(self.port)).map(Audience::Remote)
                == Some(self.audience)
                && self.previews.admitted(&self.id, &self.headers, self.audience, self.web).is_some()
        }).await;
    }
}

fn preview_cookie(port: u16, web: bool) -> String {
    let prefix = if web { WEB_COOKIE_PREFIX } else { COOKIE_PREFIX };
    format!("{prefix}{port}")
}

fn reserved_cookie(name: &str) -> bool {
    name.starts_with(COOKIE_PREFIX) || name.starts_with(WEB_COOKIE_PREFIX) || crate::remote::reserved_cookie(name)
}

fn parse_range(raw: &str) -> Option<(u16, u16)> {
    let (first, last) = raw.trim().split_once('-')?;
    let (first, last): (u16, u16) = (first.trim().parse().ok()?, last.trim().parse().ok()?);
    (first >= 1024 && last >= first && last - first < 1000).then(|| (first, last - first + 1))
}

fn token(bytes: usize) -> String {
    let mut raw = vec![0; bytes];
    getrandom::fill(&mut raw).expect("system randomness");
    URL_SAFE_NO_PAD.encode(raw)
}

fn digest(secret: &str) -> [u8; 32] {
    Sha256::digest(secret.as_bytes()).into()
}

fn cookies(headers: &HeaderMap) -> impl Iterator<Item = (&str, &str)> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(';'))
        .filter_map(|pair| pair.trim().split_once('='))
}

fn loopback_host(headers: &HeaderMap) -> bool {
    headers.get(header::HOST).and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<Authority>().ok()).is_some_and(|host| {
            let name = host.host().trim_matches(['[', ']']).trim_end_matches('.');
            name.eq_ignore_ascii_case("localhost") || name.eq_ignore_ascii_case("bitbuddies.localhost")
                || name.parse::<IpAddr>().is_ok_and(|ip| ip.is_loopback())
        })
}

async fn accept(previews: Arc<Previews>, id: String, listener: TcpListener) {
    while let Ok((tcp, _)) = listener.accept().await {
        let previews = previews.clone();
        let id = id.clone();
        tokio::spawn(async move {
            // TLS and plain HTTP share the port: a TLS connection opens with a handshake record.
            let mut first = [0; 1];
            let Ok(Ok(_)) = timeout(Duration::from_secs(10), tcp.peek(&mut first)).await else {
                return;
            };
            let tls = previews.tls.read().expect("preview TLS").clone();
            match tls {
                Some(acceptor) if first[0] == 0x16 => {
                    if let Ok(Ok(stream)) = timeout(Duration::from_secs(10), acceptor.accept(tcp)).await {
                        serve(previews, id, stream, true).await;
                    }
                }
                _ if first[0] == 0x16 => {}
                _ => serve(previews, id, tcp, false).await,
            }
        });
    }
}

async fn serve<S>(previews: Arc<Previews>, id: String, stream: S, secure: bool)
where
    S: AsyncRead + AsyncWrite + Unpin + Send + 'static,
{
    let service = hyper::service::service_fn(move |request| {
        let previews = previews.clone();
        let id = id.clone();
        async move { Ok::<_, Infallible>(handle(&previews, &id, request, secure).await) }
    });
    let _ = http1::Builder::new()
        .serve_connection(TokioIo::new(stream), service)
        .with_upgrades()
        .await;
}

async fn handle(previews: &Arc<Previews>, id: &str, request: Request<Incoming>, secure: bool) -> Response<Body> {
    let Some(port) = previews.port_of(id) else {
        return plain(StatusCode::NOT_FOUND, "Preview closed.");
    };
    let gateway = previews.gateway.read().expect("preview gateway").clone();
    let remote = previews.remote();
    let public_web = secure && remote.as_ref().and_then(|remote| remote.office_web_origin()).is_some();
    if public_web && matches!(request.uri().path(), ENTER | FINISH) {
        return web_gate(previews, id, port, remote.as_ref().expect("public preview listener"), &request);
    }
    let proof = gateway.as_ref().and_then(|gateway| {
        let host = gateway.preview_authority(port);
        request.headers().get(header::HOST).filter(|value| *value == host.as_str())?;
        gateway.proof(request.headers())
    });
    let (audience, cookie_secure) = match (&gateway, proof) {
        (Some(gateway), Some(proof)) => (Audience::Remote(proof), gateway.scheme == "https"),
        // A personal office's preview ports can listen on the container network. A
        // loopback value in the HTTP Host field must not grant local access there.
        (Some(_), None) => return plain(StatusCode::UNAUTHORIZED, "Preview access denied."),
        (None, _) => match previews.audience(request.headers(), secure, port) {
            Some(audience) => (audience, secure),
            None => return to_office(previews, request.headers(), secure),
        },
    };
    let return_to_office = |headers: &HeaderMap| {
        if let Some(gateway) = &gateway {
            let mut response = plain(StatusCode::SEE_OTHER, "");
            if let Ok(location) = HeaderValue::from_str(&gateway.origin()) {
                response.headers_mut().insert(header::LOCATION, location);
            }
            response
        } else {
            to_office(previews, headers, secure)
        }
    };
    if request.uri().path() == ENTER {
        let secret = request
            .uri()
            .query()
            .and_then(|query| query.split('&').find_map(|pair| pair.strip_prefix("t=")))
            .unwrap_or_default();
        return match previews.enter(id, secret, audience) {
            Some((session, path)) => {
                let cookie = format!(
                    "{}={session}; Max-Age={}; Path=/; HttpOnly; SameSite=Lax{}",
                    preview_cookie(port, public_web),
                    SESSION_TTL_MS / 1000,
                    if cookie_secure { "; Secure" } else { "" }
                );
                let mut response = plain(StatusCode::SEE_OTHER, "");
                let headers = response.headers_mut();
                let path = HeaderValue::from_str(&path).unwrap_or(HeaderValue::from_static("/"));
                headers.insert(header::LOCATION, path);
                headers.insert(header::SET_COOKIE, HeaderValue::from_str(&cookie).expect("safe cookie"));
                response
            }
            _ => return_to_office(request.headers()),
        };
    }
    let Some(admission) = previews.admitted(id, request.headers(), audience, public_web) else {
        return return_to_office(request.headers());
    };
    if public_web && (request.headers().contains_key("service-worker")
        || request.headers().get("sec-fetch-dest").is_some_and(|dest| dest == "serviceworker"))
    {
        return plain(StatusCode::FORBIDDEN, "Private previews cannot install service workers.");
    }
    if public_web && upgrading(request.headers()) {
        let origin = remote.as_ref().and_then(|remote| remote.preview_web_origin(port));
        if !request.headers().get(header::ORIGIN).and_then(|value| value.to_str().ok())
            .zip(origin.as_deref()).is_some_and(|(supplied, expected)| supplied == expected)
        {
            return plain(StatusCode::FORBIDDEN, "Use the preview origin.");
        }
    }
    if request.uri().path() == FRAME {
        return frame_script(admission.office.as_deref());
    }
    let page = wants_page(&request);
    let mut response = if let Some(site) = admission.site {
        let response = site.serve(request.method(), request.uri());
        if page { with_frame_script(response) } else { response }
    } else if let Some(target) = admission.target
        && let Some(conn) = previews.dial(target).await
    {
        let live = remote.filter(|_| gateway.is_none() && matches!(audience, Audience::Remote(_)))
            .map(|remote| LivePreview {
                remote, previews: previews.clone(), id: id.into(), headers: request.headers().clone(),
                secure, port, web: public_web, audience,
            });
        let response = forward(target, conn, request, page, public_web, live).await;
        if page { with_frame_script(response) } else { response }
    } else {
        return plain(StatusCode::BAD_GATEWAY, "The preview server is not answering.");
    };
    allow_frame(response.headers_mut(), admission.office.as_deref());
    response
}

/// Initial access uses two host-only cookies instead of granting any sibling DNS host a proof.
fn web_gate(previews: &Previews, id: &str, port: u16, remote: &Remote, request: &Request<Incoming>) -> Response<Body> {
    let reject = || to_office(previews, request.headers(), true);
    if request.method() != Method::GET || !remote.accepts_web_preview(request.headers(), port) { return reject(); }
    let Some(secret) = request.uri().query().and_then(|query| query.strip_prefix("t=")).filter(|v| valid_web_token(v))
    else { return reject(); };
    let mut values = cookies(request.headers()).filter(|(name, _)| *name == WEB_VERIFIER);
    let verifier = values.next().map(|(_, value)| value).filter(|v| valid_web_token(v) && values.next().is_none());
    if request.uri().path() == ENTER {
        if !previews.web_can_approve(id, secret) { return reject(); }
        let verifier = verifier.map(str::to_owned).unwrap_or_else(|| token(32));
        let origin = remote.office_web_origin().expect("public preview listener");
        let location = format!("{origin}{APPROVAL}/{id}?t={secret}&v={}", URL_SAFE_NO_PAD.encode(digest(&verifier)));
        let mut response = web_redirect(&location);
        response.headers_mut().insert(header::SET_COOKIE, HeaderValue::from_str(&format!(
            "{WEB_VERIFIER}={verifier}; Max-Age=43200; Path=/; HttpOnly; Secure; SameSite=Strict")).expect("safe verifier cookie"));
        return response;
    }
    let Some(verifier) = verifier.map(digest) else { return reject(); };
    let Some(proof) = previews.web_proof(id, secret, verifier) else { return reject(); };
    let Some(owner) = remote.active_preview_proof(&proof) else { return reject(); };
    let Some((session, path)) = previews.enter_bound(id, secret, Audience::Remote(owner), Some(verifier))
    else { return reject(); };
    let mut response = web_redirect(&path);
    let cookie = format!("{}={session}; Max-Age={}; Path=/; HttpOnly; Secure; SameSite=Strict",
        preview_cookie(port, true), SESSION_TTL_MS / 1000);
    response.headers_mut().append(header::SET_COOKIE, HeaderValue::from_str(&cookie).expect("safe cookie"));
    response.headers_mut().append(header::SET_COOKIE, remote.preview_proof_cookie(&proof, SESSION_TTL_MS / 1000));
    response
}

fn valid_web_token(token: &str) -> bool {
    token.len() == 43 && token.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}

fn web_redirect(path: &str) -> Response<Body> {
    let mut response = plain(StatusCode::SEE_OTHER, "");
    let headers = response.headers_mut();
    headers.insert(header::LOCATION, HeaderValue::from_str(path).unwrap_or(HeaderValue::from_static("/")));
    headers.insert(header::REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

#[derive(serde::Deserialize)]
pub(crate) struct Approval {
    t: String,
    v: String,
}

pub(crate) async fn approve_web(State(app): State<Arc<App>>, remote: Option<Extension<Access>>, Path(id): Path<String>,
    Query(input): Query<Approval>, headers: HeaderMap) -> Response<Body> {
    let reject = || web_redirect("/");
    if !Access::remote_owner(remote.as_deref()) || !valid_web_token(&input.t) || !valid_web_token(&input.v) ||
        headers.get("sec-fetch-mode").is_some_and(|value| *value != "navigate") { return reject(); }
    let Some(listener) = app.previews.remote() else { return reject(); };
    let Some((owner, proof)) = listener.preview_ticket(&headers) else { return reject(); };
    let Some(verifier) = URL_SAFE_NO_PAD.decode(input.v).ok().and_then(|value| value.try_into().ok()) else { return reject(); };
    let Some((port, ticket)) = app.previews.web_approve(&id, &input.t, Audience::Remote(owner), WebGrant { verifier, proof })
    else { return reject(); };
    let Some(origin) = listener.preview_web_origin(port) else { return reject(); };
    web_redirect(&format!("{origin}{FINISH}?t={ticket}"))
}

/// Without a valid session the visitor goes to the office, which asks for the login.
fn to_office(previews: &Previews, headers: &HeaderMap, secure: bool) -> Response<Body> {
    if secure && let Some(origin) = previews.remote().and_then(|remote| remote.office_web_origin()) {
        let mut response = plain(StatusCode::SEE_OTHER, "Open this preview from the BitBuddies office.");
        response.headers_mut().insert(header::LOCATION, HeaderValue::from_str(&origin).expect("validated office origin"));
        return response;
    }
    let ports = *previews.office.read().expect("office ports");
    let host = headers
        .get(header::HOST)
        .and_then(|host| host.to_str().ok())
        .and_then(|host| host.parse::<Authority>().ok());
    let target = host.and_then(|host| {
        let (scheme, port) = match (secure, ports.remote) {
            (true, Some((port, true))) => ("https", port),
            (false, Some((port, false))) => ("http", port),
            (false, _) if loopback_host(headers) => ("http", ports.http),
            (false, Some((port, true))) => ("https", port),
            _ => return None,
        };
        Some(format!("{scheme}://{}:{port}/", host.host()))
    });
    let mut response = plain(
        StatusCode::SEE_OTHER,
        "Open this preview from the BitBuddies office.",
    );
    if let Some(location) = target.and_then(|target| HeaderValue::from_str(&target).ok()) {
        response.headers_mut().insert(header::LOCATION, location);
    } else {
        *response.status_mut() = StatusCode::UNAUTHORIZED;
    }
    response
}

fn plain(status: StatusCode, text: &'static str) -> Response<Body> {
    let mut response = Response::new(Body::from(text));
    *response.status_mut() = status;
    let headers = response.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("text/plain; charset=utf-8"));
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(header::REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    headers.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    response
}

/// A page the browser shows, as opposed to what the page itself asks for. Browsers only send
/// `sec-fetch-dest` on HTTPS and on localhost.
fn wants_page(request: &Request<Incoming>) -> bool {
    let header = |name: &str| request.headers().get(name).and_then(|value| value.to_str().ok());
    request.method() == Method::GET
        && !upgrading(request.headers())
        && match header("sec-fetch-dest") {
            Some(dest) => matches!(dest, "document" | "iframe"),
            None => header("accept").is_some_and(|accept| accept.contains("text/html")),
        }
}

/// Lets the office that opened the preview, and only that one, show the page in its panel.
fn allow_frame(headers: &mut HeaderMap, office: Option<&str>) {
    headers.remove("x-frame-options");
    let policies: Vec<HeaderValue> = headers
        .get_all(header::CONTENT_SECURITY_POLICY)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .map(|policy| {
            policy
                .split(';')
                .filter(|rule| !rule.trim_start().to_ascii_lowercase().starts_with("frame-ancestors"))
                .collect::<Vec<_>>()
                .join(";")
        })
        .filter(|policy| !policy.trim().is_empty())
        .chain([format!("frame-ancestors 'self' {}", office.unwrap_or_default())])
        .filter_map(|policy| HeaderValue::from_str(policy.trim()).ok())
        .collect();
    headers.remove(header::CONTENT_SECURITY_POLICY);
    for policy in policies {
        headers.append(header::CONTENT_SECURITY_POLICY, policy);
    }
}

/// The office cannot read a page on another port, so the page itself tells its route to the panel.
/// The tag goes after the document, which keeps its first bytes and its doctype untouched.
fn with_frame_script(mut response: Response<Body>) -> Response<Body> {
    let headers = response.headers();
    let html = headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|kind| kind.trim_start().to_ascii_lowercase().starts_with("text/html"));
    if !html
        || headers.contains_key(header::CONTENT_ENCODING)
        || matches!(response.status(), StatusCode::NO_CONTENT | StatusCode::PARTIAL_CONTENT | StatusCode::NOT_MODIFIED)
    {
        return response;
    }
    response.headers_mut().remove(header::CONTENT_LENGTH);
    let tag = format!("<script src=\"{FRAME}\"></script>");
    response.map(|body| {
        Body::from_stream(body.into_data_stream().chain(stream::once(async move { Ok(tag.into()) })))
    })
}

fn protect_office_state(headers: &mut HeaderMap, web: bool) {
    let cookies: Vec<_> = headers.get_all(header::SET_COOKIE).iter().filter(|value| {
        value.to_str().ok().is_some_and(|value| {
            let mut fields = value.split(';');
            fields.next().and_then(|pair| pair.split_once('=')).is_some_and(|(key, _)| !reserved_cookie(key.trim()))
                && (!web || !fields.any(|part| part.split('=').next().is_some_and(|name| name.trim().eq_ignore_ascii_case("domain"))))
        })
    }).cloned().collect();
    headers.remove(header::SET_COOKIE);
    for cookie in cookies {
        headers.append(header::SET_COOKIE, cookie);
    }
    // Cookies are shared across ports. A preview must not modify the office session.
    headers.remove("clear-site-data");
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("private, no-store"));
    if web {
        headers.insert(header::REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    }
}

fn frame_script(office: Option<&str>) -> Response<Body> {
    let mut response = plain(StatusCode::OK, "");
    *response.body_mut() = Body::from(format!(
        "{}({});",
        include_str!("previews/frame.js").trim_end(),
        json!(office.unwrap_or_default())
    ));
    response
        .headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static("text/javascript; charset=utf-8"));
    response
}

fn upgrading(headers: &HeaderMap) -> bool {
    headers.get(header::CONNECTION).and_then(|value| value.to_str().ok()).is_some_and(|value| {
        value.split(',').any(|token| token.trim().eq_ignore_ascii_case("upgrade"))
    })
}

/// Passes the request to the dev server as if the browser were on its machine. Office cookies
/// stay out, and WebSockets (hot reload) continue on the same connection.
async fn forward(target: u16, stream: tunnel::Conn, mut request: Request<Incoming>, page: bool, web: bool, live: Option<LivePreview>) -> Response<Body> {
    let Ok((mut sender, connection)) = hyper::client::conn::http1::handshake(TokioIo::new(stream)).await else {
        return plain(StatusCode::BAD_GATEWAY, "The preview server is not answering.");
    };
    tokio::spawn(async move {
        let _ = connection.with_upgrades().await;
    });
    let client = upgrading(request.headers()).then(|| hyper::upgrade::on(&mut request));
    let origin = format!("http://localhost:{target}");
    let headers = request.headers_mut();
    let kept: Vec<String> = cookies(headers)
        .filter(|(key, _)| !reserved_cookie(key))
        .map(|(key, value)| format!("{key}={value}"))
        .collect();
    headers.remove(header::COOKIE);
    if !kept.is_empty()
        && let Ok(value) = HeaderValue::from_str(&kept.join("; "))
    {
        headers.insert(header::COOKIE, value);
    }
    headers.insert(header::HOST, HeaderValue::from_str(&origin[7..]).expect("local host"));
    if headers.contains_key(header::ORIGIN) {
        headers.insert(header::ORIGIN, HeaderValue::from_str(&origin).expect("local origin"));
    }
    headers.remove(header::REFERER);
    headers.remove(crate::office_gateway::KEY);
    headers.remove(crate::office_gateway::BROWSER);
    if page {
        // The frame script is added to the document as it passes, so it cannot come compressed.
        headers.insert(header::ACCEPT_ENCODING, HeaderValue::from_static("identity"));
    }
    // An upgrade request carries no body, and its server-side body only ends with the upgrade.
    let request = if client.is_some() { request.map(|_| Body::empty()) } else { request.map(Body::new) };
    let Ok(mut response) = sender.send_request(request).await else {
        return plain(StatusCode::BAD_GATEWAY, "The preview server closed the connection.");
    };
    if response.status() == StatusCode::SWITCHING_PROTOCOLS
        && let Some(client) = client
    {
        let server = hyper::upgrade::on(&mut response);
        tokio::spawn(async move {
            if let (Ok(client), Ok(server)) = (client.await, server.await) {
                let (mut client, mut server) = (TokioIo::new(client), TokioIo::new(server));
                let transfer = tokio::io::copy_bidirectional(&mut client, &mut server);
                if let Some(live) = live {
                    tokio::select! {
                        biased;
                        _ = live.revoked() => {}
                        _ = transfer => {}
                    }
                } else {
                    let _ = transfer.await;
                }
            }
        });
        protect_office_state(response.headers_mut(), web);
        return response.map(Body::new);
    }
    if let Some(location) = response.headers().get(header::LOCATION).and_then(|value| value.to_str().ok()) {
        let local = [origin.clone(), format!("http://127.0.0.1:{target}")];
        if let Some(path) = local.iter().find_map(|prefix| location.strip_prefix(prefix.as_str()))
            && let Ok(value) = HeaderValue::from_str(if path.is_empty() { "/" } else { path })
        {
            response.headers_mut().insert(header::LOCATION, value);
        }
    }
    protect_office_state(response.headers_mut(), web);
    if let Some(live) = live {
        let (parts, body) = response.into_parts();
        let body = Body::from_stream(async_stream::stream! {
            let mut chunks = Body::new(body).into_data_stream();
            let closed = live.revoked();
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
        Response::from_parts(parts, body)
    } else {
        response.map(Body::new)
    }
}

struct Opening {
    target: u16,
    label: Option<String>,
    project: Option<String>,
    session: Option<String>,
}

fn text(body: &Value, key: &str, limit: usize) -> Result<Option<String>, ApiError> {
    match &body[key] {
        Value::Null => Ok(None),
        Value::String(value) if !value.trim().is_empty() && value.len() <= limit => Ok(Some(value.trim().to_owned())),
        _ => Err(bad_input()),
    }
}

/// Only tools on the host register previews: the request comes from loopback, without a browser.
fn require_host_tool(app: &App, remote: Option<&Access>, headers: &HeaderMap) -> Result<(), ApiError> {
    let loopback = headers
        .get(header::HOST)
        .and_then(|host| host.to_str().ok())
        .and_then(|host| host.parse::<Authority>().ok())
        .is_some_and(|host| {
            let name = host.host().trim_matches(['[', ']']);
            name == "localhost" || name.parse::<IpAddr>().is_ok_and(|ip| ip.is_loopback())
        });
    if remote.is_some()
        || !app.config.local
        || !loopback
        || headers.contains_key(header::ORIGIN)
        || headers.contains_key("sec-fetch-site")
        || !headers.get(HOST_HEADER).is_some_and(|value| value == "1")
    {
        return Err(error(StatusCode::FORBIDDEN, "previews are registered from the host"));
    }
    Ok(())
}

fn require_owner(remote: Option<&Access>) -> Result<(), ApiError> {
    if Access::owner(remote) { Ok(()) } else { Err(error(StatusCode::FORBIDDEN, "previews are for the office owner")) }
}

pub(crate) async fn register(
    State(app): State<Arc<App>>,
    remote: Option<Extension<Access>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    require_host_tool(&app, remote.as_deref(), &headers)?;
    let target = body["port"]
        .as_u64()
        .and_then(|port| u16::try_from(port).ok())
        .ok_or_else(bad_input)?;
    let preview = app
        .previews
        .open(Opening {
            target,
            label: text(&body, "label", 120)?,
            project: text(&body, "project", 200)?,
            session: text(&body, "session", 200)?,
        })
        .await?;
    app.publish_snapshot();
    Ok((StatusCode::CREATED, Json(json!(preview))))
}

pub(crate) async fn register_static(
    State(app): State<Arc<App>>,
    remote: Option<Extension<Access>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    require_host_tool(&app, remote.as_deref(), &headers)?;
    let label = text(&body, "label", 120)?;
    let project = text(&body, "project", 512)?.ok_or_else(bad_input)?;
    let session = text(&body, "session", 200)?;
    let upload = serde_json::from_value(body).map_err(|_| bad_input())?;
    let site = static_site::Site::from_upload(upload).ok_or_else(bad_input)?;
    let preview = app.previews.publish(site, label, project, session).await?;
    app.publish_snapshot();
    Ok((StatusCode::CREATED, Json(json!(preview))))
}

pub(crate) async fn unregister(
    State(app): State<Arc<App>>,
    remote: Option<Extension<Access>>,
    Path(id): Path<String>,
    headers: HeaderMap,
) -> Result<StatusCode, ApiError> {
    require_host_tool(&app, remote.as_deref(), &headers)?;
    if !app.previews.close(&id) {
        return Err(not_found());
    }
    app.publish_snapshot();
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn list(
    State(app): State<Arc<App>>,
    remote: Option<Extension<Access>>,
) -> Result<Json<Value>, ApiError> {
    require_owner(remote.as_deref())?;
    let office = &app.previews;
    let gateway = office.gateway.read().expect("preview gateway").clone();
    let circuit_listener = remote.is_some().then(|| office.remote()).flatten();
    let previews = futures_util::future::join_all(office.list().into_iter().map(|preview| {
        let gateway = gateway.as_ref();
        let circuit_listener = circuit_listener.as_ref();
        async move {
            let state = office.state(&preview).await;
            let mut value = json!(preview);
            value["state"] = json!(state);
            if let Some(gateway) = gateway {
                value["origin"] = json!(format!("{}://{}", gateway.scheme, gateway.preview_authority(preview.port)));
            } else if let Some(origin) = circuit_listener.and_then(|remote| remote.preview_web_origin(preview.port)) {
                value["origin"] = json!(origin);
            }
            value
        }
    })).await;
    Ok(Json(json!({"previews": previews})))
}

pub(crate) async fn close(
    State(app): State<Arc<App>>,
    remote: Option<Extension<Access>>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    require_owner(remote.as_deref())?;
    if !app.previews.close(&id) {
        return Err(not_found());
    }
    app.publish_snapshot();
    Ok(StatusCode::NO_CONTENT)
}

/// A path of the preview itself, never another site.
fn local_path(body: &Value) -> Result<String, ApiError> {
    let path = text(body, "path", 2000)?.unwrap_or_else(|| "/".into());
    let local = path.starts_with('/')
        && !path.starts_with("//")
        && !path.contains('\\')
        && path.bytes().all(|byte| byte.is_ascii_graphic());
    if local { Ok(path) } else { Err(bad_input()) }
}

/// The origin of the office page that asks, written so that it is safe inside a policy.
fn office_origin(headers: &HeaderMap) -> Option<String> {
    let origin = headers.get(header::ORIGIN)?.to_str().ok()?;
    let name = origin.strip_prefix("http://").or_else(|| origin.strip_prefix("https://"))?;
    name.bytes()
        .all(|byte| byte.is_ascii_alphanumeric() || b".-:[]".contains(&byte))
        .then(|| origin.to_owned())
}

/// Gives the office a one-use address for the preview, on the host name this browser already uses.
pub(crate) async fn link(
    State(app): State<Arc<App>>,
    remote: Option<Extension<Access>>,
    Path(id): Path<String>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Result<Json<Value>, ApiError> {
    require_owner(remote.as_deref())?;
    let path = local_path(&body)?;
    let host = headers
        .get(header::HOST)
        .and_then(|host| host.to_str().ok())
        .and_then(|host| host.parse::<Authority>().ok())
        .ok_or_else(bad_input)?;
    let circuit_listener = remote.is_some().then(|| app.previews.remote()).flatten();
    let secure = circuit_listener.as_ref().is_some_and(|remote| remote.https());
    let gateway = app.previews.gateway.read().expect("preview gateway").clone();
    let audience = if let Some(gateway) = &gateway {
        Audience::Remote(gateway.proof(&headers)
            .filter(|_| remote.is_some() && host == gateway.authority)
            .ok_or_else(|| error(StatusCode::UNAUTHORIZED, "log in to the personal office"))?)
    } else if remote.is_some() {
        Audience::Remote(circuit_listener.as_ref().and_then(|remote| remote.preview_owner(&headers, secure, None))
            .ok_or_else(|| error(StatusCode::UNAUTHORIZED, "log in to the office"))?)
    } else {
        if !loopback_host(&headers) {
            return Err(error(StatusCode::FORBIDDEN, "open the preview from the office"));
        }
        Audience::Local
    };
    let (port, secret) = app
        .previews
        .link(&id, office_origin(&headers), path, audience)
        .ok_or_else(|| error(StatusCode::NOT_FOUND, "preview unavailable"))?;
    let origin = if let Some(gateway) = gateway {
        format!("{}://{}", gateway.scheme, gateway.preview_authority(port))
    } else if let Some(origin) = circuit_listener.as_ref().and_then(|remote| remote.preview_web_origin(port)) {
        origin
    } else if circuit_listener.is_some_and(|remote| remote.office_web_origin().is_some()) {
        return Err(error(StatusCode::NOT_FOUND, "This preview port is only available on the host."));
    } else {
        let scheme = if secure { "https" } else { "http" };
        format!("{scheme}://{}:{port}", host.host())
    };
    Ok(Json(json!({"url": format!("{origin}{ENTER}?t={secret}")})))
}

/// What an agent reads when its session starts, so it shows a page without being told how.
/// `session` goes into the command for the engines that do not name it to the commands they run.
pub(crate) fn instructions(exe: &str, office: u16, session: Option<&str>) -> String {
    let exe = if cfg!(windows) { exe.replace('\\', "/") } else { exe.to_owned() };
    let plain = exe.chars().all(|c| c.is_alphanumeric() || "/:._-".contains(c));
    let (exe, note) = if plain {
        (exe, "")
    } else {
        (format!("\"{exe}\""), " In PowerShell, put `& ` before the command.")
    };
    let office = if office == 4747 { String::new() } else { format!(" --office {office}") };
    let session = session.map(|id| format!(" --session {id}")).unwrap_or_default();
    format!(
        "The user follows this session in BitBuddies, which can show a web page beside the conversation, \
         also when the user is on another computer. Whenever you leave a dev server \
         running for a page the user will want to see, register its port once, while the server is running:\n\
         {exe} preview open --port PORT --label \"SHORT NAME\"{office}{session}\n\
         For a static HTML delivery in the project's .runtime/previews/ directory, publish it without running a server:\n\
         {exe} preview open --dir \"PREVIEW DIRECTORY\" --label \"SHORT NAME\"{office}{session}\n\
         For an app with an npm build script, run this from its project folder to build and publish in one step:\n\
         {exe} preview open --build --dir dist --label \"SHORT NAME\"{office}{session}\n\
         Run the same command after updating static files. Do it without being asked, then tell the user the page is open beside the chat. This only shows \
         the page to the user: keep checking your work with your own browser or tests. Do not register servers \
         without a page, such as an API. If the command fails, carry on and give the user the address.{note}"
    )
}

/// `bitbuddies-backend preview open (--port PORT | --dir DIRECTORY) [--label TEXT] [--project NAME] [--session ID] [--office PORT]`
/// and `preview close ID`: what an agent runs on the host to show its dev server in the office.
/// Claude Code and Codex name their session to the commands they run, so `--session` is optional there.
pub fn run(args: impl Iterator<Item = String>) -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = args.collect();
    let usage = "preview open (--port PORT | --dir DIRECTORY | --build [--dir OUTPUT]) [--label TEXT] [--project NAME] [--session ID] [--office PORT] | preview close ID [--office PORT]";
    let option = |name: &str| args.windows(2).find(|pair| pair[0] == name).map(|pair| pair[1].clone());
    let port = option("--office")
        .or_else(|| crate::config::setting("BITBUDDIES_PORT").ok())
        .and_then(|port| port.trim().parse::<u16>().ok())
        .unwrap_or(4747);
    let base = format!("http://127.0.0.1:{port}/api/host/previews");
    let runtime = tokio::runtime::Builder::new_current_thread().enable_all().build()?;
    let (url, body) = match args.first().map(String::as_str) {
        Some("open") => {
            let build = args.get(1).is_some_and(|arg| arg == "--build");
            let (url, mut body) = match (option("--port"), option("--dir"), build) {
                (Some(port), None, false) => (base, json!({"port": port.parse::<u16>()?})),
                (None, Some(dir), false) => {
                    let (mut body, project) = static_site::collect(std::path::Path::new(&dir))?;
                    runtime.block_on(static_site::prepare_styles(std::path::Path::new(&dir), std::path::Path::new(&project), &mut body))?;
                    body["project"] = json!(project);
                    (format!("{base}/static"), body)
                }
                (None, output, true) => {
                    let output = output.as_deref().unwrap_or("dist");
                    let output = std::path::Path::new(output);
                    let (mut body, project) = static_site::build_project(output)?;
                    runtime.block_on(static_site::prepare_styles(output, std::path::Path::new(&project), &mut body))?;
                    body["project"] = json!(project);
                    (format!("{base}/static"), body)
                }
                _ => return Err(usage.into()),
            };
            for key in ["label", "project", "session"] {
                if let Some(value) = option(&format!("--{key}")) {
                    body[key] = json!(value);
                }
            }
            if body["session"].is_null()
                && let Some(session) = ["CLAUDE_CODE_SESSION_ID", "CODEX_THREAD_ID"]
                    .iter()
                    .find_map(|name| std::env::var(name).ok().filter(|value| !value.trim().is_empty()))
            {
                body["session"] = json!(session);
            }
            (url, body)
        }
        Some("close") => (format!("{base}/{}/close", args.get(1).ok_or(usage)?), json!({})),
        _ => return Err(usage.into()),
    };
    let (status, text) = runtime.block_on(async {
        let reply = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(10))
            .build()?
            .post(url)
            .header(HOST_HEADER, "1")
            .json(&body)
            .send()
            .await?;
        let status = reply.status();
        Ok::<_, reqwest::Error>((status, reply.text().await?))
    })?;
    if !status.is_success() {
        return Err(format!("BitBuddies refused the preview ({status}): {text}").into());
    }
    match serde_json::from_str::<Value>(&text) {
        Ok(preview) => {
            let source = preview["target"].as_u64().map(|port| format!(" of localhost:{port}")).unwrap_or_default();
            println!("Preview {}{source} open in the office on port {}.", preview["id"].as_str().unwrap_or_default(), preview["port"]);
        }
        Err(_) => println!("Preview closed."),
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpStream;

    #[test]
    fn the_instructions_give_a_command_that_runs_in_any_shell() {
        let text = instructions("/opt/bitbuddies-backend", 4747, None);
        assert!(text.contains("\n/opt/bitbuddies-backend preview open --port PORT --label \"SHORT NAME\"\n"));
        let text = instructions("/my tools/bitbuddies-backend", 5847, Some("thread-1"));
        assert!(text.contains("\n\"/my tools/bitbuddies-backend\" preview open --port PORT"));
        assert!(text.contains(" --office 5847 --session thread-1\n"));
        assert!(text.contains("preview open --dir"));
        assert!(text.ends_with("In PowerShell, put `& ` before the command."));
    }

    #[test]
    fn a_lan_binding_keeps_loopback_without_adding_a_wildcard() {
        let local = "127.0.0.1".parse().unwrap();
        let lan = "192.168.2.10".parse().unwrap();
        let wildcard = "0.0.0.0".parse().unwrap();
        assert_eq!(bindings(local, None), vec![local]);
        assert_eq!(bindings(local, Some(lan)), vec![local, lan]);
        assert_eq!(bindings(wildcard, Some(lan)), vec![local, lan]);
        assert_eq!(bindings(local, Some(local)), vec![local]);
        assert_eq!(bindings(local, Some(wildcard)), vec![wildcard]);
    }

    #[test]
    fn preview_responses_cannot_replace_reserved_cookies_or_clear_the_office_session() {
        let mut headers = HeaderMap::new();
        for value in [
            "fixture-theme=night; Path=/",
            "bitbuddies_remote=fixture; Path=/",
            "bitbuddies_preview_4800=fixture; Path=/",
        ] {
            headers.append(header::SET_COOKIE, HeaderValue::from_static(value));
        }
        headers.insert("clear-site-data", HeaderValue::from_static(r#""cookies""#));
        protect_office_state(&mut headers, false);
        assert_eq!(headers.get_all(header::SET_COOKIE).iter().count(), 1);
        assert_eq!(headers[header::SET_COOKIE], "fixture-theme=night; Path=/");
        assert_eq!(headers[header::CACHE_CONTROL], "private, no-store");
        assert!(!headers.contains_key("clear-site-data"));
    }

    #[tokio::test]
    async fn a_published_directory_serves_relative_assets_and_updates_in_place() {
        use crate::tests::Fixture;
        use std::fs;

        let fixture = Fixture::new();
        let directory = fixture.root.join(".runtime/previews/static-fixture");
        fs::create_dir_all(directory.join("assets")).unwrap();
        let index = directory.join("index.html");
        fs::write(&index, r#"<!doctype html><link rel="stylesheet" href="assets/office style.css"><p>One</p>"#).unwrap();
        fs::write(directory.join("assets/office style.css"), "p { color: red }").unwrap();
        fs::write(directory.join(".env"), "not a public asset").unwrap();
        let previews = Previews::new("127.0.0.1".parse().unwrap(), 5847, true);
        let publish = || async {
            let (body, project) = static_site::collect(&directory).unwrap();
            let site = static_site::Site::from_upload(serde_json::from_value(body).unwrap()).unwrap();
            previews.publish(site, None, project, Some("fixture".into())).await.unwrap()
        };
        let first = publish().await;
        assert_eq!(previews.state(&first).await, "ready", "no agent or host bridge is needed");
        assert!(first.target.is_none());
        let (_, secret) = previews.link(&first.id, None, "/".into(), Audience::Local).unwrap();
        let (session, _) = previews.enter(&first.id, &secret, Audience::Local).unwrap();
        let cookie = format!("{COOKIE_PREFIX}{}={session}", first.port);
        let base = format!("http://127.0.0.1:{}", first.port);
        let client = reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).build().unwrap();
        let get = |path| client.get(format!("{base}{path}")).header(header::COOKIE, &cookie)
            .header(header::ACCEPT, "text/html").send();
        let response = get("/").await.unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let html = response.text().await.unwrap();
        assert!(html.contains("assets/office style.css"));
        assert!(html.contains(FRAME));
        assert!(html.contains("<p>One</p>"));
        let css = get("/assets/office%20style.css").await.unwrap();
        assert_eq!(css.headers()[header::CONTENT_TYPE], "text/css");
        assert_eq!(css.text().await.unwrap(), "p { color: red }");
        assert_eq!(get("/.env").await.unwrap().status(), StatusCode::NOT_FOUND);
        fs::write(&index, "<p>Two</p>").unwrap();
        let second = publish().await;
        assert_eq!(second.id, first.id);
        assert_eq!(second.port, first.port);
        assert!(second.revision > first.revision);
        assert!(get("/").await.unwrap().text().await.unwrap().contains("<p>Two</p>"));
        assert!(previews.close(&first.id));
    }

    #[tokio::test]
    async fn in_docker_the_host_bridge_carries_each_preview_connection() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let tunnels = Arc::new(tunnel::Tunnels::default());
        let bridge = tunnels.clone();
        tokio::spawn(async move {
            let asked = bridge.wait_for_test().await;
            assert_eq!(asked[0]["target"], 5173);
            let (office, mut host) = tokio::io::duplex(64);
            bridge.answer_for_test(asked[0]["id"].as_str().unwrap(), Some(Box::new(office)));
            host.write_all(b"from host").await.unwrap();
        });
        let mut conn = tunnels.open(5173).await.expect("the bridge answered");
        let mut seen = [0; 9];
        conn.read_exact(&mut seen).await.unwrap();
        assert_eq!(&seen, b"from host");
        let refused = tunnels.clone();
        tokio::spawn(async move {
            let asked = refused.wait_for_test().await;
            refused.answer_for_test(asked[0]["id"].as_str().unwrap(), None);
        });
        assert!(tunnels.open(5174).await.is_none(), "a refused port fails at once");
    }

    #[tokio::test]
    async fn only_host_tools_register_previews_and_the_owner_gets_a_link() {
        use crate::tests::{Fixture, json_body, request};
        use axum::http::Method;
        use tower::ServiceExt;
        let fixture = Fixture::new();
        let (_, app) = fixture.app();
        let register = |header: bool, origin: bool| {
            let mut builder = axum::http::Request::builder()
                .method(Method::POST)
                .uri("/api/host/previews")
                .header(header::HOST, format!("127.0.0.1:{}", crate::tests::PORT))
                .header(header::CONTENT_TYPE, "application/json");
            if header {
                builder = builder.header(HOST_HEADER, "1");
            }
            if origin {
                builder = builder.header(header::ORIGIN, format!("http://127.0.0.1:{}", crate::tests::PORT));
            }
            builder.body(Body::from(r#"{"port":6201,"label":"Vite","project":"bitbuddies"}"#)).unwrap()
        };
        assert_eq!(app.clone().oneshot(register(false, false)).await.unwrap().status(), StatusCode::FORBIDDEN);
        assert_eq!(app.clone().oneshot(register(true, true)).await.unwrap().status(), StatusCode::FORBIDDEN);
        let created = app.clone().oneshot(register(true, false)).await.unwrap();
        assert_eq!(created.status(), StatusCode::CREATED);
        let preview = json_body(created).await;
        let id = preview["id"].as_str().unwrap().to_owned();
        let listed = json_body(request(&app, Method::GET, "/api/previews", None).await).await;
        assert_eq!(listed["previews"][0]["label"], "Vite");
        assert_eq!(listed["previews"][0]["state"], "starting", "nothing has answered on that port yet");
        let link = json_body(request(&app, Method::POST, &format!("/api/previews/{id}/link"), Some(json!({}))).await).await;
        let url = link["url"].as_str().unwrap();
        assert!(url.starts_with(&format!("http://127.0.0.1:{}{ENTER}?t=", preview["port"])), "{url}");
        for path in ["//other.example", "https://other.example", "/\\\\other.example", "/a b"] {
            let refused = request(&app, Method::POST, &format!("/api/previews/{id}/link"), Some(json!({"path": path}))).await;
            assert_eq!(refused.status(), StatusCode::BAD_REQUEST, "{path}");
        }
        let closed = request(&app, Method::POST, &format!("/api/previews/{id}/close"), Some(json!({}))).await;
        assert_eq!(closed.status(), StatusCode::NO_CONTENT);
    }

    #[test]
    fn preview_ports_come_from_a_bounded_range() {
        assert_eq!(parse_range("4800-4849"), Some((4800, 50)));
        assert_eq!(parse_range("80-90"), None);
        assert_eq!(parse_range("5000-4000"), None);
        assert_eq!(parse_range("4000-9000"), None);
    }

    #[tokio::test]
    async fn a_link_opens_its_preview_once_and_a_session_never_crosses_previews() {
        let previews = Previews::new("127.0.0.1".parse().unwrap(), 5847, false);
        let first = previews.open(Opening { target: 6101, label: None, project: None, session: None }).await.unwrap();
        let second = previews.open(Opening { target: 6102, label: None, project: None, session: None }).await.unwrap();
        assert_ne!(first.port, second.port);
        assert_eq!(previews.open(Opening { target: 6101, label: None, project: None, session: None }).await.unwrap().id, first.id);
        assert!(previews.open(Opening { target: first.port, label: None, project: None, session: None }).await.is_err());
        let (port, secret) = previews.link(&first.id, None, "/".into(), Audience::Local).unwrap();
        assert_eq!(port, first.port);
        assert!(previews.enter(&second.id, &secret, Audience::Local).is_none(), "a link belongs to its preview");
        let (session, _) = previews.enter(&first.id, &secret, Audience::Local).unwrap();
        assert!(previews.enter(&first.id, &secret, Audience::Local).is_none(), "a link works once");
        let mut headers = HeaderMap::new();
        headers.insert(header::COOKIE, HeaderValue::from_str(&format!("{COOKIE_PREFIX}{}={session}", first.port)).unwrap());
        assert!(previews.admitted(&first.id, &headers, Audience::Local, false).is_some());
        assert!(previews.admitted(&second.id, &headers, Audience::Local, false).is_none());
        assert!(previews.close(&first.id));
        assert!(previews.admitted(&first.id, &headers, Audience::Local, false).is_none());
    }

    #[tokio::test]
    async fn hot_reload_websockets_pass_through_the_preview_port() {
        timeout(Duration::from_secs(10), websocket_round_trip()).await.expect("the upgrade went through");
    }

    async fn websocket_round_trip() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        async fn head(socket: &mut TcpStream) -> String {
            let mut seen = Vec::new();
            let mut byte = [0; 1];
            while !seen.ends_with(b"\r\n\r\n") {
                socket.read_exact(&mut byte).await.unwrap();
                seen.push(byte[0]);
            }
            String::from_utf8(seen).unwrap()
        }
        let upstream = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let target = upstream.local_addr().unwrap().port();
        tokio::spawn(async move {
            let (mut socket, _) = upstream.accept().await.unwrap();
            assert!(head(&mut socket).await.to_ascii_lowercase().contains("upgrade: websocket"));
            socket
                .write_all(b"HTTP/1.1 101 Switching Protocols\r\nconnection: upgrade\r\nupgrade: websocket\r\n\r\n")
                .await
                .unwrap();
            let mut frame = [0; 4];
            socket.read_exact(&mut frame).await.unwrap();
            socket.write_all(&frame).await.unwrap();
        });
        let previews = Previews::new("127.0.0.1".parse().unwrap(), 5847, false);
        let preview = previews.open(Opening { target, label: None, project: None, session: None }).await.unwrap();
        let (_, secret) = previews.link(&preview.id, None, "/".into(), Audience::Local).unwrap();
        let (session, _) = previews.enter(&preview.id, &secret, Audience::Local).unwrap();
        let mut socket = TcpStream::connect(("127.0.0.1", preview.port)).await.unwrap();
        let request = format!(
            "GET /hmr HTTP/1.1\r\nhost: 127.0.0.1:{}\r\ncookie: {COOKIE_PREFIX}{}={session}\r\nconnection: Upgrade\r\nupgrade: websocket\r\n\r\n",
            preview.port, preview.port,
        );
        socket.write_all(request.as_bytes()).await.unwrap();
        assert!(head(&mut socket).await.starts_with("HTTP/1.1 101"));
        socket.write_all(b"ping").await.unwrap();
        let mut echo = [0; 4];
        socket.read_exact(&mut echo).await.unwrap();
        assert_eq!(&echo, b"ping");
        assert!(previews.close(&preview.id));
    }

    #[tokio::test]
    async fn the_preview_port_forwards_http_and_strips_office_cookies() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let upstream = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let target = upstream.local_addr().unwrap().port();
        let seen = tokio::spawn(async move {
            let (mut socket, _) = upstream.accept().await.unwrap();
            let mut request = vec![0; 4096];
            let read = socket.read(&mut request).await.unwrap();
            socket.write_all(b"HTTP/1.1 200 OK\r\ncontent-length: 5\r\n\r\nhello").await.unwrap();
            String::from_utf8_lossy(&request[..read]).into_owned()
        });
        let previews = Previews::new("127.0.0.1".parse().unwrap(), 5847, false);
        let preview = previews.open(Opening { target, label: None, project: None, session: None }).await.unwrap();
        let client = reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).build().unwrap();
        let base = format!("http://127.0.0.1:{}", preview.port);
        let refused = client.get(format!("{base}/")).send().await.unwrap();
        assert_eq!(refused.status(), StatusCode::SEE_OTHER);
        assert_eq!(refused.headers()[header::LOCATION], "http://127.0.0.1:5847/");
        let (_, secret) = previews.link(&preview.id, None, "/".into(), Audience::Local).unwrap();
        let entered = client.get(format!("{base}{ENTER}?t={secret}")).send().await.unwrap();
        let cookie = entered.headers()[header::SET_COOKIE].to_str().unwrap().split(';').next().unwrap().to_owned();
        let page = client
            .get(format!("{base}/app"))
            .header(header::COOKIE, format!("{cookie}; {}=office; theme=dark", crate::remote::COOKIE))
            .send()
            .await
            .unwrap();
        assert_eq!(page.status(), StatusCode::OK);
        assert_eq!(page.text().await.unwrap(), "hello");
        let request = seen.await.unwrap().to_ascii_lowercase();
        assert!(request.starts_with("get /app http/1.1"));
        assert!(request.contains(&format!("host: localhost:{target}")));
        assert!(request.contains("cookie: theme=dark"));
        assert!(!request.contains("office") && !request.contains(COOKIE_PREFIX));
        assert!(previews.close(&preview.id));
    }

    #[tokio::test]
    async fn the_office_panel_shows_the_page_and_learns_its_route() {
        use tokio::io::{AsyncReadExt, AsyncWriteExt};
        let upstream = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let target = upstream.local_addr().unwrap().port();
        let seen = tokio::spawn(async move {
            let (mut socket, _) = upstream.accept().await.unwrap();
            let mut request = vec![0; 4096];
            let read = socket.read(&mut request).await.unwrap();
            let head = "HTTP/1.1 200 OK\r\ncontent-type: text/html\r\nx-frame-options: DENY\r\ncontent-security-policy: default-src 'self'; frame-ancestors 'none'\r\ncontent-length: 9\r\n\r\n";
            socket.write_all(head.as_bytes()).await.unwrap();
            socket.write_all(b"<p>hi</p>").await.unwrap();
            String::from_utf8_lossy(&request[..read]).into_owned()
        });
        let previews = Previews::new("127.0.0.1".parse().unwrap(), 5847, false);
        let preview = previews.open(Opening { target, label: None, project: None, session: None }).await.unwrap();
        let office = "http://127.0.0.1:5847";
        let (_, secret) = previews.link(&preview.id, Some(office.into()), "/menu?day=1".into(), Audience::Local).unwrap();
        let client = reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).build().unwrap();
        let base = format!("http://127.0.0.1:{}", preview.port);
        let entered = client.get(format!("{base}{ENTER}?t={secret}")).send().await.unwrap();
        assert_eq!(entered.headers()[header::LOCATION], "/menu?day=1");
        let cookie = entered.headers()[header::SET_COOKIE].to_str().unwrap().split(';').next().unwrap().to_owned();
        let page = client
            .get(format!("{base}/menu"))
            .header(header::COOKIE, &cookie)
            .header(header::ACCEPT_ENCODING, "gzip")
            .header("sec-fetch-dest", "iframe")
            .send()
            .await
            .unwrap();
        assert!(!page.headers().contains_key("x-frame-options"));
        let policies: Vec<_> = page.headers().get_all(header::CONTENT_SECURITY_POLICY).iter().collect();
        assert_eq!(policies, ["default-src 'self'", "frame-ancestors 'self' http://127.0.0.1:5847"]);
        assert_eq!(page.text().await.unwrap(), format!("<p>hi</p><script src=\"{FRAME}\"></script>"));
        assert!(seen.await.unwrap().to_ascii_lowercase().contains("accept-encoding: identity"));
        let script = client.get(format!("{base}{FRAME}")).header(header::COOKIE, &cookie).send().await.unwrap();
        assert!(script.text().await.unwrap().ends_with("(\"http://127.0.0.1:5847\");"));
        let outside = client.get(format!("{base}{FRAME}")).send().await.unwrap();
        assert_eq!(outside.status(), StatusCode::SEE_OTHER, "the script needs the preview session too");
        assert!(previews.close(&preview.id));
    }

    #[tokio::test]
    async fn the_last_session_to_register_a_port_owns_its_preview() {
        let previews = Previews::new("127.0.0.1".parse().unwrap(), 5847, false);
        let opening = |session: &str, label: Option<&str>| Opening {
            target: 6103,
            label: label.map(Into::into),
            project: None,
            session: Some(session.into()),
        };
        let first = previews.open(opening("one", Some("Old"))).await.unwrap();
        let second = previews.open(opening("two", Some("New"))).await.unwrap();
        assert_eq!((second.id.as_str(), second.port), (first.id.as_str(), first.port));
        assert_eq!((second.session.as_deref(), second.label.as_str()), (Some("two"), "New"));
        assert!(previews.close(&first.id));
    }
}
