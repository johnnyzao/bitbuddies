use crate::{config::Provider, office::display_path};
use reqwest::{Client, Method, StatusCode, redirect::Policy};
use serde_json::{Map, Value, json};
use std::{
    env, fs,
    io::{self, IsTerminal, Read, Write},
    path::{Path, PathBuf},
    sync::mpsc,
    time::{Duration, Instant},
};

const MAX_STDIN: usize = 8 * 1024 * 1024;
const MAX_BODY: usize = 200_000;
const PERMISSION: &str = "PermissionRequest";
const ASK: &str = "AskUserQuestion";

#[cfg(test)]
pub(crate) use crate::tests::isolated_home as home;

#[cfg(not(test))]
pub(crate) fn home() -> Option<PathBuf> {
    ["HOME", "USERPROFILE"]
        .into_iter()
        .filter_map(env::var_os)
        .find(|value| !value.is_empty())
        .map(PathBuf::from)
}

pub(crate) fn absolute_path(raw: &str, home: &Path) -> Option<PathBuf> {
    let path = if raw == "~" {
        home.to_owned()
    } else if let Some(rest) = raw.strip_prefix("~/").or_else(|| raw.strip_prefix("~\\")) {
        home.join(rest)
    } else {
        PathBuf::from(raw)
    };
    let mut normalized = PathBuf::new();
    for component in std::path::absolute(path).ok()?.components() {
        if component == std::path::Component::ParentDir {
            normalized.pop();
        } else {
            normalized.push(component);
        }
    }
    Some(normalized)
}

fn read_input() -> Option<Value> {
    if io::stdin().is_terminal() {
        return None;
    }
    // A provider that leaves the pipe open must still get its normal prompt after the deadline.
    let (send, receive) = mpsc::channel();
    std::thread::Builder::new()
        .spawn(move || {
            let mut input = Vec::new();
            let value = io::stdin()
                .lock()
                .take((MAX_STDIN + 1) as u64)
                .read_to_end(&mut input)
                .ok()
                .filter(|&size| size <= MAX_STDIN)
                .and_then(|_| serde_json::from_slice(&input).ok());
            let _ = send.send(value);
        })
        .ok()?;
    receive.recv_timeout(Duration::from_secs(5)).ok()?
}

pub fn main(
    provider: Provider,
    args: impl Iterator<Item = String>,
) -> Result<(), Box<dyn std::error::Error>> {
    let started = Instant::now();
    let Some(input) = read_input() else {
        return Ok(());
    };
    let config = HookConfig::load(provider, &args.collect::<Vec<_>>());
    let result = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .ok()
        .and_then(|runtime| {
            runtime.block_on(async {
                if provider == Provider::Antigravity {
                    antigravity(&input, config).await
                } else {
                    run(provider, &input, config, started).await
                }
            })
        });
    if let Some(result) = result {
        // A closed pipe must never be interpreted as a permission denial.
        let _ = writeln!(io::stdout().lock(), "{result}");
    }
    Ok(())
}

#[derive(Clone, Copy)]
struct HookConfig {
    port: u16,
    wait: Duration,
}

impl HookConfig {
    fn load(provider: Provider, args: &[String]) -> Self {
        Self::load_in(
            provider,
            args,
            home().as_deref(),
            env::var("BITBUDDIES_PORT").ok(),
        )
    }

    fn load_in(
        provider: Provider,
        args: &[String],
        home_dir: Option<&Path>,
        env_port_raw: Option<String>,
    ) -> Self {
        let option = |name| {
            args.windows(2)
                .find(|pair| pair[0] == name)
                .map(|pair| pair[1].clone())
        };
        let port = |raw: String| raw.trim().parse::<u16>().ok().filter(|&port| port != 0);
        let number = |value: &Value| {
            value
                .as_f64()
                .or_else(|| value.as_str()?.trim().parse().ok())
        };
        let env_port = || env_port_raw.clone().and_then(port);
        let read_config = |relative: &str| -> (Value, Option<u16>) {
            let file: Value = home_dir
                .and_then(|home| fs::read(home.join(relative)).ok())
                .and_then(|bytes| serde_json::from_slice(&bytes).ok())
                .unwrap_or_default();
            let file_port = number(&file["port"])
                .filter(|port| (1.0..=65535.0).contains(port) && port.fract() == 0.0)
                .map(|port| port as u16);
            (file, file_port)
        };
        let (port, wait, default, max) = match provider {
            Provider::Codex => {
                let (file, file_port) = read_config(".bitbuddies/codex-hook.json");
                (
                    file_port.or_else(env_port),
                    number(&file["permissionTimeoutS"]),
                    25.0,
                    120.0,
                )
            }
            Provider::Claude => (
                option("--port").map_or_else(env_port, port),
                option("--timeout")
                    .or_else(|| env::var("BITBUDDIES_PERMISSION_TIMEOUT").ok())
                    .and_then(|value| value.trim().parse().ok()),
                300.0,
                86_400.0,
            ),
            Provider::Antigravity => {
                let (_, file_port) = read_config(".bitbuddies/antigravity-hook.json");
                (
                    option("--port").and_then(port).or_else(env_port).or(file_port),
                    None,
                    86_400.0,
                    86_400.0,
                )
            }
        };
        Self {
            port: port.unwrap_or(4747),
            wait: Duration::from_secs_f64(
                wait.filter(|v| v.is_finite() && *v > 0.0)
                    .map_or(default, |v| v.clamp(5.0, max)),
            ),
        }
    }
}

fn codex_home(input: &Value) -> Option<PathBuf> {
    let home = home()?;
    if let Ok(value) = env::var("CODEX_HOME") {
        let value = value.trim();
        if !value.is_empty() {
            let home_text = display_path(&home);
            let value = value
                .replace("${HOME}", &home_text)
                .replace("$HOME", &home_text);
            return absolute_path(&value, &home);
        }
    }
    if let Some(path) = input["transcript_path"].as_str() {
        let path = Path::new(path);
        if let Some(parent) = path.parent() {
            let profile = if parent.ends_with("archived_sessions") {
                parent.parent()
            } else {
                let mut profile = parent;
                for width in [2, 2, 4] {
                    if !profile
                        .file_name()
                        .and_then(|name| name.to_str())
                        .is_some_and(|name| {
                            name.len() == width && name.bytes().all(|byte| byte.is_ascii_digit())
                        })
                    {
                        return Some(home.join(".codex"));
                    }
                    profile = profile.parent()?;
                }
                profile
                    .ends_with("sessions")
                    .then(|| profile.parent())
                    .flatten()
            };
            if let Some(profile) = profile.filter(|profile| profile.is_absolute()) {
                return Some(profile.to_owned());
            }
        }
    }
    Some(home.join(".codex"))
}

/// Tells a starting session how to show a web page in the office. Only when an office is there to show it.
async fn preview_instructions(client: &Client, base: &str, port: u16, session: Option<&str>) -> Option<String> {
    let (code, health) = call(client, Method::GET, format!("{base}/api/health"), None, Duration::from_millis(1_500)).await?;
    if code != StatusCode::OK || health["ok"] != true {
        return None;
    }
    let exe = env::current_exe().ok()?;
    Some(crate::previews::instructions(&display_path(&exe), port, session))
}

fn session_context(text: String) -> Value {
    json!({"hookSpecificOutput":{"hookEventName":"SessionStart","additionalContext":text}})
}

async fn run(
    provider: Provider,
    input: &Value,
    config: HookConfig,
    started: Instant,
) -> Option<Value> {
    let session = input["session_id"]
        .as_str()
        .filter(|session| !session.is_empty())?;
    let client = Client::builder()
        .no_proxy()
        .redirect(Policy::none())
        .build()
        .ok()?;
    let base = format!("http://127.0.0.1:{}", config.port);
    let event = input["hook_event_name"].as_str();
    let mut permission = Map::new();
    if provider == Provider::Codex {
        let event = event.filter(|event| {
            matches!(
                *event,
                "SessionStart"
                    | "SessionEnd"
                    | "UserPromptSubmit"
                    | "PreToolUse"
                    | "PostToolUse"
                    | "Stop"
                    | "SubagentStart"
                    | "SubagentStop"
                    | PERMISSION
            )
        })?;
        let path = codex_home(input)?;
        let account = path.file_name().and_then(|name| name.to_str())?;
        let path = display_path(&path);
        let body = fitted(input, "event", Map::from_iter([
            ("account".into(), json!(account)),
            ("codexHome".into(), json!(path)),
        ]));
        let timeout = Duration::from_millis(if event == "SessionEnd" { 600 } else { 1500 });
        let response = match body {
            Some(body) => {
                call(
                    &client,
                    Method::POST,
                    format!("{base}/api/codex/events"),
                    Some(&body),
                    timeout,
                )
                .await
            }
            None => None,
        };
        if event == "SessionStart" && response.is_some() {
            return preview_instructions(&client, &base, config.port, Some(session)).await.map(session_context);
        }
        if event != PERMISSION || response.is_none() {
            return None;
        }
        permission.extend([
            ("provider".into(), json!("codex")),
            ("account".into(), json!(account)),
            ("codexHome".into(), json!(path)),
        ]);
        if let Some(turn) = input["turn_id"].as_str() {
            permission.insert("turn_id".into(), json!(turn));
        }
    } else {
        if event == Some("SessionStart") {
            return preview_instructions(&client, &base, config.port, None).await.map(session_context);
        }
        if input.get("hook_event_name").is_some() && event != Some(PERMISSION) {
            return None;
        }
        if input["permission_suggestions"].is_array() {
            permission.insert(
                "permission_suggestions".into(),
                input["permission_suggestions"].clone(),
            );
        }
    }

    let tool = input["tool_name"]
        .as_str()
        .filter(|tool| !tool.is_empty())?;
    let deadline = if provider == Provider::Codex {
        started
    } else {
        Instant::now()
    } + config.wait;
    let remaining = deadline.checked_duration_since(Instant::now())?;
    permission.extend([
        ("session_id".into(), json!(session)),
        ("tool_name".into(), json!(tool)),
        ("timeout_ms".into(), json!(remaining.as_millis() as u64)),
    ]);
    for key in ["agent_id", "agent_type", "cwd"] {
        if let Some(value) = input[key].as_str() {
            permission.insert(key.into(), json!(value));
        }
    }
    let empty = json!({});
    let tool_input = input
        .get("tool_input")
        .filter(|value| !value.is_null() && (provider != Provider::Codex || value.is_object()))
        .unwrap_or(&empty);
    let body = fitted(tool_input, "tool_input", permission)?;
    let (code, registered) = call(
        &client,
        Method::POST,
        format!("{base}/api/permissions"),
        Some(&body),
        remaining.min(Duration::from_secs(2)),
    )
    .await?;
    if code != StatusCode::CREATED {
        return None;
    }
    let id = registered["id"].as_str().filter(|id| {
        !id.is_empty()
            && id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    })?;
    loop {
        let remaining = deadline.checked_duration_since(Instant::now())?;
        let wait = remaining.as_secs_f64().clamp(0.05, 25.0);
        let (code, result) = call(
            &client,
            Method::GET,
            format!("{base}/api/permissions/{id}/wait?timeout={wait}"),
            None,
            remaining.min(Duration::from_secs_f64(wait + 5.0)),
        )
        .await?;
        if code != StatusCode::OK {
            return None;
        }
        if result["status"] != "pending" {
            return decision(provider, &result, input);
        }
    }
}

/// Antigravity terminal sessions: questions go to the office, and its messages enter the
/// conversation before a model call (`PreInvocation`) or keep the agent going (`Stop`).
async fn antigravity(input: &Value, config: HookConfig) -> Option<Value> {
    let event = input["hookEventName"].as_str()?;
    let conversation = input["conversationId"].as_str().filter(|id| !id.is_empty() && id.len() <= 128)?;
    // Subagents run in their own conversations; only the main one has a chat in the office.
    if input["rootConversationId"].as_str().is_some_and(|root| !root.is_empty() && root != conversation) {
        return Some(json!({}));
    }
    let client = Client::builder().no_proxy().redirect(Policy::none()).build().ok()?;
    let base = format!("http://127.0.0.1:{}", config.port);
    match event {
        "PreToolUse" if input["toolCall"]["name"] == crate::antigravity::questions::TOOL => {
            // `allow` lets the terminal dialog open as usual.
            let fallback = json!({"decision":"allow"});
            let Some(questions) = crate::antigravity::questions::from_tool(&input["toolCall"]["args"]) else {
                return Some(fallback);
            };
            let tool_input = json!({"questions":questions});
            let body = json!({"session_id":conversation,"tool_name":crate::antigravity::questions::TOOL,
                "tool_input":tool_input,"provider":"antigravity","via":"hook","timeout_ms":config.wait.as_millis() as u64});
            let deadline = Instant::now() + config.wait;
            let outcome = wait_for(&client, &base, &body, deadline).await;
            Some(outcome.and_then(|outcome| match outcome["behavior"].as_str() {
                _ if outcome["status"] != "decided" => None,
                Some("answer") => question_answers(&outcome["answers"], &tool_input).map(|answers| {
                    json!({"decision":"deny","reason":crate::antigravity::questions::answer_reason(&answers)})
                }),
                Some("deny") => Some(json!({"decision":"deny",
                    "reason":"The user chose not to answer these questions in BitBuddies. Continue without the answers or ask in your reply."})),
                _ => None,
            }).unwrap_or(fallback))
        }
        "SessionStart" => Some(
            preview_instructions(&client, &base, config.port, Some(conversation))
                .await
                .map_or(json!({}), |text| json!({"injectSteps":[{"systemMessage":{"systemMessage":text}}]})),
        ),
        "PreInvocation" | "Stop" => {
            let stop = event == "Stop";
            // A stop for any other reason (an error, a cancel) must stay a stop.
            if stop && input["terminationReason"] != "NO_TOOL_CALL" {
                return Some(json!({}));
            }
            let body = json!({"session":conversation,"peek":stop});
            let (code, inbox) = call(&client, Method::POST, format!("{base}/api/antigravity/inbox"),
                Some(&body), Duration::from_millis(1_500)).await?;
            if code != StatusCode::OK {
                return Some(json!({}));
            }
            Some(antigravity_output(stop, &inbox))
        }
        _ => Some(json!({})),
    }
}

fn antigravity_output(stop: bool, inbox: &Value) -> Value {
    if stop {
        return if inbox["pending"].as_u64().is_some_and(|count| count > 0) {
            json!({"decision":"continue","reason":"The user sent a new message from BitBuddies. Read it and reply."})
        } else {
            json!({})
        };
    }
    let steps: Vec<Value> = inbox["messages"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(nonempty)
        .map(|text| json!({"userMessage":text}))
        .collect();
    if steps.is_empty() { json!({}) } else { json!({"injectSteps":steps}) }
}

/// Registers a request in the Bulletin and returns its outcome, or `None` when it was skipped
/// (nobody is watching the office, or the session is unknown) or never answered.
async fn wait_for(client: &Client, base: &str, body: &Value, deadline: Instant) -> Option<Value> {
    let (code, registered) = call(client, Method::POST, format!("{base}/api/permissions"), Some(body),
        Duration::from_secs(2)).await?;
    if code != StatusCode::CREATED {
        return None;
    }
    let id = registered["id"].as_str().filter(|id| {
        !id.is_empty() && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    })?;
    loop {
        let remaining = deadline.checked_duration_since(Instant::now())?;
        let wait = remaining.as_secs_f64().clamp(0.05, 25.0);
        let (code, result) = call(client, Method::GET, format!("{base}/api/permissions/{id}/wait?timeout={wait}"),
            None, remaining.min(Duration::from_secs_f64(wait + 5.0))).await?;
        if code != StatusCode::OK {
            return None;
        }
        if result["status"] != "pending" {
            return Some(result);
        }
    }
}

async fn call(
    client: &Client,
    method: Method,
    url: String,
    body: Option<&Value>,
    timeout: Duration,
) -> Option<(StatusCode, Value)> {
    let mut request = client.request(method, url).timeout(timeout);
    if let Some(body) = body {
        request = request.json(body);
    }
    let mut response = request.send().await.ok()?;
    let code = response.status();
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if bytes.len() + chunk.len() > MAX_BODY {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }
    Some((code, serde_json::from_slice(&bytes).unwrap_or_default()))
}

fn fitted(value: &Value, key: &str, mut envelope: Map<String, Value>) -> Option<Value> {
    envelope.insert(key.into(), value.clone());
    let mut body = Value::Object(envelope);
    for limit in [8_000, 1_000, 200] {
        cap_hook_value(&mut body[key], limit);
        if serde_json::to_vec(&body).ok()?.len() <= MAX_BODY {
            return Some(body);
        }
    }
    None
}

fn truncate(value: &str, max: usize) -> &str {
    let mut remaining = max;
    for (offset, ch) in value.char_indices() {
        let Some(left) = remaining.checked_sub(ch.len_utf16()) else {
            return &value[..offset];
        };
        remaining = left;
    }
    value
}

fn cap_hook_value(root: &mut Value, limit: usize) {
    let mut pending = vec![(root, 9u8)];
    while let Some((value, levels)) = pending.pop() {
        match value {
            Value::String(text) => text.truncate(truncate(text, limit).len()),
            Value::Array(items) if levels > 0 => {
                items.truncate(200);
                pending.extend(items.iter_mut().map(|item| (item, levels - 1)));
            }
            Value::Object(fields) if levels > 0 => {
                pending.extend(fields.values_mut().map(|field| (field, levels - 1)));
            }
            _ => {}
        }
    }
}

fn nonempty(value: &Value) -> Option<&str> {
    value.as_str().filter(|text| !text.trim().is_empty())
}

fn question_answers(answers: &Value, input: &Value) -> Option<Map<String, Value>> {
    let questions = input["questions"].as_array()?;
    let answers = answers.as_array().filter(|list| !list.is_empty())?;
    let mut by_position = vec![None; questions.len()];
    for answer in answers {
        let slot = by_position.get_mut(index(&answer["question"])?)?;
        if slot.replace(answer).is_some() {
            return None;
        }
    }
    let mut result = Map::new();
    for (question, answer) in questions.iter().zip(by_position) {
        let Some(text) = nonempty(&question["question"]) else {
            if answer.is_some() { return None; }
            continue;
        };
        let answer = answer?;
        let mut parts = Vec::new();
        for option in answer["options"].as_array().into_iter().flatten() {
            parts.push(nonempty(&question["options"].get(index(option)?)?["label"])?);
        }
        if let Some(other) = nonempty(&answer["other"]) {
            parts.push(other.trim());
        }
        if parts.is_empty() || (question["multiSelect"] != true && parts.len() > 1) {
            return None;
        }
        if result.insert(text.into(), json!(parts.join(", "))).is_some() {
            return None;
        }
    }
    Some(result)
}

fn index(value: &Value) -> Option<usize> {
    value.as_u64().and_then(|index| usize::try_from(index).ok())
}

fn decision(provider: Provider, result: &Value, input: &Value) -> Option<Value> {
    if result["status"] != "decided" {
        return None;
    }
    let claude = provider == Provider::Claude;
    let question = claude && input["tool_name"] == ASK;
    let decision = match result["behavior"].as_str()? {
        "allow" if !question => {
            let mut allow = json!({"behavior": "allow"});
            if claude
                && let Some(rule) = index(&result["suggestion"])
                    .and_then(|index| input["permission_suggestions"].get(index))
                    .filter(|rule| rule.is_object())
            {
                allow["updatedPermissions"] = json!([rule]);
            }
            allow
        }
        "deny" => {
            let message = nonempty(&result["message"]).map_or_else(
                || "Request denied in BitBuddies.".to_owned(),
                |message| {
                    format!(
                        "Request denied in BitBuddies. {}",
                        truncate(message.trim(), 1_000)
                    )
                },
            );
            let mut deny = json!({"behavior": "deny", "message": message});
            if claude && result["interrupt"] == true {
                deny["interrupt"] = json!(true);
            }
            deny
        }
        "answer" if question => {
            let mut tool_input = input["tool_input"].clone();
            tool_input["answers"] =
                Value::Object(question_answers(&result["answers"], &tool_input)?);
            json!({"behavior": "allow", "updatedInput": tool_input})
        }
        _ => return None,
    };
    Some(json!({"hookSpecificOutput": {"hookEventName": PERMISSION, "decision": decision}}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn payload_budget_measures_the_complete_json_without_changing_original_input() {
        let original = json!({"lines": vec!["😀".repeat(900); 205]});
        let headers = Map::from_iter([("account".into(), json!("synthetic"))]);
        let fitted = fitted(&original, "event", headers).unwrap();
        let lines = fitted["event"]["lines"].as_array().unwrap();
        assert_eq!(lines.len(), 200);
        assert_eq!(lines[0].as_str().unwrap(), "😀".repeat(100));
        assert_eq!(fitted["account"], "synthetic");
        assert!(serde_json::to_vec(&fitted).unwrap().len() <= MAX_BODY);
        assert_eq!(original["lines"].as_array().unwrap().len(), 205);
        assert_eq!(original["lines"][0].as_str().unwrap().chars().count(), 900);
        let oversized = Map::from_iter([("account".into(), json!("x".repeat(MAX_BODY)))]);
        assert!(super::fitted(&json!({}), "event", oversized).is_none());
    }

    #[test]
    fn answers_target_original_slots_even_when_receipts_arrive_out_of_order() {
        let input = json!({"questions":[
            {"question":"Options", "multiSelect":true, "options":[{"label":" A "},{"label":"B"}]},
            {"question":"  "},
            {"question":"Name", "options":[]},
        ]});
        let mut answers = json!([
            {"question":2, "other":"  Ana  "},
            {"question":0, "options":[1,0], "other":" C "},
        ]);
        let result = question_answers(&answers, &input).unwrap();
        assert_eq!(result["Options"], "B,  A , C");
        assert_eq!(result["Name"], "Ana");
        answers.as_array_mut().unwrap().push(json!({"question":1, "other":"unexpected"}));
        assert!(question_answers(&answers, &input).is_none());
        answers[2]["question"] = json!(2);
        assert!(question_answers(&answers, &input).is_none());
    }

    #[test]
    fn permission_receipts_preserve_codex_denial_reasons_and_defer_to_the_terminal() {
        let input = json!({"tool_name":"exec_command", "tool_input":{"cmd":"synthetic"}});
        let receipt = json!({"status":"decided", "behavior":"deny", "message":"Synthetic reason"});
        assert_eq!(decision(Provider::Codex, &receipt, &input).unwrap(), json!({
            "hookSpecificOutput":{"hookEventName":"PermissionRequest", "decision":{
                "behavior":"deny", "message":"Request denied in BitBuddies. Synthetic reason"
            }}
        }));
        let already_answered = json!({"status":"released", "reason":"answered"});
        assert!(decision(Provider::Claude, &already_answered, &input).is_none());
    }

    #[test]
    fn approval_uses_only_the_providers_original_permission_rule() {
        let original = json!({"type": "addRules", "rules": [{"toolName": "Read"}]});
        let input = json!({"tool_name": "Read", "permission_suggestions": [original]});
        let result = json!({"status": "decided", "behavior": "allow", "suggestion": 0, "updatedPermissions": ["unexpected"]});
        let claude = decision(Provider::Claude, &result, &input).unwrap();
        assert_eq!(
            claude["hookSpecificOutput"]["decision"]["updatedPermissions"],
            json!([original])
        );
        let codex = decision(Provider::Codex, &result, &input).unwrap();
        assert_eq!(
            codex["hookSpecificOutput"]["decision"],
            json!({"behavior": "allow"})
        );
        assert!(
            decision(
                Provider::Codex,
                &json!({"status": "expired", "behavior": "allow"}),
                &input
            )
            .is_none()
        );
    }

    #[test]
    fn antigravity_messages_enter_as_user_steps_and_a_stop_only_continues_for_waiting_ones() {
        let inbox = json!({"messages":["first", " ", "second"],"pending":2});
        assert_eq!(antigravity_output(false, &inbox),
            json!({"injectSteps":[{"userMessage":"first"},{"userMessage":"second"}]}));
        assert_eq!(antigravity_output(true, &inbox)["decision"], "continue");
        assert_eq!(antigravity_output(true, &json!({"messages":[],"pending":0})), json!({}));
        assert_eq!(antigravity_output(false, &json!({"messages":[]})), json!({}));
    }

    #[test]
    fn antigravity_hook_reads_port_from_config_file_with_overrides() {
        let dir = std::env::temp_dir().join(format!(
            "bitbuddies-agy-hook-cfg-{}",
            crate::office::unique_id()
        ));
        let path = dir.join(".bitbuddies/antigravity-hook.json");
        let result = std::panic::catch_unwind(|| {
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, r#"{"port":5847}"#).unwrap();
            assert_eq!(
                HookConfig::load_in(Provider::Antigravity, &[], Some(&dir), None).port,
                5847
            );
            assert_eq!(
                HookConfig::load_in(Provider::Antigravity, &[], Some(&dir), Some("5999".into())).port,
                5999
            );
            let args = vec!["--port".into(), "6111".into()];
            assert_eq!(
                HookConfig::load_in(Provider::Antigravity, &args, Some(&dir), Some("5999".into())).port,
                6111
            );
            assert_eq!(
                HookConfig::load_in(Provider::Antigravity, &[], None, None).port,
                4747
            );
        });
        let _ = fs::remove_dir_all(&dir);
        result.unwrap();
    }

    #[test]
    fn antigravity_answers_name_each_question() {
        let tool_input = json!({"questions":crate::antigravity::questions::from_tool(&json!({"questions":[
            {"question":"Pick colours","options":["Red","Blue"],"is_multi_select":true}]})).unwrap()});
        let answers = question_answers(&json!([{"question":0,"options":[1,0]}]), &tool_input).unwrap();
        assert!(crate::antigravity::questions::answer_reason(&answers).ends_with("- Pick colours → Blue, Red"));
    }

    #[test]
    fn answers_preserve_original_text_and_fail_closed_on_incomplete_choices() {
        let input = json!({"tool_name": ASK, "tool_input": {"questions": [
            {"question": "Destination?", "options": [{"label": "Montréal"}]},
            {"question": "Name?", "options": [{"label": "Ana"}]}
        ]}});
        let result = json!({"status": "decided", "behavior": "answer", "answers": [
            {"question": 0, "options": [0]}, {"question": 1, "other": " Zoë "}
        ]});
        let claude = decision(Provider::Claude, &result, &input).unwrap();
        let updated = &claude["hookSpecificOutput"]["decision"]["updatedInput"];
        assert_eq!(updated["questions"], input["tool_input"]["questions"]);
        assert_eq!(
            updated["answers"],
            json!({"Destination?": "Montréal", "Name?": "Zoë"})
        );
        let mut incomplete = result;
        incomplete["answers"].as_array_mut().unwrap().pop();
        assert!(decision(Provider::Claude, &incomplete, &input).is_none());
    }
}
