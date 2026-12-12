mod decision;
mod destination;
mod terminal;
mod transcript_events;
mod visible;

use crate::{
    api::{ApiError, ApiResult, App, bad_input, ensure_terminal, error, not_found},
    config::Provider,
    office::{str_at, unique_id},
    sources::{Session, clean, now},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use destination::Route;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::BTreeMap, sync::Arc, time::Duration};
use terminal::TerminalReply;
use tokio::sync::watch;

pub type Permissions = BTreeMap<String, Permission>;

pub struct Permission {
    agent: String,
    session: String,
    info: Value,
    created: u64,
    expires: u64,
    outcome: watch::Sender<Option<Value>>,
    terminal: Option<TerminalReply>,
    operation: Option<(String, [u8; 32])>,
    turn: Option<String>,
    decided_at: Option<u64>,
}

impl Permission {
    fn finish(&self, receipt: Value) -> bool {
        self.outcome.send_if_modified(|outcome| {
            if outcome.is_some() {
                return false;
            }
            *outcome = Some(receipt);
            true
        })
    }

    fn release(&self, reason: &str) {
        self.finish(json!({"status":"released","reason":reason}));
    }

    fn is_open(&self) -> bool {
        self.outcome.borrow().is_none()
    }

    fn reconcile_terminal(&mut self, sessions: &[Session], at: u64) -> bool {
        let Some(reply) = &mut self.terminal else {
            return false;
        };
        let Some(session) = sessions.iter().find(|session| {
            reply.owns(session)
                && session.agent.as_deref() == Some(&self.agent)
                && session.id == self.session
        }) else {
            return false;
        };
        reply.observed(session, self.created, at)
            && self.finish(json!({"status":"released","reason":"answered"}))
    }
}

pub fn reconcile(permissions: &mut Permissions, sessions: &[Session], at: u64) {
    for permission in permissions.values_mut() {
        if permission.is_open() && at < permission.expires {
            permission.reconcile_terminal(sessions, at);
        }
    }
}

pub fn active(
    permissions: &mut Permissions,
    agents: &Value,
    at: u64,
    viewers: bool,
) -> BTreeMap<String, Value> {
    visible::project(permissions, agents, at, viewers)
}

// Only the ACP transport supplies this nonce. Do not merge independent, identical prompts.
fn registration_key(input: &Value) -> Option<(String, [u8; 32])> {
    use sha2::{Digest, Sha256};
    let key = input["acp_operation"].as_str()?;
    if input["provider"] != "antigravity" || key.len() != 32 || !key.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    let mut payload = input.clone();
    payload.as_object_mut()?.remove("timeout_ms");
    Some((key.into(), Sha256::digest(payload.to_string().as_bytes()).into()))
}

pub async fn register(
    State(state): State<Arc<App>>,
    Json(input): Json<Value>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    ensure_terminal(&state)?;
    let session = input["session_id"]
        .as_str()
        .filter(|id| !id.is_empty() && id.len() <= 128)
        .ok_or_else(bad_input)?;
    let tool = input["tool_name"]
        .as_str()
        .filter(|name| !name.is_empty() && name.len() <= 120)
        .ok_or_else(bad_input)?;
    let arguments = input
        .get("tool_input")
        .filter(|a| a.is_object())
        .cloned()
        .unwrap_or_else(|| json!({}));
    let provider = match input["provider"].as_str() {
        Some("codex") => Provider::Codex,
        Some("antigravity") => Provider::Antigravity,
        _ => Provider::Claude,
    };
    let claude = provider == Provider::Claude;
    let ask = matches!(tool, "AskUserQuestion" | "request_user_input" | "ask_question");
    let questions = if ask {
        let Some(questions) = questions(&arguments["questions"]) else {
            return Ok(skip("unsupported-tool"));
        };
        Some(questions)
    } else {
        None
    };
    if !state.has_viewers() {
        return Ok(skip("no-viewers"));
    }
    let mut office = state.office.lock().expect("office lock");
    // Sessions BitBuddies opens over ACP answer their own forms; the terminal hook steps aside.
    if input["via"] == "hook"
        && office.sessions.iter().any(|s| s.provider == Provider::Antigravity && s.id == session && s.data.acp)
    {
        return Ok(skip("acp-session"));
    }
    let Some(destination) = destination::select(
        &office.snapshot["agents"],
        &state.config,
        &input,
        provider,
        session,
    ) else {
        return Ok(skip("unknown-session"));
    };
    let target = destination.model;
    let untracked_child = matches!(destination.route, Route::ParentForChild);
    let target_id = str_at(target, "id").to_owned();
    let target_session = str_at(target, "sessionId").to_owned();
    let room = target["roomId"].clone();
    let at = now();
    let expires = at
        + input["timeout_ms"]
            .as_u64()
            .unwrap_or(25_000)
            .clamp(2_000, 86_400_000);
    let id = format!("p-{}", unique_id());
    let mut detail = json!({"id":id,"tool":tool,"title":clean(tool, 120),"text":if ask {"Agent's question"} else {"Permission requested"},
        "icon":if ask {"❓"} else {"🔐"},"createdAt":at,"expiresAt":expires});
    if !claude {
        detail["provider"] = json!(provider.name());
    }
    if untracked_child {
        detail["subagent"] = json!(clean(
            input["agent_type"].as_str().unwrap_or("subagent"),
            120
        ));
    }
    if let Some(command) = arguments["command"]
        .as_str()
        .or_else(|| arguments["cmd"].as_str())
    {
        detail["input"] = json!(clean(command, 8_000));
        detail["inputKind"] = json!("command");
    } else {
        detail["input"] = json!(clean(&arguments.to_string(), 8_000));
        detail["inputKind"] = json!("json");
    }
    if let Some(questions) = questions {
        detail["questions"] = json!(questions);
    }
    let suggestions = suggestions(&input["permission_suggestions"], provider);
    if provider != Provider::Codex && !suggestions.is_empty() {
        detail["suggestions"] = json!(suggestions);
    }
    {
        let mut permissions = state.permissions.lock().expect("permission lock");
        let operation = registration_key(&input);
        if let Some((key, digest)) = &operation {
            for (known_id, known) in permissions.iter() {
                if let Some((prior, hash)) = &known.operation
                    && prior == key
                {
                    if hash != digest || known.agent != target_id || known.session != target_session {
                        return Err(error(StatusCode::CONFLICT, "Mismatched permission registration"));
                    }
                    return Ok((StatusCode::OK, Json(json!({"id":known_id,"expiresAt":known.expires}))));
                }
            }
        }
        if permissions.values().filter(|p| p.is_open()).count() >= 32 || permissions.len() >= 1_024
        {
            return Ok(skip("too-many"));
        }
        let (outcome, _) = watch::channel(None);
        let mut permission = Permission {
            agent: target_id.clone(),
            session: target_session,
            info: detail,
            operation,
            turn: input["turn_id"].as_str()
                .filter(|id| provider == Provider::Codex && !untracked_child && !id.is_empty() && id.len() <= 128)
                .map(str::to_owned),
            decided_at: None,
            created: at,
            expires,
            outcome,
            terminal: (claude && !untracked_child).then(|| {
                TerminalReply::new(
                    str_at(target, "account"),
                    tool,
                    arguments,
                    matches!(destination.route, Route::Primary),
                )
            }),
        };
        permission.reconcile_terminal(&office.sessions, at);
        permissions.insert(id.clone(), permission);
    }
    state.publish(&mut office, at);
    state.notice(
        json!({"id":id,"level":"alert","text":if ask {"Agent's question"} else {"Permission requested"},
        "agentId":target_id,"roomId":room,"at":at}),
    );
    Ok((
        StatusCode::CREATED,
        Json(json!({"id":id,"expiresAt":expires})),
    ))
}

fn skip(reason: &str) -> (StatusCode, Json<Value>) {
    (StatusCode::OK, Json(json!({"skip":reason})))
}

pub async fn detail(State(state): State<Arc<App>>, Path(id): Path<String>) -> ApiResult {
    ensure_terminal(&state)?;
    if id.starts_with("demo:p:") {
        let office = state.office.lock().expect("office lock");
        return office
            .demo_permission(&id, now())
            .cloned()
            .map(Json)
            .ok_or_else(not_found);
    }
    let permissions = state.permissions.lock().expect("permission lock");
    let permission = permissions
        .get(&id)
        .filter(|p| p.is_open() && p.expires > now())
        .ok_or_else(not_found)?;
    Ok(Json(permission.info.clone()))
}

#[derive(Deserialize)]
pub struct Wait {
    timeout: Option<f64>,
}

pub async fn wait(
    State(state): State<Arc<App>>,
    Path(id): Path<String>,
    Query(query): Query<Wait>,
) -> ApiResult {
    ensure_terminal(&state)?;
    let (mut receiver, expires) = {
        let permissions = state.permissions.lock().expect("permission lock");
        let request = permissions.get(&id).ok_or_else(not_found)?;
        (request.outcome.subscribe(), request.expires)
    };
    let wait = query
        .timeout
        .filter(|value| value.is_finite() && *value > 0.0)
        .map(|value| value.clamp(0.05, 25.0))
        .unwrap_or(25.0);
    let remaining = Duration::from_millis(expires.saturating_sub(now()));
    let budget = Duration::from_secs_f64(wait).min(remaining);
    if !budget.is_zero() && receiver.borrow().is_none() {
        let _ = tokio::time::timeout(budget, receiver.wait_for(Option::is_some)).await;
    }
    if now() >= expires && receiver.borrow().is_none() {
        let permissions = state.permissions.lock().expect("permission lock");
        if let Some(request) = permissions.get(&id) {
            request.release("expired");
        }
    }
    let outcome = receiver
        .borrow()
        .clone()
        .unwrap_or_else(|| json!({"status":"pending"}));
    Ok(Json(outcome))
}

// This read never exposes answer text, the engine turn id or a transcript.
pub async fn receipt(State(state): State<Arc<App>>, Path(id): Path<String>) -> ApiResult {
    ensure_terminal(&state)?;
    let office = state.office.lock().expect("office lock");
    let permissions = state.permissions.lock().expect("permission lock");
    let permission = permissions.get(&id).ok_or_else(not_found)?;
    let outcome = permission.outcome.borrow();
    let status = match outcome.as_ref() {
        Some(value) if value["status"] == "decided" => {
            if permission.turn.is_none() {
                "received"
            } else if office.sessions.iter().any(|session| {
                session.provider == Provider::Codex && session.id == permission.session
                    && session.agent.as_deref() == Some(&permission.agent)
                    && session.data.completed_codex_turn.as_ref().is_some_and(|turn| {
                        matching_completion(permission.turn.as_deref(), permission.decided_at,
                            &turn.id, session.data.completed_codex_at, now())
                    })
            }) {
                "completed"
            } else {
                "confirming"
            }
        }
        Some(value) => match value["reason"].as_str() {
            Some("terminal") => "terminal",
            Some("expired") => "expired",
            Some("answered") => "elsewhere",
            _ => "closed",
        },
        None if permission.expires <= now() => "expired",
        None => "open",
    };
    Ok(Json(json!({"status":status})))
}

fn matching_completion(turn: Option<&str>, decided: Option<u64>, completed: &str, at: u64, now: u64) -> bool {
    turn == Some(completed) && decided.is_some_and(|start| start < at && at <= now)
}

#[cfg(test)]
mod receipt_tests {
    use super::*;

    #[test]
    fn completion_requires_a_later_event_for_the_same_turn() {
        assert!(matching_completion(Some("t"), Some(10), "t", 11, 12));
        assert!(!matching_completion(Some("t"), Some(10), "other", 11, 12));
        for at in [9, 10, 13] {
            assert!(!matching_completion(Some("t"), Some(10), "t", at, 12));
        }
        assert!(!matching_completion(None, Some(10), "t", 11, 12));
        assert!(!matching_completion(Some("t"), None, "t", 11, 12));
    }

    #[test]
    fn registration_identity_survives_network_retries_but_not_new_operations() {
        let mut input = json!({"provider":"antigravity","session_id":"one","acp_operation":"a".repeat(32),"timeout_ms":90000});
        let first = registration_key(&input).unwrap();
        input["timeout_ms"] = json!(82000);
        assert_eq!(registration_key(&input).unwrap(), first);
        input["session_id"] = json!("two");
        assert_ne!(registration_key(&input).unwrap(), first);
        input["session_id"] = json!("one");
        input["acp_operation"] = json!("b".repeat(32));
        assert_ne!(registration_key(&input).unwrap(), first);
    }
}

pub async fn decide(
    State(state): State<Arc<App>>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> ApiResult {
    ensure_terminal(&state)?;
    let mut office = state.office.lock().expect("office lock");
    let at = now();
    if id.starts_with("demo:p:") {
        let permission = office
            .demo_permission(&id, at)
            .cloned()
            .ok_or_else(not_found)?;
        decision::commit(&permission, &body)?;
        office
            .demo
            .as_mut()
            .expect("demo active")
            .decide(&permission);
        state.publish(&mut office, at);
        return Ok(Json(json!({"ok":true})));
    }
    {
        let mut permissions = state.permissions.lock().expect("permission lock");
        let permission = permissions.get_mut(&id).ok_or_else(not_found)?;
        if !permission.is_open() {
            return Err(error(StatusCode::CONFLICT, "this request has already been answered"));
        }
        if permission.expires <= at {
            permission.release("expired");
            return Err(not_found());
        }
        let present = office.agent(&permission.agent).is_some_and(|agent| {
            agent["sessionId"] == permission.session && agent["status"] != "offline"
        });
        if !present {
            permission.release("session-ended");
            return Err(not_found());
        }
        if permission.reconcile_terminal(&office.sessions, at) {
            drop(permissions);
            state.publish(&mut office, at);
            return Err(error(StatusCode::CONFLICT, "this request has already been answered"));
        }
        let outcome = decision::commit(&permission.info, &body)?;
        if permission.expires <= now() {
            permission.release("expired");
            return Err(not_found());
        }
        if !permission.finish(outcome) {
            return Err(error(
                StatusCode::CONFLICT,
                "this request has already been answered",
            ));
        }
        permission.decided_at = Some(now());
    }
    state.publish(&mut office, at);
    Ok(Json(json!({"ok":true})))
}

pub(crate) fn questions(raw: &Value) -> Option<Vec<Value>> {
    let entries = raw.as_array().filter(|a| !a.is_empty() && a.len() <= 4)?;
    entries.iter().enumerate().map(|(index, q)| {
        let question = q["question"].as_str().filter(|s| !s.trim().is_empty())?;
        let options: Vec<Value> = q["options"].as_array()?.iter().enumerate().map(|(index, opt)| {
            let label = opt["label"].as_str().filter(|s| !s.trim().is_empty())?;
            Some(json!({"index":index,"label":clean(label,120),"description":clean(str_at(opt,"description"),300)}))
        }).collect::<Option<_>>()?;
        Some(json!({"index":index,"question":clean(question,400),"header":clean(str_at(q,"header"),60),
            "multiSelect":q["multiSelect"].as_bool().unwrap_or(false),"options":options}))
    }).collect()
}

/// Claude Code saves rules in its settings; Antigravity keeps the `allow_always` choice itself.
fn suggestions(input: &Value, provider: Provider) -> Vec<Value> {
    input
        .as_array()
        .into_iter()
        .flatten()
        .enumerate()
        .filter_map(|(index, suggestion)| {
            if suggestion["type"] != "addRules" || suggestion["behavior"] != "allow" {
                return None;
            }
            let destination = suggestion["destination"].as_str()?;
            let known = match provider {
                Provider::Antigravity => destination == "antigravity",
                _ => matches!(
                    destination,
                    "session" | "localSettings" | "projectSettings" | "userSettings"
                ),
            };
            if !known {
                return None;
            }
            let rules: Vec<_> = suggestion["rules"]
                .as_array()?
                .iter()
                .take(8)
                .filter_map(|rule| {
                    let tool = rule["toolName"].as_str()?;
                    let pattern = rule["ruleContent"].as_str().unwrap_or_default();
                    Some(clean(
                        &if pattern.is_empty() {
                            tool.to_owned()
                        } else {
                            format!("{tool}({pattern})")
                        },
                        160,
                    ))
                })
                .collect();
            (!rules.is_empty())
                .then(|| json!({"index":index,"rules":rules,"destination":destination}))
        })
        .take(4)
        .collect()
}
