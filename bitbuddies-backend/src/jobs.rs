mod catalog;
mod claude;
mod files;
mod mailbox;
mod process;
#[cfg(test)]
mod tests;
mod voice;

pub(crate) use claude::{launch_host, valid_job_id};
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
    sources::{clean, now},
};
use axum::{
    Json,
    extract::{Path, Query, State},
    http::StatusCode,
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{path::PathBuf, sync::Arc, time::Duration};
use tokio::sync::Notify;

pub struct Jobs {
    uploads: Uploads,
    starts: Mailbox<Launch, Opened, String>,
    recordings: Mailbox<Recording, Transcript>,
    audio_ready: Arc<Notify>,
    /// Antigravity ACP jobs: session starts and messages (ids starting with `m-`).
    antigravity: Mailbox<Value, Value, String>,
}

impl Default for Jobs {
    fn default() -> Self {
        Self {
            uploads: Uploads::default(),
            starts: Mailbox::new(5, 60_000, 600_000),
            recordings: Mailbox::new(4, 180_000, 300_000),
            audio_ready: Arc::default(),
            antigravity: Mailbox::new(16, 60_000, 600_000),
        }
    }
}

impl Jobs {
    pub(crate) fn antigravity_host_ready(&self, at: u64) -> bool {
        self.antigravity.host_ready(at)
    }

    /// Queues a message for the host helper. False when no helper is connected.
    pub(crate) fn hand_prompt(&mut self, id: &str, session: &str, text: &str, at: u64) -> bool {
        if !self.antigravity.host_ready(at) || !self.antigravity.has_room(at) {
            return false;
        }
        let job = json!({"id":id,"kind":"prompt","session":session,"text":text});
        self.antigravity.start(id, String::new(), Some(job), at);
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
    Json(body): Json<Value>,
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
        let handoff =
            bridge.then(|| json!({"id":id,"kind":"start","folder":folder,"prompt":prompt}));
        jobs.antigravity.start(&id, folder.clone(), handoff, at);
    }
    if let Some(engine) = state.acp.clone().filter(|_| !bridge) {
        tokio::spawn(async move {
            let result = engine
                .start(std::path::Path::new(&folder), &prompt)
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
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    require_spawn(&state)?;
    let bridge = state.config.docker;
    let target = Target::from_request(&body, bridge).ok_or_else(bad_input)?;
    let ids = upload_ids(body.get("attachments")).ok_or_else(bad_input)?;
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
            in_office: body["inOffice"] == true,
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

pub async fn spawned(State(state): State<Arc<App>>, Path(id): Path<String>) -> ApiResult {
    require_spawn(&state)?;
    let mut jobs = state.jobs.lock().expect("jobs lock");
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
}

enum Channel {
    Spawn,
    Dictation,
    Antigravity,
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
            _ => Err(error(StatusCode::FORBIDDEN, "host helper disabled")),
        }
    }
}

pub async fn host_poll(
    State(state): State<Arc<App>>,
    Path(kind): Path<String>,
    Query(query): Query<BridgeQuery>,
) -> ApiResult {
    let limit = query.limit.unwrap_or(usize::MAX).max(1);
    match Channel::select(&state, &kind)? {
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
            let batch = state
                .jobs
                .lock()
                .expect("jobs lock")
                .antigravity
                .checkout(now(), limit);
            let jobs: Vec<_> = batch.into_iter().map(|(_, job)| job).collect();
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

pub async fn host_ack(
    State(state): State<Arc<App>>,
    Path(kind): Path<String>,
    Json(body): Json<Value>,
) -> ApiResult {
    let channel = Channel::select(&state, &kind)?;
    let mut settled = Vec::new();
    let mut jobs = state.jobs.lock().expect("jobs lock");
    let at = now();
    match channel {
        Channel::Spawn => jobs.starts.acknowledge(at),
        Channel::Dictation => jobs.recordings.acknowledge(at),
        Channel::Antigravity => jobs.antigravity.acknowledge(at),
    }
    for result in body["results"].as_array().into_iter().flatten().take(16) {
        let Some(id) = result["id"].as_str() else {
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
                if id.starts_with("m-") {
                    settled.push((id.to_owned(), outcome.clone().map(|_| ())));
                }
                jobs.antigravity.finish(id, outcome, true, at);
            }
        }
    }
    drop(jobs);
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
