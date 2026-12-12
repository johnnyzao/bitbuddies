//! Codex conversations in the Project Center. The process runs on the project host.

pub(crate) mod skills;
pub(crate) mod files;
pub(crate) mod resets;
pub(crate) mod effort;
pub(crate) mod claude_pilot;
mod checkpoint;

use crate::{
    api::{ApiError, ApiResult, App, bad_input, error, not_found},
    config::Config,
    office::{display_path, unique_id},
    project_association,
    sources::now,
    bitbuddies_office::CommandSignal,
};
use axum::{
    Extension, Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode, header},
};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, VecDeque},
    fs,
    io::{self, Write},
    path::{Path as FsPath, PathBuf},
    process::Stdio,
    sync::{Arc, Weak},
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines},
    process::{Child, ChildStdin, ChildStdout, Command},
    sync::{Mutex, oneshot},
};

const MAX_PROMPT: usize = 8_000;
const MAX_WAITING: usize = 3;
const MAX_FILES: usize = 8;
const MAX_FILE_BYTES: usize = 4 * 1024 * 1024;
pub(crate) const MAX_SESSION_FILE_BYTES: usize = 64 * 1024 * 1024;
pub(crate) const REQUEST_BYTES: usize = 6 * 1024 * 1024;
const LEGACY_POLL_BYTES: usize = 2 * REQUEST_BYTES;
pub(crate) const POLL_BYTES: usize = crate::messages::BODY_LIMIT + 1024 * 1024;
const MAX_REPLY: usize = 48_000;
const START_GRACE_MS: u64 = 15_000;
const ANSWER_TIMEOUT: Duration = Duration::from_secs(90);
// Listing real MCP connections can wait for discovery, even on an already loaded thread.
const CONNECTOR_STATUS_TIMEOUT: Duration = Duration::from_secs(4);
pub(crate) const BRIDGE_HEADER: &str = "x-bitbuddies-bridge";

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::{Fixture, PORT, json_body, request};
    use axum::{
        Extension, Router, body::Body, extract::ConnectInfo, http::{Method, Request}, response::Response,
    };
    use std::net::SocketAddr;
    use tower::ServiceExt;

    fn local(router: Router) -> Router {
        router.layer(Extension(ConnectInfo("127.0.0.1:5000".parse::<SocketAddr>().unwrap())))
    }

    async fn decision(router: &Router, path: &str, body: &Value) -> Response {
        router.clone().oneshot(Request::post(path)
            .header(header::HOST, format!("127.0.0.1:{PORT}"))
            .header(header::ORIGIN, format!("http://127.0.0.1:{PORT}"))
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(body.to_string())).unwrap()).await.unwrap()
    }

    #[tokio::test]
    async fn workspace_overview_has_revisions_without_transcripts() {
        let fixture = Fixture::new();
        let (app, router) = fixture.app();
        let router = local(router);
        let mut tab = Tab {
            id: "sample".into(), project: "Project".into(), thread: None, effort: Some(effort::Effort::Ultra),
            claude_pilot: false, team: None,
            messages: Vec::new(), messages_revision: 0, status: "idle", error: None,
            intervention: None, decision: None, queued: VecDeque::new(), running: None, origin: None,
        };
        let work = queue(&mut tab, "sample".into(), Some(Prompt {
            text: "Sample conversation".into(), attachments: Vec::new(), skills: Vec::new(),
        }), false).unwrap();
        // Simulate a silent local turn past both former wall-clock deadlines.
        tab.running.as_mut().unwrap().1 = now() - 3_600_000;
        assert_eq!(json!(work)["effort"], "ultra");
        assert_eq!(turn_params("thread", Vec::new(), work.effort, None)["effort"], "ultra");
        assert!(turn_params("thread", Vec::new(), None, None).get("effort").is_none());
        app.codex_workspace.lock().unwrap().tabs.insert(tab.id.clone(), tab);
        let base = "/api/bitbuddies/codex";
        let list = json_body(request(&router, Method::GET, &format!("{base}/overview"), None).await).await;
        let summary = &list["tabs"][0];
        assert!(summary.get("messages").is_none());
        assert_eq!(summary["status"], "working");
        let detail = json_body(request(&router, Method::GET, &format!("{base}/sample/conversation"), None).await).await;
        assert_eq!(detail["revision"], summary["revision"]);
        assert_eq!(detail["messages"][0]["text"], "Sample conversation");
        let legacy = json_body(request(&router, Method::GET, base, None).await).await;
        assert_eq!(legacy["tabs"][0]["messages"], detail["messages"]);
    }

    #[tokio::test]
    async fn long_host_turn_preserves_the_queue_and_recovers_only_after_confirmed_loss() {
        let mut fixture = Fixture::new();
        fixture.config.docker = true;
        let (app, _) = fixture.app();
        let mut headers = HeaderMap::new();
        headers.insert(BRIDGE_HEADER, "bridge".parse().unwrap());
        let check_in = |active: Option<Vec<String>>| {
            let body = serde_json::from_value(json!({"projects":["Project"], "active":active})).unwrap();
            poll(State(app.clone()), headers.clone(), Json(body))
        };
        let _ = check_in(None).await.unwrap();
        let body = serde_json::from_value(json!({"project":"Project","text":"Long task"})).unwrap();
        let tab = open_tab(app.clone(), body, None).unwrap();
        let first = check_in(Some(vec![])).await.unwrap().0["work"][0]["id"].as_str().unwrap().to_owned();
        let thread = "b159489a-9c2c-4c4a-af67-371dc8fe3dff";
        let send = |text| dispatch(app.clone(), tab.clone(), Some(valid_prompt(text, vec![], vec![]).unwrap())).unwrap();
        let age_turn = || {
            let mut workspace = app.codex_workspace.lock().unwrap();
            workspace.tabs.get_mut(&tab).unwrap().running.as_mut().unwrap().1 = now() - 3_600_000;
        };
        let _ = send("Next task");
        age_turn();
        for active in [None, Some(vec![first.clone()])] {
            assert_eq!(check_in(active).await.unwrap().0["work"], json!([]));
            let workspace = app.codex_workspace.lock().unwrap();
            assert_eq!(workspace.tabs[&tab].status, "working");
            assert_eq!(workspace.tabs[&tab].queued.len(), 1);
        }
        let done = json!({"tab":tab,"id":first,"result":{"thread":thread,"reply":"Done"}});
        for _ in 0..2 {
            let _ = ack(State(app.clone()), headers.clone(), Json(serde_json::from_value(done.clone()).unwrap())).await.unwrap();
        }
        let next = check_in(Some(vec![])).await.unwrap().0;
        assert_eq!(next["work"][0]["prompt"], "Next task");
        assert_eq!(next["work"][0]["thread"], thread);
        age_turn();
        assert_eq!(check_in(Some(vec![])).await.unwrap().0["work"], json!([]));
        {
            let workspace = app.codex_workspace.lock().unwrap();
            let state = &workspace.tabs[&tab];
            assert_eq!(state.status, "idle");
            assert_eq!(state.messages.len(), 3);
            assert!(state.messages[2].failed);
            assert!(state.error.is_some());
        }
        let _ = send("Resume");
        let resumed = check_in(Some(vec![])).await.unwrap().0;
        assert_eq!(resumed["work"][0]["thread"], thread);
        assert_eq!(resumed["work"][0]["prompt"], "Resume");
    }

    #[tokio::test]
    async fn polling_recovers_a_lost_start_and_interrupts_only_the_named_turn() {
        let mut fixture = Fixture::new();
        fixture.config.docker = true;
        let (app, router) = fixture.app();
        let router = local(router);
        let mut headers = HeaderMap::new();
        headers.insert(BRIDGE_HEADER, "bridge".parse().unwrap());
        let check_in = |started: Value| {
            let body = serde_json::from_value(json!({"projects":["Project"],"interrupt":true,"started":started})).unwrap();
            poll(State(app.clone()), headers.clone(), Json(body))
        };
        let _ = check_in(json!([])).await.unwrap();
        let tab = open_tab(app.clone(), serde_json::from_value(json!({"project":"Project","text":"Work"})).unwrap(), None).unwrap();
        let work = check_in(json!([])).await.unwrap().0["work"][0]["id"].clone();
        let thread = "b159489a-9c2c-4c4a-af67-371dc8fe3dff";
        let started = json!([{"work":work,"thread":thread,"tab":tab}]);
        let _ = check_in(started.clone()).await.unwrap();
        let owner = "a".repeat(48);
        let maintenance = |release| router.clone().oneshot(Request::post(crate::dot::maintenance::PATH)
            .header(header::HOST, format!("127.0.0.1:{PORT}"))
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(json!({"owner":owner,"release":release}).to_string())).unwrap());
        let drain = json_body(maintenance(false).await.unwrap()).await;
        assert_eq!(drain["chatActive"], true);
        assert_eq!(drain["active"], 1);
        assert_eq!(maintenance(true).await.unwrap().status(), StatusCode::OK);

        let question: InterventionRequest = serde_json::from_value(json!({
            "tab":tab,"work":work,"thread":thread,
            "intervention":{"id":"question","title":"Codex asked a question","detail":"",
                "questions":[{"id":"q","label":"Choose","options":["A","B"],"other":false,"secret":false}]}
        })).unwrap();
        let response = receive_decision(&app, question);
        let answer = async {
            let overview = overview(State(app.clone())).await.unwrap().0;
            assert!(overview["tabs"][0]["intervention"]["expiresAt"].as_u64().unwrap() > now() + 90_000);
            let decision_path = format!("/api/bitbuddies/codex/{tab}/decision");
            let body = json!({"id":"question","accept":true,"answers":{"q":"A"}});
            assert_eq!(decision(&router, &decision_path, &body).await.status(), StatusCode::OK);
        };
        let (response, _) = tokio::time::timeout(Duration::from_secs(5), async {
            tokio::join!(biased; response, answer)
        }).await.unwrap();
        assert_eq!(response.unwrap().answers["q"], "A");
        let path = format!("/api/bitbuddies/codex/{tab}/interrupt");
        assert_eq!(decision(&router, &path, &json!({"work":"other","thread":thread})).await.status(), StatusCode::CONFLICT);
        assert_eq!(decision(&router, &path, &json!({"work":work,"thread":thread})).await.status(), StatusCode::OK);
        let batch = check_in(started.clone()).await.unwrap().0;
        assert_eq!(batch["interrupts"], json!([work]));
        assert_eq!(batch["work"], json!([]));
        let done = json!({"tab":tab,"id":work,"result":{"thread":thread,"error":"Interrupted"}});
        let _ = ack(State(app.clone()), headers.clone(), Json(serde_json::from_value(done).unwrap())).await.unwrap();
        assert_eq!(check_in(started).await.unwrap().0["interrupts"], json!([]));
        assert_eq!(json_body(maintenance(false).await.unwrap()).await["chatActive"], false);
        assert_eq!(decision(&router, &path, &json!({"work":work,"thread":thread})).await.status(), StatusCode::CONFLICT);
    }

    #[tokio::test]
    async fn user_decision_is_recorded_once_and_remains_after_restart() {
        let fixture = Fixture::new();
        let (app, router) = fixture.app();
        let router = local(router);
        let thread = "b159489a-9c2c-4c4a-af67-371dc8fe3dff";
        let (send, receive) = oneshot::channel();
        let tab = Tab {
            id: "sample".into(), project: "Project".into(), thread: Some(thread.into()), effort: None,
            claude_pilot: false, team: None,
            messages: Vec::new(), messages_revision: 0, status: "waiting", error: None,
            intervention: Some(Intervention {
                expires_at: u64::MAX,
                id: "decision".into(), title: "Approve this command?".into(),
                detail: "private and excluded from the journal".into(), questions: Vec::new(),
            }),
            decision: Some(send), queued: VecDeque::new(), running: None, origin: None,
        };
        app.codex_workspace.lock().unwrap().tabs.insert(tab.id.clone(), tab);
        let path = "/api/bitbuddies/codex/sample/decision";
        let body = json!({"id":"decision","accept":true});
        assert_eq!(decision(&router, path, &body).await.status(), StatusCode::OK);
        assert!(receive.await.unwrap().accept);
        assert_eq!(decision(&router, path, &body).await.status(), StatusCode::CONFLICT);
        let reloaded = crate::bitbuddies_office::Office::new(&fixture.config);
        let approvals = reloaded.approvals();
        assert_eq!(approvals.len(), 1);
        assert!(approvals[0].allowed);
        assert_eq!(approvals[0].thread, thread);
    }

    #[tokio::test]
    async fn chat_image_turn_uses_native_codex_inputs_without_the_old_count_limit() {
        let mut fixture = Fixture::new();
        fixture.config.docker = true;
        let (app, _) = fixture.app();
        let thread = "b159489a-9c2c-4c4a-af67-371dc8fe3dff";
        let tab = Tab {
            id: "image".into(), project: "Project".into(), thread: Some(thread.into()), effort: None,
            claude_pilot: false, team: None,
            messages: Vec::new(), messages_revision: 0, status: "idle", error: None,
            intervention: None, decision: None, queued: VecDeque::new(), running: None, origin: None,
        };
        {
            let mut workspace = app.codex_workspace.lock().unwrap();
            workspace.host_seen = now();
            workspace.host_attachments = true;
            assert!(workspace.chat_image_limit(&app, thread, None).is_none());
            workspace.tabs.insert(tab.id.clone(), tab);
            assert!(workspace.chat_image_limit(&app, thread, None).unwrap() > 4 * 1024 * 1024);
        }
        let png = json!({"mime":"image/png","data":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAen63NgAAAAASUVORK5CYII="});
        let images = crate::messages::images::parse(Some(&json!([png, png, png, png, png]))).unwrap();
        let receipt = send_chat_images(app.clone(), "synthetic-agent".into(), thread, "", images, None, false).unwrap().0;
        assert_eq!(receipt["status"], "queued");
        let mut workspace = app.codex_workspace.lock().unwrap();
        let work = Workspace::take(workspace.tabs.get_mut("image").unwrap()).unwrap();
        assert_eq!(work.thread.as_deref(), Some(thread));
        let mut folder = AttachmentFolder::new().unwrap();
        let blocks = folder.input(work.prompt.as_deref().unwrap(), &work.attachments).unwrap();
        assert_eq!(blocks[1..].len(), 5);
        assert!(blocks[1..].iter().all(|block| block["type"] == "localImage"));
        assert!(!blocks[0]["text"].as_str().unwrap().contains(".png"));
    }

    #[tokio::test]
    async fn selected_model_and_effort_travel_with_the_managed_turn() {
        let mut fixture = Fixture::new();
        fixture.config.docker = true;
        let (app, _) = fixture.app();
        let thread = "b159489a-9c2c-4c4a-af67-371dc8fe3dff";
        let tab = Tab {
            id: "settings".into(), project: "Project".into(), thread: Some(thread.into()),
            effort: Some(effort::Effort::Low), claude_pilot: false, team: None, messages: Vec::new(), messages_revision: 0,
            status: "idle", error: None, intervention: None, decision: None, queued: VecDeque::new(),
            running: None, origin: None,
        };
        {
            let mut workspace = app.codex_workspace.lock().unwrap();
            workspace.host_seen = now();
            workspace.host_effort = true;
            workspace.tabs.insert(tab.id.clone(), tab);
        }
        let settings = ModelSelection::parse(Some(&json!({"model":"example-model","effort":"high"}))).unwrap();
        let reply = send_managed_message(app.clone(), "synthetic-agent".into(), thread, "A test message", vec![], false, settings, None, false).unwrap().0;
        assert_eq!(reply["status"], "queued");
        let mut workspace = app.codex_workspace.lock().unwrap();
        let work = Workspace::take(workspace.tabs.get_mut("settings").unwrap()).unwrap();
        let from_host: Work = serde_json::from_value(json!(work)).unwrap();
        assert_eq!(from_host.thread.as_deref(), Some(thread));
        assert_eq!(from_host.prompt.as_deref(), Some("A test message"));
        let params = turn_params(thread, Vec::new(), from_host.effort, from_host.settings.as_ref());
        assert_eq!(params["model"], "example-model");
        assert_eq!(params["effort"], "high");
        assert!(ModelSelection::parse(Some(&json!({"model":"--flag"}))).is_err());
        assert!(ModelSelection::parse(Some(&json!({"effort":"high"}))).is_err());
    }

    #[tokio::test]
    async fn new_project_prompt_queues_the_selected_model_and_effort() {
        let mut fixture = Fixture::new();
        fixture.config.docker = true;
        let (app, _) = fixture.app();
        {
            let mut workspace = app.codex_workspace.lock().unwrap();
            workspace.host_seen = now();
            workspace.host_projects = vec!["Project".into()];
            workspace.host_effort = true;
        }
        let body = serde_json::from_value(json!({
            "project":"Project", "text":"First message", "settings":{"model":"example-model","effort":"high"}
        })).unwrap();
        let id = open_tab(app.clone(), body, None).unwrap();
        let mut workspace = app.codex_workspace.lock().unwrap();
        let work = Workspace::take(workspace.tabs.get_mut(&id).unwrap()).unwrap();
        assert!(work.thread.is_none());
        assert_eq!(json!(work)["settings"], json!({"model":"example-model","effort":"high"}));
    }

    #[tokio::test]
    async fn claude_image_pilot_owns_only_the_conversation_it_starts() {
        let mut fixture = Fixture::new();
        fixture.config.docker = true;
        let (app, _) = fixture.app();
        let png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAen63NgAAAAASUVORK5CYII=";
        let request = json!({"project":"Project","text":"","images":[{"mime":"image/png","data":png}],
            "settings":{"model":"sonnet","effort":"high"}});
        assert!(start_claude_pilot(State(app.clone()), None, Json(request.clone())).await.is_err());
        {
            let mut workspace = app.codex_workspace.lock().unwrap();
            workspace.host_seen = now();
            workspace.host_projects = vec!["Project".into()];
            workspace.host_claude_image_pilot = true;
        }
        let launched = start_claude_pilot(State(app.clone()), None, Json(request)).await.unwrap().0;
        let tab = launched["id"].as_str().unwrap();
        {
            let workspace = app.codex_workspace.lock().unwrap();
            let queued = &workspace.tabs.get(tab).unwrap().queued;
            assert_eq!(json!(queued.front().unwrap())["settings"], json!({"model":"sonnet","effort":"high"}));
        }
        let thread = "b159489a-9c2c-4c4a-af67-371dc8fe3dff";
        let mut workspace = app.codex_workspace.lock().unwrap();
        let work = Workspace::take(workspace.tabs.get_mut(tab).unwrap()).unwrap();
        assert!(work.claude_pilot);
        assert_eq!(work.attachments[0].data, png);
        assert!(!workspace.owns_claude_pilot(thread));
        workspace.started(Started { work: work.id, tab: tab.into(), thread: thread.into() });
        assert!(workspace.owns_claude_pilot(thread));
        assert!(workspace.pilot_image_limit(&app, thread).is_some());
        assert!(workspace.chat_image_limit(&app, thread, None).is_none());
    }

    #[tokio::test]
    async fn external_codex_session_exposes_image_limit_and_adopts_on_demand() {
        let mut fixture = Fixture::new();
        fixture.config.docker = true;
        let (app, _) = fixture.app();
        let thread = "b159489a-9c2c-4c4a-af67-371dc8fe3dff";
        let Some(root) = project_association::observed_root() else {
            return;
        };
        let alpha = project_association::absolute(&root, "Alpha");
        let unknown = project_association::absolute(&root, "Unknown");
        {
            let mut workspace = app.codex_workspace.lock().unwrap();
            workspace.host_seen = now();
            workspace.host_projects = vec!["Alpha".into()];
            workspace.host_attachments = true;
            workspace.host_effort = true;
            assert!(workspace.chat_image_limit(&app, thread, Some(&alpha)).is_some());
            assert!(workspace.chat_image_limit(&app, thread, Some(&unknown)).is_none());
        }
        let png = json!({"mime":"image/png","data":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAen63NgAAAAASUVORK5CYII="});
        let images = crate::messages::images::parse(Some(&json!([png]))).unwrap();
        let busy_err = send_chat_images(app.clone(), "codex-ext".into(), thread, "Check", images, Some(&alpha), true);
        assert!(busy_err.is_err());
        let images = crate::messages::images::parse(Some(&json!([png]))).unwrap();
        let receipt = send_chat_images(app.clone(), "codex-ext".into(), thread, "Check", images, Some(&alpha), false).unwrap().0;
        assert_eq!(receipt["status"], "queued");
        let workspace = app.codex_workspace.lock().unwrap();
        let tab = workspace.chat_tab(thread, false).expect("adopted external codex tab");
        assert_eq!(tab.project, "Alpha");
    }
}

#[derive(Clone, Deserialize, Serialize)]
pub(crate) struct Work {
    pub(crate) id: String,
    tab: String,
    project: String,
    prompt: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    attachments: Vec<Attachment>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    skills: Vec<skills::SkillId>,
    thread: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    effort: Option<effort::Effort>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    settings: Option<ModelSelection>,
    queued_at: u64,
    #[serde(default)]
    claude_pilot: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    team: Option<crate::team::SessionTeam>,
}

#[derive(Default, Deserialize, Serialize)]
pub(crate) struct ResultData {
    thread: Option<String>,
    reply: Option<String>,
    error: Option<String>,
}

#[derive(Deserialize, Serialize)]
pub(crate) struct Completion {
    id: String,
    tab: String,
    result: ResultData,
}

#[derive(Clone, Deserialize, Serialize)]
pub(crate) struct Started {
    work: String,
    tab: String,
    thread: String,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ShellReport {
    tab: String,
    work: String,
    thread: String,
    signal: CommandSignal,
}

#[derive(Serialize)]
struct Message {
    id: String,
    role: &'static str,
    text: String,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    attachments: Vec<AttachmentLabel>,
    queued: bool,
    failed: bool,
    #[serde(skip)]
    chat_receipt: Option<(String, u64)>,
}

#[derive(Serialize)]
struct Tab {
    id: String,
    project: String,
    thread: Option<String>,
    claude_pilot: bool,
    #[serde(skip)]
    team: Option<crate::team::SessionTeam>,
    #[serde(skip)]
    effort: Option<effort::Effort>,
    messages: Vec<Message>,
    #[serde(skip)]
    messages_revision: u64,
    status: &'static str,
    error: Option<String>,
    intervention: Option<Intervention>,
    #[serde(skip)]
    decision: Option<oneshot::Sender<Decision>>,
    #[serde(skip)]
    queued: VecDeque<Work>,
    #[serde(skip)]
    running: Option<(String, u64)>,
    #[serde(skip_serializing_if = "Option::is_none")]
    origin: Option<Origin>,
}

/// Who asked BitBuddies to open a tab when it was not the person in the office.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Origin {
    pub kind: &'static str,
    pub dot: String,
    pub request_id: String,
}

/// What another module may read about one tab.
pub(crate) struct TabState {
    pub thread: Option<String>,
    pub status: &'static str,
    pub error: Option<String>,
    pub reply: Option<String>,
}

#[derive(Clone, Deserialize, Serialize)]
pub(crate) struct Intervention {
    #[serde(default, rename = "expiresAt")]
    expires_at: u64,
    id: String,
    title: String,
    detail: String,
    questions: Vec<Question>,
}

#[derive(Clone, Deserialize, Serialize)]
struct Question {
    id: String,
    label: String,
    options: Vec<String>,
    other: bool,
    secret: bool,
}

#[derive(Deserialize, Serialize)]
pub(crate) struct Decision {
    id: String,
    accept: bool,
    #[serde(default)]
    answers: BTreeMap<String, String>,
}

#[derive(Deserialize, Serialize)]
pub(crate) struct InterventionRequest {
    tab: String,
    work: String,
    #[serde(default)]
    thread: Option<String>,
    intervention: Intervention,
}

pub(crate) struct Workspace {
    interrupts: BTreeMap<String, String>,
    host_interrupt: bool,
    journal: Option<PathBuf>,
    saved: Vec<checkpoint::Receipt>,
    tabs: BTreeMap<String, Tab>,
    host_seen: u64,
    host_id: String,
    generation: String,
    host_projects: Vec<String>,
    host_github_origins: Vec<crate::github::project_hub::LocalProject>,
    host_github_cli: bool,
    host_attachments: bool,
    host_native_images: bool,
    host_claude_image_pilot: bool,
    host_skills: bool,
    host_banked_resets: bool,
    host_effort: bool,
    host_team: bool,
    host_team_roster: crate::team::Roster,
    skill_requests: skills::Requests,
    reset_requests: resets::Requests,
    effort_requests: effort::Requests,
}

impl Default for Workspace {
    fn default() -> Self {
        Self {
            interrupts: BTreeMap::new(),
            host_interrupt: false,
            journal: None,
            saved: Vec::new(),
            tabs: BTreeMap::new(),
            host_seen: 0,
            host_id: String::new(),
            generation: unique_id(),
            host_projects: Vec::new(),
            host_github_origins: Vec::new(),
            host_github_cli: false,
            host_attachments: false,
            host_native_images: false,
            host_claude_image_pilot: false,
            host_skills: false,
            host_banked_resets: false,
            host_effort: false,
            host_team: false,
            host_team_roster: Default::default(),
            skill_requests: skills::Requests::default(),
            reset_requests: resets::Requests::default(),
            effort_requests: effort::Requests::default(),
        }
    }
}

impl Workspace {
    pub(crate) fn has_pending(&self) -> bool {
        self.tabs.values().any(|tab| tab.origin.is_none() && (tab.running.is_some() || !tab.queued.is_empty()))
    }

    pub(crate) fn accepts_team(&self, app: &App) -> bool {
        !app.config.docker || self.ready(app) && self.host_team
    }

    pub(crate) fn host_team_roster(&self, app: &App) -> crate::team::Roster {
        if self.accepts_team(app) { self.host_team_roster.clone() } else { Default::default() }
    }

    pub(crate) fn catalog(&self, config: &Config) -> (Option<String>, Vec<String>) {
        if config.docker {
            let folders = if self.host_seen == 0 {
                project_association::configured_folders()
            } else {
                self.host_projects.clone()
            };
            return (project_association::observed_root(), folders);
        }
        let root = project_association::local_root();
        (
            root.as_deref().map(display_path),
            root.as_deref()
                .map(project_association::folders)
                .unwrap_or_default(),
        )
    }

    pub(crate) fn github_origins(&self) -> Vec<crate::github::project_hub::LocalProject> {
        if self.host_seen != 0 && now().saturating_sub(self.host_seen) < 10_000 {
            self.host_github_origins.clone()
        } else {
            Vec::new()
        }
    }

    pub(crate) fn github_cli(&self) -> bool {
        self.host_github_cli
    }

    fn ready(&self, app: &App) -> bool {
        app.config.messages
            && if app.config.docker {
                self.host_seen != 0 && now().saturating_sub(self.host_seen) < 10_000
            } else {
                app.config.codex_bin.is_some()
            }
    }

    fn accepts_attachments(&self, app: &App) -> bool {
        self.ready(app) && (!app.config.docker || self.host_attachments)
    }

    fn chat_tab(&self, thread: &str, pilot: bool) -> Option<&Tab> {
        self.tabs.values().find(|tab| tab.claude_pilot == pilot && tab.thread.as_deref() == Some(thread) && tab.status != "closing")
    }

    pub(crate) fn project_for_cwd(&self, app: &App, cwd: &str) -> Option<String> {
        let (root, projects) = self.catalog(&app.config);
        let root = root?;
        if project_association::path_eq(cwd, &root) {
            return Some(project_association::ROOT_PROJECT.to_owned());
        }
        projects
            .into_iter()
            .filter(|name| !name.contains('/'))
            .find(|name| project_association::path_eq(cwd, &project_association::absolute(&root, name)))
    }

    pub(crate) fn chat_image_limit(&self, app: &App, thread: &str, external_cwd: Option<&str>) -> Option<usize> {
        if !self.accepts_attachments(app) {
            return None;
        }
        let managed = self.chat_tab(thread, false).is_some();
        let adoptable = valid_thread(thread)
            && external_cwd.and_then(|cwd| self.project_for_cwd(app, cwd)).is_some();
        if !managed && !adoptable {
            return None;
        }
        Some(if app.config.docker && !self.host_native_images {
            // Older helpers cap a whole poll response. Only hand out one job per poll.
            (LEGACY_POLL_BYTES - 1024 * 1024) / 4 * 3
        } else {
            MAX_SESSION_FILE_BYTES
        })
    }

    fn accepts_claude_pilot(&self, app: &App) -> bool {
        self.ready(app) && if app.config.docker { self.host_claude_image_pilot }
        else { claude_pilot::available(app.config.claude_bin.as_deref()) }
    }

    pub(crate) fn pilot_image_limit(&self, app: &App, thread: &str) -> Option<usize> {
        (self.accepts_claude_pilot(app) && self.chat_tab(thread, true).is_some()).then_some(MAX_SESSION_FILE_BYTES)
    }

    pub(crate) fn owns_claude_pilot(&self, thread: &str) -> bool {
        self.chat_tab(thread, true).is_some()
    }

    /// Keep a pilot selectable between CLI turns without adopting any unowned Claude session.
    pub(crate) fn project_claude_pilots(&self, sessions: &mut [crate::sources::Session]) {
        use crate::config::Provider;
        for tab in self.tabs.values().filter(|tab| tab.claude_pilot && tab.status != "closing") {
            let Some(thread) = tab.thread.as_deref() else { continue };
            let mut matching = sessions.iter_mut().filter(|s| s.provider == Provider::Claude && s.id == thread
                && s.data.parent.is_none() && !s.data.cwd.is_empty());
            if let Some(session) = matching.next() && matching.next().is_none() {
                session.agent = Some(format!("{}:{}", session.account, session.id));
                session.data.status = if tab.running.is_some() { "working" } else { "idle" };
            }
        }
    }

    pub(crate) fn chat_image_receipt(&self, id: &str) -> Option<Value> {
        let (prefix, id) = id.strip_prefix("native-codex-").map(|id| ("native-codex-", id))
            .or_else(|| id.strip_prefix("native-claude-").map(|id| ("native-claude-", id)))?;
        self.tabs.values().find_map(|tab| {
            let message = tab.messages.iter().find(|message| message.id == id)?;
            let (agent, at) = message.chat_receipt.as_ref()?;
            let status = if message.failed { "failed" } else if message.queued { "queued" } else { "delivered" };
            let mut receipt = json!({"id":format!("{prefix}{id}"),"agentId":agent,
                "status":status,"createdAt":at,"updatedAt":now()});
            if message.failed {
                receipt["error"] = json!(tab.error.as_deref().unwrap_or("The session did not take the message."));
            }
            Some(receipt)
        })
    }

    fn accepts_skills(&self, app: &App) -> bool {
        self.ready(app) && (!app.config.docker || self.host_skills)
    }

    fn accepts_effort(&self, app: &App) -> bool {
        self.ready(app) && (!app.config.docker || self.host_effort)
    }

    fn expire(&mut self) {
        let at = now();
        self.tabs.retain(|_, tab| {
            if tab
                .queued
                .front()
                .filter(|_| tab.running.is_none())
                .is_some_and(|work| at.saturating_sub(work.queued_at) > 15_000)
            {
                if tab.status == "closing" {
                    return false;
                }
                tab.fail_queue();
                tab.status = "idle";
                tab.error = Some("The Codex helper did not receive the request.".into());
            }
            true
        });
    }

    // Only a successful host poll can contradict ownership. Silence is not an exit.
    fn reconcile(&mut self, active: &[String], at: u64) {
        self.tabs.retain(|_, tab| {
            if let Some((id, since)) = &tab.running
                && !active.contains(id)
                && at.saturating_sub(*since) > START_GRACE_MS
            {
                if tab.status == "closing" {
                    return false;
                }
                if let Some((id, _)) = tab.running.take()
                    && let Some(message) = tab.messages.iter_mut().find(|message| message.id == id)
                {
                    message.failed = true;
                }
                tab.fail_queue();
                tab.intervention = None;
                tab.decision = None;
                tab.status = "idle";
                tab.error = Some("The Codex helper lost track of the request. Check the session before resuming.".into());
            }
            true
        });
    }

    fn take(tab: &mut Tab) -> Option<Work> {
        if tab.running.is_some() {
            return None;
        }
        let mut work = tab.queued.pop_front()?;
        work.thread.clone_from(&tab.thread);
        if let Some(message) = tab
            .messages
            .iter_mut()
            .find(|message| message.id == work.id)
        {
            message.queued = false;
            tab.messages_revision += 1;
        }
        tab.running = Some((work.id.clone(), now()));
        if work.prompt.is_some() {
            tab.status = "working";
        }
        Some(work)
    }

    fn started(&mut self, body: Started) {
        if valid_thread(&body.thread)
            && let Some(tab) = self.tabs.get_mut(&body.tab)
            && tab.thread.as_ref().is_none_or(|known| known == &body.thread)
            && tab.running.as_ref().is_some_and(|(id, _)| id == &body.work)
        {
            if tab.thread.is_none() {
                tab.thread = Some(body.thread);
                self.checkpoint();
            }
        }
    }

    fn complete(&mut self, completion: Completion, app: &App) -> Option<Work> {
        let next = self.finish(completion, app);
        self.checkpoint();
        next
    }

    fn finish(&mut self, completion: Completion, app: &App) -> Option<Work> {
        let Some(tab) = self.tabs.get_mut(&completion.tab).filter(|tab| {
            tab.running
                .as_ref()
                .is_some_and(|(id, _)| *id == completion.id)
        }) else {
            return None;
        };
        if tab.status == "closing" {
            if let Some(origin) = tab.origin.as_ref().filter(|origin| origin.kind == "dot") {
                crate::dot::record_tab(app, &origin.request_id, &completion.tab, None);
            }
            self.tabs.remove(&completion.tab);
            return None;
        }
        let interrupted = self.interrupts.remove(&completion.tab).is_some();
        tab.running = None;
        tab.intervention = None;
        tab.decision = None;
        tab.status = "idle";
        let result = completion.result;
        if let Some(thread) = result.thread.filter(|thread| valid_thread(thread)) {
            tab.thread = Some(thread);
        }
        if let Some(text) = result.reply.filter(|text| !text.is_empty()) {
            tab.messages_revision += 1;
            let position = tab
                .messages
                .iter()
                .position(|message| message.queued)
                .unwrap_or(tab.messages.len());
            tab.messages.insert(
                position,
                Message {
                    id: unique_id(),
                    role: "assistant",
                    text: bounded(text, MAX_REPLY),
                    attachments: Vec::new(),
                    queued: false,
                    failed: false,
                    chat_receipt: None,
                },
            );
        }
        tab.error = result.error.map(|text| bounded(text, 512));
        if let Some(origin) = tab.origin.as_ref().filter(|origin| origin.kind == "dot") {
            // Record the result before the next queued turn can change the visible tab.
            crate::dot::record_tab(app, &origin.request_id, &completion.tab, Some(dot_tab_state(tab)));
        }
        if tab.error.is_some() {
            if let Some(message) = tab
                .messages
                .iter_mut()
                .find(|message| message.id == completion.id)
            {
                message.failed = true;
            }
            tab.fail_queue();
            return None;
        }
        if interrupted && !tab.queued.is_empty() {
            tab.error = Some("The original turn completed before interruption. Review the queued messages.".into());
            tab.fail_queue();
            return None;
        }
        if let Some(next) = tab.queued.front_mut() {
            next.queued_at = now();
            tab.status = "queued";
        }
        if app.config.docker { None } else { Self::take(tab) }
    }
}

impl Tab {
    fn fail_queue(&mut self) {
        self.messages_revision += 1;
        self.queued.clear();
        for message in self.messages.iter_mut().filter(|message| message.queued) {
            message.queued = false;
            message.failed = true;
        }
    }
}

#[derive(Clone, Deserialize, Serialize)]
struct AttachmentLabel {
    id: String,
    name: String,
}

#[derive(Clone, Deserialize, Serialize)]
struct Attachment {
    #[serde(flatten)]
    label: AttachmentLabel,
    data: String,
}

#[derive(Deserialize)]
pub(crate) struct Start {
    #[serde(default, rename = "receptionNotes")]
    reception_notes: bool,
    project: String,
    text: Option<String>,
    #[serde(default)]
    effort: Option<effort::Effort>,
    #[serde(default)]
    settings: Option<Value>,
    #[serde(default)]
    attachments: Vec<Attachment>,
    #[serde(default)]
    skills: Vec<skills::SkillId>,
}

#[derive(Deserialize)]
pub(crate) struct Prompt {
    text: String,
    #[serde(default)]
    attachments: Vec<Attachment>,
    #[serde(default)]
    skills: Vec<skills::SkillId>,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ModelSelection {
    model: Option<String>,
    effort: Option<effort::Effort>,
}

fn valid_model(model: &str) -> bool {
    !model.is_empty() && model.len() <= 128 && model.as_bytes()[0].is_ascii_alphanumeric()
        && model.bytes().all(|ch| ch.is_ascii_alphanumeric() || b"-_.:/".contains(&ch))
}

impl ModelSelection {
    pub(crate) fn parse(value: Option<&Value>) -> Result<Option<Self>, ApiError> {
        let Some(value) = value else { return Ok(None) };
        let selection: Self = serde_json::from_value(value.clone()).map_err(|_| bad_input())?;
        if selection.model.as_deref().is_some_and(|model| !valid_model(model))
            || (selection.effort.is_some() && selection.model.is_none()) {
            return Err(bad_input());
        }
        Ok((selection.effort.is_some() || selection.model.is_some()).then_some(selection))
    }
}

pub(crate) fn model_selection_unavailable() -> ApiError {
    error(StatusCode::CONFLICT, "Model selection is unavailable for this session.")
}

pub(crate) fn claude_models() -> Vec<effort::Model> {
    claude_pilot::models()
}

pub(crate) fn valid_claude_selection(settings: &ModelSelection) -> bool {
    claude_pilot::valid_selection(settings)
}

pub(crate) async fn turn_options(
    app: &Arc<App>,
    thread: &str,
    pilot: bool,
    external_cwd: Option<&str>,
) -> ApiResult {
    let project = {
        let workspace = app.codex_workspace.lock().expect("project sessions");
        if pilot {
            let _tab = workspace.chat_tab(thread, true).ok_or_else(not_found)?;
            if workspace.accepts_claude_pilot(app) {
                return Ok(Json(json!({"models":claude_pilot::models(),"levels":[]})));
            }
            return Err(model_selection_unavailable());
        }
        if !workspace.accepts_effort(app) {
            return Err(model_selection_unavailable());
        }
        if let Some(tab) = workspace.chat_tab(thread, false) {
            tab.project.clone()
        } else if valid_thread(thread)
            && let Some(project) = external_cwd.and_then(|cwd| workspace.project_for_cwd(app, cwd))
        {
            project
        } else {
            return Err(not_found());
        }
    };
    Ok(Json(json!(effort::list_for_project(app, &project).await?)))
}

fn known_project(app: &App, workspace: &Workspace, project: &str) -> bool {
    if project == project_association::ROOT_PROJECT {
        return workspace.catalog(&app.config).0.is_some();
    }
    if !project_association::valid_project(project) {
        return false;
    }
    if app.config.docker {
        workspace.host_projects.iter().any(|name| name == project)
    } else {
        let (_, projects) = workspace.catalog(&app.config);
        projects.iter().any(|name| name == project)
    }
}

pub(crate) async fn list(State(app): State<Arc<App>>) -> ApiResult {
    let mut workspace = app.codex_workspace.lock().expect("codex workspace");
    workspace.expire();
    let (root, mut projects) = workspace.catalog(&app.config);
    projects.retain(|name| !name.contains('/'));
    Ok(Json(
        json!({"root":root, "projects":projects, "ready":workspace.ready(&app), "attachments":workspace.accepts_attachments(&app),
            "tabs":workspace.tabs.values().collect::<Vec<_>>()}),
    ))
}

pub(crate) async fn overview(State(app): State<Arc<App>>) -> ApiResult {
    let mut workspace = app.codex_workspace.lock().expect("codex workspace");
    workspace.expire();
    let (root, mut projects) = workspace.catalog(&app.config);
    projects.retain(|name| !name.contains('/'));
    let tabs: Vec<_> = workspace.tabs.values().map(|tab| json!({
        "id": tab.id,
        "project": tab.project,
        "thread": tab.thread,
        "claudeImagePilot": tab.claude_pilot,
        "status": tab.status,
        "error": tab.error,
        "intervention": tab.intervention,
        "interrupted": workspace.previous(tab),
        "workId": tab.running.as_ref().map(|(id, _)| id),
        "startedAt": tab.running.as_ref().map(|(_, at)| at),
        "canInterrupt": !tab.claude_pilot && tab.status == "working" && tab.thread.is_some()
            && (!app.config.docker || workspace.host_interrupt),
        "interruptPending": tab.running.as_ref().is_some_and(|(id, _)| workspace.interrupts.get(&tab.id) == Some(id)),
        "revision": tab.messages_revision,
        "origin": tab.origin,
        "attachmentIds": tab.messages.iter().flat_map(|message| {
            message.attachments.iter().map(|attachment| &attachment.id)
        }).collect::<Vec<_>>(),
    })).collect();
    let antigravity_ready = app.acp.is_some()
        || (app.config.docker && app.jobs.lock().expect("jobs lock").antigravity_host_ready(now()));
    let antigravity_models = antigravity_ready.then(|| {
        match crate::antigravity::cached_models(&app.config) {
            Some((catalog, fresh)) => {
                if !fresh
                    && let Some(engine) = &app.acp
                {
                    crate::antigravity::spawn_models_refresh(engine.bin().to_path_buf());
                }
                Some(catalog)
            }
            None => {
                if let Some(engine) = &app.acp {
                    crate::antigravity::spawn_models_refresh(engine.bin().to_path_buf());
                }
                None
            }
        }
    }).flatten();
    Ok(Json(json!({"root": root, "projects": projects, "ready": workspace.ready(&app),
        "attachments": workspace.accepts_attachments(&app), "effort": workspace.accepts_effort(&app),
        "claudeImagePilot": workspace.accepts_claude_pilot(&app),
        "claudeTeamNative": app.config.spawn && workspace.accepts_team(&app),
        "claudeModels": (workspace.accepts_claude_pilot(&app) || app.config.spawn && workspace.accepts_team(&app)).then(claude_pilot::models),
        "antigravityModels": antigravity_models,
        "claudeImages": app.jobs.lock().expect("jobs lock").claude_images_ready(&app.config, now()), "tabs": tabs})))
}

pub(crate) async fn conversation(State(app): State<Arc<App>>, Path(id): Path<String>) -> ApiResult {
    let mut workspace = app.codex_workspace.lock().expect("codex workspace");
    workspace.expire();
    let tab = workspace.tabs.get(&id).ok_or_else(not_found)?;
    let mut messages = json!(tab.messages);
    for message in messages.as_array_mut().into_iter().flatten() {
        if let Some(raw) = message["text"].as_str() { message["text"] = json!(crate::reception::display_text(raw)); }
    }
    Ok(Json(json!({"revision": tab.messages_revision, "messages": messages})))
}

pub(crate) async fn start(State(app): State<Arc<App>>, remote: Option<Extension<crate::remote::Access>>, Json(mut body): Json<Start>) -> ApiResult {
    let owner = crate::remote::Access::owner(remote.as_deref());
    body.reception_notes &= owner;
    let team = crate::team::session(&app, crate::team::Engine::Codex, owner)?;
    let id = open_tab_with_team(app, body, None, team)?;
    Ok(Json(json!({"id": id})))
}

pub(crate) async fn start_claude_pilot(State(app): State<Arc<App>>, remote: Option<Extension<crate::remote::Access>>, Json(body): Json<Value>) -> ApiResult {
    if crate::team::session(&app, crate::team::Engine::Claude, crate::remote::Access::owner(remote.as_deref()))?.is_some() {
        return Err(error(StatusCode::SERVICE_UNAVAILABLE, crate::team::UNAVAILABLE));
    }
    let project = body["project"].as_str().ok_or_else(bad_input)?.to_owned();
    let images = crate::messages::images::parse(body.get("images"))?;
    let settings = ModelSelection::parse(body.get("settings"))?;
    if settings.as_ref().is_some_and(|settings| !claude_pilot::valid_selection(settings)) {
        return Err(bad_input());
    }
    let text = body["text"].as_str().map(str::trim).unwrap_or_default();
    if images.is_empty() && text.is_empty() || text.encode_utf16().count() > 20_000 || text.contains('\0') {
        return Err(bad_input());
    }
    let note_prompt = crate::reception::requested(&app, remote.as_deref(), body["receptionNotes"] == true, text);
    let text = note_prompt.as_deref().unwrap_or(text);
    let (id, work) = {
        let mut workspace = app.codex_workspace.lock().expect("project sessions");
        workspace.expire();
        if !workspace.accepts_claude_pilot(&app) {
            return Err(error(StatusCode::SERVICE_UNAVAILABLE, "Claude image pilot is not available on this computer."));
        }
        if !known_project(&app, &workspace, &project) { return Err(not_found()); }
        let id = unique_id();
        let mut tab = Tab {
            id: id.clone(), project, thread: None, claude_pilot: true, effort: None,
            team: None,
            messages: Vec::new(), messages_revision: 0, status: "idle", error: None,
            intervention: None, decision: None, queued: VecDeque::new(), running: None, origin: None,
        };
        let turn = Prompt { text: text.to_owned(), attachments: claude_pilot::attachments(images), skills: Vec::new() };
        let work = queue_with_selection(&mut tab, id.clone(), Some(turn), app.config.docker, settings);
        workspace.tabs.insert(id.clone(), tab);
        workspace.checkpoint();
        (id, work)
    };
    run_local(app, work);
    Ok(Json(json!({"id":id})))
}

/// Opens a Project Center tab for a request that came from outside the office, such as a Dot.
pub(crate) fn start_for(app: Arc<App>, project: &str, text: &str, origin: Origin) -> Result<String, ApiError> {
    let body = Start {
        reception_notes: false,
        project: project.to_owned(),
        text: Some(text.to_owned()),
        effort: None,
        settings: None,
        attachments: Vec::new(),
        skills: Vec::new(),
    };
    open_tab(app, body, Some(origin))
}

/// Top-level projects in the host catalog that a tab can open in.
pub(crate) fn projects(app: &App) -> Option<Vec<String>> {
    let workspace = app.codex_workspace.lock().expect("codex workspace");
    if !workspace.ready(app) {
        return None;
    }
    let (_, mut projects) = workspace.catalog(&app.config);
    projects.retain(|name| !name.contains('/') && known_project(app, &workspace, name));
    Some(projects)
}

pub(crate) fn intelligence_folder(app: &App, project: &str) -> Option<String> {
    let workspace = app.codex_workspace.lock().expect("codex workspace");
    if project == project_association::ROOT_PROJECT || !known_project(app, &workspace, project) {
        return None;
    }
    let (root, _) = workspace.catalog(&app.config);
    root.map(|root| project_association::absolute(&root, project))
}

pub(crate) fn intelligence_projects(app: &App) -> Vec<String> {
    let workspace = app.codex_workspace.lock().expect("codex workspace");
    let (_, mut projects) = workspace.catalog(&app.config);
    projects.retain(|project| project != project_association::ROOT_PROJECT && known_project(app, &workspace, project));
    projects
}

pub(crate) fn intelligence_codex_ready(app: &App) -> bool {
    app.codex_workspace.lock().expect("codex workspace").ready(app)
}

pub(crate) fn intelligence_start(app: Arc<App>, project: &str, text: String, settings: Option<Value>) -> Result<String, ApiError> {
    open_tab_with_team(app, Start {
        reception_notes: false, project: project.to_owned(), text: Some(text), effort: None,
        settings, attachments: Vec::new(), skills: Vec::new(),
    }, None, None)
}

pub(crate) fn intelligence_thread(app: &App, id: &str) -> Option<(Option<String>, Option<String>, bool)> {
    let workspace = app.codex_workspace.lock().expect("codex workspace");
    let tab = workspace.tabs.get(id)?;
    (!tab.claude_pilot).then(|| (tab.thread.clone(), tab.error.clone(), tab.running.is_some()))
}

pub(crate) fn sync_dot_tab(app: &App, request: &str, id: &str) {
    let mut workspace = app.codex_workspace.lock().expect("codex workspace");
    workspace.expire();
    crate::dot::record_tab(app, request, id, workspace.tabs.get(id).map(dot_tab_state));
}

fn dot_tab_state(tab: &Tab) -> TabState {
    TabState {
        thread: tab.thread.clone(),
        status: tab.status,
        error: tab.error.clone(),
        reply: tab
            .messages
            .iter()
            .rev()
            .find(|message| message.role == "assistant")
            .map(|message| message.text.clone()),
    }
}

fn open_tab(app: Arc<App>, body: Start, origin: Option<Origin>) -> Result<String, ApiError> {
    open_tab_with_team(app, body, origin, None)
}

fn open_tab_with_team(app: Arc<App>, body: Start, origin: Option<Origin>, team: Option<crate::team::SessionTeam>) -> Result<String, ApiError> {
    let settings = ModelSelection::parse(body.settings.as_ref())?;
    let prompt = if body.text.is_some() || !body.attachments.is_empty() || !body.skills.is_empty() {
        let mut prompt = valid_prompt(body.text.as_deref().unwrap_or_default(), body.attachments, body.skills)?;
        if prompt.skills.is_empty() && let Some(text) = crate::reception::requested(&app, None, body.reception_notes, &prompt.text) { prompt.text = text; }
        Some(prompt)
    } else {
        None
    };
    if settings.is_some() && (prompt.is_none() || body.effort.is_some()) {
        return Err(bad_input());
    }
    let mut workspace = app.codex_workspace.lock().expect("codex workspace");
    workspace.expire();
    if !workspace.ready(&app) {
        return Err(unavailable());
    }
    if team.is_some() && !workspace.accepts_team(&app) {
        return Err(error(StatusCode::SERVICE_UNAVAILABLE, crate::team::UNAVAILABLE));
    }
    if (body.effort.is_some() || settings.is_some()) && !workspace.accepts_effort(&app) {
        return Err(error(StatusCode::SERVICE_UNAVAILABLE, "The Codex helper does not support reasoning levels yet."));
    }
    if prompt
        .as_ref()
        .is_some_and(|prompt| !prompt.attachments.is_empty())
        && !workspace.accepts_attachments(&app)
    {
        return Err(attachments_unavailable());
    }
    if prompt
        .as_ref()
        .is_some_and(|prompt| !prompt.skills.is_empty())
        && !workspace.accepts_skills(&app)
    {
        return Err(skills::unavailable());
    }
    if !known_project(&app, &workspace, &body.project) {
        return Err(not_found());
    }
    let id = unique_id();
    let mut tab = Tab {
        id: id.clone(),
        project: body.project,
        thread: None,
        claude_pilot: false,
        team,
        effort: body.effort,
        messages: Vec::new(),
        messages_revision: 0,
        status: "idle",
        error: None,
        queued: VecDeque::new(),
        running: None,
        intervention: None,
        decision: None,
        origin,
    };
    let work = prompt.and_then(|prompt| {
        queue_with_selection(&mut tab, id.clone(), Some(prompt), app.config.docker, settings)
    });
    if let Some(origin) = tab.origin.as_ref().filter(|origin| origin.kind == "dot") {
        crate::dot::bind_tab(&app, &origin.request_id, &id)?;
    }
    workspace.tabs.insert(id.clone(), tab);
    workspace.checkpoint();
    drop(workspace);
    run_local(app, work);
    Ok(id)
}

pub(crate) async fn send(
    State(app): State<Arc<App>>,
    Path(tab): Path<String>,
    Json(body): Json<Prompt>,
) -> ApiResult {
    dispatch(
        app,
        tab,
        Some(valid_prompt(&body.text, body.attachments, body.skills)?),
    )
}

pub(crate) fn send_chat_images(
    app: Arc<App>,
    agent: String,
    thread: &str,
    text: &str,
    images: Vec<crate::messages::images::Image>,
    external_cwd: Option<&str>,
    external_busy: bool,
) -> ApiResult {
    send_managed_message(app, agent, thread, text, images, false, None, external_cwd, external_busy)
}

pub(crate) fn send_managed_message(
    app: Arc<App>,
    agent: String,
    thread: &str,
    text: &str,
    images: Vec<crate::messages::images::Image>,
    pilot: bool,
    settings: Option<ModelSelection>,
    external_cwd: Option<&str>,
    external_busy: bool,
) -> ApiResult {
    let (receipt, local) = {
        let mut workspace = app.codex_workspace.lock().expect("codex workspace");
        workspace.expire();
        if settings.is_some() && (if pilot { !workspace.accepts_claude_pilot(&app) } else { !workspace.accepts_effort(&app) }) {
            return Err(model_selection_unavailable());
        }
        if let Some(settings) = &settings && pilot && !claude_pilot::valid_selection(settings) {
            return Err(model_selection_unavailable());
        }
        let limit = if images.is_empty() && settings.is_some() { Some(0) }
            else if pilot { workspace.pilot_image_limit(&app, thread) }
            else { workspace.chat_image_limit(&app, thread, external_cwd) }.ok_or_else(crate::messages::images_unavailable)?;
        // The input has already been decoded and checked. Compare the encoded size without re-decoding.
        if images.iter().map(|image| image.data.len() / 4 * 3 - image.data.bytes().rev().take_while(|byte| *byte == b'=').count()).sum::<usize>() > limit {
            return Err(crate::messages::images::too_large());
        }
        let id = match workspace.chat_tab(thread, pilot).map(|tab| tab.id.clone()) {
            Some(id) => id,
            None if !pilot && valid_thread(thread) => {
                if external_busy {
                    return Err(error(
                        StatusCode::CONFLICT,
                        "Wait for the current Codex turn to finish before sending images or changing model.",
                    ));
                }
                let project = external_cwd
                    .and_then(|cwd| workspace.project_for_cwd(&app, cwd))
                    .ok_or_else(|| {
                        if images.is_empty() {
                            model_selection_unavailable()
                        } else {
                            crate::messages::images_unavailable()
                        }
                    })?;
                let id = unique_id();
                let tab = Tab {
                    id: id.clone(),
                    project,
                    thread: Some(thread.to_owned()),
                    claude_pilot: false,
                    team: None,
                    effort: None,
                    messages: Vec::new(),
                    messages_revision: 0,
                    status: "idle",
                    error: None,
                    queued: VecDeque::new(),
                    running: None,
                    intervention: None,
                    decision: None,
                    origin: None,
                };
                workspace.tabs.insert(id.clone(), tab);
                id
            }
            None => return Err(model_selection_unavailable()),
        };
        let tab = workspace.tabs.get_mut(&id).expect("matched managed tab");
        if tab.queued.len() >= MAX_WAITING {
            return Err(error(StatusCode::TOO_MANY_REQUESTS, "The queue for this session is full."));
        }
        let attachments = images.into_iter().enumerate().map(|(index, image)| Attachment {
            label: AttachmentLabel { id: unique_id(), name: format!("image-{}.{}", index + 1, image.extension) },
            data: image.data,
        }).collect();
        let prompt = Prompt { text: text.trim().to_owned(), attachments, skills: Vec::new() };
        let local = queue_with_selection(tab, id, Some(prompt), app.config.docker, settings);
        let message = tab.messages.last_mut().expect("queued chat image turn");
        let key = if pilot { format!("native-claude-{}", message.id) } else { format!("native-codex-{}", message.id) };
        message.chat_receipt = Some((agent, now()));
        workspace.checkpoint();
        (workspace.chat_image_receipt(&key).expect("new receipt"), local)
    };
    run_local(app, local);
    Ok(Json(receipt))
}

fn valid_prompt(
    text: &str,
    attachments: Vec<Attachment>,
    skills: Vec<skills::SkillId>,
) -> Result<Prompt, ApiError> {
    let text = text.trim();
    if (text.is_empty() && attachments.is_empty())
        || text.len() > MAX_PROMPT
        || text.contains('\0')
        || attachments.len() > MAX_FILES
        || !skills::valid_selection(&skills)
    {
        return Err(bad_input());
    }
    let mut bytes = 0;
    for attachment in &attachments {
        let label = &attachment.label;
        if !valid_thread(&label.id)
            || label.name.trim().is_empty()
            || label.name.len() > 255
            || label.name.chars().any(char::is_control)
            || label.name.contains(['/', '\\'])
            || attachment.data.len() > MAX_FILE_BYTES.div_ceil(3) * 4
        {
            return Err(bad_input());
        }
        bytes += STANDARD
            .decode(&attachment.data)
            .map_err(|_| bad_input())?
            .len();
        if bytes > MAX_FILE_BYTES {
            return Err(error(
                StatusCode::PAYLOAD_TOO_LARGE,
                "Attachments exceed the 4 MB total limit.",
            ));
        }
    }
    Ok(Prompt {
        text: text.to_owned(),
        attachments,
        skills,
    })
}

pub(crate) async fn close(State(app): State<Arc<App>>, Path(tab): Path<String>) -> ApiResult {
    dispatch(app, tab, None)
}

#[derive(Deserialize)]
pub(crate) struct Interrupt {
    work: String,
    thread: String,
}

pub(crate) async fn interrupt(
    State(app): State<Arc<App>>,
    Path(id): Path<String>,
    Json(body): Json<Interrupt>,
) -> ApiResult {
    let mut workspace = app.codex_workspace.lock().expect("codex workspace");
    let tab = workspace.tabs.get(&id).ok_or_else(not_found)?;
    if tab.claude_pilot || tab.status != "working" || tab.thread.as_ref() != Some(&body.thread)
        || !tab.running.as_ref().is_some_and(|(work, _)| work == &body.work)
        || !(if app.config.docker { workspace.host_interrupt } else { app.codex_processes.interrupt(&body.work) })
    {
        return Err(error(StatusCode::CONFLICT, "This turn is no longer available for interruption."));
    }
    workspace.interrupts.insert(id, body.work);
    Ok(Json(json!({"ok":true})))
}

pub(crate) async fn decide(
    State(app): State<Arc<App>>,
    Path(id): Path<String>,
    Json(body): Json<Decision>,
) -> ApiResult {
    let mut workspace = app.codex_workspace.lock().expect("codex workspace");
    let tab = workspace.tabs.get_mut(&id).ok_or_else(not_found)?;
    let request = tab
        .intervention
        .as_ref()
        .filter(|request| request.id == body.id && request.expires_at > now())
        .ok_or_else(|| {
            error(
                StatusCode::CONFLICT,
                "This request was already answered or has expired.",
            )
        })?;
    if body.accept
        && (body.answers.len() != request.questions.len()
            || request.questions.iter().any(|question| {
                !body.answers.get(&question.id).is_some_and(|answer| {
                    !answer.trim().is_empty()
                        && answer.len() <= 4000
                        && (question.other
                            || question.options.is_empty()
                            || question.options.contains(answer))
                })
            }))
    {
        return Err(bad_input());
    }
    let decision = tab.decision.take().ok_or_else(not_found)?;
    let journal_kind = match (request.title.as_str() == "Codex asked a question", body.accept) {
        (false, true) => "Approval confirmed",
        (false, false) => "Denial confirmed",
        (true, true) => "Response received",
        (true, false) => "Question dismissed",
    };
    let journal_entry = tab.thread.as_ref().map(|thread| {
        (thread.clone(), tab.project.clone(), body.id.clone(), now())
    });
    tab.intervention = None;
    tab.status = "working";
    decision
        .send(body)
        .map_err(|_| error(StatusCode::CONFLICT, "This request has expired."))?;
    drop(workspace);
    if let Some((thread, project, request, at)) = journal_entry {
        app.bitbuddies_office().record_codex_decision(&thread, project, request, journal_kind, at);
    }
    Ok(Json(json!({"ok": true})))
}

fn unavailable() -> ApiError {
    error(
        StatusCode::SERVICE_UNAVAILABLE,
        "Codex is not available on this computer yet.",
    )
}

fn attachments_unavailable() -> ApiError {
    error(
        StatusCode::SERVICE_UNAVAILABLE,
        "The Codex helper does not support attachments yet.",
    )
}

fn dispatch(app: Arc<App>, id: String, prompt: Option<Prompt>) -> ApiResult {
    let local = {
        let mut workspace = app.codex_workspace.lock().expect("codex workspace");
        workspace.expire();
        let ready = workspace.ready(&app);
        let attachments = workspace.accepts_attachments(&app);
        let skills_available = workspace.accepts_skills(&app);
        let tab = workspace.tabs.get_mut(&id).ok_or_else(not_found)?;
        if tab.claude_pilot && prompt.is_some() {
            return Err(error(StatusCode::CONFLICT, "Use the chat center to continue the Claude image pilot."));
        }
        if tab.status == "closing" || (prompt.is_none() && tab.status != "idle") {
            return Err(error(
                StatusCode::CONFLICT,
                "This tab is still processing a request.",
            ));
        }
        if prompt.is_none() && tab.thread.is_none() && tab.messages.is_empty() {
            workspace.tabs.remove(&id);
            workspace.checkpoint();
            return Ok(Json(json!({"ok":true})));
        }
        if !ready {
            return Err(unavailable());
        }
        if prompt
            .as_ref()
            .is_some_and(|prompt| !prompt.attachments.is_empty())
            && !attachments
        {
            return Err(attachments_unavailable());
        }
        if prompt
            .as_ref()
            .is_some_and(|prompt| !prompt.skills.is_empty())
            && !skills_available
        {
            return Err(skills::unavailable());
        }
        if tab.queued.len() >= MAX_WAITING {
            return Err(error(
                StatusCode::TOO_MANY_REQUESTS,
                "The queue for this session is full.",
            ));
        }
        let local = queue(tab, id, prompt, app.config.docker);
        workspace.checkpoint();
        local
    };
    run_local(app, local);
    Ok(Json(json!({"ok":true})))
}

fn queue(tab: &mut Tab, id: String, prompt: Option<Prompt>, docker: bool) -> Option<Work> {
    queue_with_selection(tab, id, prompt, docker, None)
}

fn queue_with_selection(tab: &mut Tab, id: String, prompt: Option<Prompt>, docker: bool, settings: Option<ModelSelection>) -> Option<Work> {
    if tab.status == "idle" {
        tab.status = if prompt.is_some() {
            "queued"
        } else {
            "closing"
        };
        tab.error = None;
    }
    let work_id = unique_id();
    if let Some(prompt) = &prompt {
        tab.messages_revision += 1;
        if tab.messages.len() >= 60 {
            tab.messages.drain(..2);
        }
        tab.messages.push(Message {
            id: work_id.clone(),
            role: "user",
            text: prompt.text.clone(),
            attachments: prompt
                .attachments
                .iter()
                .map(|attachment| attachment.label.clone())
                .collect(),
            queued: true,
            failed: false,
            chat_receipt: None,
        });
    }
    let (prompt, attachments, skills) = prompt.map_or((None, Vec::new(), Vec::new()), |prompt| {
        (Some(prompt.text), prompt.attachments, prompt.skills)
    });
    tab.queued.push_back(Work {
        id: work_id,
        tab: id,
        project: tab.project.clone(),
        effort: if prompt.is_some() && settings.is_none() { tab.effort } else { None },
        settings,
        prompt,
        attachments,
        skills,
        thread: tab.thread.clone(),
        queued_at: now(),
        claude_pilot: tab.claude_pilot,
        team: tab.team.clone(),
    });
    if docker { None } else { Workspace::take(tab) }
}

fn run_local(app: Arc<App>, local: Option<Work>) {
    if local.is_some() {
        tokio::spawn(async move {
            let mut next = local;
            while let Some(work) = next {
                let reporter = Reporter::Local(Arc::downgrade(&app));
                let mut binary = app.config.codex_bin.as_deref();
                if let Some(candidate) = binary
                    && !crate::personal_executor::codex_available(candidate).await
                {
                    binary = None;
                }
                let completion = app
                    .codex_processes
                    .execute(binary, app.config.claude_bin.as_deref(), work, reporter)
                    .await;
                next = app
                    .codex_workspace
                    .lock()
                    .expect("codex workspace")
                    .complete(completion, &app);
            }
        });
    }
}

fn bridge_id<'a>(app: &App, headers: &'a HeaderMap) -> Result<&'a str, ApiError> {
    if app.config.docker
        && app.config.messages
        && !headers.contains_key(header::ORIGIN)
        && !headers.contains_key("sec-fetch-site")
        && let Some(id) = headers
            .get(BRIDGE_HEADER)
            .and_then(|header| header.to_str().ok())
            .filter(|id| !id.is_empty() && id.len() <= 128)
    {
        Ok(id)
    } else {
        Err(error(
            StatusCode::FORBIDDEN,
            "Access is restricted to the host helper.",
        ))
    }
}

fn bridge_conflict() -> ApiError {
    error(StatusCode::CONFLICT, "Another Codex helper is already connected.")
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HostProjects {
    #[serde(default)]
    started: Vec<Started>,
    #[serde(default)]
    interrupt: bool,
    active: Option<Vec<String>>,
    projects: Vec<String>,
    #[serde(default)]
    github_origins: Vec<crate::github::project_hub::LocalProject>,
    #[serde(default)]
    github_cli: bool,
    #[serde(default)]
    attachments: bool,
    #[serde(default)]
    native_images: bool,
    #[serde(default)]
    claude_image_pilot: bool,
    #[serde(default)]
    skills: bool,
    #[serde(default)]
    banked_resets: bool,
    #[serde(default)]
    effort: bool,
    #[serde(default)]
    team: bool,
    #[serde(default)]
    team_roster: crate::team::Roster,
}

pub(crate) async fn poll(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    Json(data): Json<HostProjects>,
) -> ApiResult {
    let id = bridge_id(&app, &headers)?;
    let mut projects: Vec<_> = data
        .projects
        .into_iter()
        .take(2048)
        .filter(|project| project_association::valid_project(project))
        .collect();
    projects.sort_unstable();
    projects.dedup();
    let github_origins = data.github_origins.into_iter()
        .take(crate::github::project_hub::MAX_ORIGINS)
        .filter(|origin| projects.binary_search(&origin.project).is_ok()
            && crate::github::project_hub::valid_repo(&origin.full_name))
        .collect();
    let (reply, changed) = {
        let mut workspace = app.codex_workspace.lock().expect("codex workspace");
        workspace.expire();
        if workspace.ready(&app) && workspace.host_id != id {
            return Err(bridge_conflict());
        }
        if let Some(active) = data.active {
            workspace.reconcile(&active, now());
        }
        for started in data.started {
            workspace.started(started);
        }
        workspace.host_interrupt = data.interrupt;
        let Workspace { interrupts, tabs, .. } = &mut *workspace;
        interrupts.retain(|id, work| tabs.get(id).and_then(|tab| tab.running.as_ref())
            .is_some_and(|(active, _)| active == work));
        workspace.host_id = id.to_owned();
        workspace.host_github_origins = github_origins;
        workspace.host_github_cli = data.github_cli;
        workspace.host_attachments = data.attachments;
        workspace.host_native_images = data.native_images;
        workspace.host_claude_image_pilot = data.claude_image_pilot;
        workspace.host_skills = data.skills;
        workspace.host_banked_resets = data.banked_resets;
        workspace.host_effort = data.effort;
        workspace.host_team = data.team;
        workspace.host_team_roster = data.team_roster.into_iter()
            .filter(|(_, choice)| choice.valid(crate::team::Engine::Codex)).collect();
        let changed = workspace.host_seen == 0 || workspace.host_projects != projects;
        if changed {
            workspace.host_projects = projects.clone();
        }
        workspace.host_seen = now();
        let work: Vec<_> = workspace
            .tabs
            .values_mut()
            .filter(|tab| !tab.claude_pilot || data.claude_image_pilot)
            .filter_map(Workspace::take)
            .take(1)
            .collect();
        workspace.checkpoint();
        let skill_requests = workspace.skill_requests.take_batch();
        let reset_requests = workspace.reset_requests.take_batch();
        let effort_requests = if data.effort { workspace.effort_requests.take_batch() } else { Vec::new() };
        (
            json!({
                "work": work,
                "interrupts": workspace.interrupts.values().collect::<Vec<_>>(),
                "generation": workspace.generation,
                "skillRequests": skill_requests,
                "resetRequests": reset_requests,
                "effortRequests": effort_requests,
            }),
            changed,
        )
    };
    if changed {
        app.bitbuddies_office().update_projects(projects);
    }
    Ok(Json(reply))
}

pub(crate) async fn ack(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    Json(body): Json<Completion>,
) -> ApiResult {
    let id = bridge_id(&app, &headers)?;
    let mut workspace = app.codex_workspace.lock().expect("codex workspace");
    if workspace.host_id != id {
        return Err(bridge_conflict());
    }
    workspace.complete(body, &app);
    Ok(Json(json!({"ok":true})))
}

pub(crate) async fn started_host(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    Json(body): Json<Started>,
) -> ApiResult {
    let id = bridge_id(&app, &headers)?;
    let mut workspace = app.codex_workspace.lock().expect("codex workspace");
    if workspace.host_id != id {
        return Err(bridge_conflict());
    }
    workspace.started(body);
    Ok(Json(json!({"ok":true})))
}

pub(crate) async fn ask_host(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    Json(body): Json<InterventionRequest>,
) -> ApiResult {
    let id = bridge_id(&app, &headers)?;
    if app.codex_workspace.lock().expect("codex workspace").host_id != id {
        return Err(bridge_conflict());
    }
    Ok(Json(json!(receive_decision(&app, body).await)))
}

pub(crate) async fn shell_host(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    Json(body): Json<ShellReport>,
) -> ApiResult {
    let id = bridge_id(&app, &headers)?;
    receive_shell(&app, body, Some(id))?;
    Ok(Json(json!({"ok":true})))
}

fn receive_shell(app: &App, body: ShellReport, host: Option<&str>) -> Result<(), ApiError> {
    if !valid_thread(&body.thread) || !body.signal.valid() {
        return Err(bad_input());
    }
    let workspace = app.codex_workspace.lock().expect("codex workspace");
    if host.is_some_and(|id| workspace.host_id != id) {
        return Err(bridge_conflict());
    }
    let tab = workspace.tabs.get(&body.tab).filter(|tab| {
        tab.thread.as_deref() == Some(body.thread.as_str())
            && tab.running.as_ref().is_some_and(|(id, _)| id == &body.work)
    });
    if tab.is_none() {
        return Err(not_found());
    }
    drop(workspace);
    app.bitbuddies_office().codex_signal(body.thread, body.signal);
    Ok(())
}

fn answer_budget(request: &Intervention) -> Duration {
    if request.questions.is_empty() { ANSWER_TIMEOUT } else { Duration::from_secs(24 * 3600) }
}

async fn receive_decision(app: &App, mut body: InterventionRequest) -> Option<Decision> {
    let budget = answer_budget(&body.intervention);
    body.intervention.expires_at = now() + budget.as_millis() as u64;
    let request_id = body.intervention.id.clone();
    let response = {
        let mut workspace = app.codex_workspace.lock().expect("codex workspace");
        let tab = workspace.tabs.get_mut(&body.tab).filter(|tab| {
            tab.status == "working" && tab.running.as_ref().is_some_and(|(id, _)| *id == body.work)
        })?;
        let (send, receive) = oneshot::channel();
        if let Some(thread) = body.thread.filter(|thread| valid_thread(thread)) {
            if tab.thread.as_ref().is_some_and(|known| known != &thread) {
                return None;
            }
            tab.thread = Some(thread);
        }
        tab.status = "waiting";
        tab.intervention = Some(body.intervention);
        tab.decision = Some(send);
        workspace.checkpoint();
        receive
    };
    let answer = tokio::time::timeout(budget, response)
        .await
        .ok()
        .and_then(Result::ok);
    let mut workspace = app.codex_workspace.lock().expect("codex workspace");
    if let Some(tab) = workspace.tabs.get_mut(&body.tab).filter(|tab| {
        tab.intervention
            .as_ref()
            .is_some_and(|request| request.id == request_id)
    }) {
        tab.intervention = None;
        tab.decision = None;
        tab.status = "working";
        workspace.checkpoint();
    }
    answer
}

pub(crate) enum Reporter {
    Local(Weak<App>),
    Host(reqwest::Client, String, String),
}

impl Reporter {
    async fn shell(&self, work: &Work, thread: &str, signal: CommandSignal) {
        let body = ShellReport {
            tab: work.tab.clone(),
            work: work.id.clone(),
            thread: thread.to_owned(),
            signal,
        };
        match self {
            Self::Local(app) => {
                if let Some(app) = app.upgrade() {
                    let _ = receive_shell(&app, body, None);
                }
            }
            Self::Host(client, prefix, id) => {
                let _ = client
                    .post(format!("{prefix}/shell"))
                    .header(BRIDGE_HEADER, id)
                    .json(&body)
                    .timeout(Duration::from_secs(2))
                    .send()
                    .await;
            }
        }
    }

    async fn started(&self, work: &Work, thread: &str) {
        let body = Started {
            tab: work.tab.clone(),
            work: work.id.clone(),
            thread: thread.to_owned(),
        };
        match self {
            Self::Local(app) => {
                if let Some(app) = app.upgrade() {
                    app.codex_workspace
                        .lock()
                        .expect("codex workspace")
                        .started(body);
                }
            }
            Self::Host(client, prefix, id) => {
                let _ = client
                    .post(format!("{prefix}/started"))
                    .header(BRIDGE_HEADER, id)
                    .json(&body)
                    .timeout(Duration::from_secs(2))
                    .send()
                    .await;
            }
        }
    }

    async fn ask(&self, work: &Work, thread: &str, intervention: Intervention) -> Option<Decision> {
        let request = InterventionRequest {
            tab: work.tab.clone(),
            work: work.id.clone(),
            thread: Some(thread.into()),
            intervention,
        };
        match self {
            Self::Local(app) => receive_decision(app.upgrade()?.as_ref(), request).await,
            Self::Host(client, prefix, id) => client
                .post(format!("{prefix}/intervention"))
                .header(BRIDGE_HEADER, id)
                .json(&request)
                .timeout(answer_budget(&request.intervention) + Duration::from_secs(5))
                .send()
                .await
                .ok()?
                .error_for_status()
                .ok()?
                .json()
                .await
                .ok()?,
        }
    }
}

#[derive(Default)]
pub(crate) struct Processes {
    active: std::sync::Mutex<BTreeMap<String, (Started, tokio::sync::watch::Sender<bool>)>>,
    sessions: Mutex<BTreeMap<String, Arc<Mutex<SessionProcess>>>>,
}

#[derive(Default)]
struct SessionProcess {
    engine: Option<Engine>,
    files: Option<AttachmentFolder>,
}

struct RegisteredTurn<'a>(&'a Processes, &'a str);
impl Drop for RegisteredTurn<'_> {
    fn drop(&mut self) {
        self.0.active.lock().expect("active turns").remove(self.1);
    }
}

impl Processes {
    pub(crate) fn active_threads(&self) -> Vec<Started> {
        self.active.lock().expect("active turns").values().map(|(started, _)| started.clone()).collect()
    }

    pub(crate) fn interrupt(&self, work: &str) -> bool {
        self.active.lock().expect("active turns").get(work)
            .is_some_and(|(_, sender)| sender.send(true).is_ok())
    }

    /// Ask only an already running engine that owns this thread, and never wait for a busy
    /// turn or open another process to inspect the configuration of an external session.
    pub(crate) async fn connector_readings(&self, threads: Vec<String>) -> Vec<crate::connectors::ThreadRuntime> {
        use futures_util::{StreamExt, stream};
        use std::collections::BTreeSet;
        let threads: BTreeSet<_> = threads.into_iter().filter(|id| valid_thread(id))
            .take(crate::connectors::MAX_RUNTIME_THREADS).collect();
        if threads.is_empty() { return Vec::new(); }
        let sessions: Vec<_> = self.sessions.lock().await.values().cloned().collect();
        let mut seen = BTreeSet::new();
        let engines: Vec<_> = sessions.into_iter().filter_map(|session| {
            let guard = session.try_lock_owned().ok()?;
            let thread = &guard.engine.as_ref()?.thread;
            (threads.contains(thread) && seen.insert(thread.clone())).then_some(guard)
        }).collect();
        stream::iter(engines).map(|mut session| async move {
            let engine = session.engine.as_mut()?;
            let thread = engine.thread.clone();
            let servers = tokio::time::timeout(CONNECTOR_STATUS_TIMEOUT, engine.connector_status()).await.ok()??;
            Some(crate::connectors::ThreadRuntime { thread, servers })
        }).buffer_unordered(crate::connectors::MAX_RUNTIME_THREADS)
            .filter_map(std::future::ready).collect().await
    }
}

struct AttachmentFolder {
    path: PathBuf,
    files: Vec<PathBuf>,
    bytes: usize,
}

impl AttachmentFolder {
    fn new() -> io::Result<Self> {
        let path = std::env::temp_dir().join(format!("bitbuddies-codex-{}", unique_id()));
        #[cfg(unix)]
        {
            let mut builder = fs::DirBuilder::new();
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
            builder.create(&path)?;
        }
        #[cfg(not(unix))]
        fs::create_dir(&path)?;
        Ok(Self {
            path,
            files: Vec::new(),
            bytes: 0,
        })
    }

    fn input(&mut self, text: &str, files: &[Attachment]) -> io::Result<Vec<Value>> {
        let mut images = Vec::new();
        let mut references = String::new();
        let mut written = Vec::new();
        let result = (|| {
            let mut bytes = self.bytes;
            for attachment in files {
                let name = &attachment.label.name;
                let data = STANDARD
                    .decode(&attachment.data)
                    .map_err(io::Error::other)?;
                bytes += data.len();
                if bytes > MAX_SESSION_FILE_BYTES {
                    return Err(io::Error::other("too many attachments in the session"));
                }
                let image = image_extension(&data);
                let extension = image.or_else(|| {
                    name.rsplit_once('.').map(|(_, ext)| ext).filter(|ext| {
                        !ext.is_empty()
                            && ext.len() <= 10
                            && ext.bytes().all(|byte| byte.is_ascii_alphanumeric())
                    })
                });
                let filename = format!("{}-{}", unique_id(), self.files.len() + written.len());
                let path = self.path.join(match extension {
                    Some(ext) => format!("{filename}.{ext}"),
                    None => filename,
                });
                let mut options = fs::OpenOptions::new();
                options.write(true).create_new(true);
                #[cfg(unix)]
                {
                    use std::os::unix::fs::OpenOptionsExt;
                    options.mode(0o600);
                }
                let mut file = options.open(&path)?;
                written.push(path.clone());
                file.write_all(&data)?;
                let path = display_path(&path);
                if image.is_some() {
                    images.push(json!({"type":"localImage","path":path}));
                } else {
                    references.push_str(&format!("\n- {}: {}", json!(name), json!(path)));
                }
            }
            self.bytes = bytes;
            Ok(())
        })();
        if let Err(error) = result {
            for path in written {
                let _ = fs::remove_file(path);
            }
            return Err(error);
        }
        self.files.extend(written);
        let text = if text.is_empty() {
            "Review the attached files."
        } else {
            text
        };
        let text = if references.is_empty() {
            text.to_owned()
        } else {
            format!(
                "{text}\n\nFiles provided by the user (name and location):{references}"
            )
        };
        let mut input = vec![text_input(&text)];
        input.extend(images);
        Ok(input)
    }
}

impl Drop for AttachmentFolder {
    fn drop(&mut self) {
        for path in &self.files {
            let _ = fs::remove_file(path);
        }
        let _ = fs::remove_dir(&self.path);
    }
}

fn image_extension(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("png")
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        Some("jpg")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("gif")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Some("webp")
    } else {
        None
    }
}

fn text_input(text: &str) -> Value {
    json!({"type":"text","text":text,"text_elements":[]})
}

impl Processes {
    pub(crate) async fn execute(
        &self,
        bin: Option<&FsPath>,
        claude: Option<&FsPath>,
        work: Work,
        reporter: Reporter,
    ) -> Completion {
        let result = if work.claude_pilot {
            if let Some(folder) = project_association::local_root()
                .and_then(|root| project_association::project_folder(&root, &work.project)) {
                claude_pilot::execute(claude, &folder, &work, &reporter).await
            } else {
                failure(work.thread.clone(), "Project folder is not available.")
            }
        } else { match work.prompt.as_deref() {
            Some(prompt) => self.turn(bin, &work, prompt, &reporter).await,
            None => {
                let slot = self.sessions.lock().await.remove(&work.tab);
                if let Some(slot) = slot
                    && let Some(engine) = slot.lock().await.engine.take()
                {
                    let _ = tokio::time::timeout(Duration::from_secs(8), engine.shutdown()).await;
                }
                ResultData::default()
            }
        } };
        Completion {
            id: work.id,
            tab: work.tab,
            result,
        }
    }

    async fn turn(
        &self,
        bin: Option<&FsPath>,
        work: &Work,
        prompt: &str,
        reporter: &Reporter,
    ) -> ResultData {
        let Some((bin, folder)) = bin.zip(
            project_association::local_root()
                .and_then(|root| project_association::project_folder(&root, &work.project)),
        ) else {
            return failure(None, "Codex or project folder is not available.");
        };
        let slot = self
            .sessions
            .lock()
            .await
            .entry(work.tab.clone())
            .or_default()
            .clone();
        let mut session = slot.lock().await;
        if session.engine.is_none() {
            match tokio::time::timeout(
                Duration::from_secs(25),
                Engine::open(bin, &folder, work.thread.as_deref(), work.effort, work.team.as_ref()),
            )
            .await
            {
                Ok(Ok(opened)) => session.engine = Some(opened),
                Ok(Err(reason)) if reason == effort::UNSUPPORTED || reason == effort::UNAVAILABLE || reason == crate::team::UNAVAILABLE => return failure(None, reason),
                _ => return failure(None, "Could not open a session in Codex."),
            }
        }
        let mut input = if work.attachments.is_empty() {
            vec![text_input(prompt)]
        } else {
            let result = (|| {
                if session.files.is_none() {
                    session.files = Some(AttachmentFolder::new()?);
                }
                session
                    .files
                    .as_mut()
                    .expect("attachments folder")
                    .input(prompt, &work.attachments)
            })();
            match result {
                Ok(input) => input,
                Err(_) => {
                    return failure(
                        session.engine.as_ref().map(|engine| engine.thread.clone()),
                        "Could not prepare the attachments. Use up to 64 MB per session.",
                    );
                }
            }
        };
        let opened = session.engine.as_mut().expect("codex process");
        let thread = Some(opened.thread.clone());
        if let Some(settings) = &work.settings {
            match tokio::time::timeout(Duration::from_secs(8), effort::check_selection(opened, &folder, settings)).await {
                Ok(Ok(())) => {}
                Ok(Err(reason)) => return failure(thread, reason),
                Err(_) => {
                    session.engine = None;
                    return failure(thread, effort::UNAVAILABLE);
                }
            }
        }
        let (sender, interrupt) = tokio::sync::watch::channel(false);
        self.active.lock().expect("active turns").insert(work.id.clone(), (Started {
            work: work.id.clone(), tab: work.tab.clone(), thread: opened.thread.clone(),
        }, sender));
        let _registration = RegisteredTurn(self, &work.id);
        if work.thread.as_deref() != Some(&opened.thread) {
            reporter.started(work, &opened.thread).await;
        }
        if !work.skills.is_empty() {
            match tokio::time::timeout(
                skills::TIMEOUT,
                skills::resolve(opened, &folder, &work.skills),
            )
            .await
            {
                Ok(Ok(items)) => input.extend(items),
                Ok(Err(reason)) => return failure(thread, reason),
                Err(_) => return failure(thread, skills::UNAVAILABLE),
            }
        }
        match opened.turn(input, work, reporter, interrupt).await {
            Ok(reply) => ResultData {
                thread,
                reply: Some(reply),
                error: None,
            },
            Err(reason) => {
                reporter.shell(work, &opened.thread, CommandSignal::TurnEnded { completed: false }).await;
                if reason == PIPE_ERROR {
                    session.engine = None;
                }
                failure(thread, reason)
            }
        }
    }
}

fn failure(thread: Option<String>, message: &str) -> ResultData {
    ResultData {
        thread,
        reply: None,
        error: Some(message.into()),
    }
}

fn bounded(mut text: String, bytes: usize) -> String {
    if text.len() > bytes {
        let end = (0..=bytes)
            .rev()
            .find(|byte| text.is_char_boundary(*byte))
            .unwrap_or(0);
        text.truncate(end);
    }
    text
}

pub(crate) fn valid_thread(id: &str) -> bool {
    id.len() == 36
        && id
            .bytes()
            .all(|byte| byte == b'-' || byte.is_ascii_hexdigit())
}

struct Engine {
    child: Child,
    input: ChildStdin,
    output: Lines<BufReader<ChildStdout>>,
    request: u64,
    thread: String,
    _team_files: Option<crate::team::TeamFiles>,
}

type EngineResult<T> = Result<T, &'static str>;
const PIPE_ERROR: &str = "The connection to Codex ended.";

fn turn_params(thread: &str, input: Vec<Value>, effort: Option<effort::Effort>, settings: Option<&ModelSelection>) -> Value {
    let mut params = json!({"threadId": thread, "input": input});
    let effort = settings.and_then(|settings| settings.effort).or(effort);
    if let Some(effort) = effort {
        params["effort"] = json!(effort);
    }
    if let Some(model) = settings.and_then(|settings| settings.model.as_ref()) {
        params["model"] = json!(model);
    }
    params
}

impl Engine {
    async fn connector_status(&mut self) -> Option<Vec<crate::connectors::RuntimeServer>> {
        let reply = self.call("mcpServerStatus/list", json!({
            "threadId": self.thread, "limit": crate::connectors::MAX_CONNECTORS, "detail": "toolsAndAuthOnly",
        })).await.ok()?;
        let rows = reply["data"].as_array()?;
        let mut counts = BTreeMap::new();
        for row in rows {
            if let Some(name) = row["name"].as_str() { *counts.entry(name.trim()).or_insert(0) += 1; }
        }
        Some(rows.iter().take(crate::connectors::MAX_CONNECTORS)
            .filter(|row| row["name"].as_str().is_some_and(|name| counts.get(name.trim()) == Some(&1)))
            .filter_map(crate::connectors::RuntimeServer::from_codex).collect())
    }

    async fn connect(bin: &FsPath, folder: &FsPath) -> EngineResult<Self> {
        Self::connect_with_home(bin, folder, None).await
    }

    async fn connect_with_home(bin: &FsPath, folder: &FsPath, home: Option<&FsPath>) -> EngineResult<Self> {
        let mut cmd = Command::new(bin);
        crate::personal_executor::scope_codex(&mut cmd);
        cmd.args(["app-server", "--stdio"])
            .current_dir(folder)
            .env_remove("CODEX_THREAD_ID")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        if let Some(home) = home { cmd.env("CODEX_HOME", home); }
        #[cfg(windows)]
        cmd.creation_flags(0x08000000);
        let mut child = cmd.spawn().map_err(|_| PIPE_ERROR)?;
        let input = child.stdin.take().ok_or(PIPE_ERROR)?;
        let output = BufReader::new(child.stdout.take().ok_or(PIPE_ERROR)?).lines();
        let mut app = Self {
            child,
            input,
            output,
            request: 0,
            thread: String::new(),
            _team_files: None,
        };
        app.call("initialize", json!({"clientInfo":{"name":"bitbuddies","title":"BitBuddies","version":env!("CARGO_PKG_VERSION")}})).await?;
        app.write(json!({"method":"initialized","params":{}}))
            .await?;
        Ok(app)
    }

    async fn open(bin: &FsPath, folder: &FsPath, resume: Option<&str>, effort: Option<effort::Effort>,
        team: Option<&crate::team::SessionTeam>) -> EngineResult<Self> {
        let mut app = Self::connect(bin, folder).await?;
        if resume.is_none() && let Some(effort) = effort {
            effort::check(&mut app, folder, effort).await?;
        }
        let cwd = display_path(folder);
        let mut params = json!({"cwd":cwd});
        if let Some(team) = team {
            effort::check_team(&mut app, folder, team).await.map_err(|_| crate::team::UNAVAILABLE)?;
            let (files, config) = team.codex_files().map_err(|_| crate::team::UNAVAILABLE)?;
            params["config"] = config;
            params["developerInstructions"] = json!(team.instructions());
            app._team_files = Some(files);
        }
        let reply = match resume {
            Some(id) if valid_thread(id) => {
                params["threadId"] = json!(id);
                app.call("thread/resume", params).await?
            }
            Some(_) => return Err("Invalid Codex session."),
            None => app.call("thread/start", params).await?,
        };
        let thread = reply["thread"]["id"]
            .as_str()
            .filter(|id| valid_thread(id))
            .ok_or(PIPE_ERROR)?;
        if !reply["thread"]["cwd"]
            .as_str()
            .is_some_and(|cwd| project_association::path_eq(cwd, &display_path(folder)))
        {
            return Err("Codex opened a different folder from the one chosen.");
        }
        app.thread = thread.to_owned();
        Ok(app)
    }

    async fn write(&mut self, msg: Value) -> EngineResult<()> {
        self.input
            .write_all(format!("{msg}\n").as_bytes())
            .await
            .map_err(|_| PIPE_ERROR)
    }

    async fn shutdown(mut self) {
        let params = json!({"threadId": self.thread});
        let _ = tokio::time::timeout(
            Duration::from_secs(4),
            self.call("thread/unsubscribe", params),
        )
        .await;
        drop(self.input);
        let _ = self.child.wait().await;
    }

    async fn read(&mut self) -> EngineResult<Value> {
        loop {
            let line = self
                .output
                .next_line()
                .await
                .map_err(|_| PIPE_ERROR)?
                .ok_or(PIPE_ERROR)?;
            if let Ok(msg) = serde_json::from_str(&line) {
                return Ok(msg);
            }
        }
    }

    async fn call(&mut self, method: &str, params: Value) -> EngineResult<Value> {
        self.request += 1;
        let id = self.request;
        self.write(json!({"id":id,"method":method,"params":params}))
            .await?;
        loop {
            let mut message = self.read().await?;
            if message["id"] == id && message.get("method").is_none() {
                return if message.get("error").is_some() {
                    Err("Codex refused the request.")
                } else {
                    Ok(message["result"].take())
                };
            }
            self.decline_request(&message).await?;
        }
    }

    async fn decline_request(&mut self, message: &Value) -> EngineResult<bool> {
        let (Some(id), Some(method)) = (message.get("id"), message["method"].as_str()) else {
            return Ok(false);
        };
        let response = match method {
            "item/commandExecution/requestApproval" | "item/fileChange/requestApproval" => {
                json!({"id":id,"result":{"decision":"decline"}})
            }
            "item/permissions/requestApproval" => {
                json!({"id":id,"result":{"permissions":{},"scope":"turn"}})
            }
            _ => {
                json!({"id":id,"error":{"code":-32601,"message":"Interaction unavailable in this client"}})
            }
        };
        self.write(response).await?;
        Ok(true)
    }

    async fn intervene(
        &mut self,
        message: &Value,
        work: &Work,
        reporter: &Reporter,
    ) -> EngineResult<()> {
        let (Some(id), Some(method)) = (message.get("id"), message["method"].as_str()) else {
            return Ok(());
        };
        let params = &message["params"];
        let detail =
            |field: &str| bounded(params[field].as_str().unwrap_or_default().to_owned(), 4000);
        let question = method == "item/tool/requestUserInput";
        let questions = if question {
            params["questions"]
                .as_array()
                .into_iter()
                .flatten()
                .take(10)
                .filter_map(|item| {
                    Some(Question {
                        id: item["id"].as_str()?.to_owned(),
                        label: bounded(item["question"].as_str()?.to_owned(), 1000),
                        options: item["options"]
                            .as_array()
                            .into_iter()
                            .flatten()
                            .take(12)
                            .filter_map(|option| option["label"].as_str().map(str::to_owned))
                            .collect(),
                        other: item["isOther"] == true,
                        secret: item["isSecret"] == true,
                    })
                })
                .collect()
        } else {
            Vec::new()
        };
        let (title, detail) = match method {
            "item/commandExecution/requestApproval" if params["command"].is_string() => (
                "Approve this command?",
                [detail("command"), detail("cwd"), detail("reason")].join("\n"),
            ),
            "item/fileChange/requestApproval" => (
                "Approve these file changes?",
                [detail("grantRoot"), detail("reason")].join("\n"),
            ),
            "item/tool/requestUserInput" => ("Codex asked a question", String::new()),
            _ => {
                self.decline_request(message).await?;
                return Ok(());
            }
        };
        let request = Intervention {
            expires_at: 0,
            id: unique_id(),
            title: title.into(),
            detail,
            questions,
        };
        let decision = reporter
            .ask(work, &self.thread, request)
            .await
            .filter(|decision| decision.accept);
        let result = if question {
            let answers = decision
                .into_iter()
                .flat_map(|decision| decision.answers)
                .map(|(id, answer)| (id, json!({"answers":[answer]})))
                .collect::<serde_json::Map<_, _>>();
            json!({"answers": answers})
        } else {
            json!({"decision": if decision.is_some() { "accept" } else { "decline" }})
        };
        self.write(json!({"id":id,"result":result})).await
    }

    async fn turn(
        &mut self,
        input: Vec<Value>,
        work: &Work,
        reporter: &Reporter,
        mut interrupt: tokio::sync::watch::Receiver<bool>,
    ) -> EngineResult<String> {
        let params = turn_params(&self.thread, input, work.effort, work.settings.as_ref());
        let started = self.call("turn/start", params).await?;
        let turn = started["turn"]["id"].as_str().ok_or(PIPE_ERROR)?;
        let mut reply = String::new();
        let mut interrupt_sent = false;
        loop {
            let message = tokio::select! {
                message = self.read() => message?,
                _ = interrupt.changed(), if !interrupt_sent => {
                    interrupt_sent = true;
                    if *interrupt.borrow() {
                        self.request += 1;
                        self.write(json!({"id":self.request,"method":"turn/interrupt",
                            "params":{"threadId":self.thread,"turnId":turn}})).await?;
                    }
                    continue;
                }
            };
            self.intervene(&message, work, reporter).await?;
            let params = &message["params"];
            if params["threadId"] != self.thread {
                continue;
            }
            if (message["method"] != "turn/completed" || params["turn"]["id"] == turn)
                && let Some(signal) = CommandSignal::from_codex(&message)
            {
                reporter.shell(work, &self.thread, signal).await;
            }
            match message["method"].as_str() {
                Some("item/completed")
                    if params["turnId"] == turn && params["item"]["type"] == "agentMessage" =>
                {
                    if let Some(text) = params["item"]["text"].as_str() {
                        if !reply.is_empty() {
                            reply.push_str("\n\n");
                        }
                        reply.push_str(text);
                        reply = bounded(reply, MAX_REPLY);
                    }
                }
                Some("turn/completed") if params["turn"]["id"] == turn => {
                    return if params["turn"]["status"] == "completed" {
                        Ok(reply)
                    } else {
                        Err("Codex ended the request before completing it.")
                    };
                }
                _ => {}
            }
        }
    }
}
