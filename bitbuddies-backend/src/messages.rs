use crate::{
    api::{ApiError, ApiResult, App, bad_input, error, not_found},
    remote::Access,
    config::{Config, Provider},
    demo::Demo,
    office::{str_at, unique_id},
    sources::{Session, now},
};
use axum::{
    Extension, Json,
    extract::{Path, State},
    http::StatusCode,
};
use regex::Regex;
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet, VecDeque},
    path::{Path as FsPath, PathBuf},
    process::Stdio,
    sync::{Arc, LazyLock},
    time::Duration,
};

const PRESENCE_TTL: u64 = 15_000;
pub(crate) const CODEX_NO_CONFIRMATION: &str = "Codex did not confirm delivery in time";
mod delivery_book;
pub(crate) mod images;
pub(crate) const BODY_LIMIT: usize = images::BODY_LIMIT;
use delivery_book::{
    CONVERSATION_LEFT, Delivery, MAX_OPEN, ReceiptChannel, Target, bridge_claims, claude_claims,
    commit_receipts,
};
static UUID: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$").unwrap());

#[derive(Default)]
pub struct Messages {
    queue: VecDeque<Delivery>,
    seen: HashMap<String, (String, u64)>,
    claude_skills: HashMap<String, (String, Vec<Value>)>,
    bridge_at: Option<u64>,
    workers: HashSet<String>,
    /// Antigravity terminal sessions whose BitBuddies hook has called in: agent → session.
    antigravity_hooks: HashMap<String, String>,
}

impl Messages {
    pub(crate) fn has_pending(&self) -> bool {
        self.queue.iter().any(|message| message.waiting() || message.awaits_receipt())
    }

    pub fn available(
        &mut self,
        config: &Config,
        sessions: &[Session],
        mut demo: Option<&mut Demo>,
        antigravity: bool,
        at: u64,
    ) -> HashSet<String> {
        self.seen
            .retain(|_, (_, last)| at.saturating_sub(*last) < PRESENCE_TTL);
        self.claude_skills.retain(|agent, (sid, _)| {
            self.seen.get(agent).is_some_and(|(current, _)| current == sid)
        });
        self.queue.retain(|delivery| delivery.retained(at));
        let current: HashMap<_, _> = sessions
            .iter()
            .filter_map(|s| s.agent.as_deref().map(|id| (id, s)))
            .collect();
        for m in &mut self.queue {
            if m.waiting() && m.simulated() {
                if demo.is_none() {
                    m.reject(at, CONVERSATION_LEFT);
                } else if at.saturating_sub(m.created) < 1_000 {
                    continue;
                } else if demo.as_deref_mut().is_some_and(|demo| {
                    demo.deliver(&m.target.agent, &m.target.session, &m.id, &m.text, at)
                }) {
                    m.confirm(at);
                } else {
                    m.reject(at, CONVERSATION_LEFT);
                }
                continue;
            }
            m.expire(at, |target| {
                current
                    .get(target.agent.as_str())
                    .is_some_and(|session| session.id == target.session)
            });
        }
        self.antigravity_hooks.retain(|agent, sid| {
            current.get(agent.as_str()).is_some_and(|session| session.id == *sid)
        });
        current
            .into_iter()
            .filter(|(id, session)| {
                session.data.parent.is_none()
                    && match session.provider {
                        Provider::Antigravity if session.data.acp => antigravity,
                        Provider::Antigravity => {
                            antigravity
                                || self
                                    .antigravity_hooks
                                    .get(*id)
                                    .is_some_and(|sid| *sid == session.id)
                        }
                        Provider::Claude => self
                            .seen
                            .get(*id)
                            .is_some_and(|(sid, _)| *sid == session.id),
                        Provider::Codex => {
                            UUID.is_match(&session.id)
                                && (config.codex_bin.is_some()
                                    || self
                                        .bridge_at
                                        .is_some_and(|last| at.saturating_sub(last) < PRESENCE_TTL))
                        }
                    }
            })
            .map(|(id, _)| id.to_owned())
            .collect()
    }
}

fn enabled(state: &App) -> Result<(), ApiError> {
    if state.config.messages {
        Ok(())
    } else {
        Err(error(StatusCode::FORBIDDEN, "messaging is disabled"))
    }
}

/// Keep catalog entries small and expose metadata only, never provider paths or instructions.
pub(crate) fn skill_commands(commands: &Value) -> Vec<Value> {
    let mut names = HashSet::new();
    commands.as_array().into_iter().flatten().take(256).filter_map(|row| {
        let name = row["name"].as_str().filter(|name| !name.is_empty() && name.len() <= 160
            && name.chars().all(|c| c.is_alphanumeric() || "_:-.".contains(c)))?;
        if !names.insert(name) { return None; }
        let description = row["description"].as_str().unwrap_or_default();
        let plugin = row["plugin"].as_str().filter(|name| name.len() <= 120);
        Some(json!({"id":name,"name":name,"description":crate::sources::clean(description, 240),
            "scope":"","pluginId":plugin}))
    }).collect()
}

pub(crate) async fn skills(State(state): State<Arc<App>>, Path(id): Path<String>) -> ApiResult {
    enabled(&state)?;
    let target = {
        let office = state.office.lock().expect("office lock");
        let agent = office.agent(&id).ok_or_else(not_found)?;
        if agent["kind"] != "main" || agent["canMessage"] != true
            || matches!(str_at(agent, "status"), "offline" | "done") {
            return Err(not_found());
        }
        let session = office.sessions.iter().find(|session| {
            session.agent.as_deref() == Some(id.as_str()) && agent["sessionId"] == session.id
        }).ok_or_else(not_found)?;
        match session.provider {
            Provider::Claude => {
                let messages = state.messages.lock().expect("message lock");
                let skills = messages.claude_skills.get(&id)
                    .filter(|(sid, _)| sid == &session.id)
                    .map(|(_, skills)| skills.as_slice()).unwrap_or_default();
                return Ok(Json(json!({"skills":skills})));
            }
            Provider::Antigravity => return Ok(Json(json!({"skills":session.data.skills}))),
            Provider::Codex => {
                let profile = state.config.profiles.iter()
                    .find(|profile| profile.provider == Provider::Codex && profile.id == session.account)
                    .ok_or_else(not_found)?;
                crate::codex_workspace::skills::SessionCatalog {
                    cwd: session.data.cwd.clone(),
                    home: profile.host_path(),
                }
            }
        }
    };
    let skills = crate::codex_workspace::skills::list_for_session(&state, target).await?;
    Ok(Json(json!({"skills":skills})))
}

pub async fn send(
    State(state): State<Arc<App>>,
    remote: Option<Extension<Access>>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    enabled(&state)?;
    let agent_id = body["agentId"]
        .as_str()
        .filter(|id| !id.is_empty() && id.len() <= 300)
        .ok_or_else(bad_input)?;
    let raw_settings = body.get("settings");
    let mut attachments = images::parse(body.get("images"))?;
    let text = body["text"]
        .as_str()
        .filter(|text| {
            (!text.trim().is_empty() || !attachments.is_empty()) && text.encode_utf16().count() <= 20_000 && !text.contains('\0')
        })
        .ok_or_else(bad_input)?;
    let at = now();
    let (message, run) = {
        let office = state.office.lock().expect("office lock");
        let agent = office.agent(agent_id).ok_or_else(not_found)?;
        if agent["kind"] != "main"
            || agent["canMessage"] != true
            || matches!(str_at(agent, "status"), "offline" | "done")
        {
            return Err(error(
                StatusCode::CONFLICT,
                "session is not available for messages",
            ));
        }
        let session = str_at(agent, "sessionId");
        let account = str_at(agent, "account");
        let agent_status = str_at(agent, "status").to_owned();
        let provider = match str_at(agent, "provider") {
            "codex" => Provider::Codex,
            "antigravity" => Provider::Antigravity,
            _ => Provider::Claude,
        };
        let demo = agent_id.starts_with("demo:");
        let notebook_text = crate::reception::requested(&state, remote.as_ref().map(|Extension(value)| value),
            !demo && body["receptionNotes"] == true, text);
        let text = notebook_text.as_deref().unwrap_or(text);
        let session_row = office.sessions.iter().find(|s| {
            s.provider == provider && s.id == session && s.data.parent.is_none()
        });
        let session_cwd = session_row.map(|s| s.data.cwd.clone()).unwrap_or_default();
        let session_acp = session_row.is_some_and(|s| s.data.acp);
        let antigravity_settings = if provider == Provider::Antigravity {
            let parsed = crate::antigravity::models::TurnSettings::parse(raw_settings)
                .map_err(|_| bad_input())?;
            if parsed.is_some() && demo {
                return Err(crate::codex_workspace::model_selection_unavailable());
            }
            parsed
        } else {
            None
        };
        let settings = if provider == Provider::Antigravity {
            None
        } else {
            crate::codex_workspace::ModelSelection::parse(raw_settings)?
        };
        let claude_job = (provider == Provider::Claude && !demo && !attachments.is_empty() && settings.is_none())
            .then(|| agent["claudeJobId"].as_str().filter(|id| crate::jobs::native_job_id(id))).flatten();
        if provider == Provider::Claude && !demo
            && state.codex_workspace.lock().expect("project sessions").owns_claude_pilot(session)
        {
            let session = session.to_owned();
            drop(office);
            let receipt = crate::codex_workspace::send_managed_message(
                state.clone(), agent_id.to_owned(), &session, text, attachments, true, settings, None, false,
            )?;
            return Ok((StatusCode::CREATED, receipt));
        }
        let claude_settings = if provider == Provider::Claude && !demo {
            if let Some(selected) = settings.as_ref() {
                if !crate::codex_workspace::valid_claude_selection(selected) {
                    return Err(crate::codex_workspace::model_selection_unavailable());
                }
                Some(json!(selected))
            } else {
                None
            }
        } else {
            None
        };
        if settings.is_some() && provider != Provider::Claude {
            if provider != Provider::Codex || demo {
                return Err(crate::codex_workspace::model_selection_unavailable());
            }
            let session = session.to_owned();
            let busy = agent_status != "idle";
            drop(office);
            let receipt = crate::codex_workspace::send_managed_message(
                state.clone(), agent_id.to_owned(), &session, text, attachments, false, settings, Some(&session_cwd), busy,
            )?;
            return Ok((StatusCode::CREATED, receipt));
        }
        if !attachments.is_empty() && !demo && provider == Provider::Codex {
            let session = session.to_owned();
            let busy = agent_status != "idle";
            drop(office);
            let receipt = crate::codex_workspace::send_chat_images(
                state.clone(), agent_id.to_owned(), &session, text, attachments, Some(&session_cwd), busy,
            )?;
            return Ok((StatusCode::CREATED, receipt));
        }
        let antigravity_acp_ready = antigravity_ready(&state, at);
        let antigravity_has_hook = provider == Provider::Antigravity && !demo && {
            state
                .messages
                .lock()
                .expect("message lock")
                .antigravity_hooks
                .get(agent_id)
                .is_some_and(|sid| sid == session)
        };
        // Decide Antigravity delivery route: ACP for ACP sessions or idle external sessions;
        // hook only for active terminal turns (text-only) or when ACP is unavailable.
        let (hooked, antigravity_folder) = if provider == Provider::Antigravity && !demo {
            if session_acp {
                if !attachments.is_empty() && !antigravity_images_ready(&state, at) {
                    return Err(images_unavailable());
                }
                (false, None)
            } else if matches!(agent_status.as_str(), "working" | "waiting") {
                if !attachments.is_empty() {
                    return Err(error(
                        StatusCode::CONFLICT,
                        "Wait for the current Antigravity turn to finish before attaching images.",
                    ));
                }
                if antigravity_settings.is_some() {
                    return Err(crate::codex_workspace::model_selection_unavailable());
                }
                if antigravity_has_hook {
                    (true, None)
                } else {
                    return Err(error(
                        StatusCode::CONFLICT,
                        "Wait for the Antigravity terminal turn to finish, or restart Antigravity CLI to load the BitBuddies hook.",
                    ));
                }
            } else if antigravity_acp_ready && !session_cwd.is_empty() {
                if !attachments.is_empty() && !antigravity_images_ready(&state, at) {
                    return Err(images_unavailable());
                }
                (false, Some(session_cwd.clone()))
            } else if antigravity_has_hook {
                if !attachments.is_empty() {
                    return Err(images_unavailable());
                }
                if antigravity_settings.is_some() {
                    return Err(crate::codex_workspace::model_selection_unavailable());
                }
                (true, None)
            } else {
                return Err(error(
                    StatusCode::CONFLICT,
                    "session is not available for messages",
                ));
            }
        } else {
            (false, None)
        };
        let claude_stage = provider == Provider::Claude && !demo && !attachments.is_empty() && claude_job.is_none();
        let mut messages = state.messages.lock().expect("message lock");
        if messages.queue.len() >= 1024
            || messages
                .queue
                .iter()
                .filter(|m| m.target.agent == agent_id && m.open())
                .count()
                >= MAX_OPEN
        {
            return Err(error(
                StatusCode::TOO_MANY_REQUESTS,
                "too many pending messages",
            ));
        }
        let target = Target {
            agent: agent_id.to_owned(),
            session: session.to_owned(),
            provider,
            account: account.to_owned(),
        };
        let text = if demo && text.trim().is_empty() {
            "Image attachment"
        } else {
            text
        };
        let entry = Delivery::new(format!("m-{}", unique_id()), target, text.to_owned(), at);
        let run = provider == Provider::Codex
            && !agent_id.starts_with("demo:")
            && state.config.codex_bin.is_some()
            && messages.workers.insert(agent_id.to_owned());
        let mut entry = entry;
        entry.settings = claude_settings;
        let claude = if let Some(job) = claude_job {
            if !crate::jobs::valid_claude_native_text(text) { return Err(bad_input()); }
            let request = json!({"id":entry.id,"kind":"prompt","job":job,"session":session,"text":text,
                "images":std::mem::take(&mut attachments).into_iter().map(images::Image::transport).collect::<Vec<_>>()});
            let mut jobs = state.jobs.lock().expect("jobs lock");
            if !jobs.claude_images_ready(&state.config, at) { return Err(images_unavailable()); }
            let local = if state.config.docker {
                if !jobs.hand_claude_images(&entry.id, request, at) { return Err(images_unavailable()); }
                None
            } else { Some(request) };
            entry.reserve(at);
            local
        } else if claude_stage {
            let request = json!({"id":entry.id,"kind":"stage",
                "images":std::mem::take(&mut attachments).into_iter().map(images::Image::transport).collect::<Vec<_>>()});
            let mut jobs = state.jobs.lock().expect("jobs lock");
            if !jobs.claude_stage_ready(&state.config, at) { return Err(images_unavailable()); }
            let local = if state.config.docker {
                if !jobs.hand_claude_images(&entry.id, request, at) { return Err(images_unavailable()); }
                None
            } else { Some(request) };
            entry.reserve(at);
            local
        } else { None };
        entry.patient = hooked;
        let handoff = (provider == Provider::Antigravity && !hooked && !agent_id.starts_with("demo:")).then(|| {
            entry.local_worker = state.acp.is_some();
            entry.reserve(at);
            (
                entry.id.clone(),
                session.to_owned(),
                antigravity_folder,
                text.to_owned(),
                attachments.into_iter().map(images::Image::acp).collect(),
                antigravity_settings,
            )
        });
        let view = entry.view();
        messages.queue.push_back(entry);
        (view, (run, handoff, claude))
    };
    let (run, handoff, claude) = run;
    if let Some(request) = claude {
        let state = state.clone();
        tokio::spawn(async move {
            let id = request["id"].as_str().unwrap_or_default().to_owned();
            let staged = request["kind"] == "stage";
            match crate::jobs::run_claude_images_local(&state.config, &request).await {
                Ok(value) if staged => {
                    let paths: Vec<String> = value["paths"]
                        .as_array()
                        .into_iter()
                        .flatten()
                        .filter_map(|item| item.as_str().map(str::to_owned))
                        .collect();
                    release_staged_claude(&state, &id, paths);
                }
                Ok(_) => settle(&state, &id, Ok(())),
                Err(reason) => settle(&state, &id, Err(reason.to_owned())),
            }
        });
    }
    if let Some((id, session, folder, text, images, settings)) = handoff {
        hand_to_antigravity(&state, id, session, folder, text, images, settings, at);
    }
    if run && let Some(bin) = state.config.codex_bin.clone() {
        let state = state.clone();
        let id = agent_id.to_owned();
        tokio::spawn(async move {
            run_codex(state, bin, id).await;
        });
    }
    Ok((StatusCode::CREATED, Json(message)))
}

pub(crate) fn images_unavailable() -> ApiError {
    error(StatusCode::CONFLICT, "Attach images in the session terminal.")
}

fn antigravity_ready(state: &App, at: u64) -> bool {
    state.acp.is_some() || (state.config.docker && state.jobs.lock().expect("jobs lock").antigravity_host_ready(at))
}

fn antigravity_images_ready(state: &App, at: u64) -> bool {
    state.acp.is_some() || (state.config.docker && state.jobs.lock().expect("jobs lock").antigravity_images_ready(at))
}

pub async fn turn_options(State(state): State<Arc<App>>, Path(id): Path<String>) -> ApiResult {
    enabled(&state)?;
    let (thread, provider, acp, cwd, status) = {
        let office = state.office.lock().expect("office lock");
        let agent = office.agent(&id).ok_or_else(not_found)?;
        let provider = str_at(agent, "provider");
        if agent["kind"] != "main" || agent["canMessage"] != true
            || matches!(str_at(agent, "status"), "offline" | "done")
            || id.starts_with("demo:")
            || !matches!(provider, "codex" | "claude" | "antigravity")
        {
            return Err(not_found());
        }
        let thread = str_at(agent, "sessionId").to_owned();
        let row = office
            .sessions
            .iter()
            .find(|s| s.agent.as_deref() == Some(id.as_str()) && s.id == thread);
        let acp = provider == "antigravity" && row.is_some_and(|s| s.data.acp);
        let cwd = row.map(|s| s.data.cwd.clone()).unwrap_or_default();
        (thread, provider.to_owned(), acp, cwd, str_at(agent, "status").to_owned())
    };
    if provider == "antigravity" {
        if acp {
            return crate::antigravity::session_turn_options(&state.config, &thread)
                .map(Json)
                .ok_or_else(not_found);
        }
        if status == "idle" && !cwd.is_empty() && antigravity_ready(&state, now()) {
            return crate::antigravity::cached_models(&state.config)
                .map(|(catalog, _)| Json(catalog.to_value()))
                .ok_or_else(not_found);
        }
        return Err(not_found());
    }
    if provider == "claude" {
        if state.codex_workspace.lock().expect("project sessions").owns_claude_pilot(&thread) {
            return crate::codex_workspace::turn_options(&state, &thread, true, None).await;
        }
        return Ok(Json(json!({"models": crate::codex_workspace::claude_models(), "levels": []})));
    }
    crate::codex_workspace::turn_options(&state, &thread, false, Some(&cwd)).await
}

pub async fn image_input(State(state): State<Arc<App>>, Path(id): Path<String>) -> ApiResult {
    enabled(&state)?;
    let (provider, session, job, cwd, status, acp) = {
        let office = state.office.lock().expect("office lock");
        let agent = office.agent(&id).ok_or_else(not_found)?;
        if agent["kind"] != "main" || agent["canMessage"] != true
            || matches!(str_at(agent, "status"), "offline" | "done") {
            return Err(not_found());
        }
        let session = str_at(agent, "sessionId").to_owned();
        let row = office.sessions.iter().find(|s| s.agent.as_deref() == Some(id.as_str()) && s.id == session);
        (
            str_at(agent, "provider").to_owned(),
            session,
            agent["claudeJobId"].as_str().is_some_and(crate::jobs::native_job_id),
            row.map(|s| s.data.cwd.clone()).unwrap_or_default(),
            str_at(agent, "status").to_owned(),
            row.is_some_and(|s| s.data.acp),
        )
    };
    let at = now();
    let limit = if id.starts_with("demo:") {
        Some(images::MAX_BYTES)
    } else {
        match provider.as_str() {
            "codex" => state.codex_workspace.lock().expect("codex workspace").chat_image_limit(&state, &session, Some(&cwd)),
            "claude" if job && state.jobs.lock().expect("jobs lock").claude_images_ready(&state.config, at) => Some(images::MAX_BYTES),
            "claude" => state
                .codex_workspace
                .lock()
                .expect("project sessions")
                .pilot_image_limit(&state, &session)
                .or_else(|| {
                    state
                        .jobs
                        .lock()
                        .expect("jobs lock")
                        .claude_stage_ready(&state.config, at)
                        .then_some(images::MAX_BYTES)
                }),
            "antigravity" if antigravity_images_ready(&state, at) && (acp || (status == "idle" && !cwd.is_empty())) => Some(images::MAX_BYTES),
            _ => None,
        }
    };
    Ok(Json(json!({"native": limit.is_some(),"maxBytes":limit})))
}

async fn run_codex(state: Arc<App>, bin: PathBuf, agent: String) {
    loop {
        let (id, session, home, text) = {
            let office = state.office.lock().expect("office lock");
            let mut messages = state.messages.lock().expect("message lock");
            let Some(m) = messages
                .queue
                .iter_mut()
                .find(|m| m.target.agent == agent && m.waiting())
            else {
                messages.workers.remove(&agent);
                break;
            };
            let present = office.agent(&agent).is_some_and(|current| {
                current["sessionId"] == m.target.session
                    && current["status"] != "offline"
                    && current["provider"] == "codex"
            });
            let home = state
                .config
                .profiles
                .iter()
                .find(|p| p.id == m.target.account && p.provider == Provider::Codex)
                .map(|p| p.path.clone());
            let Some(home) = home.filter(|_| present && UUID.is_match(&m.target.session)) else {
                m.reject(now(), "Codex session unavailable");
                continue;
            };
            m.reserve(now());
            (m.id.clone(), m.target.session.clone(), home, m.text.clone())
        };
        let failure = if crate::personal_executor::codex_available(&bin).await {
            queue_codex(&bin, &home, &session, &text).await.err()
        } else {
            Some("Sign in to Codex on this executor first.")
        };
        if let Some(m) = state
            .messages
            .lock()
            .expect("message lock")
            .queue
            .iter_mut()
            .find(|m| m.id == id)
        {
            let at = now();
            match failure {
                Some(CODEX_NO_CONFIRMATION) => m.mark_unconfirmed(at),
                Some(reason) => m.reject(at, reason),
                None => m.confirm(at),
            }
        }
    }
}

/// Hands a message to the ACP engine: in this server, or through the host helper in Docker.
fn hand_to_antigravity(
    state: &Arc<App>,
    id: String,
    session: String,
    folder: Option<String>,
    text: String,
    images: Vec<Value>,
    settings: Option<crate::antigravity::models::TurnSettings>,
    at: u64,
) {
    if let Some(engine) = state.acp.clone() {
        let state = state.clone();
        tokio::spawn(async move {
            let result = engine
                .prompt(&session, folder.as_deref().map(FsPath::new), &text, images, settings)
                .await
                .map_err(str::to_owned);
            settle(&state, &id, result);
        });
    } else if !state
        .jobs
        .lock()
        .expect("jobs lock")
        .hand_prompt(&id, &session, folder.as_deref(), &text, images, settings.as_ref(), at)
    {
        settle(state, &id, Err("the host helper is unavailable".into()));
    }
}

/// Attaches staged host image paths to a Claude message and releases it for the session plugin.
pub(crate) fn release_staged_claude(state: &App, id: &str, paths: Vec<String>) {
    if paths.is_empty() {
        settle(state, id, Err("Could not attach the images to this Claude Code session.".into()));
        return;
    }
    let mut messages = state.messages.lock().expect("message lock");
    if let Some(m) = messages.queue.iter_mut().find(|m| m.id == id && m.awaits_receipt()) {
        let list = paths
            .into_iter()
            .map(|path| format!("- {path}"))
            .collect::<Vec<_>>()
            .join("\n");
        let base = m.text.trim();
        let prompt = if base.is_empty() {
            format!("Review the attached images (inspect them with Read):\n{list}")
        } else {
            format!("{base}\n\nAttached images saved locally (inspect them with Read):\n{list}")
        };
        m.release_with_text(prompt, now());
    }
}

/// Records whether a message handed to Antigravity was accepted.
pub(crate) fn settle(state: &App, id: &str, result: Result<(), String>) {
    let mut messages = state.messages.lock().expect("message lock");
    if let Some(m) = messages.queue.iter_mut().find(|m| m.id == id && m.awaits_receipt()) {
        let at = now();
        match result {
            Ok(()) => m.confirm(at),
            Err(reason) => m.reject(at, &reason),
        }
    }
}

pub(crate) fn report_active(state: &App, ids: &HashSet<&str>, at: u64) {
    if ids.is_empty() {
        return;
    }
    let mut messages = state.messages.lock().expect("message lock");
    for delivery in &mut messages.queue {
        if ids.contains(delivery.id.as_str()) {
            delivery.report_active(at);
        }
    }
}

pub(crate) async fn queue_codex(
    bin: &FsPath,
    profile: &FsPath,
    session: &str,
    text: &str,
) -> Result<(), &'static str> {
    if !UUID.is_match(session) || text.trim().is_empty() || text.contains('\0') {
        return Err("invalid message or Codex session");
    }
    let mut command = tokio::process::Command::new(bin);
    crate::personal_executor::scope_codex(&mut command);
    command
        .args([
            "queue",
            &format!("--thread={session}"),
            &format!("--message={text}"),
        ])
        .env("CODEX_HOME", profile)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    match tokio::time::timeout(Duration::from_secs(20), command.status()).await {
        Ok(Ok(status)) if status.success() => Ok(()),
        Ok(_) => Err("the Codex queue did not accept the message"),
        Err(_) => Err(CODEX_NO_CONFIRMATION),
    }
}

pub async fn status(State(state): State<Arc<App>>, Path(id): Path<String>) -> ApiResult {
    enabled(&state)?;
    if id.starts_with("native-codex-") || id.starts_with("native-claude-") {
        return state.codex_workspace.lock().expect("codex workspace").chat_image_receipt(&id)
            .map(Json).ok_or_else(not_found);
    }
    let mut view = {
        let mut messages = state.messages.lock().expect("message lock");
        let message = messages.queue.iter_mut().find(|m| m.id == id).ok_or_else(not_found)?;
        message.expire_reservation(now());
        message.view()
    };
    if matches!(view["status"].as_str(), Some("sent" | "uncertain")) {
        state.jobs.lock().expect("jobs lock").render_message_handoff(&id, &mut view, now());
    }
    Ok(Json(view))
}

pub async fn inbox(State(state): State<Arc<App>>, Json(body): Json<Value>) -> ApiResult {
    enabled(&state)?;
    let sid = body["session"]
        .as_str()
        .filter(|id| !id.is_empty())
        .ok_or_else(bad_input)?;
    let account = body["account"].as_str();
    let at = now();
    let mut office = state.office.lock().expect("office lock");
    let agent = office
        .sessions
        .iter()
        .find(|s| {
            s.provider == Provider::Claude
                && s.id == sid
                && s.data.parent.is_none()
                && s.agent.is_some()
                && account.is_none_or(|a| s.account == a)
        })
        .and_then(|s| s.agent.clone());
    let Some(agent) = agent else {
        return Ok(Json(json!({"messages":[]})));
    };
    let output = {
        let mut messages = state.messages.lock().expect("message lock");
        messages.seen.insert(agent.clone(), (sid.to_owned(), at));
        if body["skills"].is_array() {
            messages.claude_skills.insert(agent.clone(), (sid.to_owned(), skill_commands(&body["skills"])));
        }
        claude_claims(
            &mut messages.queue,
            &agent,
            sid,
            body["pending"].as_array(),
            at,
        )
    };
    state.publish(&mut office, at);
    Ok(Json(json!({"messages":output})))
}

/// Called by the hook of an Antigravity terminal session. `peek` only counts what is waiting, so
/// that a `Stop` hook can keep the agent going and the next `PreInvocation` collects the text.
pub async fn antigravity_inbox(State(state): State<Arc<App>>, Json(body): Json<Value>) -> ApiResult {
    enabled(&state)?;
    let sid = body["session"]
        .as_str()
        .filter(|id| !id.is_empty() && id.len() <= 128)
        .ok_or_else(bad_input)?;
    let peek = body["peek"] == true;
    let at = now();
    let mut office = state.office.lock().expect("office lock");
    let Some(agent) = office
        .sessions
        .iter()
        .find(|s| s.provider == Provider::Antigravity && s.id == sid && s.data.parent.is_none() && !s.data.acp)
        .and_then(|s| s.agent.clone())
    else {
        return Ok(Json(json!({"messages":[],"pending":0})));
    };
    let (output, pending, joined) = {
        let mut messages = state.messages.lock().expect("message lock");
        let joined = messages.antigravity_hooks.insert(agent.clone(), sid.to_owned()).as_deref() != Some(sid);
        let mut output = Vec::new();
        let mut pending = 0;
        for m in messages.queue.iter_mut().filter(|m| m.waiting() && m.target.agent == agent && m.target.session == sid) {
            pending += 1;
            if !peek {
                m.confirm(at);
                output.push(json!(m.text));
            }
        }
        (output, pending, joined)
    };
    if joined {
        state.publish(&mut office, at);
    }
    Ok(Json(json!({"messages":output,"pending":pending})))
}

pub async fn inbox_ack(State(state): State<Arc<App>>, Json(body): Json<Value>) -> ApiResult {
    let sid = body["session"]
        .as_str()
        .filter(|id| !id.is_empty())
        .ok_or_else(bad_input)?;
    ack(&state, &body, Some(sid))
}

pub async fn codex_poll(State(state): State<Arc<App>>, Json(body): Json<Value>) -> ApiResult {
    enabled(&state)?;
    if !body.is_object() {
        return Err(bad_input());
    }
    let at = now();
    let mut office = state.office.lock().expect("office lock");
    let output = {
        let mut messages = state.messages.lock().expect("message lock");
        messages.bridge_at = Some(at);
        if state.config.codex_bin.is_some() {
            Vec::new()
        } else {
            let limit = body["limit"].as_u64().unwrap_or(MAX_OPEN as u64).min(MAX_OPEN as u64) as usize;
            bridge_claims(&mut messages.queue, at, limit, |target| {
                let present = office.agent(&target.agent).is_some_and(|actor| {
                    actor["sessionId"] == target.session && actor["status"] != "offline"
                });
                if !present || !UUID.is_match(&target.session) {
                    return None;
                }
                state
                    .config
                    .profiles
                    .iter()
                    .find(|profile| {
                        profile.id == target.account && profile.provider == Provider::Codex
                    })
                    .map(|profile| profile.host_path())
            })
        }
    };
    state.publish(&mut office, at);
    Ok(Json(json!({"messages":output})))
}

pub async fn codex_ack(State(state): State<Arc<App>>, Json(body): Json<Value>) -> ApiResult {
    if state.config.codex_bin.is_some() {
        return Err(error(StatusCode::CONFLICT, "the delivery is local"));
    }
    ack(&state, &body, None)
}

fn ack(state: &App, body: &Value, session: Option<&str>) -> ApiResult {
    enabled(state)?;
    let results = body["results"].as_array().ok_or_else(bad_input)?;
    let at = now();
    let mut messages = state.messages.lock().expect("message lock");
    if session.is_none() {
        messages.bridge_at = Some(at);
    }
    let channel = session.map_or(ReceiptChannel::Bridge, ReceiptChannel::Claude);
    commit_receipts(&mut messages.queue, channel, results, at);
    Ok(Json(json!({"ok":true})))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::{Fixture, json_body, request};
    use axum::http::Method;

    #[tokio::test]
    async fn chat_skills_match_the_messaging_session_and_do_not_leak_paths() {
        let fixture = Fixture::new();
        let (app, router) = fixture.app();
        let (sid, agent, account) = {
            let mut office = app.office.lock().unwrap();
            let session = office.sessions.first_mut().unwrap();
            session.provider = Provider::Claude;
            (session.id.clone(), session.agent.clone().unwrap(), session.account.clone())
        };
        let path = format!("/api/messages/{}/skills", agent.replace(':', "%3A"));
        assert_eq!(request(&router, Method::GET, &path, None).await.status(), StatusCode::NOT_FOUND);
        let _ = inbox(State(app.clone()), Json(json!({"session":sid,"account":account,"skills":[
            {"name":"review","description":"Review this change","path":"/private/SKILL.md"},
            {"name":"invalid/name","description":"Must not appear"}
        ]}))).await.unwrap();
        let response = request(&router, Method::GET, &path, None).await;
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(json_body(response).await["skills"], json!([
            {"id":"review","name":"review","description":"Review this change","scope":"","pluginId":null}
        ]));
        app.messages.lock().unwrap().claude_skills.get_mut(&agent).unwrap().0 = "another-session".into();
        assert_eq!(json_body(request(&router, Method::GET, &path, None).await).await["skills"], json!([]));
    }

    #[tokio::test]
    async fn pending_claude_message_survives_heartbeats_and_accepts_a_late_result() {
        let fixture = Fixture::new();
        let (app, _) = fixture.app();
        let (sid, agent, account) = {
            let mut office = app.office.lock().unwrap();
            let session = office.sessions.first_mut().unwrap();
            session.provider = Provider::Claude;
            (
                session.id.clone(),
                session.agent.clone().unwrap(),
                session.account.clone(),
            )
        };
        let delivery = "sample-delivery";
        let initial = now() - delivery_book::CONFIRMATION_LIMIT - 10;
        let target = Target {
            agent,
            session: sid.clone(),
            provider: Provider::Claude,
            account: account.clone(),
        };
        let mut message = Delivery::new(delivery.into(), target, "Sample".into(), initial);
        message.reserve(initial);
        app.messages.lock().unwrap().queue.push_back(message);
        let poll = json!({"session":sid, "account":account, "pending":[delivery]});
        let reply = inbox(State(app.clone()), Json(poll)).await.unwrap();
        assert_eq!(reply.0["messages"], json!([]));
        {
            let mut messages = app.messages.lock().unwrap();
            let pending = messages.queue.front().unwrap();
            assert_eq!(pending.view()["status"], "sent");
            assert!(pending.changed > initial);
            let expired = pending.changed + delivery_book::CONFIRMATION_LIMIT + 1;
            messages.available(&app.config, &[], None, false, expired);
            assert!(messages.queue.front().unwrap().unconfirmed());
        }
        let result = json!([{"id":delivery,"ok":true}]);
        let _ = inbox_ack(
            State(app.clone()),
            Json(json!({"session":"other", "results":result})),
        )
        .await
        .unwrap();
        assert!(
            app.messages
                .lock()
                .unwrap()
                .queue
                .front()
                .unwrap()
                .unconfirmed()
        );
        let _ = inbox_ack(
            State(app.clone()),
            Json(json!({"session":sid, "results":result})),
        )
        .await
        .unwrap();
        assert_eq!(
            app.messages.lock().unwrap().queue.front().unwrap().view()["status"],
            "delivered"
        );
    }

    #[tokio::test]
    async fn external_antigravity_session_is_available_when_acp_is_ready_and_guards_hook_images() {
        let fixture = Fixture::new();
        let (app, _) = fixture.app();
        let at = now();
        let (sid, agent) = {
            let mut office = app.office.lock().unwrap();
            let session = office.sessions.first_mut().unwrap();
            session.provider = Provider::Antigravity;
            session.data.acp = false;
            session.data.status = "working";
            (session.id.clone(), session.agent.clone().unwrap())
        };
        {
            let office = app.office.lock().unwrap();
            let mut messages = app.messages.lock().unwrap();
            assert!(!messages.available(&app.config, &office.sessions, None, false, at).contains(&agent));
            assert!(messages.available(&app.config, &office.sessions, None, true, at).contains(&agent));
            messages.antigravity_hooks.insert(agent.clone(), sid.clone());
            assert!(messages.available(&app.config, &office.sessions, None, false, at).contains(&agent));
        }
        {
            let mut office = app.office.lock().unwrap();
            app.publish(&mut office, at);
        }
        let png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAen63NgAAAAASUVORK5CYII=";
        let err = send(
            State(app.clone()),
            None,
            Json(json!({"agentId": agent, "text": "Look", "images": [{"mime":"image/png","data":png}]})),
        )
        .await;
        assert!(err.is_err());
        let ok = send(
            State(app.clone()),
            None,
            Json(json!({"agentId": agent, "text": "Text during terminal turn"})),
        )
        .await;
        assert!(ok.is_ok());
    }

    #[tokio::test]
    async fn external_claude_session_accepts_model_settings_and_releases_staged_images() {
        let fixture = Fixture::new();
        let (app, _) = fixture.app();
        let (sid, agent, account) = {
            let mut office = app.office.lock().unwrap();
            let session = office.sessions.first_mut().unwrap();
            session.provider = Provider::Claude;
            (session.id.clone(), session.agent.clone().unwrap(), session.account.clone())
        };
        let _ = inbox(State(app.clone()), Json(json!({"session": sid, "account": account}))).await.unwrap();
        let reply = send(
            State(app.clone()),
            None,
            Json(json!({"agentId": agent, "text": "Review", "settings": {"model":"sonnet","effort":"high"}})),
        )
        .await
        .unwrap()
        .1
        .0;
        assert_eq!(reply["status"], "queued");
        let claimed = inbox(State(app.clone()), Json(json!({"session": sid, "account": account})))
            .await
            .unwrap()
            .0;
        assert_eq!(claimed["messages"][0]["text"], "Review");
        assert_eq!(claimed["messages"][0]["settings"], json!({"model":"sonnet","effort":"high"}));

        let delivery_id = "m-staged-test".to_owned();
        let target = Target {
            agent: agent.clone(),
            session: sid.clone(),
            provider: Provider::Claude,
            account: account.clone(),
        };
        let mut entry = Delivery::new(delivery_id.clone(), target, "Check this".into(), now());
        entry.reserve(now());
        app.messages.lock().unwrap().queue.push_back(entry);
        release_staged_claude(&app, &delivery_id, vec!["C:/Users/test/image-1.png".into()]);
        let staged = inbox(State(app.clone()), Json(json!({"session": sid, "account": account})))
            .await
            .unwrap()
            .0;
        let text = staged["messages"][0]["text"].as_str().unwrap();
        assert!(text.contains("Check this"));
        assert!(text.contains("C:/Users/test/image-1.png"));
    }
}
