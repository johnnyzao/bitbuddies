use axum::{
    Json, Router,
    extract::{Path, State},
    http::StatusCode,
    routing::{get, post},
};
use serde_json::{Value, json};
use std::{
    fs,
    io::Write,
    path::{Path as FsPath, PathBuf},
    process::{Command, Stdio},
    sync::{Arc, Mutex},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

const MAX_HOOK_BODY: usize = 200_000;
type Requests = Arc<Mutex<Vec<(&'static str, Value)>>>;

struct Sandbox(PathBuf);

impl Sandbox {
    fn new() -> Self {
        let nonce = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!(
            "bitbuddies-hook-wire-{}-{nonce}",
            std::process::id()
        ));
        fs::create_dir(&root).unwrap();
        Self(root)
    }
}

impl Drop for Sandbox {
    fn drop(&mut self) {
        let _ = fs::remove_dir(&self.0);
    }
}

fn hook(root: &FsPath, port: u16, command: &str, body: Value) -> Value {
    let mut child = Command::new(env!("CARGO_BIN_EXE_bitbuddies-backend"));
    for (name, _) in std::env::vars_os() {
        if name
            .to_string_lossy()
            .to_ascii_uppercase()
            .starts_with("BITBUDDIES_")
        {
            child.env_remove(name);
        }
    }
    let mut child = child
        .arg(command)
        .current_dir(root)
        .env("HOME", root)
        .env("USERPROFILE", root)
        .env("CODEX_HOME", root.join("codex-fixture"))
        .env("BITBUDDIES_PORT", port.to_string())
        .env("BITBUDDIES_PERMISSION_TIMEOUT", "5")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(body.to_string().as_bytes())
        .unwrap();
    let result = child.wait_with_output().unwrap();
    assert!(
        result.status.success(),
        "{}",
        String::from_utf8_lossy(&result.stderr)
    );
    serde_json::from_slice(&result.stdout).expect("the hook must emit exactly one native receipt")
}

#[tokio::test]
async fn compiled_hooks_deliver_a_claude_answer_and_a_codex_denial() {
    let root = Sandbox::new();
    let requests = Requests::default();
    let router = Router::new()
        .route("/api/codex/events", post(|State(log): State<Requests>, Json(body): Json<Value>| async move {
            log.lock().unwrap().push(("event", body));
            Json(json!({"ok": true}))
        }))
        .route("/api/permissions", post(|State(log): State<Requests>, Json(body): Json<Value>| async move {
            let id = if body["provider"] == "codex" { "codex" } else { "claude" };
            log.lock().unwrap().push(("register", body));
            (StatusCode::CREATED, Json(json!({"id": id})))
        }))
        .route("/api/permissions/{id}/wait", get(|Path(id): Path<String>| async move {
            Json(if id == "claude" {
                json!({"status":"decided", "behavior":"answer", "answers":[{"question":0, "options":[1], "other":"  C  "}]})
            } else {
                json!({"status":"decided", "behavior":"deny", "message":"Synthetic denial", "interrupt":true})
            })
        }))
        .with_state(requests.clone());
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let serve = tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    let sandbox = root.0.clone();
    let receipts = tokio::task::spawn_blocking(move || {
        let claude = hook(
            &sandbox,
            port,
            "bitbuddies-claude-permission-hook",
            json!({
                "hook_event_name":"PermissionRequest", "session_id":"claude-fixture", "tool_name":"AskUserQuestion",
                "tool_input":{"questions":[{"question":"Which?", "multiSelect":true, "options":[{"label":"A"},{"label":"B"}]}]},
            }),
        );
        let codex = hook(
            &sandbox,
            port,
            "bitbuddies-codex-hook",
            json!({
                "hook_event_name":"PermissionRequest", "session_id":"codex-fixture", "tool_name":"exec_command",
                "tool_input":{"description":vec!["😀".repeat(900); 205]},
            }),
        );
        (claude, codex)
    });
    let (claude, codex) = tokio::time::timeout(Duration::from_secs(8), receipts)
        .await
        .unwrap()
        .unwrap();
    serve.abort();
    let details = &claude["hookSpecificOutput"]["decision"];
    assert_eq!(details["behavior"], "allow");
    assert_eq!(details["updatedInput"]["answers"], json!({"Which?":"B, C"}));
    assert_eq!(
        details["updatedInput"]["questions"][0]["options"][1]["label"],
        "B"
    );
    assert_eq!(
        codex["hookSpecificOutput"]["decision"],
        json!({"behavior":"deny", "message":"Request denied in BitBuddies. Synthetic denial"})
    );
    let observed = requests.lock().unwrap();
    assert_eq!(
        observed.iter().map(|(name, _)| *name).collect::<Vec<_>>(),
        ["register", "event", "register"]
    );
    assert_eq!(observed[0].1["session_id"], "claude-fixture");
    assert_eq!(observed[1].1["account"], "codex-fixture");
    assert_eq!(observed[2].1["session_id"], "codex-fixture");
    for body in [&observed[1].1, &observed[2].1] {
        assert!(serde_json::to_vec(body).unwrap().len() <= MAX_HOOK_BODY);
    }
    let lines = observed[2].1["tool_input"]["description"]
        .as_array()
        .unwrap();
    assert_eq!(lines.len(), 200);
    assert_eq!(lines[0].as_str().unwrap(), "😀".repeat(100));
}
