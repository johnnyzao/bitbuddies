use crate::{
    api::{App, router},
    config::{Config, Profile, Provider},
    office::unique_id,
    sources::{self, Scanner},
};
use axum::{
    Router,
    body::{Body, to_bytes},
    http::{Method, Request, StatusCode, header},
    response::Response,
};
use serde_json::{Value, json};
use std::{fs, path::PathBuf, sync::Arc};
use tower::ServiceExt;

pub(crate) const PORT: u16 = 5410;
const SESSION: &str = "5ba6bc10-2e75-4eab-affa-207d79ac8310";

struct TestHome(PathBuf);

impl Drop for TestHome {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

thread_local! {
    static HOME: TestHome =
        TestHome(std::env::temp_dir().join(format!("bitbuddies-test-home-{}", unique_id())));
}

/// Replaces the user's home so sessions running on this computer never reach a test.
/// Each test thread gets its own, so presence written by one test stays out of the others.
pub(crate) fn isolated_home() -> Option<PathBuf> {
    Some(HOME.with(|home| home.0.clone()))
}

pub(crate) struct Fixture {
    pub(crate) root: PathBuf,
    pub(crate) config: Config,
    transcript: PathBuf,
}

impl Fixture {
    pub(crate) fn new() -> Self {
        let root = std::env::temp_dir().join(format!("bitbuddies-backend-{}", unique_id()));
        let client = root.join("client");
        let account = root.join(".codex-fixture");
        let sessions = account.join("sessions/2026/11/28");
        fs::create_dir_all(&client).unwrap();
        fs::write(
            client.join("index.html"),
            "<title>Office test</title>",
        )
        .unwrap();
        fs::create_dir_all(&sessions).unwrap();
        let transcript = sessions.join(format!("rollout-2026-11-28T13-14-15-{SESSION}.jsonl"));
        let rows = [
            json!({"type":"session_meta","payload":{"cwd":"/example/project","id":SESSION}}),
            json!({"type":"event_msg","payload":{"type":"user_message","message":"Test with token=syntheticxxxxxxxxx"}}),
            json!({"type":"response_item","payload":{"type":"function_call","name":"exec_command","call_id":"tool-1",
                "arguments":"{\"cmd\":\"cargo test\"}"}}),
            json!({"type":"response_item","payload":{"type":"function_call_output","call_id":"tool-1","output":"All set"}}),
            json!({"type":"event_msg","payload":{"type":"task_complete"}}),
        ];
        let contents = rows
            .iter()
            .map(Value::to_string)
            .collect::<Vec<_>>()
            .join("\n")
            + "\n";
        fs::write(&transcript, contents).unwrap();
        Self {
            config: Config {
                port: PORT,
                host: "127.0.0.1".parse().unwrap(),
                docker: false,
                local: true,
                allowed_hosts: Default::default(),
                client,
                data: root.join("state"),
                profiles: vec![Profile {
                    id: ".codex-fixture".into(),
                    provider: Provider::Codex,
                    path: account.canonicalize().unwrap(),
                }],
                demo: false,
                terminal: true,
                messages: true,
                codex_bin: None,
                claude_bin: None,
                agy_bin: None,
                spawn: false,
                whisper: None,
                timeline: true,
            },
            root,
            transcript,
        }
    }

    pub(crate) fn app(&self) -> (Arc<App>, Router) {
        let state = App::new(Arc::new(self.config.clone()), PORT);
        state.refresh(&mut Scanner::default());
        (state.clone(), router(state))
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

pub(crate) async fn request(
    app: &Router,
    method: Method,
    path: &str,
    value: Option<Value>,
) -> Response {
    let mut request = Request::builder()
        .method(method)
        .uri(path)
        .header(header::HOST, format!("127.0.0.1:{PORT}"));
    let body = match value {
        Some(value) => {
            request = request.header(header::CONTENT_TYPE, "application/json");
            Body::from(value.to_string())
        }
        None => Body::empty(),
    };
    app.clone()
        .oneshot(request.body(body).unwrap())
        .await
        .unwrap()
}

pub(crate) async fn json_body(response: Response) -> Value {
    let bytes = to_bytes(response.into_body(), 2 * 1024 * 1024)
        .await
        .unwrap();
    serde_json::from_slice(&bytes).unwrap()
}

#[tokio::test]
async fn retired_world_routes_do_not_register_or_touch_the_saved_profile() {
    let fixture = Fixture::new();
    fs::create_dir_all(&fixture.config.data).unwrap();
    let profile = fixture.config.data.join("world.json");
    let saved = r#"{"state":"archived"}"#;
    fs::write(&profile, saved).unwrap();
    let (_, app) = fixture.app();
    let access = json_body(request(&app, Method::GET, "/api/access", None).await).await;
    assert_eq!(access["local"], true);
    assert_eq!(access["world"], false);
    for (method, path) in [
        (Method::GET, "/api/world/status"),
        (Method::GET, "/api/world/stream"),
        (Method::POST, "/api/world/cmd"),
    ] {
        let body = (method == Method::POST).then(|| json!({}));
        let response = request(&app, method, path, body).await;
        assert_eq!(response.status(), StatusCode::NOT_FOUND, "{path}");
    }
    assert_eq!(fs::read_to_string(profile).unwrap(), saved);
}

#[tokio::test]
async fn docker_claude_presence_requires_a_matching_host_report() {
    let mut fixture = Fixture::new();
    fixture.config.docker = true;
    let profile = fixture.root.join(".claude-fixture");
    let sessions = profile.join("sessions");
    fs::create_dir_all(&sessions).unwrap();
    let record = json!({
        "pid": 42, "sessionId": SESSION, "startedAt": sources::now(),
        "cwd": "/example/project", "status": "idle"
    });
    let file = sessions.join("42.json");
    fs::write(&file, record.to_string()).unwrap();
    fixture.config.profiles = vec![Profile {
        id: ".claude-fixture".into(),
        provider: Provider::Claude,
        path: profile,
    }];
    let (state, app) = fixture.app();
    let poll = || request(&app, Method::GET, "/api/snapshot", None);
    let report = |server: &Router, payload: Value, origin: Option<&'static str>| {
        let mut post = Request::builder()
            .method(Method::POST)
            .uri("/api/host/claude-presence")
            .header(header::HOST, format!("127.0.0.1:{PORT}"))
            .header(header::CONTENT_TYPE, "application/json")
            .header(crate::codex_workspace::BRIDGE_HEADER, "claude-presence");
        if let Some(origin) = origin {
            post = post.header(header::ORIGIN, origin);
        }
        server
            .clone()
            .oneshot(post.body(Body::from(payload.to_string())).unwrap())
    };
    let status = |snapshot: Value| snapshot["agents"][0]["status"].as_str().map(str::to_owned);
    let mut scanner = Scanner::default();
    assert_eq!(status(json_body(poll().await).await), None);

    let mut mismatched = record.clone();
    mismatched["startedAt"] = json!(1);
    assert_eq!(
        report(&app, json!([mismatched]), None)
            .await
            .unwrap()
            .status(),
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        report(&app, json!([record]), Some("http://127.0.0.1:5410"))
            .await
            .unwrap()
            .status(),
        StatusCode::FORBIDDEN
    );
    state.refresh(&mut scanner);
    assert_eq!(status(json_body(poll().await).await), None);

    assert_eq!(
        report(&app, json!([record]), None).await.unwrap().status(),
        StatusCode::NO_CONTENT
    );
    state.refresh(&mut scanner);
    assert_eq!(
        status(json_body(poll().await).await).as_deref(),
        Some("idle")
    );

    assert_eq!(
        report(&app, json!([]), None).await.unwrap().status(),
        StatusCode::NO_CONTENT
    );
    state.refresh(&mut scanner);
    assert_eq!(
        status(json_body(poll().await).await).as_deref(),
        Some("offline")
    );
    assert!(file.is_file(), "BitBuddies doesn't delete Claude Code's log");

    let (_, restarted) = fixture.app();
    let snapshot = request(&restarted, Method::GET, "/api/snapshot", None).await;
    assert_eq!(status(json_body(snapshot).await), None);

    fixture.config.local = false;
    let (_, lan) = fixture.app();
    assert_eq!(
        report(&lan, json!([record]), None).await.unwrap().status(),
        StatusCode::FORBIDDEN
    );
}

#[tokio::test]
async fn bitbuddies_office_requires_a_local_peer_and_same_origin_for_mutations() {
    use axum::{Extension, extract::ConnectInfo};
    use std::net::SocketAddr;

    let fixture = Fixture::new();
    let (_, app) = fixture.app();
    let scene = "/api/bitbuddies/scene/teu";
    let from = |address: &str| {
        app.clone().layer(Extension(ConnectInfo(
            address.parse::<SocketAddr>().unwrap(),
        )))
    };
    assert_eq!(
        request(&app, Method::GET, scene, None).await.status(),
        StatusCode::FORBIDDEN
    );
    let lan = from("192.168.0.2:5000");
    assert_eq!(
        request(&lan, Method::GET, scene, None).await.status(),
        StatusCode::FORBIDDEN
    );
    let local = from("127.0.0.1:5000");
    let local_scene = request(&local, Method::GET, scene, None).await;
    assert_eq!(local_scene.status(), StatusCode::OK);
    assert_eq!(local_scene.headers()[header::CACHE_CONTROL], "no-store");
    assert_eq!(
        json_body(local_scene).await["roomWalkable"]
            .as_array()
            .unwrap()
            .len(),
        4
    );
    let body = json!({"project":"inexistente","visible":false});
    assert_eq!(
        request(
            &local,
            Method::PUT,
            "/api/bitbuddies/office/projects",
            Some(body.clone())
        )
        .await
        .status(),
        StatusCode::FORBIDDEN
    );
    let update = |origin: &str| {
        Request::builder()
            .method(Method::PUT)
            .uri("/api/bitbuddies/office/projects")
            .header(header::HOST, format!("127.0.0.1:{PORT}"))
            .header(header::ORIGIN, origin)
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(body.to_string()))
            .unwrap()
    };
    assert_eq!(
        local
            .clone()
            .oneshot(update("http://example.test"))
            .await
            .unwrap()
            .status(),
        StatusCode::FORBIDDEN
    );
    assert_eq!(
        local
            .oneshot(update(&format!("http://127.0.0.1:{PORT}")))
            .await
            .unwrap()
            .status(),
        StatusCode::NOT_FOUND
    );
    assert!(
        !fixture
            .config
            .data
            .join("bitbuddies-office/hidden-projects.json")
            .exists()
    );
}

#[tokio::test]
async fn rust_serves_client_snapshot_history_and_replay() {
    let fixture = Fixture::new();
    let (_, app) = fixture.app();
    assert_eq!(request(&app, Method::GET, "/", None).await.status(), 200);
    let health = json_body(request(&app, Method::GET, "/api/health", None).await).await;
    assert_eq!(health["runtime"], "rust");
    let snapshot = json_body(request(&app, Method::GET, "/api/snapshot", None).await).await;
    let agent = &snapshot["agents"][0];
    assert_eq!(snapshot["rooms"][0]["name"], "project");
    assert_eq!(agent["provider"], "codex");
    assert_eq!(agent["status"], "idle");
    assert_eq!(agent["stats"]["toolCalls"], 1);
    assert!(!snapshot.to_string().contains("syntheticxxxxxxxxx"));
    let history = json_body(request(&app, Method::GET, "/api/sessions/recent", None).await).await;
    assert_eq!(history["sessions"][0]["agentId"], agent["id"]);
    assert_eq!(history["sessions"][0]["sessionId"], SESSION);
    let stream = request(
        &app,
        Method::GET,
        &format!("/api/agents/.codex-fixture%3A{SESSION}/terminal"),
        None,
    )
    .await;
    assert_eq!(stream.status(), StatusCode::OK);
    assert_eq!(stream.headers()[header::CONTENT_TYPE], "text/event-stream");
    let days = json_body(request(&app, Method::GET, "/api/timeline/days", None).await).await;
    let day = days["days"][0]["day"].as_str().unwrap();
    let timeline = request(&app, Method::GET, &format!("/api/timeline/{day}"), None).await;
    let body = to_bytes(timeline.into_body(), 2 * 1024 * 1024)
        .await
        .unwrap();
    let record: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(record["t"], "k");
    assert_eq!(record["agents"][0]["id"], agent["id"]);
    assert!(!body.windows(6).any(|window| window == b"detail"));

    let transcript = sources::parse(
        &fixture.transcript,
        Provider::Codex,
        sources::now(),
        SESSION,
    )
    .unwrap();
    assert_eq!(transcript.entries[1]["id"], "tool-1");
    assert_eq!(transcript.entries[2]["toolUseId"], "tool-1");
    assert!(
        !json!(transcript.entries)
            .to_string()
            .contains("syntheticxxxxxxxxx")
    );
}

#[test]
fn configured_projects_associate_the_first_codex_request_and_keep_external_sessions() {
    let fixture = Fixture::new();
    let root = "/example/projects";
    let project = "/example/projects/team/bitbuddies";
    let catalog = (
        Some(root.to_owned()),
        vec!["team".into(), "team/bitbuddies".into(), "other/bitbuddies".into()],
    );
    let at = sources::now();
    let mut scanner = Scanner::default();
    let mut scan = |cwd: &str, prompt: &str, last: Option<&str>| {
        let record = |text| json!({"type":"event_msg","payload":{"type":"item_completed","item":{"type":"UserMessage","content":text}}});
        let mut rows = vec![
            json!({"type":"session_meta","payload":{"cwd":cwd,"id":SESSION,"history_mode":"paginated"}}),
            json!({"type":"response_item","payload":{"type":"additional_tools","context":"x".repeat(200 * 1024)}}),
            record("<environment_context> team/bitbuddies </environment_context>"),
            record(prompt),
        ];
        if let Some(text) = last {
            rows.push(record(text));
        }
        fs::write(
            &fixture.transcript,
            rows.iter()
                .map(|row| format!("{row}\n"))
                .collect::<String>(),
        )
        .unwrap();
        scanner
            .scan(&fixture.config.profiles, at, false, catalog.clone(), None)
            .into_iter()
            .find(|session| session.id == SESSION)
            .unwrap()
    };
    let first = scan(
        root,
        "Work in team/bitbuddies.",
        Some("Then review the report."),
    );
    assert_eq!(first.display_cwd(), project);
    assert_eq!(first.data.cwd, root);
    assert_eq!(
        first.data.last_prompt.as_deref(),
        Some("Then review the report.")
    );
    let ambiguous = scan(
        root,
        "Work in the BitBuddies project.",
        Some("Then open team/bitbuddies."),
    );
    assert_eq!(ambiguous.display_cwd(), root);
    assert_eq!(ambiguous.data.project_evidence.paths.len(), 2);
    let external = scan("/outside/bitbuddies", "Work in team/bitbuddies.", None);
    assert_eq!(external.display_cwd(), "/outside/bitbuddies");
    assert!(external.agent.is_some());
    let nested = scan("/example/projects/team/bitbuddies/src", "Check the tests.", None);
    assert_eq!(nested.display_cwd(), project);
    assert_eq!(nested.data.cwd, "/example/projects/team/bitbuddies/src");
}

#[tokio::test]
async fn bitbuddies_codex_starts_a_nested_project_with_its_first_request() {
    use axum::{Extension, extract::ConnectInfo};
    use std::net::SocketAddr;

    let mut fixture = Fixture::new();
    fixture.config.docker = true;
    let (_, app) = fixture.app();
    let app = app.layer(Extension(ConnectInfo(
        "127.0.0.1:5000".parse::<SocketAddr>().unwrap(),
    )));
    let post = |path: &str, value: Value, bridge: Option<&str>| {
        let origin = format!("http://127.0.0.1:{PORT}");
        let request = Request::post(path)
            .header(header::HOST, format!("127.0.0.1:{PORT}"))
            .header(header::CONTENT_TYPE, "application/json");
        let request = match bridge {
            Some(id) => request.header("x-bitbuddies-bridge", id),
            None => request.header(header::ORIGIN, origin),
        };
        app.clone()
            .oneshot(request.body(Body::from(value.to_string())).unwrap())
    };
    let poll = "/api/host/bitbuddies-codex/poll";
    let start = "/api/bitbuddies/codex";
    let started = "/api/host/bitbuddies-codex/started";
    let projects = json!({"projects":["Team","Team/API","Vazio"],"attachments":true});
    assert_eq!(
        post(poll, projects.clone(), Some("bridge"))
            .await
            .unwrap()
            .status(),
        200
    );
    assert_eq!(
        post(start, json!({"project":"Team/API","text":" "}), None)
            .await
            .unwrap()
            .status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        post(
            start,
            json!({"project":"Team/../Void","text":"Test"}),
            None
        )
        .await
        .unwrap()
        .status(),
        StatusCode::NOT_FOUND
    );
    let initial = json_body(request(&app, Method::GET, start, None).await).await;
    assert_eq!(initial["projects"], json!(["Team", "Vazio"]));
    assert_eq!(initial["tabs"], json!([]));

    let opened = json_body(
        post(
            start,
            json!({"project":"Team/API","text":"First request","attachments":[{"id":SESSION,"name":"nota.txt","data":"dGVzdGU="}]}),
            None,
        )
        .await
        .unwrap(),
    )
    .await;
    let work = json_body(post(poll, projects.clone(), Some("bridge")).await.unwrap()).await;
    assert_eq!(work["work"][0]["tab"], opened["id"]);
    assert_eq!(work["work"][0]["project"], "Team/API");
    assert_eq!(work["work"][0]["prompt"], "First request");
    assert_eq!(work["work"][0]["attachments"][0]["data"], "dGVzdGU=");
    let update = json!({"tab":opened["id"],"work":work["work"][0]["id"],"thread":SESSION});
    assert_eq!(
        post(started, update.clone(), Some("different-bridge"))
            .await
            .unwrap()
            .status(),
        StatusCode::CONFLICT
    );
    assert_eq!(
        post(
            started,
            json!({"tab":opened["id"],"work":"stale","thread":SESSION}),
            Some("bridge")
        )
        .await
        .unwrap()
        .status(),
        200
    );
    let before = json_body(request(&app, Method::GET, start, None).await).await;
    assert!(before["tabs"][0]["thread"].is_null());
    assert_eq!(
        post(started, update, Some("bridge"))
            .await
            .unwrap()
            .status(),
        200
    );
    let after = json_body(request(&app, Method::GET, start, None).await).await;
    assert_eq!(after["tabs"][0]["thread"], SESSION);
    assert_eq!(after["tabs"][0]["status"], "working");
    assert_eq!(
        after["tabs"][0]["messages"][0]["attachments"][0]["name"],
        "nota.txt"
    );
    assert!(
        after["tabs"][0]["messages"][0]["attachments"][0]
            .get("data")
            .is_none()
    );

    let turn = format!("{start}/{}/turn", opened["id"].as_str().unwrap());
    assert_eq!(
        post(&turn, json!({"text":"Next request","attachments":[{"id":SESSION,"name":"../fora.txt","data":"dGVzdGU="}]}), None).await.unwrap().status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        post(&turn, json!({"text":"Next request"}), None)
            .await
            .unwrap()
            .status(),
        200
    );
    let queued = json_body(request(&app, Method::GET, start, None).await).await;
    assert_eq!(queued["tabs"][0]["messages"][1]["queued"], true);
    let during = json_body(post(poll, projects.clone(), Some("bridge")).await.unwrap()).await;
    assert_eq!(during["work"], json!([]));
    let ack = json!({"id":work["work"][0]["id"],"tab":opened["id"],"result":{"thread":SESSION,"reply":"First reply"}});
    assert_eq!(
        post("/api/host/bitbuddies-codex/ack", ack, Some("bridge"))
            .await
            .unwrap()
            .status(),
        200
    );
    let next = json_body(post(poll, projects, Some("bridge")).await.unwrap()).await;
    assert_eq!(next["work"][0]["prompt"], "Next request");
    assert_eq!(next["work"][0]["thread"], SESSION);
    let conversation = json_body(request(&app, Method::GET, start, None).await).await;
    let messages = conversation["tabs"][0]["messages"].as_array().unwrap();
    assert_eq!(messages[1]["text"], "First reply");
    assert_eq!(messages[2]["text"], "Next request");
    assert_eq!(messages[2]["queued"], false);
}

#[tokio::test]
async fn office_mutations_reject_cross_origin_and_persist_room_aliases() {
    let fixture = Fixture::new();
    let (_, app) = fixture.app();
    let host = format!("127.0.0.1:{PORT}");
    for (sent_host, origin) in [
        (host.as_str(), "https://example.invalid"),
        ("example.invalid:5410", "http://example.invalid:5410"),
    ] {
        let response = app
            .clone()
            .oneshot(
                Request::builder()
                    .method(Method::POST)
                    .uri("/api/rooms/rename")
                    .header(header::HOST, sent_host)
                    .header(header::ORIGIN, origin)
                    .header(header::CONTENT_TYPE, "application/json")
                    .body(Body::from(
                        r#"{"id":"/example/project","name":"Bloqueado"}"#,
                    ))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(response.status(), 403);
    }
    assert!(!fixture.config.data.join("rooms.json").exists());
    for new_name in ["  New   room  ", "Laboratory"] {
        let response = request(
            &app,
            Method::POST,
            "/api/rooms/rename",
            Some(json!({"id":"/example/project","name":new_name})),
        )
        .await;
        assert_eq!(response.status(), 200);
    }
    let (_, restarted) = fixture.app();
    let snapshot = json_body(request(&restarted, Method::GET, "/api/snapshot", None).await).await;
    assert_eq!(snapshot["rooms"][0]["name"], "Laboratory");
}

#[tokio::test]
async fn stored_room_and_character_follow_the_reference_path_identity() {
    let fixture = Fixture::new();
    let path = r"C:\Example\Project";
    let first = json!({"type":"session_meta","payload":{"cwd":path,"id":SESSION}});
    let event = json!({"type":"event_msg","payload":{"type":"task_complete"}});
    fs::write(&fixture.transcript, format!("{first}\n{event}\n")).unwrap();
    fs::create_dir_all(&fixture.config.data).unwrap();
    fs::write(
        fixture.config.data.join("rooms.json"),
        json!({
            "version":1,"aliases":{"c:/example/project":"Laboratory"}
        })
        .to_string(),
    )
    .unwrap();
    fs::write(fixture.config.data.join("names.json"), json!({
        "version":1,"names":{(SESSION):{"name":"Ana","look":"f"}},
        "rooms":{(path):{"name":"Marta","look":"f","seed":42,"parts":{"eyes":"#332211"},"owner":SESSION}}
    }).to_string()).unwrap();
    let (_, app) = fixture.app();
    let snapshot = json_body(request(&app, Method::GET, "/api/snapshot", None).await).await;
    assert_eq!(snapshot["rooms"][0]["id"], path);
    assert_eq!(snapshot["rooms"][0]["name"], "Laboratory");
    assert_eq!(snapshot["agents"][0]["name"], "Marta");
    assert_eq!(snapshot["agents"][0]["parts"]["eyes"], "#332211");
}

#[tokio::test]
async fn codex_hides_internal_threads_and_does_not_reopen_finished_children() {
    let mut fixture = Fixture::new();
    let account = &fixture.config.profiles[0].path;
    let root = fixture.transcript.parent().unwrap();
    let internal = "8dc19e67-4275-4b4c-86d4-f0f2eb95033e";
    let child = "4b008d07-9c78-4e90-852f-ac0cd390feef";
    let working = "885ac4fe-2c2c-4b5e-848f-c5056927e9bd";
    assert!(!account.join("thread-writer-locks").exists());
    for (id, source, turn) in [
        (
            internal,
            json!({"subAgent":{"other":"guardian"}}),
            "task_started",
        ),
        (
            child,
            json!({"subAgent":{"threadSpawn":{"parentThreadId":SESSION}}}),
            "task_complete",
        ),
        (
            working,
            json!({"subagent":{"thread_spawn":{"parent_thread_id":SESSION}}}),
            "task_started",
        ),
    ] {
        let meta = json!({"type":"session_meta","payload":{"id":id,"cwd":"/example/project","source":source}});
        let event = json!({"type":"event_msg","payload":{"type":turn}});
        fs::write(
            root.join(format!("rollout-2026-11-28T13-14-15-{id}.jsonl")),
            format!("{meta}\n{event}\n"),
        )
        .unwrap();
    }
    let duplicate = Fixture::new();
    let mut profile = duplicate.config.profiles[0].clone();
    profile.id = ".codex-other-profile".into();
    fixture.config.profiles.push(profile.clone());
    let (_, app) = fixture.app();
    let snapshot = json_body(request(&app, Method::GET, "/api/snapshot", None).await).await;
    let agents = snapshot["agents"].as_array().unwrap();
    assert_eq!(agents.len(), 3);
    assert!(agents.iter().any(|agent| agent["sessionId"] == SESSION));
    assert!(
        agents
            .iter()
            .any(|agent| agent["sessionId"] == working && agent["kind"] == "sub")
    );
    let recent = json_body(request(&app, Method::GET, "/api/sessions/recent", None).await).await;
    assert_eq!(recent["sessions"].as_array().unwrap().len(), 2);
    let viewer = request(&app, Method::GET, "/api/stream", None).await;
    assert_eq!(viewer.status(), StatusCode::OK);
    let registration = |agent_id, codex_home| {
        request(
            &app,
            Method::POST,
            "/api/permissions",
            Some(json!({
                "provider":"codex","session_id":SESSION,"account":".codex-fixture","agent_id":agent_id,
                "agent_type":"explorer","codexHome":codex_home,"tool_name":"exec_command","tool_input":{"cmd":"cargo test"}
            })),
        )
    };
    let home = crate::office::display_path(&profile.path);
    let child_request = json_body(registration(working, &home).await).await;
    let fallback = json_body(registration(internal, &home).await).await;
    let snapshot = json_body(request(&app, Method::GET, "/api/snapshot", None).await).await;
    let agents = snapshot["agents"].as_array().unwrap();
    let sub = agents
        .iter()
        .find(|agent| agent["sessionId"] == working)
        .unwrap();
    assert!(child_request["id"].is_string());
    assert_eq!(sub["permission"]["id"], child_request["id"]);
    assert_eq!(sub["waitingFor"], "approve a command");
    let owner = agents
        .iter()
        .find(|agent| agent["account"] == profile.id)
        .unwrap();
    assert!(fallback["id"].is_string());
    assert_eq!(owner["permission"]["id"], fallback["id"]);
    assert_eq!(owner["permission"]["subagent"], "explorer");
    drop(viewer);
}

#[tokio::test]
async fn claude_structured_pull_request_produces_one_room_effect() {
    let fixture = Fixture::new();
    let transcript = fixture.root.join("github.jsonl");
    let rows = [
        json!({"type":"assistant","message":{"content":[{"type":"tool_use","name":"Bash","id":"pr","input":{"command":"gh pr create"}}]}}),
        json!({"type":"user","toolUseResult":{"gitOperation":{"pr":{"action":"created","number":42,
            "url":"https://github.com/example/project/pull/42"}}},"message":{"content":[{"type":"tool_result","tool_use_id":"pr","content":"Created"}]}}),
    ];
    fs::write(
        &transcript,
        rows.iter()
            .chain(&rows[1..])
            .map(Value::to_string)
            .collect::<Vec<_>>()
            .join("\n"),
    )
    .unwrap();
    let at = sources::now();
    let mut office = crate::office::Office::new(&fixture.config, at);
    let mut data = sources::parse(&transcript, Provider::Claude, at + 1, SESSION).unwrap();
    data.cwd = "/example/project".to_owned();
    office.sessions.push(sources::Session {
        account: ".claude-fixture".into(),
        provider: Provider::Claude,
        id: SESSION.into(),
        agent: Some("test-agent".into()),
        file: Some(transcript),
        size: 0,
        data,
    });
    let (_, feed, notices) = office.project(&fixture.config, at + 2);
    assert_eq!(
        feed.iter()
            .filter(|item| item["activity"]["tool"] == "GitHub")
            .count(),
        1
    );
    assert_eq!(notices.len(), 1);
    assert_eq!(office.snapshot["rooms"][0]["effect"]["kind"], "party");
    assert_eq!(
        office.snapshot["rooms"][0]["effect"]["text"],
        "PR #42 opened!"
    );
    let (_, _, notices) = office.project(&fixture.config, at + 3);
    assert!(notices.is_empty());
    office.project(&fixture.config, at + 12_002);
    assert!(office.snapshot["rooms"][0].get("effect").is_none());
}

#[tokio::test]
async fn claude_tool_captures_are_served_as_images_without_terminal_payload() {
    let mut fixture = Fixture::new();
    let profile = fixture.root.join(".claude-capture-fixture");
    let project = profile.join("projects/captures");
    fs::create_dir_all(&project).unwrap();
    let transcript = project.join(format!("{SESSION}.jsonl"));
    let data = "iVBORw0KGgo=";
    let rows = [
        json!({"type":"user","cwd":fixture.root,"message":{"content":"Show the window screenshot"}}),
        json!({"type":"assistant","message":{"content":[{"type":"tool_use","name":"Screenshot","id":"capture","input":{}}]}}),
        json!({"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"capture","content":[
            {"type":"text","text":"Screenshot ready"},
            {"type":"image","source":{"type":"base64","media_type":"image/png","data":data}},
            {"type":"image","source":{"type":"base64","media_type":"image/svg+xml","data":data}}
        ]}]}}),
        json!({"type":"assistant","message":{"content":"Here is the result of the requested screenshot."}}),
    ];
    fs::write(
        &transcript,
        rows.iter()
            .map(Value::to_string)
            .collect::<Vec<_>>()
            .join("\n"),
    )
    .unwrap();
    fixture.config.profiles.push(Profile {
        id: ".claude-capture-fixture".into(),
        provider: Provider::Claude,
        path: profile.canonicalize().unwrap(),
    });
    let (_, app) = fixture.app();
    let deliveries = json_body(request(&app, Method::GET, "/api/deliveries", None).await).await;
    let attachments = deliveries["deliveries"][0]["attachments"]
        .as_array()
        .unwrap();
    assert_eq!(attachments.len(), 1);
    assert_eq!(attachments[0]["capture"], true);
    let id = attachments[0]["id"].as_str().unwrap();
    let image = request(
        &app,
        Method::GET,
        &format!("/api/deliveries/file/{id}"),
        None,
    )
    .await;
    assert_eq!(image.status(), 200);
    assert_eq!(image.headers()[header::CONTENT_TYPE], "image/png");
    assert_eq!(
        &to_bytes(image.into_body(), 4096).await.unwrap()[..],
        b"\x89PNG\r\n\x1a\n"
    );
    let parsed = sources::parse(&transcript, Provider::Claude, sources::now(), SESSION).unwrap();
    let result = parsed
        .entries
        .iter()
        .find(|value| value["kind"] == "result")
        .unwrap();
    assert_eq!(result["text"], "Screenshot ready\n[image]\n[image]");
    assert!(!result.to_string().contains(data));
}

#[tokio::test]
async fn valid_codex_hook_confirms_only_its_profile_and_survives_restart() {
    let mut fixture = Fixture::new();
    let second_home = fixture.root.join(".codex-other");
    fs::create_dir_all(&second_home).unwrap();
    fixture.config.profiles.push(Profile {
        id: ".codex-other".into(),
        provider: Provider::Codex,
        path: second_home.canonicalize().unwrap(),
    });
    let (state, app) = fixture.app();
    let observed = |state: &App, account: &str| {
        state.office.lock().unwrap().snapshot["accounts"]
            .as_array().unwrap().iter()
            .any(|entry| entry["id"] == account && entry["codexHooksObserved"] == true)
    };
    assert!(!observed(&state, ".codex-fixture"));

    for (account, event, ok) in [
        (".codex-other", "UnknownEvent", false),
        (".codex-missing", "SessionStart", false),
        (".codex-fixture", "SessionStart", true),
    ] {
        let body = json!({"account":account,"event":{
            "hook_event_name":event,"session_id":SESSION,"cwd":"/example/project"
        }});
        let response = request(&app, Method::POST, "/api/codex/events", Some(body)).await;
        assert_eq!(json_body(response).await["ok"], ok);
        assert_eq!(observed(&state, ".codex-fixture"), ok);
        assert!(!observed(&state, ".codex-other"));
    }

    let (restarted, _) = fixture.app();
    assert!(observed(&restarted, ".codex-fixture"));
    assert!(!observed(&restarted, ".codex-other"));
}

#[tokio::test]
async fn permission_hook_only_receives_one_explicit_decision() {
    let fixture = Fixture::new();
    let (_, app) = fixture.app();
    let payload = json!({"provider":"codex","account":".codex-fixture","session_id":SESSION,
        "tool_name":"exec_command","timeout_ms":60_000,"tool_input":{"cmd":"cargo test"}});
    let without_viewer = request(
        &app,
        Method::POST,
        "/api/permissions",
        Some(payload.clone()),
    )
    .await;
    assert_eq!(json_body(without_viewer).await["skip"], "no-viewers");
    let viewer = request(&app, Method::GET, "/api/stream", None).await;
    assert_eq!(viewer.status(), 200);
    let registered = request(&app, Method::POST, "/api/permissions", Some(payload)).await;
    assert_eq!(registered.status(), 201);
    let registered = json_body(registered).await;
    let id = registered["id"].as_str().unwrap();
    let snapshot = json_body(request(&app, Method::GET, "/api/snapshot", None).await).await;
    let permission = &snapshot["agents"][0]["permission"];
    assert_eq!(permission["id"], id);
    assert!(permission.get("input").is_none());
    assert_eq!(snapshot["agents"][0]["status"], "waiting");
    let detail =
        json_body(request(&app, Method::GET, &format!("/api/permissions/{id}"), None).await).await;
    assert_eq!(detail["input"], "cargo test");
    let wait = format!("/api/permissions/{id}/wait?timeout=0.05");
    assert_eq!(
        json_body(request(&app, Method::GET, &wait, None).await).await["status"],
        "pending"
    );
    let decision = format!("/api/permissions/{id}/decision");
    let denied = request(
        &app,
        Method::POST,
        &decision,
        Some(json!({"behavior":"deny","message":"Test"})),
    )
    .await;
    assert_eq!(denied.status(), 200);
    assert_eq!(
        json_body(request(&app, Method::GET, &wait, None).await).await,
        json!({"status":"decided","behavior":"deny","message":"Test"})
    );
    let retry = request(
        &app,
        Method::POST,
        &decision,
        Some(json!({"behavior":"allow"})),
    )
    .await;
    assert_eq!(retry.status(), 409);
    let snapshot = json_body(request(&app, Method::GET, "/api/snapshot", None).await).await;
    assert!(snapshot["agents"][0].get("permission").is_none());
    drop(viewer);
}

#[tokio::test]
async fn claude_terminal_response_wins_over_a_stale_browser_decision() {
    use std::io::Write;

    for (bind_first, refresh_before_decision) in [(true, true), (true, false), (false, true), (false, false)] {
        let mut fixture = Fixture::new();
        let profile = fixture.root.join(".claude-permissions");
        let project = profile.join("projects/permission-fixture");
        let registry = profile.join("sessions");
        fs::create_dir_all(&project).unwrap();
        fs::create_dir_all(&registry).unwrap();
        let pid = std::process::id();
        fs::write(
            registry.join(format!("{pid}.json")),
            json!({"pid":pid,"sessionId":SESSION,"cwd":fixture.root,"status":"waiting"})
                .to_string(),
        )
        .unwrap();
        fixture.config.profiles.push(Profile {
            id: ".claude-permissions".into(),
            provider: Provider::Claude,
            path: profile.canonicalize().unwrap(),
        });
        let mut log = fs::File::create(project.join(format!("{SESSION}.jsonl"))).unwrap();
        let at = sources::now();
        let call = |id, timestamp| {
            json!({"type":"assistant","timestamp":timestamp,"message":{"content":[
                {"type":"tool_use","name":"Bash","id":id,"input":{"command":"cargo test","description":"Local test"}}
            ]}})
        };
        let result = |id| {
            json!({"type":"user","message":{"content":[
                {"type":"tool_result","tool_use_id":id,"content":"Denied in the terminal","is_error":true}
            ]}})
        };
        writeln!(log, "{}", call("older", at - 5_000)).unwrap();
        writeln!(log, "{}", result("older")).unwrap();
        let (state, app) = fixture.app();
        let viewer = request(&app, Method::GET, "/api/stream", None).await;
        assert_eq!(viewer.status(), 200);
        let registered = request(
            &app,
            Method::POST,
            "/api/permissions",
            Some(json!({"session_id":SESSION,"tool_name":"Bash","tool_input":{"command":"cargo test"}})),
        )
        .await;
        assert_eq!(registered.status(), 201);
        let item = json_body(registered).await;
        let id = item["id"].as_str().unwrap();
        let wait = format!("/api/permissions/{id}/wait?timeout=0.05");
        let mut scanner = Scanner::default();
        if bind_first {
            writeln!(log, "{}", call("current", at)).unwrap();
            state.refresh(&mut scanner);
        }
        assert_eq!(
            json_body(request(&app, Method::GET, &wait, None).await).await["status"],
            "pending"
        );
        if !bind_first {
            writeln!(log, "{}", call("current", at)).unwrap();
        }
        writeln!(log, "{}", result("current")).unwrap();
        drop(log);
        if refresh_before_decision {
            state.refresh(&mut scanner);
            assert_eq!(
                json_body(request(&app, Method::GET, &wait, None).await).await,
                json!({"status":"released","reason":"answered"})
            );
        }
        let late = request(
            &app,
            Method::POST,
            &format!("/api/permissions/{id}/decision"),
            Some(json!({"behavior":"allow"})),
        )
        .await;
        assert_eq!(late.status(), StatusCode::CONFLICT);
        assert_eq!(
            json_body(request(&app, Method::GET, &wait, None).await).await,
            json!({"status":"released","reason":"answered"})
        );
        assert_eq!(
            request(&app, Method::GET, &format!("/api/permissions/{id}"), None)
                .await
                .status(),
            StatusCode::NOT_FOUND
        );
        let snapshot = json_body(request(&app, Method::GET, "/api/snapshot", None).await).await;
        let agents = snapshot["agents"].as_array().unwrap();
        assert!(
            agents
                .iter()
                .any(|agent| agent["account"] == ".claude-permissions")
        );
        assert!(agents.iter().all(|agent| agent.get("permission").is_none()));
        drop(viewer);
    }
}

#[tokio::test]
async fn permission_routes_keep_claude_questions_and_rules_with_their_owners() {
    use std::io::Write;

    let fixture = Fixture::new();
    let (state, app) = fixture.app();
    let at = sources::now();
    let main = ".claude-fixture:123";
    let child = format!("{SESSION}:synthetic-child");
    let parent_log = fixture.root.join("parent.jsonl");
    let child_log = fixture.root.join("child.jsonl");
    let mut parent_file = fs::File::create(&parent_log).unwrap();
    let mut child_file = fs::File::create(&child_log).unwrap();
    {
        let mut office = state.office.lock().unwrap();
        for (agent, parent, log) in [
            (main, None, &parent_log),
            (child.as_str(), Some("123".into()), &child_log),
        ] {
            let mut data = sources::Transcript::default();
            data.cwd = fixture.root.to_string_lossy().into_owned();
            data.start = at;
            data.last = at;
            data.status = "working";
            data.parent = parent;
            office.sessions.push(sources::Session {
                id: SESSION.into(),
                provider: Provider::Claude,
                account: ".claude-fixture".into(),
                agent: Some(agent.into()),
                file: Some(log.canonicalize().unwrap()),
                size: 0,
                data,
            });
        }
        state.publish(&mut office, at);
    }
    let viewer = request(&app, Method::GET, "/api/stream", None).await;
    let question_input = json!({"questions":[{"question":"Which color?", "options":[{"label":"Blue"},{"label":"Green"}]}]});
    let question_call = json!({"type":"assistant","timestamp":at,"message":{"content":[
        {"type":"tool_use","name":"AskUserQuestion","id":"fixture-question","input":question_input}
    ]}});
    writeln!(child_file, "{question_call}").unwrap();
    let ask = request(&app, Method::POST, "/api/permissions", Some(json!({
        "session_id":SESSION, "agent_id":"synthetic-child", "tool_name":"AskUserQuestion",
        "tool_input":question_input
    }))).await;
    assert_eq!(ask.status(), 201);
    let ask = json_body(ask).await;
    let rules = request(&app, Method::POST, "/api/permissions", Some(json!({
        "session_id":SESSION, "agent_id":"untracked", "agent_type":"Synthetic helper", "tool_name":"Read",
        "tool_input":{"file_path":"fixture.txt"}, "permission_suggestions":[
            {"type":"addRules","behavior":"deny","destination":"session","rules":[{"toolName":"Read"}]},
            {"type":"addRules","behavior":"allow","destination":"session","rules":[{"toolName":"Read"}]}
        ]
    }))).await;
    assert_eq!(rules.status(), 201);
    let rules = json_body(rules).await;
    let snapshot = json_body(request(&app, Method::GET, "/api/snapshot", None).await).await;
    let agent = |id: &str| snapshot["agents"].as_array().unwrap().iter().find(|agent| agent["id"] == id).unwrap();
    assert_eq!(agent(&child)["permission"]["id"], ask["id"]);
    assert_eq!(agent(&child)["permission"]["questionUseId"], "fixture-question");
    assert_eq!(agent(main)["permission"]["id"], rules["id"]);
    assert_eq!(agent(main)["permission"]["subagent"], "Synthetic helper");
    assert!(agent(&child)["permission"]["subagent"].is_null());

    for (item, rejected, accepted, receipt) in [
        (&ask, json!({"behavior":"allow"}),
            json!({"behavior":"answer","answers":[{"question":0,"options":[1]}]}),
            json!({"status":"decided","behavior":"answer","answers":[{"question":0,"options":[1]}]})),
        (&rules, json!({"behavior":"allow","suggestion":0}), json!({"behavior":"allow","suggestion":1}),
            json!({"status":"decided","behavior":"allow","suggestion":1})),
    ] {
        let path = format!("/api/permissions/{}", item["id"].as_str().unwrap());
        let decide = format!("{path}/decision");
        assert_eq!(request(&app, Method::POST, &decide, Some(rejected)).await.status(), 400);
        let wait = format!("{path}/wait?timeout=0.05");
        let waiting = request(&app, Method::GET, &wait, None);
        tokio::pin!(waiting);
        tokio::select! {
            biased;
            _ = &mut waiting => panic!("the hook must still be waiting"),
            _ = tokio::task::yield_now() => {}
        }
        let (first, second) = tokio::join!(
            request(&app, Method::POST, &decide, Some(accepted.clone())),
            request(&app, Method::POST, &decide, Some(accepted)),
        );
        assert_eq!([first.status().as_u16(), second.status().as_u16()], [200, 409]);
        assert_eq!(json_body(waiting.await).await, receipt);
    }

    let call = json!({"type":"assistant","message":{"content":[
        {"type":"tool_use","name":"Read","id":"fixture-call","input":{"file_path":"fixture.txt"}}
    ]}});
    let result = json!({"type":"user","message":{"content":[
        {"type":"tool_result","tool_use_id":"fixture-call","content":"Synthetic result"}
    ]}});
    writeln!(child_file, "{call}").unwrap();
    let child_request = request(&app, Method::POST, "/api/permissions", Some(json!({
        "session_id":SESSION, "agent_id":"synthetic-child", "tool_name":"Read",
        "tool_input":{"file_path":"fixture.txt"}
    }))).await;
    assert_eq!(child_request.status(), 201);
    let child_request = json_body(child_request).await;
    let path = format!("/api/permissions/{}", child_request["id"].as_str().unwrap());
    writeln!(parent_file, "{call}\n{result}").unwrap();
    assert_eq!(request(&app, Method::GET, &path, None).await.status(), 200);
    // The parent transcript must not count, even if its call has the same ID.
    let decision = format!("{path}/decision");
    assert_eq!(request(&app, Method::POST, &decision, Some(json!({"behavior":"answer"}))).await.status(), 400);
    writeln!(child_file, "{result}").unwrap();
    assert_eq!(request(&app, Method::POST, &decision, Some(json!({"behavior":"allow"}))).await.status(), 409);
    let wait = format!("{path}/wait?timeout=0.05");
    assert_eq!(json_body(request(&app, Method::GET, &wait, None).await).await,
        json!({"status":"released","reason":"answered"}));
    drop(viewer);
}

#[tokio::test]
async fn permission_wait_expires_without_a_session_refresh() {
    let fixture = Fixture::new();
    let (_, app) = fixture.app();
    let viewer = request(&app, Method::GET, "/api/stream", None).await;
    let pending = request(&app, Method::POST, "/api/permissions", Some(json!({
        "provider":"codex", "session_id":SESSION, "tool_name":"exec_command", "timeout_ms":2_000
    }))).await;
    assert_eq!(pending.status(), 201);
    let id = json_body(pending).await;
    let path = format!("/api/permissions/{}", id["id"].as_str().unwrap());
    let response = request(&app, Method::GET, &format!("{path}/wait?timeout=10"), None).await;
    assert_eq!(json_body(response).await, json!({"status":"released","reason":"expired"}));
    assert_eq!(request(&app, Method::GET, &path, None).await.status(), 404);
    assert_eq!(request(&app, Method::POST, &format!("{path}/decision"), Some(json!({"behavior":"allow"}))).await.status(), 409);
    drop(viewer);
}

#[tokio::test]
async fn native_demo_uses_interactive_permissions_messages_and_separate_statistics() {
    use http_body_util::BodyExt;
    use std::time::Duration;

    let fixture = Fixture::new();
    let (state, app) = fixture.app();
    let switch = |enabled| {
        request(
            &app,
            Method::POST,
            "/api/demo",
            Some(json!({"enabled":enabled})),
        )
    };
    // The normal endpoint reads the same field as the browser's toggle.
    assert_eq!(json_body(switch(true).await).await["demo"], true);
    let view = || request(&app, Method::GET, "/api/snapshot", None);
    let snapshot = json_body(view().await).await;
    let agents = snapshot["agents"].as_array().unwrap();
    let pending = agents
        .iter()
        .find_map(|agent| {
            agent["id"].as_str().filter(|id| id.starts_with("demo:"))?;
            agent.get("permission")
        })
        .expect("a demo question");
    let id = pending["id"].as_str().unwrap();
    let permission = format!("/api/permissions/{id}");
    let detail = json_body(request(&app, Method::GET, &permission, None).await).await;
    assert_eq!(detail["tool"], "AskUserQuestion");
    let decision = format!("{permission}/decision");
    let resolve = |body| request(&app, Method::POST, &decision, Some(body));
    assert_eq!(
        resolve(json!({"behavior":"allow"})).await.status(),
        StatusCode::BAD_REQUEST
    );
    assert_eq!(
        resolve(json!({"behavior":"answer","answers":[{"question":0,"options":[0]}]}))
            .await
            .status(),
        StatusCode::OK
    );
    assert_eq!(
        request(&app, Method::GET, &permission, None).await.status(),
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        request(&app, Method::GET, &format!("{permission}/wait"), None)
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
    assert!(
        json_body(view().await).await["agents"]
            .as_array()
            .unwrap()
            .iter()
            .all(|agent| agent["permission"]["id"] != id)
    );

    let stats = json_body(request(&app, Method::GET, "/api/stats/days?tz=UTC", None).await).await;
    let previous = stats["demoDays"].as_array().unwrap()[1].as_str().unwrap();
    let counts = |source| {
        let path = format!("/api/stats?tz=UTC&day={previous}&source={source}");
        let app = &app;
        async move {
            json_body(request(app, Method::GET, &path, None).await).await["stats"]["totals"]["counts"]
            ["toolCalls"]
            .as_f64()
            .unwrap()
        }
    };
    assert!(counts("demo").await > 0.0);
    assert_eq!(
        request(
            &app,
            Method::GET,
            &format!("/api/stats?tz=UTC&day={previous}&source=real"),
            None,
        )
        .await
        .status(),
        StatusCode::NOT_FOUND
    );

    let send = |text| {
        request(
            &app,
            Method::POST,
            "/api/messages",
            Some(json!({"agentId":"demo:0","text":text})),
        )
    };
    let message = json_body(send("Synthetic message to test delivery.").await).await;
    let status = format!("/api/messages/{}", message["id"].as_str().unwrap());
    assert_eq!(message["status"], "queued");
    tokio::time::sleep(Duration::from_millis(1_010)).await;
    state.refresh(&mut Scanner::default());
    assert_eq!(
        json_body(request(&app, Method::GET, &status, None).await).await["status"],
        "delivered"
    );
    let terminal = request(&app, Method::GET, "/api/agents/demo%3A0/terminal", None).await;
    assert_eq!(terminal.status(), StatusCode::OK);
    let mut terminal = terminal.into_body();
    let output = tokio::time::timeout(Duration::from_secs(2), async {
        let mut output = String::new();
        while let Some(frame) = terminal.frame().await {
            if let Ok(data) = frame.unwrap().into_data() {
                output.push_str(&String::from_utf8_lossy(&data));
            }
            if output.contains("event: init") && output.ends_with("\n\n") {
                break;
            }
        }
        output
    })
    .await
    .unwrap();
    assert!(output.contains("Synthetic message to test delivery."));
    assert!(output.contains("\"kind\":\"tool\""));

    let cancelled = json_body(send("Message pending.").await).await;
    assert_eq!(json_body(switch(false).await).await["demo"], false);
    let cancelled = format!("/api/messages/{}", cancelled["id"].as_str().unwrap());
    assert_eq!(
        json_body(request(&app, Method::GET, &cancelled, None).await).await["status"],
        "failed"
    );
    assert_eq!(
        request(&app, Method::GET, "/api/stats?source=demo", None)
            .await
            .status(),
        StatusCode::NOT_FOUND
    );
    assert!(
        json_body(view().await).await["agents"]
            .as_array()
            .unwrap()
            .iter()
            .all(|agent| !agent["id"].as_str().unwrap().starts_with("demo:"))
    );
}

#[tokio::test]
async fn chat_images_never_fall_back_to_the_external_codex_text_queue() {
    let fixture = Fixture::new();
    let (state, app) = fixture.app();
    let agent = format!(".codex-fixture:{SESSION}");
    let png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAen63NgAAAAASUVORK5CYII=";
    let image = json!({"mime":"image/png","data":png,"name":"../../untrusted.png"});
    let send = |images: Value| request(&app, Method::POST, "/api/messages",
        Some(json!({"agentId":agent,"text":"","images":images})));
    let root = state.config.data.join("chat-images");
    assert_eq!(send(json!([image])).await.status(), StatusCode::CONFLICT);
    assert!(!root.exists());
    let poll = || request(&app, Method::POST, "/api/codex/bridge/poll", Some(json!({})));
    assert_eq!(poll().await.status(), StatusCode::OK);
    assert_eq!(send(json!([{"mime":"image/jpeg","data":png}])).await.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let capability = json_body(request(&app, Method::GET, &format!("/api/messages/{agent}/image-input"), None).await).await;
    assert_eq!(capability["native"], false);
    let result = send(json!([image])).await;
    assert_eq!(result.status(), StatusCode::CONFLICT);
    assert_eq!(json_body(result).await["error"], "Attach images in the session terminal.");
    let claimed = json_body(poll().await).await;
    assert_eq!(claimed["messages"], json!([]));
    assert!(!root.exists());
}

#[tokio::test]
async fn codex_bridge_delivers_each_message_once_in_order() {
    let fixture = Fixture::new();
    let (_, app) = fixture.app();
    let agent = format!(".codex-fixture:{SESSION}");
    let send = |text: &str| json!({"agentId":agent,"text":text});
    let blocked = request(&app, Method::POST, "/api/messages", Some(send("First"))).await;
    assert_eq!(blocked.status(), 409);
    let poll = || {
        request(
            &app,
            Method::POST,
            "/api/codex/bridge/poll",
            Some(json!({})),
        )
    };
    assert_eq!(json_body(poll().await).await, json!({"messages":[]}));
    let first =
        json_body(request(&app, Method::POST, "/api/messages", Some(send("First"))).await).await;
    let second =
        json_body(request(&app, Method::POST, "/api/messages", Some(send("Segunda"))).await).await;
    assert_eq!(first["status"], "queued");
    assert_eq!(second["status"], "queued");
    let delivery = json_body(poll().await).await;
    assert_eq!(delivery["messages"].as_array().unwrap().len(), 1);
    assert_eq!(delivery["messages"][0]["id"], first["id"]);
    assert_eq!(delivery["messages"][0]["text"], "First");
    assert_eq!(json_body(poll().await).await, json!({"messages":[]}));
    let confirm = Some(json!({"results":[{"id":first["id"],"ok":true}]}));
    assert_eq!(
        request(&app, Method::POST, "/api/codex/bridge/ack", confirm)
            .await
            .status(),
        200
    );
    let delivery = json_body(poll().await).await;
    assert_eq!(delivery["messages"][0]["id"], second["id"]);
    let id = first["id"].as_str().unwrap();
    let first =
        json_body(request(&app, Method::GET, &format!("/api/messages/{id}"), None).await).await;
    assert_eq!(first["status"], "delivered");
}

#[tokio::test]
async fn day_stats_uses_iana_day_and_samples_the_office() {
    let fixture = Fixture::new();
    let (state, app) = fixture.app();
    let data = json_body(request(&app, Method::GET, "/api/snapshot", None).await).await;
    let at = sources::now();
    {
        let mut stats = state.stats.lock().unwrap();
        stats.sample(&data, at + 1);
        stats.sample(&data, at + 1001);
    }
    let response = request(&app, Method::GET, "/api/stats?tz=Europe%2FLisbon", None).await;
    assert_eq!(response.status(), 200);
    let body = json_body(response).await;
    assert_eq!(body["stats"]["tz"], "Europe/Lisbon");
    assert!(body["stats"]["totals"]["ms"]["idle"].as_u64().unwrap() >= 1_000);
    assert_eq!(body["stats"]["totals"]["sessions"], 1);
    let bad = request(&app, Method::GET, "/api/stats?tz=not-a-zone", None).await;
    assert_eq!(bad.status(), 400);
}

#[tokio::test]
async fn codex_plan_updates_reach_the_office_snapshot() {
    let fixture = Fixture::new();
    let call = |id, plan: Value| {
        json!({"type":"response_item","payload":{
            "type":"function_call","name":"update_plan","call_id":id,
            "arguments":json!({"plan":plan}).to_string()}})
    };
    let completed =
        |item: Value| json!({"type":"event_msg","payload":{"type":"item_completed","item":item}});
    let step = |status| json!([{"step":"Validate the change","status":status}]);
    let rows = [
        json!({"type":"session_meta","payload":{"id":SESSION,"cwd":"/example/project"}}),
        call("classic", step("pending")),
        completed(
            json!({"type":"UserMessage","id":"ask","content":[{"type":"text","text":"Validar"}]}),
        ),
        call("paginated", step("in_progress")),
        completed(
            json!({"type":"DynamicToolCall","id":"dynamic","tool":"update_plan",
            "status":"completed","success":true,"arguments":{"plan":step("completed")}}),
        ),
        completed(
            json!({"type":"DynamicToolCall","id":"failed","tool":"update_plan",
            "status":"failed","success":false,"arguments":{"plan":step("pending")}}),
        ),
        json!({"type":"event_msg","payload":{"type":"plan_update","plan":[]}}),
    ];
    for (count, status) in [
        (2, Some("pending")),
        (4, Some("in_progress")),
        (5, Some("completed")),
        (6, Some("completed")),
        (7, None),
    ] {
        let contents = rows[..count]
            .iter()
            .map(Value::to_string)
            .collect::<Vec<_>>()
            .join("\n")
            + "\n";
        fs::write(&fixture.transcript, contents).unwrap();
        let (_, app) = fixture.app();
        let snapshot = json_body(request(&app, Method::GET, "/api/snapshot", None).await).await;
        let agent = &snapshot["agents"][0];
        let tasks = status.map_or_else(
            || json!([]),
            |status| json!([{"id":"0","title":"Validate the change","status":status}]),
        );
        assert_eq!(agent["tasks"], tasks, "after {count} records");
        assert_eq!(agent["stats"]["toolCalls"], 1, "after {count} records");
    }
}

#[tokio::test]
async fn paginated_codex_exposes_deliveries_and_blocks_protected_files() {
    let fixture = Fixture::new();
    let project = fixture.root.join("project");
    fs::create_dir_all(&project).unwrap();
    fs::write(project.join("report.html"), "<h1>Delivery fixture</h1>").unwrap();
    fs::write(
        project.join("second report.html"),
        "<h1>Second fixture</h1>",
    )
    .unwrap();
    fs::write(project.join("secret.html"), "<h1>Never serve</h1>").unwrap();
    let rows = [
        json!({"type":"session_meta","payload":{
            "id":SESSION,"cwd":project,"history_mode":"paginated"}}),
        json!({"type":"event_msg","payload":{"type":"item_completed",
            "item":{"id":"ask","type":"UserMessage","content":[{"type":"text","text":"Generate report"}]}}}),
        json!({"type":"event_msg","payload":{"type":"item_completed",
            "item":{"id":"cmd","type":"CommandExecution","command":"cargo test","aggregated_output":"ok","exit_code":0}}}),
        json!({"type":"event_msg","payload":{"type":"item_completed",
            "item":{"id":"response","type":"AgentMessage","content":[{"type":"text","text":
                "Report complete in the project. [Report](report.html) [Second](second%20report.html) [Pending](pending.html) [Protected](secret.html)"}]}}}),
        json!({"type":"event_msg","payload":{"type":"turn_complete"}}),
    ];
    let contents = rows
        .iter()
        .map(Value::to_string)
        .collect::<Vec<_>>()
        .join("\n")
        + "\n";
    fs::write(&fixture.transcript, contents).unwrap();
    let (_, app) = fixture.app();
    let response = request(&app, Method::GET, "/api/deliveries", None).await;
    assert_eq!(response.status(), 200);
    let list = json_body(response).await;
    let attachments = list["deliveries"][0]["attachments"].as_array().unwrap();
    assert_eq!(attachments.len(), 3);
    assert_eq!(attachments[0]["name"], "report.html");
    assert_eq!(attachments[1]["name"], "second report.html");
    assert_eq!(attachments[2]["name"], "pending.html");
    let pending = format!(
        "/api/deliveries/file/{}",
        attachments[2]["id"].as_str().unwrap()
    );
    assert_eq!(
        request(&app, Method::GET, &pending, None).await.status(),
        StatusCode::NOT_FOUND
    );
    fs::write(
        project.join("pending.html"),
        "<h1>Published after listing</h1>",
    )
    .unwrap();
    assert_eq!(
        request(&app, Method::GET, &pending, None).await.status(),
        StatusCode::OK
    );
    let file = format!(
        "/api/deliveries/file/{}",
        attachments[0]["id"].as_str().unwrap()
    );
    let response = request(&app, Method::GET, &file, None).await;
    assert_eq!(response.status(), 200);
    assert!(
        response.headers()["content-security-policy"]
            .to_str()
            .unwrap()
            .starts_with("sandbox")
    );
    assert_eq!(response.headers()["x-frame-options"], "SAMEORIGIN");
    let contents = to_bytes(response.into_body(), 65_536).await.unwrap();
    assert_eq!(contents.as_ref(), b"<h1>Delivery fixture</h1>");
}

#[cfg(not(windows))]
#[tokio::test]
async fn docker_lists_windows_project_deliveries_for_the_host_bridge() {
    let mut fixture = Fixture::new();
    fixture.config.docker = true;
    let rows = [
        json!({"type":"session_meta","payload":{
            "id":SESSION,"cwd":r"C:\Projects\fixture","history_mode":"paginated"}}),
        json!({"type":"event_msg","payload":{"type":"item_completed",
            "item":{"id":"ask","type":"UserMessage","content":[{"type":"text","text":"Generate report"}]}}}),
        json!({"type":"event_msg","payload":{"type":"item_completed",
            "item":{"id":"cmd","type":"CommandExecution","command":"cargo test","aggregated_output":"ok","exit_code":0}}}),
        json!({"type":"event_msg","payload":{"type":"item_completed",
        "item":{"id":"response","type":"AgentMessage","content":[{"type":"text","text":concat!(
            "Report complete in the Windows project. ",
            "[Absoluto](C:/Projects/fixture/main.html) ",
            r"[Relativo](reports\details.html) ",
            "[URI](file:///C:/Projects/fixture/figure.svg) ",
            "[Fora](C:/Projects/fixture-other/outside.html) ",
            r"[Raiz](\tmp\outside.html) ",
            r"[Traversal](..\outside.html) ",
            "[Protegido](secret.html) ",
            r"C:\Projects\fixture\first.png C:\Projects\fixture\second.pdf ",
            r"C:\Projects\fixture\.config\gh\notes.pdf"
        )}]}}}),
        json!({"type":"event_msg","payload":{"type":"turn_complete"}}),
    ];
    let contents = rows
        .iter()
        .map(Value::to_string)
        .collect::<Vec<_>>()
        .join("\n");
    fs::write(&fixture.transcript, contents + "\n").unwrap();
    let (_, app) = fixture.app();
    let response = request(&app, Method::GET, "/api/deliveries", None).await;
    assert_eq!(response.status(), 200);
    let list = json_body(response).await;
    let attachments = list["deliveries"][0]["attachments"].as_array().unwrap();
    let names: Vec<_> = attachments.iter().map(|item| &item["name"]).collect();
    assert_eq!(
        names,
        vec!["main.html", "details.html", "figure.svg", "first.png", "second.pdf"]
    );
    let path = format!(
        "/api/deliveries/file/{}",
        attachments[0]["id"].as_str().unwrap()
    );
    let page = b"<h1>Delivery fixture</h1>";
    let host = async {
        let next = request(
            &app,
            Method::POST,
            "/api/host/files/poll?wait=1",
            Some(json!({})),
        )
        .await;
        assert_eq!(next.status(), StatusCode::OK);
        let next = json_body(next).await;
        let file = &next["files"][0];
        assert_eq!(file["path"], "C:/Projects/fixture/main.html");
        let encoded = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, page);
        let ack = request(
            &app,
            Method::POST,
            "/api/host/files/ack",
            Some(json!({"results":[{"id":file["id"],"ok":true,"data":encoded}]})),
        )
        .await;
        assert_eq!(ack.status(), StatusCode::OK);
    };
    let (response, ()) = tokio::join!(request(&app, Method::GET, &path, None), host);
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["x-frame-options"], "SAMEORIGIN");
    let contents = to_bytes(response.into_body(), 65_536).await.unwrap();
    assert_eq!(contents.as_ref(), page);
}

#[tokio::test]
async fn container_bridge_checks_out_jobs_only_once() {
    let mut fixture = Fixture::new();
    fixture.config.docker = true;
    fixture.config.spawn = true;
    let (_, app) = fixture.app();
    let ask = || request(&app, Method::POST, "/api/host/spawn/poll", Some(json!({})));
    let first = json_body(ask().await).await;
    assert_eq!(first["spawns"], json!([]));
    let attachment = request(
        &app,
        Method::POST,
        "/api/spawn/attachments",
        Some(json!({
            "name":"../report.txt","type":"text/plain","data":"dGVzdGU="
        })),
    )
    .await;
    assert_eq!(attachment.status(), 201);
    let attachment = json_body(attachment).await;
    let created = request(
        &app,
        Method::POST,
        "/api/spawn",
        Some(json!({"folder":"C:/projects/test",
        "prompt":"Demo task","attachments":[attachment["id"]]})),
    )
    .await;
    assert_eq!(created.status(), 201);
    let created = json_body(created).await;
    assert_eq!(created["status"], "queued");
    let polled = json_body(ask().await).await;
    assert_eq!(polled["spawns"][0]["files"][0]["name"], "report.txt");
    assert_eq!(polled["spawns"][0]["files"][0]["data"], "dGVzdGU=");
    assert_eq!(json_body(ask().await).await["spawns"], json!([]));
    assert_eq!(
        request(
            &app,
            Method::POST,
            "/api/host/spawn/ack",
            Some(json!({"results":[{"id":created["id"],"ok":true,"how":"cli"}]}))
        )
        .await
        .status(),
        200
    );
    let id = created["id"].as_str().unwrap();
    assert_eq!(
        json_body(request(&app, Method::GET, &format!("/api/spawn/{id}"), None).await).await["status"],
        "opened"
    );
}

#[test]
fn host_bridge_reads_only_supported_files_in_known_folders() {
    let fixture = Fixture::new();
    let scratch = fixture.root.join("allowed");
    let project = fixture.root.join("project");
    let profile = fixture.root.join("claude");
    fs::create_dir(&scratch).unwrap();
    fs::create_dir(&project).unwrap();
    let encoded = crate::office::display_path(&project.canonicalize().unwrap())
        .chars()
        .map(|character| {
            if character.is_ascii_alphanumeric() {
                character
            } else {
                '-'
            }
        })
        .collect::<String>();
    fs::create_dir_all(profile.join("projects").join(encoded)).unwrap();
    let allowed = scratch.join("result.txt");
    let protected = scratch.join("credentials.txt");
    let outside = fixture.root.join("result.txt");
    let known_project = project.join("report.md");
    for file in [&allowed, &protected, &outside, &known_project] {
        fs::write(file, b"fixture").unwrap();
    }
    let read = |path: &std::path::Path| {
        crate::deliveries::read_host_file(
            path.to_str().unwrap(),
            std::slice::from_ref(&scratch),
            std::slice::from_ref(&profile),
        )
    };
    assert_eq!(read(&allowed).unwrap(), b"fixture");
    assert_eq!(read(&known_project).unwrap(), b"fixture");
    assert!(read(&protected).is_err());
    assert!(read(&outside).is_err());
    assert!(read(&scratch.join("../result.txt")).is_err());
    #[cfg(unix)]
    {
        let alias = scratch.join("report.txt");
        std::os::unix::fs::symlink(&outside, &alias).unwrap();
        assert!(read(&alias).is_err());
    }
}

#[cfg(windows)]
#[tokio::test]
async fn windows_external_actions_verify_session_and_process_before_stop_or_takeover() {
    use std::{
        os::windows::{io::AsRawHandle, process::CommandExt},
        process::{Child, Command, Stdio},
    };
    use windows_sys::Win32::{
        Foundation::FILETIME,
        System::Threading::{CREATE_NO_WINDOW, GetProcessTimes},
    };

    struct ChildGuard(Child);
    impl Drop for ChildGuard {
        fn drop(&mut self) {
            let _ = self.0.kill();
            let _ = self.0.wait();
        }
    }

    for takeover in [false, true] {
        let mut fixture = Fixture::new();
        let account = fixture.root.join(".claude-external");
        let registry = account.join("sessions");
        fs::create_dir_all(&registry).unwrap();
        let powershell = PathBuf::from(std::env::var_os("SystemRoot").unwrap())
            .join("System32/WindowsPowerShell/v1.0/powershell.exe");
        let mut child = ChildGuard(
            Command::new(&powershell)
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-Command",
                    "Start-Sleep -Seconds 30",
                ])
                .creation_flags(CREATE_NO_WINDOW)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
                .unwrap(),
        );
        let pid = child.0.id();
        let mut creation = FILETIME::default();
        let ok = unsafe {
            GetProcessTimes(
                child.0.as_raw_handle(),
                &mut creation,
                &mut FILETIME::default(),
                &mut FILETIME::default(),
                &mut FILETIME::default(),
            )
        };
        assert_ne!(ok, 0);
        let filetime =
            (u64::from(creation.dwHighDateTime) << 32) | u64::from(creation.dwLowDateTime);
        let registration = registry.join(format!("{pid}.json"));
        let write_registration = |id: &str, created: u64, cwd: &PathBuf| {
            fs::write(
                &registration,
                json!({"pid":pid,"sessionId":id,"cwd":cwd,"startedAt":sources::now(),
                    "procStart":created.to_string(),"status":"busy"})
                .to_string(),
            )
            .unwrap();
        };
        write_registration(SESSION, filetime, &fixture.root);
        fixture.config.claude_bin = Some(powershell);
        fixture.config.profiles.push(Profile {
            id: ".claude-external".into(),
            provider: Provider::Claude,
            path: account.canonicalize().unwrap(),
        });
        let (_, app) = fixture.app();
        let agent = format!(".claude-external:{pid}");
        let action = if takeover { "takeover" } else { "stop" };
        let route = format!("/api/agents/.claude-external%3A{pid}/{action}");

        write_registration("changed-session", filetime, &fixture.root);
        assert_eq!(
            request(&app, Method::POST, &route, Some(json!({})))
                .await
                .status(),
            StatusCode::CONFLICT
        );
        assert!(child.0.try_wait().unwrap().is_none());

        write_registration(SESSION, filetime + 1, &fixture.root);
        assert_eq!(
            request(&app, Method::POST, &route, Some(json!({})))
                .await
                .status(),
            StatusCode::CONFLICT
        );
        assert!(child.0.try_wait().unwrap().is_none());

        write_registration(SESSION, filetime, &fixture.root);
        let mut other_config = fixture.config.clone();
        other_config.claude_bin = Some(std::env::current_exe().unwrap());
        let other_state = App::new(Arc::new(other_config), PORT);
        other_state.refresh(&mut Scanner::default());
        assert_eq!(
            request(&router(other_state), Method::POST, &route, Some(json!({})))
                .await
                .status(),
            StatusCode::CONFLICT
        );
        assert!(child.0.try_wait().unwrap().is_none());

        if takeover {
            write_registration(SESSION, filetime, &fixture.root.join("missing"));
            assert_eq!(
                request(&app, Method::POST, &route, Some(json!({})))
                    .await
                    .status(),
                StatusCode::BAD_REQUEST
            );
            assert!(child.0.try_wait().unwrap().is_none());
        }

        write_registration(SESSION, filetime, &fixture.root);
        let response = request(&app, Method::POST, &route, Some(json!({}))).await;
        if takeover {
            assert_eq!(response.status(), StatusCode::CREATED);
            let info = json_body(response).await;
            assert_eq!(info["resumed"], SESSION);
            assert_eq!(info["fromAgent"], agent);
            assert_eq!(info["account"], ".claude-external");
            assert_ne!(info["pid"], pid);
            let close = format!("/api/pty/{}/close", info["id"].as_str().unwrap());
            assert_eq!(
                request(&app, Method::POST, &close, Some(json!({})))
                    .await
                    .status(),
                StatusCode::NO_CONTENT
            );
        } else {
            assert_eq!(response.status(), StatusCode::NO_CONTENT);
        }
        assert!(child.0.try_wait().unwrap().is_some());
    }
}

#[cfg(windows)]
#[tokio::test]
async fn windows_pty_accepts_input_and_reports_exit() {
    use http_body_util::BodyExt;
    use std::time::Duration;
    let mut fixture = Fixture::new();
    let account = fixture.root.join(".claude-pty");
    fs::create_dir_all(&account).unwrap();
    fixture.config.claude_bin = Some(
        PathBuf::from(std::env::var_os("SystemRoot").unwrap())
            .join("System32/WindowsPowerShell/v1.0/powershell.exe"),
    );
    fixture.config.profiles.push(Profile {
        id: ".claude-pty".into(),
        provider: Provider::Claude,
        path: account.canonicalize().unwrap(),
    });
    let (_, app) = fixture.app();
    let created = request(
        &app,
        Method::POST,
        "/api/pty",
        Some(json!({"cwd":fixture.root,"account":".claude-pty"})),
    )
    .await;
    assert_eq!(created.status(), 201);
    let info = json_body(created).await;
    let path = format!("/api/pty/{}", info["id"].as_str().unwrap());
    let response = request(&app, Method::GET, &format!("{path}/stream"), None).await;
    assert_eq!(response.status(), 200);
    let mut stream = response.into_body();
    let input = request(
        &app,
        Method::POST,
        &format!("{path}/input"),
        Some(json!({"data":"Write-Output 'bitbuddies-pty-probe'\r"})),
    )
    .await;
    assert_eq!(input.status(), 204);
    let mut captured = String::new();
    let output = tokio::time::timeout(Duration::from_secs(10), async {
        let mut exit_requested = false;
        while let Some(frame) = stream.frame().await {
            if let Ok(data) = frame.unwrap().into_data() {
                captured.push_str(&String::from_utf8_lossy(&data));
            }
            if !exit_requested && captured.contains("bitbuddies-pty-probe") {
                let exit = request(
                    &app,
                    Method::POST,
                    &format!("{path}/input"),
                    Some(json!({"data":"exit\r"})),
                )
                .await;
                assert_eq!(exit.status(), 204);
                exit_requested = true;
            }
            if captured.contains("event: exit") {
                break;
            }
        }
    })
    .await;
    if output.is_err() {
        let _ = request(
            &app,
            Method::POST,
            &format!("{path}/close"),
            Some(json!({})),
        )
        .await;
    }
    assert!(output.is_ok(), "PTY stream exits. Frames: {captured:?}");
    assert!(
        captured.contains("bitbuddies-pty-probe"),
        "Frames: {captured:?}"
    );
    assert!(captured.contains("event: exit"));
}

#[tokio::test]
async fn background_job_questions_reach_the_agent_card() {
    let mut fixture = Fixture::new();
    let profile = fixture.root.join(".claude-jobs");
    let registry = profile.join("sessions");
    let job = profile.join("jobs/fixture1");
    fs::create_dir_all(profile.join("projects/job-fixture")).unwrap();
    fs::create_dir_all(&registry).unwrap();
    fs::create_dir_all(&job).unwrap();
    let pid = std::process::id();
    fs::write(
        registry.join(format!("{pid}.json")),
        json!({"pid":pid,"sessionId":SESSION,"cwd":fixture.root,"status":"waiting","jobId":"fixture1",
            "kind":"bg","waitingFor":"input needed"})
        .to_string(),
    )
    .unwrap();
    let blocked = json!({"state":"working","block":{"questions":[{"question":"Which layout?","options":[
        {"label":"Inline","description":"A tab in the strip"},{"label":"Popover"}]}]}});
    fs::write(job.join("state.json"), blocked.to_string()).unwrap();
    fixture.config.profiles.push(Profile {
        id: ".claude-jobs".into(),
        provider: Provider::Claude,
        path: profile.canonicalize().unwrap(),
    });
    let agent = |snapshot: Value| {
        snapshot["agents"]
            .as_array()
            .unwrap()
            .iter()
            .find(|agent| agent["sessionId"] == SESSION)
            .expect("the background job is in the office")
            .clone()
    };
    let (_, app) = fixture.app();
    let card = agent(json_body(request(&app, Method::GET, "/api/snapshot", None).await).await);
    assert_eq!(card["status"], "waiting");
    assert_eq!(card["waitingFor"], "answer a question");
    assert_eq!(card["activity"]["kind"], "ask");
    assert_eq!(card["activity"]["questions"][0]["question"], "Which layout?");
    assert_eq!(card["activity"]["questions"][0]["options"][1]["label"], "Popover");

    fs::write(job.join("state.json"), json!({"state":"working"}).to_string()).unwrap();
    let (_, app) = fixture.app();
    let card = agent(json_body(request(&app, Method::GET, "/api/snapshot", None).await).await);
    assert_eq!(card["waitingFor"], "reply in the terminal");
    assert!(card["activity"].get("questions").is_none());
}
