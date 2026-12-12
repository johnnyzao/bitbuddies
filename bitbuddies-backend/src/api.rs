use crate::{
    config::{Config, Provider, VERSION},
    deliveries,
    demo::Demo,
    jobs, messages,
    office::{Office, select, str_at},
    permissions, pty, remote, replay,
    sources::{self, ClaudeRegistration, Scanner, Session, Transcript},
    stats, updates,
};
use axum::{
    Extension, Json, Router,
    extract::{DefaultBodyLimit, Path, Query, Request, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode, Uri, header, uri::Authority},
    middleware::{self, Next},
    response::{
        IntoResponse, Response, Sse,
        sse::{Event, KeepAlive},
    },
    routing::{delete, get, post, put},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    convert::Infallible,
    path::PathBuf,
    sync::{
        Arc, Mutex, OnceLock,
        atomic::{AtomicUsize, Ordering},
    },
    time::{Duration, Instant},
};
use tokio::sync::{Semaphore, broadcast, watch};
use tower::ServiceExt;
use tower_http::{
    compression::{CompressionLayer, predicate::SizeAbove},
    services::{ServeDir, ServeFile},
};
use unicode_normalization::UnicodeNormalization;

pub(crate) type ApiResult = Result<Json<Value>, ApiError>;
type Events = Vec<(&'static str, Value)>;
type ClaudeReport = (Instant, Arc<HashSet<ClaudeRegistration>>);
const CLAUDE_REPORT_TTL: Duration = Duration::from_secs(10);
const CLAUDE_REPORT_LIMIT: usize = 1024;

pub struct App {
    pub config: Arc<Config>,
    port: u16,
    pub(crate) office: Mutex<Office>,
    pub(crate) permissions: Mutex<permissions::Permissions>,
    pub(crate) messages: Mutex<messages::Messages>,
    pub(crate) reception: Mutex<crate::reception::Book>,
    pub(crate) team: Mutex<crate::team::Store>,
    pub(crate) intelligence: Mutex<crate::intelligence::Table>,
    pub(crate) jobs: Mutex<jobs::Jobs>,
    pub(crate) codex_workspace: Mutex<crate::codex_workspace::Workspace>,
    pub(crate) codex_processes: crate::codex_workspace::Processes,
    /// Antigravity ACP sessions run by this server (outside Docker).
    pub(crate) acp: Option<Arc<crate::acp::Engine>>,
    pub(crate) deliveries: Mutex<deliveries::Files>,
    pub(crate) bridge_files: deliveries::BridgeFiles,
    pub(crate) stats: Mutex<stats::Stats>,
    pub(crate) pty: Mutex<pty::Terminals>,
    pub(crate) pty_actions: Mutex<()>,
    pub(crate) antigravity_pty: pty::bridge::Server,
    pub(crate) circuit: std::sync::RwLock<Option<Arc<crate::circuit::Circuit>>>,
    pub(crate) owner_account: Option<Arc<crate::circuit::Circuit>>,
    pub(crate) updates: updates::Updates,
    pub(crate) project_hub: crate::github::project_hub::Hub,
    hooks: Mutex<HashMap<(String, String), Hook>>,
    host_claude: Mutex<Option<ClaudeReport>>,
    pub(crate) host_connectors: crate::connectors::HostInventory,
    recorder: Mutex<replay::Recorder>,
    events: broadcast::Sender<Events>,
    samples: watch::Sender<u64>,
    office_streams: Arc<Semaphore>,
    pub(crate) admissions: AtomicUsize,
    trusted_viewers: Arc<AtomicUsize>,
    terminal_streams: Arc<Semaphore>,
    bitbuddies_office: OnceLock<crate::bitbuddies_office::Office>,
    pub(crate) dot: Mutex<crate::dot::Registry>,
    pub(crate) previews: Arc<crate::previews::Previews>,
    pub(crate) remote_control: OnceLock<Arc<remote::Remote>>,
    pub(crate) remote_setup: tokio::sync::Mutex<()>,
}

struct Hook {
    at: u64,
    cwd: Option<String>,
    status: &'static str,
    parent: Option<String>,
}

impl App {
    pub fn new(config: Arc<Config>, port: u16) -> Arc<Self> {
        let (events, _) = broadcast::channel(32);
        let (samples, _) = watch::channel(0);
        let circuit = if config.local {
            match crate::circuit::Circuit::load(&config.data) {
                Ok(circuit) => circuit,
                Err(_) => {
                    eprintln!("The BitBuddies Circuit pilot configuration was rejected.");
                    None
                }
            }
        } else {
            None
        };
        let acp = config.agy_bin.clone().map(|bin| {
            let client = reqwest::Client::builder()
                .no_proxy()
                .build()
                .unwrap_or_default();
            crate::acp::Engine::new(
                bin,
                crate::acp::Asker::new(client, format!("http://127.0.0.1:{port}")),
            )
        });
        Arc::new(Self {
            previews: crate::previews::Previews::new(config.host, port, config.docker),
            remote_control: OnceLock::new(),
            remote_setup: Default::default(),
            circuit: std::sync::RwLock::new(circuit.map(Arc::new)),
            owner_account: if config.local {
                crate::circuit::Circuit::load_owner(&config.data).unwrap_or_else(|_| {
                    eprintln!("The managed owner account configuration was rejected.");
                    None
                }).map(Arc::new)
            } else { None },
            updates: updates::Updates::new(config.data.join("updates.json")),
            project_hub: Default::default(),
            office: Mutex::new(Office::new(&config, sources::now())),
            stats: Mutex::new(stats::Stats::new(config.data.join("stats"))),
            dot: Mutex::new(crate::dot::Registry::load(config.data.join("dot.json"))),
            reception: Mutex::new(crate::reception::Book::load(config.data.join("reception.json"))),
            team: Mutex::new(crate::team::Store::load(config.data.join("team.json"))),
            intelligence: Mutex::default(),
            codex_workspace: Mutex::new(crate::codex_workspace::Workspace::load(config.data.join("chat-receipts.json"))),
            config,
            port,
            hooks: Mutex::new(HashMap::new()),
            host_claude: Mutex::default(),
            host_connectors: Mutex::default(),
            permissions: Mutex::default(),
            messages: Mutex::default(),
            jobs: Mutex::default(),
            codex_processes: crate::codex_workspace::Processes::default(),
            acp,
            deliveries: Mutex::default(),
            bridge_files: deliveries::BridgeFiles::default(),
            pty: Mutex::default(),
            pty_actions: Mutex::default(),
            antigravity_pty: Default::default(),
            recorder: Mutex::default(),
            events,
            samples,
            office_streams: Arc::new(Semaphore::new(64)),
            admissions: AtomicUsize::default(),
            trusted_viewers: Arc::default(),
            terminal_streams: Arc::new(Semaphore::new(8)),
            bitbuddies_office: OnceLock::new(),
        })
    }

    pub(crate) fn bitbuddies_office(&self) -> &crate::bitbuddies_office::Office {
        self.bitbuddies_office
            .get_or_init(|| crate::bitbuddies_office::Office::new(&self.config))
    }

    pub(crate) fn refresh_bitbuddies_office(&self) {
        if let Some(office) = self.bitbuddies_office.get() {
            office.refresh(self.fresh_host_claude().as_deref());
        }
    }

    pub fn refresh(&self, scanner: &mut Scanner) {
        crate::dot::sync(self);
        let at = sources::now();
        let catalog = self
            .codex_workspace
            .lock()
            .expect("codex workspace")
            .catalog(&self.config);
        let host_claude = self.fresh_host_claude();
        let mut sessions = scanner.scan(
            &self.config.profiles,
            at,
            self.config.docker,
            catalog,
            host_claude.as_deref(),
        );
        scanner.project_shells(&mut sessions, at, |thread, disk| {
            self.bitbuddies_office().codex_shells(thread, disk, at)
        });
        sessions.extend(crate::antigravity::sessions(&self.config, at));
        self.codex_workspace.lock().expect("project sessions").project_claude_pilots(&mut sessions);
        self.reception.lock().expect("reception book").collect(&sessions, at);
        crate::reception::hide_metadata(&mut sessions);
        let mut office = self.office.lock().expect("office lock");
        office.sessions = sessions;
        self.apply_hooks(&mut office, at);
        permissions::reconcile(
            &mut self.permissions.lock().expect("permission lock"),
            &office.sessions,
            at,
        );
        self.publish(&mut office, at);
        self.stats
            .lock()
            .expect("stats lock")
            .sample(&office.snapshot, at);
        if self.config.timeline {
            let _ = self.recorder.lock().expect("replay lock").sample(
                &self.config.data.join("timeline"),
                &office.snapshot,
                at,
            );
        }
        self.samples.send_replace(at);
    }

    pub(crate) fn fresh_host_claude(&self) -> Option<Arc<HashSet<ClaudeRegistration>>> {
        self.host_claude
            .lock()
            .expect("Claude presence")
            .as_ref()
            .filter(|(at, _)| at.elapsed() < CLAUDE_REPORT_TTL)
            .map(|(_, sessions)| Arc::clone(sessions))
    }

    pub fn finish_recordings(&self) {
        let at = sources::now();
        let office = self.office.lock().expect("office lock");
        self.stats.lock().expect("stats lock").flush(at);
        if self.config.timeline {
            let mut recorder = self.recorder.lock().expect("replay lock");
            let dir = self.config.data.join("timeline");
            let _ = recorder.stop(&dir, &office.snapshot, at);
        }
    }

    fn apply_hooks(&self, office: &mut Office, at: u64) {
        let mut hooks = self.hooks.lock().expect("hook lock");
        hooks.retain(|_, hook| at.saturating_sub(hook.at) < 60_000);
        for ((account, id), hook) in hooks.iter() {
            let agent_id = format!("{account}:{id}");
            if let Some(session) = office
                .sessions
                .iter_mut()
                .find(|s| &s.account == account && &s.id == id)
            {
                if hook.status == "offline" {
                    session.agent = None;
                    continue;
                }
                session.agent = Some(agent_id);
                if hook.at >= session.data.last {
                    session.data.last = hook.at;
                    session.data.status_since = hook.at;
                    session.data.status = hook.status;
                }
                if session.data.cwd.is_empty()
                    && let Some(cwd) = &hook.cwd
                {
                    session.data.cwd = cwd.clone();
                }
                if hook.parent.is_some() {
                    session.data.parent.clone_from(&hook.parent);
                }
            } else if hook.status != "offline"
                && let Some(cwd) = &hook.cwd
            {
                let mut data = Transcript::default();
                data.cwd.clone_from(cwd);
                data.parent.clone_from(&hook.parent);
                data.start = hook.at;
                data.last = hook.at;
                data.status = hook.status;
                data.status_since = hook.at;
                office.sessions.push(Session {
                    account: account.clone(),
                    id: id.clone(),
                    provider: Provider::Codex,
                    agent: Some(agent_id),
                    file: None,
                    size: 0,
                    data,
                });
            }
        }
    }

    pub(crate) fn has_viewers(&self) -> bool {
        self.trusted_viewers.load(Ordering::Relaxed) > 0
    }

    pub(crate) fn notice(&self, notice: Value) {
        let _ = self.events.send(vec![("notice", notice)]);
    }

    pub(crate) fn publish(&self, office: &mut Office, at: u64) {
        office.permissions = permissions::active(
            &mut self.permissions.lock().expect("permission lock"),
            &office.snapshot["agents"],
            at,
            self.has_viewers(),
        );
        if self.config.messages {
            let antigravity = self.acp.is_some()
                || (self.config.docker
                    && self.jobs.lock().expect("jobs lock").antigravity_host_ready(at));
            office.message_agents = self.messages.lock().expect("message lock").available(
                &self.config,
                &office.sessions,
                office.demo.as_mut(),
                antigravity,
                at,
            );
            let workspace = self.codex_workspace.lock().expect("project sessions");
            office.message_agents.extend(office.sessions.iter().filter(|session|
                session.provider == Provider::Claude && workspace.pilot_image_limit(self, &session.id).is_some()
            ).filter_map(|session| session.agent.clone()));
        }
        let (pty, sessions) = pty::snapshot(self);
        office.pty_status = pty;
        office.ptys = sessions;
        office.update_status = self.updates.status();
        let (changed, feed, notices) = office.project(&self.config, at);
        let mut events = Vec::new();
        if changed {
            events.push(("snapshot", snapshot_at(office, at)));
        }
        if !feed.is_empty() {
            events.push(("feed", json!(feed)));
        }
        if let Some(journal) = self.bitbuddies_office.get() {
            let approvals = office.update_approval_feed(journal.approvals());
            if !approvals.is_empty() {
                events.push(("approval-feed", json!(approvals)));
            }
        }
        events.extend(notices.into_iter().map(|notice| ("notice", notice)));
        if !events.is_empty() {
            let _ = self.events.send(events);
        }
    }
    pub(crate) fn publish_snapshot(&self) {
        let mut office = self.office.lock().expect("office lock");
        self.publish(&mut office, sources::now());
    }

}

pub fn router(state: Arc<App>) -> Router {
    let static_dir = ServeDir::new(&state.config.client);
    Router::new()
        .route("/api/remote/login", get(|| async { Json(json!({ "remote": false })) }))
        .route("/api/host/remote-access", get(remote::control::status).post(remote::control::change)
            .layer(DefaultBodyLimit::max(256)))
        .route("/api/health", get(health))
        .route("/api/access", get(access))
        .route("/api/snapshot", get(snapshot))
        .route("/api/intelligence", get(crate::intelligence::get).post(crate::intelligence::start)
            .layer(DefaultBodyLimit::max(16_384)))
        .route("/api/intelligence/{id}", post(crate::intelligence::turn).delete(crate::intelligence::close)
            .layer(DefaultBodyLimit::max(messages::BODY_LIMIT)))
        .route("/api/stream", get(stream))
        .route("/api/mod/summary", get(summary))
        .route("/api/demo", post(demo))
        .route("/api/codex/events", post(hook))
        .route("/api/messages", post(messages::send).layer(DefaultBodyLimit::max(messages::BODY_LIMIT)))
        .route("/api/messages/{id}", get(messages::status))
        .route("/api/reception", get(crate::reception::list))
        .route("/api/reception/{id}", axum::routing::patch(crate::reception::edit).layer(DefaultBodyLimit::max(4096)))
        .route("/api/messages/{id}/image-input", get(messages::image_input))
        .route("/api/messages/{id}/turn-options", get(messages::turn_options))
        .route("/api/messages/{id}/skills", get(messages::skills))
        .route("/api/mod/inbox", post(messages::inbox))
        .route("/api/antigravity/inbox", post(messages::antigravity_inbox))
        .route("/api/mod/inbox/ack", post(messages::inbox_ack))
        .route("/api/codex/bridge/poll", post(messages::codex_poll))
        .route("/api/codex/bridge/ack", post(messages::codex_ack))
        .route("/api/permissions", post(permissions::register))
        .route("/api/permissions/{id}", get(permissions::detail))
        .route("/api/permissions/{id}/wait", get(permissions::wait))
        .route("/api/permissions/{id}/receipt", get(permissions::receipt))
        .route("/api/permissions/{id}/decision", post(permissions::decide))
        .route("/api/pty", get(pty::status).post(pty::create))
        .route("/api/pty/antigravity", post(pty::bridge::create))
        .route("/api/pty/{id}/stream", get(pty::stream))
        .route("/api/pty/{id}/input", post(pty::input))
        .route("/api/pty/{id}/resize", post(pty::resize))
        .route("/api/pty/{id}/close", post(pty::close))
        .route("/api/agents/{id}/stop", post(pty::stop))
        .route("/api/agents/{id}/dismiss", post(dismiss_agent))
        .route("/api/agents/{id}/takeover", post(pty::takeover))
        .route("/api/agents/{id}/attach", post(pty::bridge::attach_agent))
        .route("/api/spawn", get(jobs::spawn_status).post(jobs::spawn).layer(DefaultBodyLimit::max(crate::messages::BODY_LIMIT)))
        .route("/api/spawn/folders", get(jobs::folders))
        .route(
            "/api/spawn/attachments",
            post(jobs::attach).layer(DefaultBodyLimit::max(jobs::ATTACHMENT_BODY)),
        )
        .route("/api/spawn/{id}", get(jobs::spawned))
        .route("/api/antigravity/models", get(jobs::antigravity_models))
        .route("/api/antigravity/sessions", post(jobs::antigravity_start))
        .route("/api/antigravity/sessions/{id}", get(jobs::antigravity_started))
        .route(
            "/api/dictation",
            get(jobs::dictation_status)
                .merge(post(jobs::dictate).layer(DefaultBodyLimit::max(jobs::AUDIO_BODY))),
        )
        .route("/api/dictation/{id}", get(jobs::dictation))
        .route("/api/deliveries", get(deliveries::list))
        .route("/api/deliveries/file/{id}", get(deliveries::file))
        .route(
            "/api/deliveries/file/{id}/preview-assets/{signature}/{*resource}",
            get(deliveries::preview_file),
        )
        .route("/api/previews", get(crate::previews::list))
        .route("/api/previews/{id}/link", post(crate::previews::link))
        .route("/.well-known/bitbuddies/preview/{id}", get(crate::previews::approve_web))
        .route("/api/previews/{id}/close", post(crate::previews::close))
        .route("/api/host/previews", post(crate::previews::register))
        .route("/api/host/previews/static", post(crate::previews::register_static)
            .layer(DefaultBodyLimit::max(crate::previews::static_site::BODY_LIMIT)))
        .route("/api/host/previews/{id}/close", post(crate::previews::unregister))
        .route("/api/host/previews/poll", post(crate::previews::tunnel::poll))
        .route(
            "/api/host/previews/tunnel/{id}",
            get(crate::previews::tunnel::join).post(crate::previews::tunnel::join),
        )
        .route("/api/project-changes", get(crate::project_changes::get))
        .route("/api/project-hub", get(crate::github::project_hub::list))
        .route("/api/project-hub/{owner}/{repo}", get(crate::github::project_hub::detail))
        .route("/api/host/files/poll", post(deliveries::poll))
        .route("/api/host/antigravity-pty", get(pty::bridge::upgrade))
        .route(
            "/api/host/connectors",
            post(crate::connectors::host_report).layer(DefaultBodyLimit::max(1024 * 1024)),
        )
        .route(
            "/api/host/claude-presence",
            post(report_host_claude).layer(DefaultBodyLimit::max(256 * 1024)),
        )
        .route(
            "/api/host/files/ack",
            post(deliveries::ack).layer(DefaultBodyLimit::max(36 * 1024 * 1024)),
        )
        .route("/api/host/{kind}/poll", post(jobs::host_poll))
        .route("/api/host/{kind}/ack", post(jobs::host_ack))
        .route(
            "/api/circuit/config",
            get(crate::circuit::get_config),
        )
        .route("/api/circuit/frame", post(crate::circuit::frame).layer(DefaultBodyLimit::max(1024)))
        .route("/api/circuit/account", post(crate::circuit::account).layer(DefaultBodyLimit::max(16384)))
        .route("/api/host/remote-access/account", post(crate::circuit::account).layer(DefaultBodyLimit::max(4096)))
        .route("/api/agents/{id}", get(agent))
        .route("/api/agents/{id}/connectors", get(crate::connectors::for_agent))
        .route(
            "/api/agents/{id}/character",
            put(put_character).merge(delete(delete_character)),
        )
        .route("/api/agents/{id}/terminal", get(agent_terminal))
        .route("/api/sessions/recent", get(history))
        .route(
            "/api/sessions/{account}/{id}/terminal",
            get(history_terminal),
        )
        .route("/api/rooms/rename", post(rename))
        .route("/api/stats", get(stats::day))
        .route("/api/stats/days", get(stats::days))
        .route("/api/stats/session/{id}", get(stats::session_activity))
        .route("/api/timeline/days", get(timeline_days))
        .route(
            "/api/timeline/{day}",
            get(timeline_day).layer(CompressionLayer::new().compress_when(SizeAbove::new(0))),
        )
        .route("/api/updates", get(updates::status))
        .route("/api/updates/check", post(updates::check))
        .route("/api", get(unknown))
        .route(
            "/api/{*path}",
            get(unknown).post(unknown).put(unknown).delete(unknown),
        )
        .merge(crate::bitbuddies_office::routes(state.clone()))
        .merge(crate::dot::maintenance::routes())
        .fallback_service(static_dir)
        .layer(middleware::from_fn_with_state(state.clone(), crate::dot::maintenance::admit))
        .layer(middleware::from_fn_with_state(state.clone(), guard))
        // The Dot connector arrives through a public tunnel with its own token, so it sits
        // outside the host and origin guard. Every other path keeps that guard.
        .merge(crate::dot::public_routes())
        .with_state(state)
}

#[derive(Debug)]
pub(crate) struct ApiError(StatusCode, &'static str);

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.0, Json(json!({"error":self.1}))).into_response()
    }
}

pub(crate) fn error(code: StatusCode, reason: &'static str) -> ApiError {
    ApiError(code, reason)
}

pub(crate) fn not_found() -> ApiError {
    error(StatusCode::NOT_FOUND, "unknown route")
}
pub(crate) fn bad_input() -> ApiError {
    error(StatusCode::BAD_REQUEST, "invalid data")
}
fn storage_error(_: std::io::Error) -> ApiError {
    error(
        StatusCode::INTERNAL_SERVER_ERROR,
        "could not save data",
    )
}

pub(crate) fn matches_origin(headers: &HeaderMap, scheme: &str, host: Option<&Authority>) -> bool {
    let Some(value) = headers.get(header::ORIGIN) else {
        return true;
    };
    let Some((origin, host)) = value
        .to_str()
        .ok()
        .and_then(|value| value.parse::<Uri>().ok())
        .zip(host)
    else {
        return false;
    };
    origin.scheme_str() == Some(scheme)
        && origin.path() == "/"
        && origin.query().is_none()
        && origin.authority().is_some_and(|origin| origin.as_str().eq_ignore_ascii_case(host.as_str()))
}

pub(crate) fn outside_browser_origin(headers: &HeaderMap) -> bool {
    matches!(headers.get("sec-fetch-site").and_then(|site| site.to_str().ok()),
        Some("cross-site" | "same-site"))
}

pub(crate) fn json_body_type(headers: &HeaderMap) -> bool {
    headers
        .get(header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .is_some_and(|media_type| media_type.trim().eq_ignore_ascii_case("application/json"))
}

async fn guard(State(state): State<Arc<App>>, request: Request, next: Next) -> Response {
    let remote = request.extensions().get::<remote::Access>().is_some();
    let method = request.method().clone();
    let headers = request.headers();
    let host = headers
        .get(header::HOST)
        .and_then(|h| h.to_str().ok())
        .and_then(|h| h.parse::<Authority>().ok());
    let allowed_host = host.as_ref().is_some_and(|host| {
        let name = host
            .host()
            .trim_matches(['[', ']'])
            .trim_end_matches('.')
            .to_ascii_lowercase();
        let address = name.parse::<std::net::IpAddr>().ok();
        let local = name == "localhost"
            || name == "bitbuddies.localhost"
            || address.is_some_and(|ip| ip.is_loopback());
        let trusted = local
            || state.config.allowed_hosts.contains(&name)
            || (!state.config.host.is_loopback() && address.is_some_and(|ip| {
                ip == state.config.host
                    || matches!(ip,std::net::IpAddr::V4(ip) if ip.is_private()||ip.is_link_local())
            }));
        trusted && (state.config.docker || host.port_u16().unwrap_or(80) == state.port)
    });
    if !remote && !allowed_host {
        return error(StatusCode::FORBIDDEN, "Host not allowed").into_response();
    }
    let path = request.uri().path();
    let api = path == "/api" || path.starts_with("/api/");
    if !remote
        && (!matches_origin(headers, "http", host.as_ref()) || (api && outside_browser_origin(headers)))
        && !crate::codex_workspace::files::is_preview_asset_request(&request)
    {
        return error(StatusCode::FORBIDDEN, "Origin not allowed").into_response();
    }
    let hashed = path.starts_with("/bundle/");
    if api
        && !matches!(method, Method::GET | Method::HEAD | Method::OPTIONS)
        && !json_body_type(headers)
    {
        return error(
            StatusCode::UNSUPPORTED_MEDIA_TYPE,
            "Send the body as JSON",
        )
        .into_response();
    }
    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    for (name, value) in [
        ("x-content-type-options", "nosniff"),
        ("x-frame-options", "DENY"),
        ("referrer-policy", "no-referrer"),
        ("cross-origin-resource-policy", "same-origin"),
    ] {
        headers
            .entry(name)
            .or_insert(HeaderValue::from_static(value));
    }
    headers
        .entry(header::CACHE_CONTROL)
        .or_insert(HeaderValue::from_static(if api {
            "no-store"
        } else if hashed {
            "public, max-age=31536000, immutable"
        } else {
            "no-cache"
        }));
    response
}

fn snapshot_at(office: &Office, at: u64) -> Value {
    let mut snapshot = office.snapshot.clone();
    snapshot["serverTime"] = json!(at);
    snapshot
}

fn without_host_terminals(mut snapshot: Value) -> Value {
    if let Some(terminals) = snapshot["ptys"].as_array_mut() {
        terminals.retain(|term| term["provider"] != "antigravity");
    }
    if let Some(status) = snapshot["meta"]["pty"].as_object_mut() {
        status.remove("antigravity");
    }
    snapshot
}

async fn snapshot(
    State(state): State<Arc<App>>,
    remote: Option<Extension<remote::Access>>,
    headers: HeaderMap,
) -> Json<Value> {
    let snapshot = snapshot_at(
        &state.office.lock().expect("office lock"),
        sources::now(),
    );
    Json(if pty::bridge::viewer(&headers, remote.as_deref(), &state) { snapshot }
        else { without_host_terminals(snapshot) })
}

/// Only the host helper, on this machine and outside a browser, reaches these endpoints.
pub(crate) fn host_helper_only(
    state: &App,
    remote: bool,
    headers: &HeaderMap,
    tag: &str,
) -> Result<(), ApiError> {
    let loopback_host = headers
        .get(header::HOST)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<Authority>().ok())
        .is_some_and(|authority| {
            authority
                .host()
                .trim_matches(['[', ']'])
                .parse::<std::net::IpAddr>()
                .is_ok_and(|address| address.is_loopback())
        });
    if !state.config.docker
        || !state.config.local
        || remote
        || !loopback_host
        || headers.contains_key(header::ORIGIN)
        || headers.contains_key("sec-fetch-site")
        || !headers
            .get(crate::codex_workspace::BRIDGE_HEADER)
            .is_some_and(|value| value == tag)
    {
        return Err(error(
            StatusCode::FORBIDDEN,
            "Access is restricted to the host helper.",
        ));
    }
    Ok(())
}

async fn report_host_claude(
    State(state): State<Arc<App>>,
    remote: Option<Extension<remote::Access>>,
    headers: HeaderMap,
    Json(sessions): Json<Vec<ClaudeRegistration>>,
) -> Result<StatusCode, ApiError> {
    host_helper_only(&state, remote.is_some(), &headers, "claude-presence")?;
    if sessions.len() > CLAUDE_REPORT_LIMIT || sessions.iter().any(|entry| !entry.valid()) {
        return Err(bad_input());
    }
    *state.host_claude.lock().expect("Claude presence") =
        Some((Instant::now(), Arc::new(sessions.into_iter().collect())));
    Ok(StatusCode::NO_CONTENT)
}

async fn health(
    State(state): State<Arc<App>>,
    remote: Option<Extension<remote::Access>>,
) -> Json<Value> {
    let office = state.office.lock().expect("office lock");
    let accounts: Vec<_> = office.snapshot["accounts"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|account| !str_at(account, "id").starts_with("demo:"))
        .map(|a| select(a, &["id", "provider", "usageStatus"]))
        .collect();
    Json(json!({
        "ok":true,"runtime":"rust","version":VERSION,"demo":office.demo.is_some(),"docker":state.config.docker,"remote":remote.is_some(),
        "terminal":state.config.terminal && remote.as_ref().is_none_or(|r|r.terminal),
        "permissions":state.config.terminal && remote.as_ref().is_none_or(|r|r.permissions),
        "pty":remote::Access::owner(remote.as_deref()) && state.config.claude_bin.is_some(),
        "messages":state.config.messages && remote.as_ref().is_none_or(|r|r.messages),
        "codexEvents":remote::Access::owner(remote.as_deref()) && state.config.profiles.iter().any(|p| p.provider == Provider::Codex),
        "claudeHostBridge":remote::Access::owner(remote.as_deref()) && state.fresh_host_claude().is_some(),
        "updates":state.updates.status(),
        "sources":office.snapshot["meta"]["sources"],"accounts":accounts
    }))
}

async fn access(
    State(state): State<Arc<App>>,
    remote: Option<Extension<remote::Access>>,
    executor: Option<Extension<crate::office_gateway::ExecutorName>>,
) -> Json<Value> {
    let owner = remote::Access::owner(remote.as_deref());
    // `onHost` says whether this browser runs on the machine of the office: actions such as
    // opening a folder or a preview happen there, so a remote client hides or adapts them.
    let mut access = json!({"remote":remote.is_some(),"local":remote.is_none(),"owner":owner,
            "onHost":remote.is_none(),
            "permissions":state.config.terminal && remote.as_ref().is_none_or(|r|r.permissions),
            "messages":state.config.messages && remote.as_ref().is_none_or(|r|r.messages),
            "terminal":state.config.terminal && remote.as_ref().is_none_or(|r|r.terminal),
            "spawn":state.config.spawn && remote.as_ref().is_none_or(|r|r.spawn),
            "antigravity":state.config.messages && (state.acp.is_some() || state.config.docker)
                && remote.as_ref().is_none_or(|r|r.spawn),
            "world":false});
    if let Some(Extension(executor)) = executor {
        access["executor"] = json!(executor.0);
    }
    Json(access)
}

pub(crate) fn event(name: &str, data: &Value) -> Event {
    Event::default().event(name).data(data.to_string())
}

fn initial(state: &App, local: bool) -> (Value, Value) {
    let office = state.office.lock().expect("office lock");
    (snapshot_at(&office, sources::now()), json!(office.activity_feed(local)))
}

struct Viewer(Arc<AtomicUsize>);

impl Drop for Viewer {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::Relaxed);
    }
}

async fn stream(
    State(state): State<Arc<App>>,
    remote: Option<Extension<remote::Access>>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let permit = state
        .office_streams
        .clone()
        .try_acquire_owned()
        .map_err(|_| error(StatusCode::TOO_MANY_REQUESTS, "too many open connections"))?;
    let viewer = remote.as_ref().is_none_or(|r| r.permissions).then(|| {
        state.trusted_viewers.fetch_add(1, Ordering::Relaxed);
        Viewer(state.trusted_viewers.clone())
    });
    let mut receiver = state.events.subscribe();
    let local = remote::Access::owner(remote.as_deref()) && state.config.local;
    let host_terminals = local && pty::bridge::viewer(&headers, remote.as_deref(), &state);
    let (snapshot, feed) = initial(&state, local);
    let mut revision = snapshot["rev"].as_u64().unwrap_or_default();
    let events = async_stream::stream! {
        let _permit = permit;
        let _viewer = viewer;
        yield Ok::<_, Infallible>(Event::default().retry(Duration::from_secs(2)));
        yield Ok(event("snapshot", &if host_terminals { snapshot } else { without_host_terminals(snapshot) }));
        yield Ok(event("feed", &feed));
        loop {
            match receiver.recv().await {
                Ok(events) => for (name, data) in events {
                    if name == "snapshot" {
                        let updated = data["rev"].as_u64().unwrap_or_default();
                        if updated <= revision { continue; }
                        revision = updated;
                        if !host_terminals {
                            yield Ok(event(name, &without_host_terminals(data)));
                            continue;
                        }
                    }
                    if name == "approval-feed" {
                        if local { yield Ok(event("feed", &data)); }
                    } else {
                        yield Ok(event(name, &data));
                    }
                },
                Err(broadcast::error::RecvError::Lagged(_)) => {
                    let (snapshot, feed) = initial(&state, local);
                    revision = snapshot["rev"].as_u64().unwrap_or_default();
                    yield Ok(event("snapshot", &if host_terminals { snapshot } else { without_host_terminals(snapshot) }));
                    yield Ok(event("feed", &feed));
                }
                Err(broadcast::error::RecvError::Closed) => break,
            }
        }
    };
    Ok(sse(Sse::new(events).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(15))
            .text("ping"),
    )))
}

pub(crate) fn sse(response: impl IntoResponse) -> Response {
    let mut response = response.into_response();
    response
        .headers_mut()
        .insert("x-accel-buffering", HeaderValue::from_static("no"));
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-cache, no-transform"),
    );
    response
}

#[derive(Deserialize)]
struct Subject {
    account: Option<String>,
    session: Option<String>,
}

async fn summary(State(state): State<Arc<App>>, Query(query): Query<Subject>) -> Json<Value> {
    let office = state.office.lock().expect("office lock");
    let agents = &office.snapshot["agents"];
    let own = |agent: &Value| {
        let mut current = agent;
        for _ in 0..8 {
            if query.session.as_deref() == current["sessionId"].as_str()
                && query
                    .account
                    .as_deref()
                    .is_none_or(|id| current["account"] == id)
            {
                return true;
            }
            let Some(parent) = current["parentId"].as_str().and_then(|id| office.agent(id)) else {
                break;
            };
            current = parent;
        }
        false
    };
    let present: Vec<_> = agents
        .as_array()
        .into_iter()
        .flatten()
        .filter(|agent| {
            !str_at(agent, "id").starts_with("demo:")
                && !matches!(str_at(agent, "status"), "offline" | "done")
                && !own(agent)
        })
        .collect();
    let mut waiting: Vec<_> = present.iter().filter(|a| a["status"] == "waiting").map(|a| json!({
        "id":a["id"],"name":a["name"],"room":office.room(str_at(a, "roomId")).map(|r| str_at(r, "name")).unwrap_or_default(),
        "account":a["account"],"waitingFor":a["waitingFor"],"since":a["statusSince"],"answerable":a["permission"].is_object()
    })).collect();
    waiting.sort_by_key(|w| w["since"].as_u64());
    Json(
        json!({"version":VERSION,"agents":present.len(),"working":present.iter().filter(|a| a["status"] == "working").count(),"waiting":waiting}),
    )
}

async fn demo(State(state): State<Arc<App>>, Json(body): Json<Value>) -> ApiResult {
    let enabled = body["enabled"].as_bool().ok_or_else(bad_input)?;
    let mut office = state.office.lock().expect("office lock");
    let at = sources::now();
    if enabled != office.demo.is_some() {
        office.demo = enabled.then(|| Demo::new(at));
        state.publish(&mut office, at);
        state
            .stats
            .lock()
            .expect("stats lock")
            .sample(&office.snapshot, at);
        state.samples.send_replace(at);
    }
    Ok(Json(json!({"ok":true,"demo":enabled})))
}

async fn hook(State(state): State<Arc<App>>, Json(body): Json<Value>) -> ApiResult {
    let input = &body["event"];
    let action = input["hook_event_name"].as_str().ok_or_else(bad_input)?;
    let id = input["session_id"]
        .as_str()
        .filter(|id| valid_id(id))
        .ok_or_else(bad_input)?;
    let account = body["account"].as_str();
    let home = body["codexHome"]
        .as_str()
        .map(PathBuf::from)
        .and_then(|path| path.is_absolute().then_some(path))
        .and_then(|path| path.canonicalize().ok());
    let profiles: Vec<_> = state
        .config
        .profiles
        .iter()
        .filter(|p| p.provider == Provider::Codex)
        .collect();
    let profile = profiles
        .iter()
        .find(|p| home.as_ref() == Some(&p.path))
        .or_else(|| profiles.iter().find(|p| Some(p.id.as_str()) == account))
        .or_else(|| {
            profiles
                .first()
                .filter(|_| account.is_none() && home.is_none() && profiles.len() == 1)
        });
    let Some(profile) = profile else {
        return Ok(Json(json!({"ok":false})));
    };
    let status = match action {
        "SessionStart" | "Stop" => "idle",
        "UserPromptSubmit" | "PreToolUse" | "PostToolUse" | "SubagentStart" => "working",
        "PermissionRequest" => "waiting",
        "SessionEnd" => "offline",
        "SubagentStop" => "done",
        _ => return Ok(Json(json!({"ok":false}))),
    };
    let at = sources::now();
    let cwd = input["cwd"]
        .as_str()
        .filter(|cwd| cwd.len() <= 4_096 && !cwd.is_empty())
        .map(str::to_owned);
    let parent = input["parent_thread_id"]
        .as_str()
        .filter(|id| valid_id(id))
        .map(str::to_owned);
    let mut office = state.office.lock().expect("office lock");
    {
        let mut hooks = state.hooks.lock().expect("hook lock");
        if hooks.len() >= 1024 && !hooks.contains_key(&(profile.id.clone(), id.to_owned())) {
            return Err(error(
                StatusCode::TOO_MANY_REQUESTS,
                "too many active events",
            ));
        }
        hooks.insert(
            (profile.id.clone(), id.to_owned()),
            Hook {
                at,
                cwd,
                status,
                parent,
            },
        );
    }
    office.observe_codex_hook(&state.config, profile);
    state.apply_hooks(&mut office, at);
    state.publish(&mut office, at);
    Ok(Json(json!({"ok":true})))
}

fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

async fn agent(State(state): State<Arc<App>>, Path(id): Path<String>) -> ApiResult {
    let office = state.office.lock().expect("office lock");
    let agent = office
        .agent(&id)
        .ok_or_else(|| error(StatusCode::NOT_FOUND, "agent not found"))?;
    let history = office
        .sessions
        .iter()
        .find(|session| session.agent.as_deref() == Some(id.as_str()))
        .map(|session| json!(session.data.activities))
        .unwrap_or_else(|| agent["recent"].clone());
    Ok(Json(json!({"agent":agent,"history":history})))
}

pub(crate) fn ensure_terminal(state: &App) -> Result<(), ApiError> {
    if state.config.terminal {
        Ok(())
    } else {
        Err(error(StatusCode::FORBIDDEN, "terminal disabled"))
    }
}

async fn rename(State(state): State<Arc<App>>, Json(body): Json<Value>) -> ApiResult {
    ensure_terminal(&state)?;
    let id = body["id"].as_str().ok_or_else(bad_input)?;
    let name = body["name"].as_str().ok_or_else(bad_input)?;
    let mut office = state.office.lock().expect("office lock");
    if !office
        .rename(&state.config, id, name)
        .map_err(storage_error)?
    {
        return Err(not_found());
    }
    state.publish(&mut office, sources::now());
    let renamed = office.room(id).ok_or_else(not_found)?;
    Ok(Json(select(renamed, &["name"])))
}

async fn put_character(
    State(state): State<Arc<App>>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> ApiResult {
    let normalized: String = body["name"].as_str().ok_or_else(bad_input)?.nfc().collect();
    let name = normalized.split_whitespace().collect::<Vec<_>>().join(" ");
    let seed = body["seed"]
        .as_u64()
        .and_then(|n| u32::try_from(n).ok())
        .ok_or_else(bad_input)?;
    let parts = crate::character_appearance::parse_parts(&body["parts"]).ok_or_else(bad_input)?;
    if name.is_empty() || name.chars().count() > 24 || name.chars().any(|c| {
        c.is_control() || matches!(c, '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
    }) {
        return Err(bad_input());
    }
    change_character(
        state,
        id,
        Some(json!({"name":name,"seed":seed,"parts":parts})),
    )
}

async fn delete_character(State(state): State<Arc<App>>, Path(id): Path<String>) -> ApiResult {
    change_character(state, id, None)
}

fn change_character(state: Arc<App>, id: String, character: Option<Value>) -> ApiResult {
    ensure_terminal(&state)?;
    let mut office = state.office.lock().expect("office lock");
    if office.editable_agent(&id).is_none() {
        return Err(not_found());
    }
    if let Some(name) = character.as_ref().and_then(|c| c["name"].as_str())
        && office.character_name_conflicts(&id, name)
    {
        return Err(error(StatusCode::CONFLICT, "name already in use"));
    }
    if !office
        .character(&state.config, &id, character)
        .map_err(storage_error)?
    {
        return Err(not_found());
    }
    state.publish(&mut office, sources::now());
    Ok(Json(json!({"ok":true})))
}

async fn dismiss_agent(
    State(state): State<Arc<App>>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    if id.is_empty() || id.starts_with("demo:") {
        return Err(bad_input());
    }
    let at = sources::now();
    let owned_antigravity = {
        let mut office = state.office.lock().expect("office lock");
        let pty_id = office
            .ptys
            .iter()
            .find(|pty| {
                pty["agentId"].as_str() == Some(id.as_str())
                    && pty["provider"].as_str() == Some("antigravity")
                    && pty["exitedAt"].is_null()
            })
            .and_then(|pty| pty["id"].as_str().map(str::to_owned));
        if !office.dismiss(&state.config, &id, at) {
            return Err(not_found());
        }
        state.publish(&mut office, at);
        pty_id
    };
    if let Some(pty_id) = owned_antigravity {
        let _ = pty::bridge::close(&state, pty_id).await;
    }
    if state.config.claude_bin.is_some() {
        let _ = pty::stop(State(state.clone()), Path(id), Json(json!({}))).await;
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn history(State(state): State<Arc<App>>) -> ApiResult {
    ensure_terminal(&state)?;
    crate::dot::sync(&state);
    let origins = state.dot.lock().expect("dot lock").origins();
    let office = state.office.lock().expect("office lock");
    let mut seen = HashSet::new();
    let mut sessions: Vec<_> = office
        .sessions
        .iter()
        .filter(|s| has_history(s) && seen.insert((&s.account, &s.id)))
        .collect();
    sessions.sort_by_key(|s| std::cmp::Reverse(s.data.last));
    let sessions: Vec<_> = sessions
        .into_iter()
        .take(sources::MAX_HISTORY)
        .map(|session| {
            let mut entry = session.history();
            if let Some(origin) = origins.get(&session.id) {
                entry["dot"] = origin.clone();
            }
            entry
        })
        .collect();
    Ok(Json(
        json!({"sessions":sessions,"days":sources::HISTORY_DAYS,"limit":sources::MAX_HISTORY}),
    ))
}

fn has_history(session: &Session) -> bool {
    session.data.parent.is_none()
        && (session.file.is_some()
            || (session.provider == Provider::Antigravity && !session.data.entries.is_empty()))
}

enum TerminalTarget {
    Agent(String),
    History(String, String, Option<sources::HistoryFile>),
}

type TerminalFrame = (Vec<Value>, bool, Option<sources::CompletedCodexTurn>, bool);

impl TerminalTarget {
    fn id(&self) -> String {
        match self {
            Self::Agent(id) => id.clone(),
            Self::History(account, id, _) => format!("session:{account}:{id}"),
        }
    }

    fn indexed(&self, office: &Office, suggestions: bool) -> Option<TerminalFrame> {
        if let Self::Agent(id) = self
            && id.starts_with("demo:")
        {
            let agent = office.agent(id)?;
            return Some((office.demo.as_ref()?.terminal(agent, sources::now()), false, None, false));
        }
        let session = office.sessions.iter().find(|s| match self {
            Self::Agent(id) => s.agent.as_ref() == Some(id),
            Self::History(account, id, _) => {
                &s.account == account && &s.id == id && has_history(s)
            }
        })?;
        let (turn, eligible) = match self {
            Self::Agent(id) if suggestions && session.provider == Provider::Codex
                && session.data.parent.is_none() => (
                    session.data.completed_codex_turn.clone(),
                    office.agent(id).is_some_and(|agent| {
                        agent["canMessage"] == true && agent["permission"].is_null()
                            && !matches!(agent["status"].as_str(), Some("offline" | "done" | "waiting"))
                    }),
                ),
            _ => (None, false),
        };
        Some((session.data.entries.clone(), session.data.truncated, turn, eligible))
    }

    async fn read(&mut self, state: &App, suggestions: bool) -> Option<TerminalFrame> {
        {
            let office = state.office.lock().expect("office lock");
            if let Some(indexed) = self.indexed(&office, suggestions) {
                return Some(indexed);
            }
        }
        let Self::History(account, id, fallback) = self else {
            return None;
        };
        let cached = fallback.take();
        let (account, id, config) = (account.clone(), id.clone(), state.config.clone());
        let (file, mut entries) = tokio::task::spawn_blocking(move || {
            let mut file =
                cached.or_else(|| sources::HistoryFile::open(&config.profiles, &account, &id))?;
            let entries = file.read()?;
            Some((file, entries))
        })
        .await
        .ok()??;
        *fallback = Some(file);
        crate::reception::hide_entries(&mut entries.0);
        Some((entries.0, entries.1, None, false))
    }
}

async fn agent_terminal(
    State(state): State<Arc<App>>,
    Path(id): Path<String>,
    remote: Option<Extension<remote::Access>>,
) -> Result<Response, ApiError> {
    let suggestions = state.config.messages && remote.as_ref().is_none_or(|access| access.messages);
    terminal(state, TerminalTarget::Agent(id), suggestions).await
}

async fn history_terminal(
    State(state): State<Arc<App>>,
    Path((account, id)): Path<(String, String)>,
) -> Result<Response, ApiError> {
    terminal(state, TerminalTarget::History(account, id, None), false).await
}

async fn terminal(state: Arc<App>, mut target: TerminalTarget, suggestions: bool) -> Result<Response, ApiError> {
    ensure_terminal(&state)?;
    let permit = state
        .terminal_streams
        .clone()
        .try_acquire_owned()
        .map_err(|_| error(StatusCode::TOO_MANY_REQUESTS, "too many open terminals"))?;
    let mut samples = state.samples.subscribe();
    let (mut entries, mut truncated, mut turn, mut eligible) = target
        .read(&state, suggestions)
        .await
        .ok_or_else(|| error(StatusCode::NOT_FOUND, "session not found"))?;
    let id = target.id();
    let events = async_stream::stream! {
        let _permit = permit;
        yield Ok::<_, Infallible>(Event::default().retry(Duration::from_secs(2)));
        yield Ok(event("init", &json!({"agentId":id,"entries":entries,"truncated":truncated})));
        while samples.changed().await.is_ok() {
            let pair = target.read(&state, suggestions).await;
            let Some((next, next_truncated, next_turn, next_eligible)) = pair else { break };
            if next != entries || next_truncated != truncated {
                let append_from = if next.starts_with(&entries) && next_truncated == truncated {
                    Some(entries.len())
                } else if next_truncated {
                    entries.last().and_then(|last| next.iter().rposition(|entry| entry == last))
                        .map(|position| position + 1)
                        .filter(|&overlap| overlap < next.len() && entries.ends_with(&next[..overlap]))
                } else {
                    None
                };
                if let Some(from) = append_from {
                    yield Ok(event("append", &json!(&next[from..])));
                } else {
                    yield Ok(event("init", &json!({"agentId":id,"entries":next,"truncated":next_truncated})));
                }
                entries = next;
                truncated = next_truncated;
            }
            let changed_turn = next_turn.as_ref().map(|turn| &turn.id) != turn.as_ref().map(|turn| &turn.id);
            if changed_turn && next_eligible || eligible && !next_eligible {
                // The client has the matching dialogue before this event. Initial history never emits one.
                yield Ok(event("completed-turn", &json!(next_turn.as_ref().filter(|_| next_eligible))));
            }
            turn = next_turn;
            eligible = next_eligible;
        }
    };
    Ok(sse(Sse::new(events).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(15))
            .text("ping"),
    )))
}

async fn timeline_days(State(state): State<Arc<App>>) -> Json<Value> {
    let dir = state.config.data.join("timeline");
    let days = tokio::task::spawn_blocking(move || replay::days(&dir))
        .await
        .unwrap_or_default();
    Json(json!({"recording":state.config.timeline,"days":days}))
}

async fn timeline_day(
    State(state): State<Arc<App>>,
    Path(day): Path<String>,
    method: Method,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    let path = replay::path(&state.config.data.join("timeline"), &day).ok_or_else(bad_input)?;
    let mime = "application/x-ndjson; charset=utf-8"
        .parse()
        .expect("valid MIME");
    let mut request = Request::builder()
        .method(method)
        .uri("/")
        .body(axum::body::Body::empty())
        .expect("valid request");
    if let Some(range) = headers.get(header::RANGE) {
        request.headers_mut().insert(header::RANGE, range.clone());
    }
    let mut response = ServeFile::new_with_mime(path, &mime)
        .oneshot(request)
        .await
        .map_err(|_| {
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "could not open the timeline",
            )
        })?
        .into_response();
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    Ok(response)
}

async fn unknown() -> ApiError {
    not_found()
}
