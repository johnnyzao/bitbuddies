//! Local BitBuddies office served by the same Rust process as the modular office.

mod journal;
mod personas;
mod presence;
mod project_icons;
mod shells;
mod world;
pub(crate) use shells::CommandSignal;
pub(crate) use shells::{ShellJob, ShellLog, Shells};

pub(crate) use journal::Approval;

use axum::{
    Json, Router,
    extract::{ConnectInfo, DefaultBodyLimit, Path, Request, State},
    http::{StatusCode, header},
    middleware::{self, Next},
    response::{
        IntoResponse, Response, Sse,
        sse::{Event, KeepAlive},
    },
    routing::{get, post, put},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::HashSet,
    convert::Infallible,
    env,
    net::SocketAddr,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::SystemTime,
};
use tokio::sync::{Semaphore, watch};

use crate::config::{Config, Provider};
use presence::{Presence, Snapshot};
use world::{RouteRequest, World};

pub(crate) struct Office {
    world: World,
    presence: Mutex<Presence>,
    approvals: Mutex<Vec<Approval>>,
    project_icons: project_icons::ProjectIcons,
    snapshot: watch::Sender<String>,
    bitbuddies_names: Option<PathBuf>,
    streams: Arc<Semaphore>,
}

impl Office {
    pub(crate) fn new(config: &Config) -> Self {
        #[cfg(test)]
        let user = crate::tests::isolated_home();
        #[cfg(not(test))]
        let user = env::var_os("USERPROFILE")
            .or_else(|| env::var_os("HOME"))
            .map(PathBuf::from);
        let projects = crate::config::setting_os("BITBUDDIES_HOST_PROJECTS_DIR")
            .or_else(|| crate::config::setting_os("BITBUDDIES_PROJECTS_DIR"))
            .map(PathBuf::from)
            .or_else(|| {
                user.map(|home| home.join("Projects"))
                    .filter(|path| path.is_dir())
            })
            .unwrap_or_else(|| env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
        let settings = crate::config::setting_os("BITBUDDIES_STATE_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| config.data.join("bitbuddies-office"));
        let profiles = |provider, primary, extra| {
            let override_path = crate::config::setting_os(primary);
            let extra_paths = crate::config::setting_os(extra);
            if override_path.is_some() || extra_paths.is_some() {
                override_path
                    .into_iter()
                    .map(PathBuf::from)
                    .chain(extra_paths.iter().flat_map(|paths| env::split_paths(paths)))
                    .filter(|path| !path.as_os_str().is_empty())
                    .collect()
            } else {
                config
                    .profiles
                    .iter()
                    .filter(|profile| profile.provider == provider)
                    .map(|profile| profile.path.clone())
                    .collect()
            }
        };
        let presence = Presence::new(
            projects,
            None,
            None,
            Some(settings.join("hidden-projects.json")),
        )
        .with_profiles(
            profiles(Provider::Codex, "BITBUDDIES_CODEX_HOME", "BITBUDDIES_CODEX_HOMES"),
            profiles(Provider::Claude, "BITBUDDIES_CLAUDE_HOME", "BITBUDDIES_CLAUDE_HOMES"),
        )
        .with_docker(config.docker);
        let (snapshot, _) = watch::channel(
            serde_json::to_string(&Snapshot::default()).expect("serializable snapshot"),
        );
        Self {
            world: World::load(),
            approvals: Mutex::new(presence.approvals()),
            presence: Mutex::new(presence),
            project_icons: project_icons::ProjectIcons::new(settings.join("project-icons.json")),
            snapshot,
            bitbuddies_names: Some(
                crate::config::setting_os("BITBUDDIES_UPSTREAM_NAMES")
                    .map(PathBuf::from)
                    .unwrap_or_else(|| config.data.join("names.json")),
            ),
            streams: Arc::new(Semaphore::new(16)),
        }
    }

    pub(crate) fn refresh(
        &self,
        host_claude: Option<&HashSet<crate::sources::ClaudeRegistration>>,
    ) {
        let mut engine = self.presence.lock().expect("presence engine available");
        let snapshot = engine.scan(SystemTime::now(), host_claude);
        self.publish_approvals(&engine);
        publish(self, snapshot);
    }

    pub(crate) fn update_projects(&self, projects: Vec<String>) {
        self.presence
            .lock()
            .expect("presence engine available")
            .update_projects(projects);
    }

    pub(crate) fn codex_signal(&self, thread: String, signal: CommandSignal) {
        self.presence
            .lock()
            .expect("presence engine available")
            .codex_signal(thread, signal, crate::sources::now());
    }

    pub(crate) fn codex_shells(&self, thread: &str, disk: &Shells, now: u64) -> Vec<ShellJob> {
        self.presence.lock().expect("presence engine available").codex_shells(thread, disk, now)
    }

    pub(crate) fn approvals(&self) -> Vec<Approval> {
        self.approvals
            .lock()
            .expect("approval snapshot available")
            .clone()
    }

    fn publish_approvals(&self, engine: &Presence) {
        // Writers hold the presence lock to preserve order. HTTP readers only take the snapshot lock.
        let latest = engine.approvals();
        *self.approvals.lock().expect("approval snapshot available") = latest;
    }

    pub(crate) fn record_codex_decision(&self, thread: &str, project: String, id: String, kind: &str, at: u64) {
        let mut engine = self.presence.lock().expect("presence engine available");
        engine.record_codex_decision(thread, project, id, kind, at);
        self.publish_approvals(&engine);
    }
}

#[cfg(test)]
mod approval_snapshot_tests {
    use super::*;
    use crate::tests::{Fixture, request};
    use axum::http::Method;
    use std::{fs, sync::mpsc, thread, time::Duration};

    #[test]
    fn circuit_pages_remain_available_when_a_bridge_poll_overlaps_a_presence_scan() {
        let fixture = Fixture::new();
        for page in ["login", "register"] {
            let directory = fixture.config.client.join("circuit").join(page);
            fs::create_dir_all(&directory).unwrap();
            fs::write(directory.join("index.html"), format!("<title>{page}</title>")).unwrap();
        }
        let (app, router) = fixture.app();
        let office = app.bitbuddies_office();
        office.record_codex_decision(
            "test-thread",
            "Project".into(),
            "test-decision".into(),
            "Approval confirmed",
            crate::sources::now(),
        );

        let (send, receive) = mpsc::channel();
        let presence_scan = office.presence.lock().unwrap();
        let worker = thread::spawn(move || {
            let runtime = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .unwrap();
            let result = runtime.block_on(async {
                tokio::join!(
                    request(&router, Method::POST, "/api/codex/bridge/poll", Some(json!({}))),
                    request(&router, Method::GET, "/circuit/login/", None),
                    request(&router, Method::GET, "/circuit/register/", None),
                )
            });
            send.send([result.0.status(), result.1.status(), result.2.status()]).ok();
        });
        let result = receive.recv_timeout(Duration::from_secs(3));
        drop(presence_scan);
        worker.join().unwrap();

        assert_eq!(
            result.expect("bridge and Circuit must not wait for presence"),
            [StatusCode::OK; 3],
        );
        let approvals = app.office.lock().unwrap();
        assert_eq!(approvals.approval_feed.len(), 1);
        assert_eq!(approvals.approval_feed[0]["activity"]["text"], "Approval confirmed");
    }
}

pub(crate) fn routes(app: Arc<crate::api::App>) -> Router<Arc<crate::api::App>> {
    use crate::codex_workspace as sessions;
    let conversations = Router::new()
        .route("/api/bitbuddies/codex/overview", get(sessions::overview))
        .route("/api/bitbuddies/codex/{tab}/conversation", get(sessions::conversation))
        .route(
            "/api/bitbuddies/codex/{tab}/files/{message}/{citation}/{*resource}",
            get(sessions::files::view),
        )
        .route("/api/bitbuddies/codex/{tab}/close", post(sessions::close))
        .route("/api/bitbuddies/codex/{tab}/interrupt", post(sessions::interrupt))
        .route("/api/bitbuddies/codex/{tab}/decision", post(sessions::decide))
        .route("/api/host/bitbuddies-codex/poll", post(sessions::poll))
        .route("/api/host/bitbuddies-codex/ack", post(sessions::ack))
        .route("/api/host/bitbuddies-codex/started", post(sessions::started_host))
        .route(
            "/api/host/bitbuddies-codex/shell",
            post(sessions::shell_host).layer(DefaultBodyLimit::max(2048)),
        )
        .route(
            "/api/host/bitbuddies-codex/intervention",
            post(sessions::ask_host),
        )
        .layer(DefaultBodyLimit::max(320 * 1024))
        .route("/api/bitbuddies/codex/skills", post(sessions::skills::list))
        .route("/api/bitbuddies/codex/effort", post(sessions::effort::list).layer(DefaultBodyLimit::max(4096)))
        .route("/api/host/bitbuddies-codex/effort", post(sessions::effort::complete).layer(DefaultBodyLimit::max(32768)))
        .route(
            "/api/host/bitbuddies-codex/skills",
            post(sessions::skills::complete).layer(DefaultBodyLimit::max(2 * 1024 * 1024)),
        )
        .route("/api/bitbuddies/codex/banked-resets", get(sessions::resets::read))
        .route("/api/bitbuddies/codex/banked-resets/use", post(sessions::resets::consume))
        .route(
            "/api/host/bitbuddies-codex/resets",
            post(sessions::resets::complete).layer(DefaultBodyLimit::max(512 * 1024)),
        )
        .route(
            "/api/bitbuddies/codex",
            get(sessions::list)
                .merge(post(sessions::start).layer(DefaultBodyLimit::max(sessions::REQUEST_BYTES))),
        )
        .route(
            "/api/bitbuddies/claude-image-pilot",
            post(sessions::start_claude_pilot).layer(DefaultBodyLimit::max(crate::messages::BODY_LIMIT)),
        )
        .route(
            "/api/bitbuddies/codex/{tab}/turn",
            post(sessions::send).layer(DefaultBodyLimit::max(sessions::REQUEST_BYTES)),
        );
    Router::new()
        .route("/api/bitbuddies/scene/{scene}", get(scene))
        .route("/api/bitbuddies/route", post(route))
        .route("/api/bitbuddies/office/snapshot", get(snapshot_json))
        .route("/api/bitbuddies/office/cast", get(office_cast))
        .route("/api/bitbuddies/office/stream", get(snapshot_stream))
        .route("/api/bitbuddies/office/projects", put(change_project))
        .route("/api/bitbuddies/office/team", get(crate::team::get).put(crate::team::put))
        .route("/api/bitbuddies/office/team/codex", get(crate::team::import_codex))
        .merge(project_icons::routes())
        .layer(DefaultBodyLimit::max(4096))
        .merge(conversations)
        .merge(crate::dot::local_routes())
        .layer(middleware::from_fn_with_state(app, local_only))
}

async fn local_only(
    State(app): State<Arc<crate::api::App>>,
    request: Request,
    next: Next,
) -> Response {
    let headers = request.headers();
    let remote = request.extensions().get::<crate::remote::Access>();
    // The remote gate has already checked the host, origin and session of a remote owner.
    let local = crate::remote::Access::remote_owner(remote)
        || remote.is_none()
            && request
                .extensions()
                .get::<ConnectInfo<SocketAddr>>()
                .is_some_and(|peer| {
                    peer.0.ip().is_loopback() || from_docker_host(&app.config, peer.0, headers)
                });
    let api = request.uri().path().starts_with("/api/");
    let bridge = request.uri().path().starts_with("/api/host/bitbuddies-codex/");
    if !local
        || (api
            && headers
                .get("sec-fetch-site")
                .is_some_and(|value| value != "same-origin" && value != "none")
            && !crate::codex_workspace::files::is_preview_asset_request(&request))
        || (!bridge && !request.method().is_safe() && !headers.contains_key(header::ORIGIN))
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    next.run(request).await
}

pub(crate) fn from_docker_host(config: &Config, peer: SocketAddr, headers: &axum::http::HeaderMap) -> bool {
    use std::net::{IpAddr, Ipv4Addr};
    use std::sync::OnceLock;
    static GATEWAY: OnceLock<Option<Ipv4Addr>> = OnceLock::new();
    if !config.docker || !config.terminal {
        return false;
    }
    let host = headers
        .get(header::HOST)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<axum::http::uri::Authority>().ok());
    if !host.is_some_and(|value| match value.host() {
        "localhost" | "bitbuddies.localhost" => true,
        numeric => numeric
            .trim_matches(['[', ']'])
            .parse::<IpAddr>()
            .is_ok_and(|ip| ip.is_loopback()),
    }) {
        return false;
    }
    let gateway = GATEWAY.get_or_init(|| {
        let routes = std::fs::read_to_string("/proc/net/route").ok()?;
        routes.lines().skip(1).find_map(|line| {
            let mut parts = line.split_ascii_whitespace();
            let _interface = parts.next()?;
            if parts.next()? != "00000000" {
                return None;
            }
            let gateway = u32::from_str_radix(parts.next()?, 16).ok()?;
            (gateway != 0).then_some(Ipv4Addr::from(gateway.to_le_bytes()))
        })
    });
    gateway.is_some_and(|addr| peer.ip() == IpAddr::V4(addr))
}

fn publish(app: &Office, snapshot: Snapshot) {
    let updated = serde_json::to_string(&snapshot).expect("serializable snapshot");
    app.snapshot.send_if_modified(|previous| {
        if *previous == updated {
            return false;
        }
        *previous = updated;
        true
    });
}

async fn scene(
    State(app): State<Arc<crate::api::App>>,
    Path(id): Path<String>,
) -> Result<Json<Value>, StatusCode> {
    let app = app.bitbuddies_office();
    let scene = app.world.scene(&id).ok_or(StatusCode::NOT_FOUND)?;
    Ok(Json(json!(scene)))
}

async fn route(
    State(app): State<Arc<crate::api::App>>,
    Json(request): Json<RouteRequest>,
) -> Result<Json<Value>, StatusCode> {
    let app = app.bitbuddies_office();
    let route = app
        .world
        .route(request)
        .ok_or(StatusCode::UNPROCESSABLE_ENTITY)?;
    Ok(Json(json!(route)))
}

async fn snapshot_json(State(app): State<Arc<crate::api::App>>) -> impl IntoResponse {
    let app = app.bitbuddies_office();
    (
        [(header::CONTENT_TYPE, "application/json")],
        app.snapshot.borrow().clone(),
    )
}

async fn office_cast(
    State(app): State<Arc<crate::api::App>>,
) -> Json<std::collections::BTreeMap<String, personas::Persona>> {
    let app = app.bitbuddies_office();
    let Some(file) = app.bitbuddies_names.clone() else {
        return Json(Default::default());
    };
    let snapshot = app.snapshot.borrow().clone();
    Json(
        tokio::task::spawn_blocking(move || personas::imported(&file, &snapshot))
            .await
            .unwrap_or_default(),
    )
}

async fn snapshot_stream(State(app): State<Arc<crate::api::App>>) -> Result<Response, StatusCode> {
    let permit = app
        .bitbuddies_office()
        .streams
        .clone()
        .try_acquire_owned()
        .map_err(|_| StatusCode::TOO_MANY_REQUESTS)?;
    let mut snapshot = app.bitbuddies_office().snapshot.subscribe();
    let stream = async_stream::stream! {
        let _permit = permit;
        loop {
            let data = snapshot.borrow_and_update().clone();
            yield Ok::<_, Infallible>(Event::default().event("snapshot").data(data));
            if snapshot.changed().await.is_err() { break; }
        }
    };
    Ok(crate::api::sse(
        Sse::new(stream).keep_alive(KeepAlive::default()),
    ))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ProjectChange {
    project: String,
    visible: bool,
}

async fn change_project(
    State(app): State<Arc<crate::api::App>>,
    Json(change): Json<ProjectChange>,
) -> Result<StatusCode, StatusCode> {
    tokio::task::spawn_blocking(move || {
        let host_claude = app.fresh_host_claude();
        let app = app.bitbuddies_office();
        let mut engine = app
            .presence
            .lock()
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        let found = engine
            .set_visible(&change.project, change.visible)
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        if !found {
            return Err(StatusCode::NOT_FOUND);
        }
        publish(app, engine.scan(SystemTime::now(), host_claude.as_deref()));
        Ok(StatusCode::NO_CONTENT)
    })
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
}
