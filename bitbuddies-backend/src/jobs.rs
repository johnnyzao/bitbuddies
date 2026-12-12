mod catalog;
mod claude;
mod claude_images;
mod files;
mod mailbox;
mod process;
#[cfg(test)]
mod tests;
mod voice;

pub(crate) use claude::{launch_host, valid_job_id};
pub(crate) use claude_images::{native_job_id, valid_text as valid_claude_native_text};
pub use files::ATTACHMENT_BODY;
pub(crate) use voice::{AUDIO_BODY, Whisper, transcribe_host};

use self::{
    claude::{BackgroundCheck, Launch, Opened, Target},
    files::{Upload, Uploads, upload_ids},
    mailbox::{Mailbox, View},
    voice::{Recording, Transcript},
};
use crate::{
    api::{ApiError, ApiResult, App, bad_input, error, not_found},
    config::setting_os,
    office::unique_id,
    remote::Access,
    sources::{clean, now},
};
use axum::{
    Extension,
    Json,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode, header},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::HashSet, path::PathBuf, sync::Arc, time::Duration};
use tokio::sync::Notify;

pub struct Jobs {
    uploads: Uploads,
    starts: Mailbox<Launch, Opened, String>,
    recordings: Mailbox<Recording, Transcript>,
    audio_ready: Arc<Notify>,
    /// Antigravity ACP jobs: session starts and messages (ids starting with `m-`).
    antigravity: Mailbox<Value, Value, String>,
    antigravity_images_at: Option<u64>,
    claude_images: Mailbox<Value, Value, String>,
}

impl Default for Jobs {
    fn default() -> Self {
        Self {
            uploads: Uploads::default(),
            starts: Mailbox::new(5, 60_000, 600_000),
            recordings: Mailbox::new(4, 180_000, 300_000),
            audio_ready: Arc::default(),
            antigravity: Mailbox::new(16, 60_000, 600_000),
            antigravity_images_at: None,
            claude_images: Mailbox::new(8, 60_000, 600_000),
        }
    }
}

impl Jobs {
    pub(crate) fn has_pending(&self) -> bool {
        let at = now();
        self.starts.has_pending(at) || self.antigravity.has_pending(at) || self.claude_images.has_pending(at)
    }

    pub(crate) fn render_message_handoff(&mut self, id: &str, value: &mut Value, at: u64) {
        let handoff = self.antigravity.read(id, at).or_else(|| self.claude_images.read(id, at));
        match handoff.map(|(_, view)| view) {
            Some(View::Queued) => value["status"] = json!("queued"),
            Some(View::Sent) => value["status"] = json!("sent"),
            Some(View::Uncertain) => value["status"] = json!("uncertain"),
            Some(View::Finished(Err(error))) => {
                value["status"] = json!("failed");
                value["error"] = json!(error);
                return;
            }
            _ => return,
        }
        if let Some(fields) = value.as_object_mut() {
            fields.remove("error");
        }
    }

    pub(crate) fn claude_stage_ready(&self, config: &crate::config::Config, at: u64) -> bool {
        if config.docker {
            self.claude_images.host_ready(at)
        } else {
            true
        }
    }

    pub(crate) fn claude_images_ready(&self, config: &crate::config::Config, at: u64) -> bool {
        if config.docker { self.claude_images.host_ready(at) }
        else { config.claude_bin.is_some() && claude_images::supported() }
    }

    pub(crate) fn hand_claude_images(&mut self, id: &str, request: Value, at: u64) -> bool {
        if !self.claude_images.host_ready(at) || !self.claude_images.has_room(at) { return false; }
        self.claude_images.start(id, String::new(), Some(request), at);
        true
    }

    pub(crate) fn antigravity_host_ready(&self, at: u64) -> bool {
        self.antigravity.host_ready(at)
    }

    /// Queues a message for the host helper. False when no helper is connected.
    pub(crate) fn antigravity_images_ready(&self, at: u64) -> bool {
        self.antigravity_images_at.is_some_and(|seen| at.saturating_sub(seen) < 10_000)
    }

    pub(crate) fn hand_prompt(
        &mut self,
        id: &str,
        session: &str,
        folder: Option<&str>,
        text: &str,
        images: Vec<Value>,
        settings: Option<&crate::antigravity::models::TurnSettings>,
        at: u64,
    ) -> bool {
        if !self.antigravity.host_ready(at) || !self.antigravity.has_room(at) {
            return false;
        }
        let mut job = if images.is_empty() {
            json!({"id":id,"kind":"prompt","session":session,"text":text})
        } else if self.antigravity_images_ready(at) {
            json!({"id":id,"kind":"image-prompt","session":session,"text":text,"images":images})
        } else {
            return false;
        };
        if let Some(folder) = folder {
            job["folder"] = json!(folder);
        }
        if let Some(settings) = settings {
            job["settings"] = json!(settings);
        }
        self.antigravity.start(id, session.to_owned(), Some(job), at);
        true
    }
}

fn require_antigravity(state: &App) -> Result<(), ApiError> {
    (state.config.messages && (state.acp.is_some() || state.config.docker))
        .then_some(())
        .ok_or_else(|| error(StatusCode::FORBIDDEN, "Antigravity sessions are disabled"))
}

/// Starts an Antigravity session over ACP in the project folder.
pub async fn antigravity_start(
    State(state): State<Arc<App>>,
    remote: Option<Extension<Access>>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    start_antigravity(state, remote, body, true).await
}

pub(crate) async fn start_antigravity(
    state: Arc<App>, remote: Option<Extension<Access>>, body: Value, use_native_team: bool,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    require_antigravity(&state)?;
    let bridge = state.config.docker;
    let folder = body["folder"]
        .as_str()
        .filter(|path| path.len() <= 4096 && !path.contains('\0') && claude::absolute(path, bridge))
        .ok_or_else(bad_input)?
        .to_owned();
    let prompt = body["prompt"]
        .as_str()
        .map(str::trim)
        .filter(|text| !text.is_empty() && text.len() <= 20_000 && !text.contains('\0'))
        .ok_or_else(bad_input)?
        .to_owned();
    let prompt = crate::reception::requested(&state, remote.as_deref(), body["receptionNotes"] == true, &prompt).unwrap_or(prompt);
    let settings = crate::antigravity::models::TurnSettings::parse(body.get("settings"))
        .map_err(|_| bad_input())?;
    let team = if use_native_team {
        crate::team::session(&state, crate::team::Engine::Antigravity, Access::owner(remote.as_deref()))?
    } else { None };
    if team.is_some() { crate::team::require_helper(&state)?; }
    let id = unique_id();
    let view = queued_view(&id, bridge, json!({"folder":folder}));
    {
        let mut jobs = state.jobs.lock().expect("jobs lock");
        let at = now();
        if bridge && !jobs.antigravity.host_ready(at) {
            return Err(error(StatusCode::CONFLICT, "host helper unavailable"));
        }
        if !jobs.antigravity.has_room(at) {
            return Err(error(
                StatusCode::TOO_MANY_REQUESTS,
                "too many pending requests",
            ));
        }
        let handoff = bridge.then(|| {
            let mut job = json!({"id":id,"kind":"start","folder":folder,"prompt":prompt});
            if let Some(settings) = &settings {
                job["settings"] = json!(settings);
            }
            if let Some(team) = &team { job["team"] = json!(team); }
            job
        });
        jobs.antigravity.start(&id, folder.clone(), handoff, at);
    }
    if let Some(engine) = state.acp.clone().filter(|_| !bridge) {
        tokio::spawn(async move {
            let result = engine
                .start(std::path::Path::new(&folder), &prompt, settings, team.as_ref())
                .await
                .map(|session| json!({"session":session}))
                .map_err(str::to_owned);
            state
                .jobs
                .lock()
                .expect("jobs lock")
                .antigravity
                .finish(&id, result, false, now());
        });
    }
    Ok((StatusCode::CREATED, Json(view)))
}

pub async fn antigravity_started(
    State(state): State<Arc<App>>,
    Path(id): Path<String>,
) -> ApiResult {
    require_antigravity(&state)?;
    let mut jobs = state.jobs.lock().expect("jobs lock");
    let (folder, job) = jobs
        .antigravity
        .read(&id, now())
        .ok_or_else(not_found)?;
    Ok(Json(render(
        &id,
        job,
        "opened",
        |result| {
            let session = result["session"].as_str().unwrap_or_default();
            json!({"session":session,
                "agentId":format!("{}:{session}", crate::antigravity::ACCOUNT)})
        },
        json!({"folder":folder}),
    )))
}

/// Returns the cached Antigravity model/effort catalog, refreshing via `agy models` when needed.
pub async fn antigravity_models(State(state): State<Arc<App>>) -> ApiResult {
    require_antigravity(&state)?;
    if let Some((catalog, fresh)) = crate::antigravity::cached_models(&state.config) {
        if !fresh
            && let Some(engine) = &state.acp
        {
            crate::antigravity::spawn_models_refresh(engine.bin().to_path_buf());
        }
        return Ok(Json(catalog.to_value()));
    }
    if let Some(engine) = state.acp.clone()
        && let Some(catalog) = crate::antigravity::refresh_models(engine.bin()).await
    {
        return Ok(Json(catalog.to_value()));
    }
    Err(not_found())
}

fn require_spawn(state: &App) -> Result<(), ApiError> {
    state
        .config
        .spawn
        .then_some(())
        .ok_or_else(|| error(StatusCode::FORBIDDEN, "starting new agents is disabled"))
}

fn require_voice(state: &App) -> Result<(), ApiError> {
    state
        .config
        .messages
        .then_some(())
        .ok_or_else(|| error(StatusCode::FORBIDDEN, "dictation disabled"))
}

pub async fn spawn_status(State(state): State<Arc<App>>) -> ApiResult {
    require_spawn(&state)?;
    let (available, mode) = if state.config.docker {
        let jobs = state.jobs.lock().expect("jobs lock");
        (jobs.starts.host_ready(now()), "host")
    } else {
        (
            true,
            if state.config.claude_bin.is_some() {
                "cli"
            } else {
                "app"
            },
        )
    };
    Ok(Json(json!({"available":available,"mode":mode})))
}

pub async fn folders(State(state): State<Arc<App>>) -> ApiResult {
    require_spawn(&state)?;
    let office = state.office.lock().expect("office lock");
    let sessions = office
        .sessions
        .iter()
        .map(|session| (session.data.cwd.as_str(), session.data.last));
    let folders = catalog::recent(sessions, state.config.docker);
    Ok(Json(json!({"folders":folders})))
}

pub async fn attach(
    State(state): State<Arc<App>>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    require_spawn(&state)?;
    let file = Upload::from_json(&body).ok_or_else(bad_input)?;
    let receipt = state
        .jobs
        .lock()
        .expect("jobs lock")
        .uploads
        .deposit(now(), file)
        .ok_or_else(|| {
            error(
                StatusCode::TOO_MANY_REQUESTS,
                "too many pending attachments",
            )
        })?;
    Ok((StatusCode::CREATED, Json(receipt)))
}

pub async fn spawn(
    State(state): State<Arc<App>>,
    remote: Option<Extension<Access>>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    start_claude(state, remote, body, true).await
}

pub(crate) async fn start_claude(
    state: Arc<App>, remote: Option<Extension<Access>>, body: Value, use_native_team: bool,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    require_spawn(&state)?;
    let bridge = state.config.docker;
    let mut target = Target::from_request(&body, bridge).ok_or_else(bad_input)?;
    let ids = upload_ids(body.get("attachments")).ok_or_else(bad_input)?;
    let images = crate::messages::images::parse(body.get("images"))?;
    let office_owner = body["inOffice"] == true && Access::owner(remote.as_deref());
    let settings = crate::codex_workspace::ModelSelection::parse(body.get("settings"))?;
    if settings.as_ref().is_some_and(|settings| !office_owner || !crate::codex_workspace::valid_claude_selection(settings)) {
        return Err(bad_input());
    }
    let team = if use_native_team {
        crate::team::session(&state, crate::team::Engine::Claude, office_owner)?
    } else { None };
    if settings.is_some() || team.is_some() { crate::team::require_helper(&state)?; }
    if !images.is_empty() {
        if !ids.is_empty() || body["inOffice"] != true { return Err(bad_input()); }
        return start_claude_images(state, target.display_folder(), &body, images, remote.as_deref(), settings.as_ref(), team.as_ref());
    }
    if let Some(text) = crate::reception::requested(&state, remote.as_deref(), body["inOffice"] == true && body["receptionNotes"] == true && target.prompt.len() <= 6_500, &target.prompt) { target.prompt = text; }
    let folder = target.display_folder();
    let id = unique_id();
    let view = queued_view(&id, bridge, json!({"folder":folder}));
    let local = {
        let mut jobs = state.jobs.lock().expect("jobs lock");
        let at = now();
        if bridge && !jobs.starts.host_ready(at) {
            return Err(error(StatusCode::CONFLICT, "host helper unavailable"));
        }
        if !jobs.starts.has_room(at) {
            return Err(error(
                StatusCode::TOO_MANY_REQUESTS,
                "too many pending requests",
            ));
        }
        let attachments = jobs.uploads.redeem(at, &ids).ok_or_else(bad_input)?;
        let launch = Launch {
            target,
            attachments,
            // A remote browser must never start the desktop app on the host.
            in_office: remote.is_some() || body["inOffice"] == true,
            settings,
            team,
        };
        if bridge {
            jobs.starts.start(&id, folder, Some(launch), at);
            None
        } else {
            jobs.starts.start(&id, folder, None, at);
            Some(launch)
        }
    };
    if let Some(launch) = local {
        tokio::spawn(async move {
            let root = setting_os("BITBUDDIES_ATTACHMENTS_DIR")
                .map(PathBuf::from)
                .unwrap_or_else(|| state.config.data.join("attachments"));
            let result = launch
                .run(
                    state.config.claude_bin.as_deref(),
                    &root,
                    BackgroundCheck::ExitStatus,
                )
                .await
                .map_err(str::to_owned);
            state
                .jobs
                .lock()
                .expect("jobs lock")
                .starts
                .finish(&id, result, false, now());
        });
    }
    Ok((StatusCode::CREATED, Json(view)))
}

fn start_claude_images(state: Arc<App>, folder: String, body: &Value, images: Vec<crate::messages::images::Image>, remote: Option<&Access>,
    settings: Option<&crate::codex_workspace::ModelSelection>, team: Option<&crate::team::SessionTeam>) -> Result<(StatusCode, Json<Value>), ApiError> {
    let text = body["prompt"].as_str().unwrap_or_default();
    if !claude_images::valid_text(text) { return Err(bad_input()); }
    let prompt = crate::reception::requested(&state, remote, body["receptionNotes"] == true, text);
    let text = prompt.as_deref().unwrap_or(text);
    let id = format!("ci-{}", unique_id());
    let bridge = state.config.docker;
    let view = queued_view(&id, bridge, json!({"folder":folder}));
    let mut request = json!({"id":id,"kind":"start","folder":folder,"text":text,
        "images":images.into_iter().map(crate::messages::images::Image::transport).collect::<Vec<_>>()});
    if let Some(settings) = settings { request["settings"] = json!(settings); }
    if let Some(team) = team { request["team"] = json!(team); }
    {
        let mut jobs = state.jobs.lock().expect("jobs lock");
        let at = now();
        if !jobs.claude_images_ready(&state.config, at) { return Err(crate::messages::images_unavailable()); }
        if !jobs.claude_images.has_room(at) { return Err(error(StatusCode::TOO_MANY_REQUESTS, "too many pending requests")); }
        jobs.claude_images.start(&id, folder, bridge.then(|| request.clone()), at);
    }
    if !bridge {
        tokio::spawn(async move {
            let result = run_claude_images_local(&state.config, &request).await.map_err(str::to_owned);
            state.jobs.lock().expect("jobs lock").claude_images.finish(&id, result, false, now());
        });
    }
    Ok((StatusCode::CREATED, Json(view)))
}

pub(crate) async fn run_claude_images_local(config: &crate::config::Config, request: &Value) -> Result<Value, &'static str> {
    let root = setting_os("BITBUDDIES_ATTACHMENTS_DIR").map(PathBuf::from).unwrap_or_else(|| config.data.join("attachments"));
    run_claude_images(config.claude_bin.as_deref(), &root, request).await
}

pub(crate) async fn run_claude_images(bin: Option<&std::path::Path>, root: &std::path::Path, request: &Value) -> Result<Value, &'static str> {
    let images = crate::messages::images::parse(request.get("images")).map_err(|_| "Invalid chat images.")?;
    if images.is_empty() { return Err("Invalid chat images."); }
    if request["kind"] == "stage" {
        let root = root.to_owned();
        let paths = tokio::task::spawn_blocking(move || claude_images::stage_for_external(&root, images))
            .await
            .map_err(|_| "Could not attach the images to this Claude Code session.")??;
        return Ok(json!({"how":"stage","paths":paths}));
    }
    let bin = bin.ok_or("Claude Code CLI unavailable")?;
    let text = request["text"].as_str().filter(|text| text.encode_utf16().count() <= 20_000 && claude_images::valid_text(text))
        .ok_or("invalid request")?.to_owned();
    let (job, session) = match request["kind"].as_str() {
        Some("start") => {
            let folder = request["folder"].as_str().map(std::path::Path::new).filter(|path| path.is_absolute()).ok_or("invalid request")?;
            let settings = crate::codex_workspace::ModelSelection::parse(request.get("settings")).map_err(|_| "invalid model or effort")?;
            let team = crate::team::job(request, crate::team::Engine::Claude)?;
            (claude::start_for_images(bin, folder, &text, settings.as_ref(), team.as_ref()).await?, None)
        }
        Some("prompt") => (
            request["job"].as_str().filter(|id| native_job_id(id)).ok_or("invalid request")?.to_owned(),
            Some(request["session"].as_str().filter(|id| crate::codex_workspace::valid_thread(id)).ok_or("invalid request")?.to_owned()),
        ),
        _ => return Err("invalid request"),
    };
    claude_images::deliver(bin, root, claude_images::Target { job: job.clone(), session }, text, images).await?;
    Ok(json!({"how":"cli","jobId":job}))
}

pub async fn spawned(State(state): State<Arc<App>>, Path(id): Path<String>) -> ApiResult {
    require_spawn(&state)?;
    let mut jobs = state.jobs.lock().expect("jobs lock");
    if id.starts_with("ci-") {
        let (folder, job) = jobs.claude_images.read(&id, now()).ok_or_else(not_found)?;
        return Ok(Json(render(&id, job, "opened", Value::clone, json!({"folder":folder}))));
    }
    let (folder, job) = jobs.starts.read(&id, now()).ok_or_else(not_found)?;
    Ok(Json(render(
        &id,
        job,
        "opened",
        Opened::fields,
        json!({"folder":folder}),
    )))
}

pub async fn dictation_status(State(state): State<Arc<App>>) -> ApiResult {
    require_voice(&state)?;
    let ready = state.config.whisper.is_some()
        || (state.config.docker
            && state
                .jobs
                .lock()
                .expect("jobs lock")
                .recordings
                .host_ready(now()));
    Ok(Json(json!({"available":ready})))
}

pub async fn dictate(
    State(state): State<Arc<App>>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    require_voice(&state)?;
    let bridge = state.config.docker;
    let whisper = state.config.whisper.clone();
    if !bridge && whisper.is_none() {
        return Err(error(StatusCode::CONFLICT, "local Whisper unavailable"));
    }
    let recording = Recording::read(&body).map_err(|_| bad_input())?;
    let id = unique_id();
    let view = queued_view(&id, bridge, json!({}));
    let local = {
        let mut jobs = state.jobs.lock().expect("jobs lock");
        let at = now();
        if bridge && !jobs.recordings.host_ready(at) {
            return Err(error(StatusCode::CONFLICT, "dictation helper unavailable"));
        }
        if !jobs.recordings.has_room(at) {
            return Err(error(
                StatusCode::TOO_MANY_REQUESTS,
                "too many pending audio files",
            ));
        }
        if bridge {
            jobs.recordings.start(&id, (), Some(recording), at);
            jobs.audio_ready.notify_waiters();
            None
        } else {
            jobs.recordings.start(&id, (), None, at);
            whisper.map(|whisper| (whisper, recording))
        }
    };
    if let Some((whisper, recording)) = local {
        tokio::spawn(async move {
            let result = whisper
                .transcribe(&state.config.data.join("dictation-temp"), recording)
                .await
                .map_err(str::to_owned);
            state
                .jobs
                .lock()
                .expect("jobs lock")
                .recordings
                .finish(&id, result, false, now());
        });
    }
    Ok((StatusCode::CREATED, Json(view)))
}

pub async fn dictation(State(state): State<Arc<App>>, Path(id): Path<String>) -> ApiResult {
    require_voice(&state)?;
    let mut jobs = state.jobs.lock().expect("jobs lock");
    let (_, job) = jobs.recordings.read(&id, now()).ok_or_else(not_found)?;
    Ok(Json(render(
        &id,
        job,
        "done",
        Transcript::fields,
        json!({}),
    )))
}

fn queued_view(id: &str, bridge: bool, initial: Value) -> Value {
    let view: View<'_, ()> = if bridge { View::Queued } else { View::Sent };
    render(id, view, "", |_| json!({}), initial)
}

fn render<R>(
    id: &str,
    job: View<'_, R>,
    done: &str,
    fields: impl FnOnce(&R) -> Value,
    mut value: Value,
) -> Value {
    let status = match job {
        View::Queued => "queued",
        View::Sent => "sent",
        View::Uncertain => "uncertain",
        View::Finished(Ok(result)) => {
            if let Value::Object(extra) = fields(result) {
                value
                    .as_object_mut()
                    .expect("job response object")
                    .extend(extra);
            }
            done
        }
        View::Finished(Err(reason)) => {
            value["error"] = json!(reason);
            "failed"
        }
    };
    value["id"] = json!(id);
    value["status"] = json!(status);
    value
}

#[derive(Deserialize)]
pub struct BridgeQuery {
    wait: Option<String>,
    limit: Option<usize>,
    claude_office: Option<String>,
    native_images: Option<String>,
}

enum Channel {
    Spawn,
    Dictation,
    Antigravity,
    ClaudeImages,
}

pub(crate) const CLAUDE_IMAGES_HELPER: &str = "x-bitbuddies-claude-images";

fn require_claude_helper(channel: &Channel, state: &App, headers: &HeaderMap) -> Result<(), ApiError> {
    if matches!(channel, Channel::ClaudeImages) && (!crate::pty::bridge::local(headers, state)
        || headers.contains_key(header::ORIGIN) || headers.contains_key("sec-fetch-site")
        || !headers.get(CLAUDE_IMAGES_HELPER).is_some_and(|version| version == "1")) {
        return Err(error(StatusCode::FORBIDDEN, "restricted to the container's host helper"));
    }
    Ok(())
}

impl Channel {
    fn select(state: &App, route: &str) -> Result<Self, ApiError> {
        if !state.config.docker {
            return Err(error(
                StatusCode::FORBIDDEN,
                "restricted to the container's host helper",
            ));
        }
        match route {
            "spawn" if state.config.spawn => Ok(Self::Spawn),
            "dictation" if state.config.messages => Ok(Self::Dictation),
            "antigravity" if state.config.messages => Ok(Self::Antigravity),
            "claude-images" if state.config.messages || state.config.spawn => Ok(Self::ClaudeImages),
            _ => Err(error(StatusCode::FORBIDDEN, "host helper disabled")),
        }
    }
}

pub async fn host_poll(
    State(state): State<Arc<App>>,
    Path(kind): Path<String>,
    Query(query): Query<BridgeQuery>,
    headers: HeaderMap,
    body: Option<Json<Value>>,
) -> ApiResult {
    let limit = query.limit.unwrap_or(usize::MAX).max(1);
    let channel = Channel::select(&state, &kind)?;
    require_claude_helper(&channel, &state, &headers)?;
    match channel {
        Channel::Spawn => {
            let mut jobs = state.jobs.lock().expect("jobs lock");
            let at = now();
            let supported = query.claude_office.as_deref() == Some("1");
            let mut spawns = Vec::new();
            for (id, job) in jobs.starts.checkout(at, limit) {
                if job.in_office && !supported {
                    // Legacy helpers open the desktop app on a failed background launch.
                    jobs.starts.finish(&id, Err("claude office host helper unavailable".into()), true, at);
                } else {
                    spawns.push(job.handoff(id));
                }
            }
            Ok(Json(json!({"spawns":spawns})))
        }
        Channel::Dictation => {
            let notification = state.jobs.lock().expect("jobs lock").audio_ready.clone();
            let ready = notification.notified();
            tokio::pin!(ready);
            ready.as_mut().enable();
            let checkout = || {
                state
                    .jobs
                    .lock()
                    .expect("jobs lock")
                    .recordings
                    .checkout(now(), limit)
            };
            let mut batch = checkout();
            if batch.is_empty() && query.wait.as_deref() == Some("1") {
                let _ = tokio::time::timeout(Duration::from_secs(7), ready).await;
                batch = checkout();
            }
            let dictations: Vec<_> = batch.into_iter().map(|(id, job)| job.handoff(id)).collect();
            Ok(Json(json!({"dictations":dictations})))
        }
        Channel::Antigravity => {
            let at = now();
            let active = body.as_ref().map_or_else(HashSet::new, |Json(value)| active_claims(value));
            let batch = {
                let mut mailbox = state.jobs.lock().expect("jobs lock");
                if query.native_images.as_deref() == Some("1") {
                    mailbox.antigravity_images_at = Some(at);
                }
                mailbox.antigravity.report_active(&active, at);
                mailbox.antigravity.checkout_ordered(at, limit.min(1), |id, session| {
                    id.starts_with("m-").then(|| session.clone())
                })
            };
            crate::messages::report_active(&state, &active, at);
            let jobs: Vec<_> = batch.into_iter().map(|(_, job)| job).collect();
            Ok(Json(json!({"jobs":jobs})))
        }
        Channel::ClaudeImages => {
            let mut mailbox = state.jobs.lock().expect("jobs lock");
            let jobs: Vec<_> = mailbox.claude_images.checkout(now(), 1).into_iter().map(|(_, job)| job).collect();
            Ok(Json(json!({"jobs":jobs})))
        }
    }
}

fn host_result<T>(result: &Value, parse: impl FnOnce(&Value) -> Option<T>) -> Result<T, String> {
    if result["ok"] == true {
        parse(result).ok_or_else(|| "invalid host response".into())
    } else {
        Err(clean(
            result["error"]
                .as_str()
                .unwrap_or("host refused the request"),
            300,
        ))
    }
}

fn active_claims(body: &Value) -> HashSet<&str> {
    body["active"].as_array().into_iter().flatten().take(64)
        .filter_map(Value::as_str)
        .filter(|id| id.len() <= 128)
        .collect()
}

pub async fn host_ack(
    State(state): State<Arc<App>>,
    Path(kind): Path<String>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> ApiResult {
    let channel = Channel::select(&state, &kind)?;
    require_claude_helper(&channel, &state, &headers)?;
    let mut settled = Vec::new();
    let mut staged = Vec::new();
    let mut jobs = state.jobs.lock().expect("jobs lock");
    let at = now();
    let results = body["results"].as_array().ok_or_else(bad_input)?;
    let active = if matches!(channel, Channel::Antigravity) { active_claims(&body) } else { HashSet::new() };
    match channel {
        Channel::Spawn => jobs.starts.acknowledge(at),
        Channel::Dictation => jobs.recordings.acknowledge(at),
        Channel::Antigravity => {
            jobs.antigravity.report_active(&active, at);
            jobs.antigravity.acknowledge(at);
            if body["nativeImages"] == true {
                jobs.antigravity_images_at = Some(at);
            }
        }
        Channel::ClaudeImages => jobs.claude_images.acknowledge(at),
    }
    for result in results.iter().take(16) {
        let Some(id) = result["id"].as_str().filter(|_| result["ok"].is_boolean()) else {
            continue;
        };
        match channel {
            Channel::Spawn => {
                let outcome = host_result(result, |reply| {
                    let how = match reply["how"].as_str()? {
                        "app" => "app",
                        "cli" => "cli",
                        _ => return None,
                    };
                    Some(Opened {
                        how,
                        note: reply["note"].as_str().map(|note| clean(note, 300)),
                        job_id: reply["jobId"].as_str().filter(|id| valid_job_id(id)).map(str::to_owned),
                    })
                });
                jobs.starts.finish(id, outcome, true, at);
            }
            Channel::Dictation => {
                let outcome = host_result(result, |reply| {
                    Some(Transcript {
                        text: reply["text"].as_str()?.chars().take(20_000).collect(),
                        lang: reply["lang"]
                            .as_str()
                            .unwrap_or_default()
                            .chars()
                            .take(16)
                            .collect(),
                    })
                });
                jobs.recordings.finish(id, outcome, true, at);
            }
            Channel::Antigravity => {
                let outcome = host_result(result, |reply| {
                    let session = reply["session"].as_str().filter(|id| id.len() <= 128);
                    Some(json!({"session":session}))
                });
                let message_outcome = outcome.as_ref().map(|_| ()).map_err(|error| error.clone());
                if jobs.antigravity.finish(id, outcome, true, at) && id.starts_with("m-") {
                    settled.push((id.to_owned(), message_outcome));
                }
            }
            Channel::ClaudeImages => {
                if !jobs.claude_images.checked_out(id) { continue; }
                let outcome = host_result(result, |reply| {
                    if reply["how"] == "stage" {
                        let paths: Vec<String> = reply["paths"]
                            .as_array()?
                            .iter()
                            .take(16)
                            .filter_map(|value| value.as_str())
                            .filter(|path| !path.trim().is_empty() && path.len() <= 4_096 && !path.contains('\0'))
                            .map(str::to_owned)
                            .collect();
                        return (!paths.is_empty()).then(|| json!({"how":"stage","paths":paths}));
                    }
                    let job = reply["jobId"].as_str().filter(|job| native_job_id(job))?;
                    Some(json!({"how":"cli","jobId":job}))
                });
                if id.starts_with("m-") {
                    match &outcome {
                        Ok(value) if value["how"] == "stage" => {
                            let paths: Vec<String> = value["paths"]
                                .as_array()
                                .into_iter()
                                .flatten()
                                .filter_map(|item| item.as_str().map(str::to_owned))
                                .collect();
                            staged.push((id.to_owned(), paths));
                        }
                        Ok(_) => settled.push((id.to_owned(), Ok(()))),
                        Err(reason) => settled.push((id.to_owned(), Err(reason.clone()))),
                    }
                }
                jobs.claude_images.finish(id, outcome, true, at);
            }
        }
    }
    drop(jobs);
    crate::messages::report_active(&state, &active, at);
    for (id, paths) in staged {
        crate::messages::release_staged_claude(&state, &id, paths);
    }
    for (id, outcome) in settled {
        crate::messages::settle(&state, &id, outcome);
    }
    Ok(Json(json!({"ok":true})))
}

// RFC 3986 component encoding for the Claude URI and delivery filename headers.
pub(crate) fn escape(input: &str) -> String {
    use std::fmt::Write as _;
    let mut encoded = String::new();
    for byte in input.bytes() {
        if byte.is_ascii_alphanumeric() || b"-._~".contains(&byte) {
            encoded.push(char::from(byte));
        } else {
            write!(&mut encoded, "%{byte:02X}").expect("write to string");
        }
    }
    encoded
}
