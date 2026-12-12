//! Background Antigravity sessions over the Agent Client Protocol (`agy acp`).
//!
//! The engine runs on the computer that owns the folders: inside the server outside Docker,
//! or inside the host helper. It writes presence and transcripts to the Antigravity usage
//! folder, which the office already reads, and asks for permissions through the Bulletin API.
mod transcript;

use crate::{
    antigravity::{
        AcpRecord,
        models::{self, TurnSettings},
        questions,
    },
    office::display_path,
    sources::now,
};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, VecDeque},
    path::{Path, PathBuf},
    process::Stdio,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines},
    process::{Child, ChildStdin, ChildStdout, Command},
    sync::{OwnedSemaphorePermit, Semaphore, mpsc, oneshot},
    time::Instant,
};
use transcript::Log;

const MAX_SESSIONS: usize = 8;
const MAX_QUEUE: usize = 8;
const MAX_PROMPT: usize = 20_000;
const OPEN_TIMEOUT: Duration = Duration::from_secs(45);
const SETTINGS_TIMEOUT: Duration = Duration::from_secs(15);
const WRITE_TIMEOUT: Duration = Duration::from_secs(15);
/// Close the process after this long without work; the next message reopens it with `session/load`.
const IDLE: Duration = Duration::from_secs(30 * 60);
/// Forget a closed session after this long.
const DORMANT: Duration = Duration::from_secs(12 * 60 * 60);
const PERMISSION_TIMEOUT: Duration = Duration::from_secs(90);
/// ACP sessions have no terminal: their questions can only be answered in the office.
const QUESTION_TIMEOUT: Duration = Duration::from_secs(24 * 60 * 60);
/// Mode for the sessions BitBuddies opens: edits and safe commands run, irreversible actions ask.
const MODE: &str = "auto";
const TICK: Duration = Duration::from_millis(500);
const LINE_BYTES: usize = 8 * 1024 * 1024;

type Reply<T> = Result<T, &'static str>;
const ENDED: &str = "The connection to Antigravity ended.";
const QUEUE_INTERRUPTED: &str = "Antigravity disconnected before taking this message. Review it before sending again.";
const SETTINGS_UNCONFIRMED: &str = "Antigravity did not confirm the selected model or effort.";

/// The office's answer to a `session/request_permission`.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Decision {
    Allow { always: bool },
    Denied,
    /// Nobody answered in time, or the request could not reach the office.
    Expired,
}

impl Decision {
    /// Chat line explaining why Antigravity may end the turn without a reply.
    fn notice(self, tool: &str) -> Option<String> {
        let seconds = PERMISSION_TIMEOUT.as_secs();
        match self {
            Self::Allow { .. } => None,
            Self::Denied => Some(format!(
                "Permission denied for {tool}. Antigravity may end this turn without a reply; send a new message to continue."
            )),
            Self::Expired => Some(format!(
                "No reply within {seconds} s to the permission for {tool}, so it was denied. Antigravity may end this turn without a reply; send a new message to continue."
            )),
        }
    }
}

fn tool_title(params: &Value) -> String {
    params["toolCall"]["title"]
        .as_str()
        .map(str::trim)
        .filter(|title| !title.is_empty())
        .unwrap_or("Antigravity tool")
        .chars()
        .take(120)
        .collect()
}

fn offers(params: &Value, kind: &str) -> bool {
    params["options"]
        .as_array()
        .is_some_and(|options| options.iter().any(|option| option["kind"] == kind))
}

/// Asks the Bulletin of the BitBuddies server for a decision.
#[derive(Clone)]
pub(crate) struct Asker {
    client: reqwest::Client,
    base: String,
}

impl Asker {
    pub(crate) fn new(client: reqwest::Client, base: String) -> Self {
        Self { client, base }
    }

    /// No decision within the time limit refuses the request.
    async fn ask(&self, session: &str, params: &Value) -> Decision {
        let deadline = Instant::now() + PERMISSION_TIMEOUT;
        let tool = &params["toolCall"];
        let title = tool_title(params);
        let input = if tool["rawInput"].is_object() {
            tool["rawInput"].clone()
        } else {
            json!({"locations":tool["locations"]})
        };
        let mut body = json!({"session_id":session,"tool_name":title,
            "tool_input":input,"provider":"antigravity","timeout_ms":PERMISSION_TIMEOUT.as_millis() as u64});
        if offers(params, "allow_always") {
            body["permission_suggestions"] = json!([{"type":"addRules","behavior":"allow",
                "destination":"antigravity","rules":[{"toolName":title}]}]);
        }
        self.consult(&body, deadline).await.map_or(Decision::Expired, |outcome| decision(&outcome))
    }

    /// Asks the office the questions of an `elicitation/create` form and returns the reply to it.
    async fn answer(&self, session: &str, params: &Value) -> (Value, Option<String>) {
        let Some((questions, fields)) = questions::from_form(params) else {
            return (json!({"action":"decline"}), None);
        };
        let body = json!({"session_id":session,"tool_name":questions::TOOL,"tool_input":{"questions":questions},
            "provider":"antigravity","timeout_ms":QUESTION_TIMEOUT.as_millis() as u64});
        let outcome = self.consult(&body, Instant::now() + QUESTION_TIMEOUT).await;
        match outcome.as_ref().map(|outcome| (outcome["status"].as_str(), outcome["behavior"].as_str())) {
            Some((Some("decided"), Some("answer"))) => {
                if let Some(content) = outcome.as_ref().and_then(|outcome| questions::form_content(&fields, &outcome["answers"])) {
                    return (json!({"action":"accept","content":content}), None);
                }
                (json!({"action":"cancel"}), Some("The answers did not match the agent's questions. Send a new message to continue.".into()))
            }
            Some((Some("decided"), _)) => (json!({"action":"decline"}), Some("You declined to answer the agent's questions.".into())),
            _ => (json!({"action":"cancel"}), Some("Nobody answered the agent's questions in time. Send a new message to continue.".into())),
        }
    }

    /// Registers a request in the Bulletin and waits for its outcome until the deadline.
    async fn consult(&self, body: &Value, deadline: Instant) -> Option<Value> {
        // A lost registration response must not create another card for this invocation.
        let mut nonce = [0u8; 16];
        getrandom::fill(&mut nonce).ok()?;
        let mut registration = body.clone();
        registration["acp_operation"] = json!(format!("{:032x}", u128::from_le_bytes(nonce)));
        // Without anyone watching the office the request is skipped: keep trying until the limit.
        let id = loop {
            let remaining = deadline.checked_duration_since(Instant::now())?;
            registration["timeout_ms"] = json!(remaining.as_millis() as u64);
            let reply: Option<Value> = async {
                self.client
                    .post(format!("{}/api/permissions", self.base))
                    .json(&registration)
                    .timeout(Duration::from_secs(5))
                    .send()
                    .await
                    .ok()?
                    .error_for_status()
                    .ok()?
                    .json()
                    .await
                    .ok()
            }
            .await;
            if let Some(id) = reply.as_ref().and_then(|reply| reply["id"].as_str()) {
                break id.to_owned();
            }
            if Instant::now() + Duration::from_secs(3) >= deadline {
                return None;
            }
            tokio::time::sleep(Duration::from_secs(3)).await;
        };
        while Instant::now() < deadline {
            let outcome: Option<Value> = async {
                self.client
                    .get(format!("{}/api/permissions/{id}/wait?timeout=25", self.base))
                    .timeout(Duration::from_secs(30))
                    .send()
                    .await
                    .ok()?
                    .error_for_status()
                    .ok()?
                    .json()
                    .await
                    .ok()
            }
            .await;
            match outcome {
                Some(outcome) if outcome["status"] == "pending" => {}
                Some(outcome) => return Some(outcome),
                None => tokio::time::sleep(Duration::from_secs(2)).await,
            }
        }
        None
    }
}

fn decision(outcome: &Value) -> Decision {
    match (outcome["status"].as_str(), outcome["behavior"].as_str()) {
        (Some("decided"), Some("allow")) => Decision::Allow {
            always: !outcome["suggestion"].is_null(),
        },
        (Some("decided"), _) => Decision::Denied,
        _ => Decision::Expired,
    }
}

/// Picks the reply to `session/request_permission`. "Always" is used only when the office chose it
/// and Antigravity offered it; otherwise the choice applies once.
fn permission_result(params: &Value, decision: Decision) -> Value {
    let wanted: &[&str] = match decision {
        Decision::Allow { always: true } => &["allow_always", "allow_once"],
        Decision::Allow { always: false } => &["allow_once"],
        Decision::Denied | Decision::Expired => &["reject_once"],
    };
    let options = params["options"].as_array().map(Vec::as_slice).unwrap_or_default();
    wanted
        .iter()
        .find_map(|kind| options.iter().find(|option| option["kind"] == *kind))
        .and_then(|option| option["optionId"].as_str())
        .map_or_else(
            || json!({"outcome":{"outcome":"cancelled"}}),
            |id| json!({"outcome":{"outcome":"selected","optionId":id}}),
        )
}

enum Order {
    Prompt(QueuedPrompt),
    Close,
}

/// Rejects the orders waiting at the moment the connection was lost.
fn reject_buffered(commands: &mut mpsc::Receiver<Order>) -> bool {
    let mut closing = false;
    for _ in 0..commands.len() {
        match commands.try_recv() {
            Ok(Order::Prompt(next)) => { let _ = next.receipt.send(Err(QUEUE_INTERRUPTED)); }
            Ok(Order::Close) => closing = true,
            Err(_) => break,
        }
    }
    closing
}

struct Prompt {
    text: String,
    images: Vec<Value>,
    settings: Option<TurnSettings>,
}

impl Prompt {
    fn content(&self) -> Vec<Value> {
        let mut blocks = Vec::with_capacity(self.images.len() + 1);
        if !self.text.is_empty() {
            blocks.push(json!({"type":"text","text":self.text}));
        }
        blocks.extend(self.images.iter().cloned());
        blocks
    }
}

#[cfg(test)]
#[test]
fn chat_image_prompt_keeps_the_native_acp_image_block() {
    let data = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAen63NgAAAAASUVORK5CYII=";
    let images = crate::messages::images::parse(Some(&json!([{"mime":"image/png","data":data}]))).unwrap();
    let prompt = Prompt { text: String::new(), images: images.into_iter().map(crate::messages::images::Image::acp).collect(), settings: None };
    assert_eq!(prompt.content(), vec![json!({"type":"image","mimeType":"image/png","data":data})]);
}

pub(crate) struct Engine {
    bin: PathBuf,
    asker: Asker,
    sessions: Mutex<HashMap<String, mpsc::Sender<Order>>>,
    session_slots: Arc<Semaphore>,
}

impl Engine {
    pub(crate) fn new(bin: PathBuf, asker: Asker) -> Arc<Self> {
        crate::antigravity::spawn_models_refresh(bin.clone());
        Arc::new(Self {
            bin,
            asker,
            sessions: Mutex::default(),
            session_slots: Arc::new(Semaphore::new(MAX_SESSIONS)),
        })
    }

    pub(crate) fn bin(&self) -> &Path {
        &self.bin
    }

    fn reserve_session(&self) -> Reply<OwnedSemaphorePermit> {
        self.session_slots.clone().try_acquire_owned()
            .map_err(|_| "too many Antigravity sessions are open")
    }

    /// Opens a session in the folder and queues the first request. Returns the session id.
    pub(crate) async fn start(
        self: &Arc<Self>,
        folder: &Path,
        prompt: &str,
        settings: Option<TurnSettings>,
        team: Option<&crate::team::SessionTeam>,
    ) -> Reply<String> {
        let prompt = valid_prompt(prompt)?;
        let folder = folder
            .canonicalize()
            .ok()
            .filter(|folder| folder.is_dir())
            .ok_or("folder not found on this computer")?;
        let slot = self.reserve_session()?;
        self.sessions.lock().expect("acp sessions")
            .retain(|_, sender| !sender.is_closed());
        let team_files = team.map(crate::team::SessionTeam::antigravity_files).transpose()
            .map_err(|_| crate::team::UNAVAILABLE)?;
        let (mut connection, mut opened) = tokio::time::timeout(
            OPEN_TIMEOUT,
            Connection::open(&self.bin, &folder, None, team_files.as_ref().map(|files| files.root.as_path())),
        )
        .await
        .map_err(|_| "Antigravity did not open the session in time")??;
        if let Some(settings) = &settings {
            tokio::time::timeout(
                SETTINGS_TIMEOUT,
                connection.apply_settings(
                    &opened.session,
                    settings,
                    &mut opened.models,
                    &mut opened.config_options,
                ),
            ).await.map_err(|_| SETTINGS_UNCONFIRMED)??;
            opened.model = models::display_label(&opened.models, &opened.config_options);
        }
        let id = opened.session.clone();
        let record = AcpRecord::open(&id, &display_path(&folder), opened.model)
            .ok_or("could not record the Antigravity session")?;
        let (sender, receiver) = mpsc::channel(MAX_QUEUE);
        let mut log = Log::for_workspace(display_path(&folder));
        connection.restore_skills(&id, &mut log);
        log.set_turn_options(
            models::from_acp(&opened.models, &opened.config_options)
                .map(|catalog| catalog.to_value()),
        );
        if record.transcript(&log.snapshot()).is_ok() {
            log.saved();
        }
        let mut live = Live {
            _slot: slot,
            id: id.clone(),
            bin: self.bin.clone(),
            folder,
            asker: self.asker.clone(),
            record,
            log,
            models: opened.models,
            config_options: opened.config_options,
            connection: Some(connection),
            team_files,
            queue: VecDeque::new(),
            turn: None,
            asking: 0,
            generation: 0,
            active: Instant::now(),
        };
        if !prompt.is_empty() {
            live.write_prompt(&Prompt {
                text: prompt.to_owned(),
                images: Vec::new(),
                settings: None,
            }).await?;
        }
        self.sessions
            .lock()
            .expect("acp sessions")
            .insert(id.clone(), sender);
        tokio::spawn(live.run(receiver));
        Ok(id)
    }

    /// Queues a message. When `folder` is given for an external session not yet owned by this
    /// engine, resumes that session over ACP so idle terminal sessions can take messages too.
    pub(crate) async fn prompt(
        self: &Arc<Self>,
        session: &str,
        folder: Option<&Path>,
        text: &str,
        images: Vec<Value>,
        settings: Option<TurnSettings>,
    ) -> Reply<()> {
        let text = valid_prompt(text).and_then(|text| {
            (!text.is_empty() || !images.is_empty())
                .then_some(text)
                .ok_or("empty message")
        })?;
        let existing = self
            .sessions
            .lock()
            .expect("acp sessions")
            .get(session)
            .filter(|sender| !sender.is_closed())
            .cloned();
        let sender = match existing {
            Some(sender) => sender,
            None => match folder {
                Some(folder) => self.adopt(session, folder).await?,
                None => return Err("Antigravity session unavailable"),
            },
        };
        let (done, reply) = oneshot::channel();
        sender
            .try_send(Order::Prompt(QueuedPrompt {
                prompt: Prompt {
                    text: text.to_owned(),
                    images,
                    settings,
                },
                receipt: done,
            }))
            .map_err(|_| "the Antigravity session queue is full")?;
        reply.await.map_err(|_| ENDED)?
    }

    async fn adopt(self: &Arc<Self>, session: &str, folder: &Path) -> Reply<mpsc::Sender<Order>> {
        if session.is_empty()
            || session.len() > 128
            || !session
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        {
            return Err("invalid request");
        }
        let folder = folder
            .canonicalize()
            .ok()
            .filter(|folder| folder.is_dir())
            .ok_or("folder not found on this computer")?;
        {
            let mut sessions = self.sessions.lock().expect("acp sessions");
            sessions.retain(|_, sender| !sender.is_closed());
            if let Some(sender) = sessions.get(session).cloned() {
                return Ok(sender);
            }
        }
        let slot = self.reserve_session()?;
        let (mut connection, opened) = tokio::time::timeout(
            OPEN_TIMEOUT,
            Connection::open(&self.bin, &folder, Some(session), None),
        )
        .await
        .map_err(|_| "Antigravity did not reopen the session in time")??;
        let record = AcpRecord::open_external(session, &display_path(&folder), opened.model)
            .ok_or("could not record the Antigravity session")?;
        let (sender, receiver) = mpsc::channel(MAX_QUEUE);
        let mut log = Log::for_workspace(display_path(&folder));
        connection.restore_skills(session, &mut log);
        log.set_turn_options(
            models::from_acp(&opened.models, &opened.config_options)
                .map(|catalog| catalog.to_value()),
        );
        if record.transcript(&log.snapshot()).is_ok() {
            log.saved();
        }
        let live = Live {
            _slot: slot,
            id: session.to_owned(),
            bin: self.bin.clone(),
            folder,
            asker: self.asker.clone(),
            record,
            log,
            models: opened.models,
            config_options: opened.config_options,
            connection: Some(connection),
            team_files: None,
            queue: VecDeque::new(),
            turn: None,
            asking: 0,
            generation: 0,
            active: Instant::now(),
        };
        let mut sessions = self.sessions.lock().expect("acp sessions");
        if let Some(existing) = sessions.get(session).filter(|s| !s.is_closed()).cloned() {
            drop(sessions);
            let (connection, slot) = (live.connection, live._slot);
            tokio::spawn(async move {
                if let Some(connection) = connection {
                    connection.shutdown().await;
                }
                drop(slot);
            });
            return Ok(existing);
        }
        sessions.insert(session.to_owned(), sender.clone());
        drop(sessions);
        tokio::spawn(live.run(receiver));
        Ok(sender)
    }

    pub(crate) fn close(&self, session: &str) -> bool {
        self.sessions
            .lock()
            .expect("acp sessions")
            .remove(session)
            .map(|sender| sender.try_send(Order::Close))
            .is_some()
    }

    /// Runs a job handed over by the server through the host helper.
    pub(crate) async fn handle(self: &Arc<Self>, job: &Value) -> Reply<Value> {
        match job["kind"].as_str() {
            Some("start") => {
                let folder = job["folder"]
                    .as_str()
                    .filter(|path| path.len() <= 4096 && !path.contains('\0'))
                    .map(Path::new)
                    .filter(|path| path.is_absolute())
                    .ok_or("folder not found on this computer")?;
                let settings = TurnSettings::parse(job.get("settings"))
                    .map_err(|_| "invalid model or effort")?;
                let team = crate::team::job(job, crate::team::Engine::Antigravity)?;
                let session = self
                    .start(folder, job["prompt"].as_str().unwrap_or_default(), settings, team.as_ref())
                    .await?;
                Ok(json!({"session":session}))
            }
            Some("prompt" | "image-prompt") => {
                let session = job["session"].as_str().ok_or("invalid request")?;
                let folder = job["folder"]
                    .as_str()
                    .filter(|path| path.len() <= 4096 && !path.contains('\0'))
                    .map(Path::new)
                    .filter(|path| path.is_absolute());
                let settings = TurnSettings::parse(job.get("settings"))
                    .map_err(|_| "invalid model or effort")?;
                let images = if job["kind"] == "image-prompt" {
                    let images = job["images"].as_array().filter(|images| !images.is_empty()).ok_or("invalid request")?;
                    if images.iter().any(|block| block["type"] != "image" || block["mimeType"].as_str().is_none()
                        || block["data"].as_str().is_none_or(str::is_empty)) {
                        return Err("invalid image attachment");
                    }
                    images.clone()
                } else {
                    Vec::new()
                };
                self.prompt(
                    session,
                    folder,
                    job["text"].as_str().unwrap_or_default(),
                    images,
                    settings,
                )
                .await?;
                Ok(json!({}))
            }
            Some("close") => {
                let session = job["session"].as_str().ok_or("invalid request")?;
                self.close(session);
                Ok(json!({}))
            }
            _ => Err("invalid request"),
        }
    }
}

fn valid_prompt(text: &str) -> Reply<&str> {
    let text = text.trim();
    (text.len() <= MAX_PROMPT && !text.contains('\0'))
        .then_some(text)
        .ok_or("invalid request")
}

/// JSON-RPC id, result and an optional chat line for a permission reply.
type Answer = (u64, Value, Value, Option<String>);

struct QueuedPrompt {
    prompt: Prompt,
    receipt: oneshot::Sender<Reply<()>>,
}

struct Live {
    _slot: OwnedSemaphorePermit,
    id: String,
    bin: PathBuf,
    folder: PathBuf,
    asker: Asker,
    record: AcpRecord,
    log: Log,
    models: Value,
    config_options: Value,
    connection: Option<Connection>,
    team_files: Option<crate::team::TeamFiles>,
    queue: VecDeque<QueuedPrompt>,
    /// JSON-RPC id of the `session/prompt` in progress.
    turn: Option<u64>,
    asking: usize,
    generation: u64,
    active: Instant,
}

impl Live {
    async fn run(mut self, mut commands: mpsc::Receiver<Order>) {
        let (answers, mut answered) = mpsc::channel::<Answer>(8);
        let mut tick = tokio::time::interval(TICK);
        loop {
            let generation = self.generation;
            tokio::select! {
                command = commands.recv() => match command {
                    Some(Order::Prompt(next)) => self.enqueue(next).await,
                    Some(Order::Close) | None => break,
                },
                line = async {
                    match self.connection.as_mut() {
                        Some(connection) => connection.next().await,
                        None => std::future::pending().await,
                    }
                } => match line {
                    Some(message) => self.receive(message, &answers).await,
                    None => self.lost(),
                },
                Some((generation, id, result, notice)) = answered.recv() => {
                    if generation != self.generation {
                        continue;
                    }
                    if let Some(notice) = notice {
                        self.log.system(&notice, now());
                    }
                    self.asking = self.asking.saturating_sub(1);
                    if self.asking == 0 && self.turn.is_some() {
                        self.record.state("working");
                    }
                    self.active = Instant::now();
                    if let Some(connection) = self.connection.as_mut()
                        && connection.write(&json!({"jsonrpc":"2.0","id":id,"result":result})).await.is_err()
                    {
                        self.lost();
                    }
                }
                _ = tick.tick() => {
                    if self.log.dirty() && self.record.transcript(&self.log.snapshot()).is_ok() {
                        self.log.saved();
                    }
                    let quiet = self.turn.is_none() && self.queue.is_empty() && self.asking == 0;
                    if quiet && self.connection.is_some() && self.active.elapsed() >= IDLE {
                        if let Some(connection) = self.connection.take() {
                            connection.shutdown().await;
                        }
                    } else if self.connection.is_none() && self.active.elapsed() >= DORMANT {
                        break;
                    }
                }
            }
            if self.generation != generation && reject_buffered(&mut commands) {
                break;
            }
        }
        self.reject_queue(ENDED);
        if let Some(connection) = self.connection.take() {
            connection.shutdown().await;
        }
    }

    async fn enqueue(&mut self, next: QueuedPrompt) {
        if next.receipt.is_closed() {
            return;
        }
        let reason = if self.queue.len() >= MAX_QUEUE {
            Some("the Antigravity session queue is full")
        } else if let Err(reason) = self.connect().await {
            Some(reason)
        } else if !next.prompt.images.is_empty() && self.connection.as_ref().is_none_or(|connection| !connection.prompt_images) {
            Some("Attach images in the session terminal.")
        } else {
            None
        };
        if let Some(reason) = reason {
            let _ = next.receipt.send(Err(reason));
            return;
        }
        self.active = Instant::now();
        self.queue.push_back(next);
        self.dispatch().await;
    }

    async fn connect(&mut self) -> Reply<()> {
        if self.connection.is_none() {
            let (mut connection, opened) = tokio::time::timeout(
                OPEN_TIMEOUT,
                Connection::open(&self.bin, &self.folder, Some(&self.id), self.team_files.as_ref().map(|files| files.root.as_path())),
            )
            .await
            .map_err(|_| "Antigravity did not reopen the session in time")??;
            connection.restore_skills(&self.id, &mut self.log);
            if opened.models.is_object() {
                self.models = opened.models;
            }
            if opened.config_options.is_array() {
                self.config_options = opened.config_options;
            }
            self.sync_model_state();
            self.connection = Some(connection);
        }
        Ok(())
    }

    fn sync_model_state(&mut self) {
        if let Some(model) = models::display_label(&self.models, &self.config_options) {
            self.record.set_model(Some(model));
        }
        if let Some(catalog) = models::from_acp(&self.models, &self.config_options) {
            self.log.set_turn_options(Some(catalog.to_value()));
            if self.record.transcript(&self.log.snapshot()).is_ok() {
                self.log.saved();
            }
        }
    }

    async fn dispatch(&mut self) {
        while self.turn.is_none() && let Some(next) = self.queue.pop_front() {
            if next.receipt.is_closed() {
                continue;
            }
            let result = self.prepare_settings(&next.prompt).await;
            let result = match result {
                Ok(()) if next.receipt.is_closed() => continue,
                Ok(()) => self.write_prompt(&next.prompt).await,
                Err(reason) => Err(reason),
            };
            let _ = next.receipt.send(result);
            if result == Err(ENDED) {
                self.lost();
            }
        }
    }

    async fn prepare_settings(&mut self, prompt: &Prompt) -> Reply<()> {
        let Some(settings) = &prompt.settings else {
            return Ok(());
        };
        let connection = self.connection.as_mut().ok_or(ENDED)?;
        let applied = tokio::time::timeout(
            SETTINGS_TIMEOUT,
            connection.apply_settings(&self.id, settings, &mut self.models, &mut self.config_options),
        ).await.map_err(|_| SETTINGS_UNCONFIRMED)?;
        self.sync_model_state();
        applied
    }

    async fn write_prompt(&mut self, prompt: &Prompt) -> Reply<()> {
        let connection = self.connection.as_mut().ok_or(ENDED)?;
        let id = connection.id();
        let request = json!({"jsonrpc":"2.0","id":id,"method":"session/prompt",
            "params":{"sessionId":self.id,"prompt":prompt.content()}});
        connection.write(&request).await?;
        self.turn = Some(id);
        self.log.user(if prompt.text.is_empty() { "Image attachment" } else { &prompt.text }, now());
        self.record.state("working");
        Ok(())
    }

    async fn receive(&mut self, message: Value, answers: &mpsc::Sender<Answer>) {
        self.active = Instant::now();
        let at = now();
        match (message.get("id"), message["method"].as_str()) {
            (Some(id), None) => {
                if self.turn.is_some() && id.as_u64() == self.turn {
                    self.turn = None;
                    if let Some(error) = message["error"]["message"].as_str() {
                        self.log
                            .system(&format!("Antigravity stopped the request: {error}"), at);
                    } else if message["result"]["stopReason"] == "refusal" {
                        self.log.system("Antigravity refused the request.", at);
                    }
                    self.log.turn_end(at);
                    self.record.state("idle");
                    self.dispatch().await;
                }
            }
            (Some(id), Some("session/request_permission")) => {
                self.asking += 1;
                self.record.state("waiting");
                let (id, params, asker, session, answers, generation) = (
                    id.clone(),
                    message["params"].clone(),
                    self.asker.clone(),
                    self.id.clone(),
                    answers.clone(),
                    self.generation,
                );
                tokio::spawn(async move {
                    let decision = asker.ask(&session, &params).await;
                    let notice = decision.notice(&tool_title(&params));
                    let _ = answers.send((generation, id, permission_result(&params, decision), notice)).await;
                });
            }
            (Some(id), Some("elicitation/create")) if message["params"]["sessionId"] == self.id.as_str() => {
                self.asking += 1;
                self.record.state("waiting");
                let (id, params, asker, session, answers, generation) = (
                    id.clone(),
                    message["params"].clone(),
                    self.asker.clone(),
                    self.id.clone(),
                    answers.clone(),
                    self.generation,
                );
                tokio::spawn(async move {
                    let (result, notice) = asker.answer(&session, &params).await;
                    let _ = answers.send((generation, id, result, notice)).await;
                });
            }
            (Some(id), Some(_)) => {
                let reply = json!({"jsonrpc":"2.0","id":id,
                    "error":{"code":-32601,"message":"Not available in BitBuddies"}});
                if let Some(connection) = self.connection.as_mut()
                    && connection.write(&reply).await.is_err()
                {
                    self.lost();
                }
            }
            (None, Some("session/update")) if message["params"]["sessionId"] == self.id.as_str() => {
                let update = &message["params"]["update"];
                if update["sessionUpdate"] == "config_option_update"
                    && update["configOptions"].is_array()
                {
                    self.config_options = update["configOptions"].clone();
                    self.sync_model_state();
                }
                self.log.update(update, at);
            }
            _ => {}
        }
    }

    /// The process ended: keep the session so that the next message reopens it.
    fn lost(&mut self) {
        self.connection = None;
        self.generation += 1;
        self.reject_queue(QUEUE_INTERRUPTED);
        self.asking = 0;
        if self.turn.take().is_some() {
            self.log.system("Antigravity stopped before finishing the request.", now());
        }
        self.record.state("idle");
    }

    fn reject_queue(&mut self, reason: &'static str) {
        for queued in self.queue.drain(..) {
            let _ = queued.receipt.send(Err(reason));
        }
    }
}

struct Opened {
    session: String,
    model: Option<String>,
    models: Value,
    config_options: Value,
}

struct Connection {
    child: Child,
    input: ChildStdin,
    output: Lines<BufReader<ChildStdout>>,
    next: u64,
    opening_skills: Option<Value>,
    prompt_images: bool,
}

impl Connection {
    async fn open(bin: &Path, folder: &Path, resume: Option<&str>, team_path: Option<&Path>) -> Reply<(Self, Opened)> {
        let mut command = Command::new(bin);
        command.arg("acp");
        if let Some(path) = team_path { command.arg("--add-dir").arg(path); }
        command
            .current_dir(folder)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        #[cfg(windows)]
        command.creation_flags(0x08000000);
        let mut child = command.spawn().map_err(|_| "could not start Antigravity")?;
        let input = child.stdin.take().ok_or(ENDED)?;
        let output = BufReader::new(child.stdout.take().ok_or(ENDED)?).lines();
        let mut connection = Self {
            child,
            input,
            output,
            next: 0,
            opening_skills: None,
            prompt_images: false,
        };
        let hello = connection
            .call(
                "initialize",
                json!({"protocolVersion":1,
                    "clientCapabilities":{"fs":{"readTextFile":false,"writeTextFile":false},"terminal":false,"elicitation":{"form":{}}},
                    "clientInfo":{"name":"bitbuddies","title":"BitBuddies","version":env!("CARGO_PKG_VERSION")}}),
            )
            .await?;
        connection.prompt_images = hello["agentCapabilities"]["promptCapabilities"]["image"] == true;
        let cwd = display_path(folder);
        let (opened, modes) = match resume {
            Some(session) => {
                let params = json!({"sessionId":session,"cwd":cwd,"mcpServers":[]});
                // Prefer `session/resume` (no full history replay, returns current model); fall back to `session/load`.
                let mut reply = match connection.call("session/resume", params.clone()).await {
                    Ok(reply) => reply,
                    Err(_) => connection.call("session/load", params).await?,
                };
                let models = reply["models"].take();
                let config_options = reply["configOptions"].take();
                let model = models::display_label(&models, &config_options);
                let opened = Opened {
                    session: session.to_owned(),
                    model,
                    models,
                    config_options,
                };
                (opened, reply["modes"].take())
            }
            None => {
                let mut reply = connection
                    .call("session/new", json!({"cwd":cwd,"mcpServers":[]}))
                    .await?;
                let session = reply["sessionId"]
                    .as_str()
                    .filter(|id| !id.is_empty() && id.len() <= 128)
                    .ok_or(ENDED)?
                    .to_owned();
                let models = reply["models"].take();
                let config_options = reply["configOptions"].take();
                let model = models::display_label(&models, &config_options);
                let modes = reply["modes"].take();
                (
                    Opened {
                        session,
                        model,
                        models,
                        config_options,
                    },
                    modes,
                )
            }
        };
        connection.choose_mode(&opened.session, &modes).await;
        Ok((connection, opened))
    }

    async fn apply_settings(
        &mut self,
        session: &str,
        settings: &TurnSettings,
        models_value: &mut Value,
        config_options: &mut Value,
    ) -> Reply<()> {
        if config_options.is_array() {
            let changes = [("model", settings.model.as_deref()), ("thought_level", settings.effort.as_deref())];
            // Reapply each explicit selection because a timed-out RPC may have changed the engine.
            for (key, selected) in changes {
                let Some(selected) = selected else { continue };
                if !models::has_config_option(config_options, key, selected) {
                    return Err("Model selection is unavailable for this session.");
                }
                let reply = self.call(
                    "session/set_config_option",
                    json!({"sessionId":session,"configId":key,"value":selected}),
                ).await?;
                let applied = reply.get("configOptions")
                    .filter(|value| value.is_array())
                    .ok_or(SETTINGS_UNCONFIRMED)?;
                *config_options = applied.clone();
            }
            if changes.into_iter().any(|(key, selected)| {
                selected.is_some_and(|selected| models::current_config_value(config_options, key) != Some(selected))
            }) {
                return Err(SETTINGS_UNCONFIRMED);
            }
            return Ok(());
        }
        let model_id = models::resolve_model_id(models_value, settings)
            .ok_or("Model selection is unavailable for this session.")?;
        self.call(
            "session/set_model",
            json!({"sessionId":session,"modelId":model_id}),
        )
        .await?;
        if let Some(object) = models_value.as_object_mut() {
            object.insert("currentModelId".into(), json!(model_id));
        }
        Ok(())
    }

    /// Switches the session to [`MODE`] when Antigravity offers it. A refusal keeps its own mode.
    async fn choose_mode(&mut self, session: &str, modes: &Value) {
        let offered = modes["availableModes"]
            .as_array()
            .is_some_and(|modes| modes.iter().any(|mode| mode["id"] == MODE));
        if offered && modes["currentModeId"] != MODE {
            let _ = self
                .call("session/set_mode", json!({"sessionId":session,"modeId":MODE}))
                .await;
        }
    }

    fn id(&mut self) -> u64 {
        self.next += 1;
        self.next
    }

    fn restore_skills(&mut self, session: &str, log: &mut Log) {
        if let Some(update) = self.opening_skills.take().filter(|row| row["sessionId"] == session) {
            log.update(&update["update"], now());
        }
    }

    async fn write(&mut self, message: &Value) -> Reply<()> {
        let line = format!("{message}\n");
        tokio::time::timeout(WRITE_TIMEOUT, self.input.write_all(line.as_bytes()))
            .await
            .map_err(|_| ENDED)?
            .map_err(|_| ENDED)
    }

    /// Reads the next JSON message; `None` when the process ended.
    async fn next(&mut self) -> Option<Value> {
        loop {
            let line = self.output.next_line().await.ok()??;
            if line.len() > LINE_BYTES {
                continue;
            }
            if let Ok(message) = serde_json::from_str::<Value>(&line) {
                return Some(message);
            }
        }
    }

    async fn call(&mut self, method: &str, params: Value) -> Reply<Value> {
        let id = self.id();
        self.write(&json!({"jsonrpc":"2.0","id":id,"method":method,"params":params}))
            .await?;
        loop {
            let mut message = self.next().await.ok_or(ENDED)?;
            if message["id"].as_u64() == Some(id) && message.get("method").is_none() {
                return if message.get("error").is_some() {
                    Err("Antigravity refused the request")
                } else {
                    Ok(message["result"].take())
                };
            }
            if let (Some(other), Some(_)) = (message.get("id"), message["method"].as_str()) {
                let reply = json!({"jsonrpc":"2.0","id":other,
                    "error":{"code":-32601,"message":"Not available in BitBuddies"}});
                self.write(&reply).await?;
            } else if message["method"] == "session/update"
                && message["params"]["update"]["sessionUpdate"] == "available_commands_update"
            {
                self.opening_skills = Some(message["params"].take());
            }
        }
    }

    async fn shutdown(mut self) {
        drop(self.input);
        if tokio::time::timeout(Duration::from_secs(3), self.child.wait())
            .await
            .is_err()
        {
            let _ = self.child.start_kill();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn selected(id: &str) -> Value {
        json!({"outcome":{"outcome":"selected","optionId":id}})
    }

    #[test]
    fn pending_session_opens_use_the_same_slots_as_registered_sessions() {
        let engine = Engine {
            bin: PathBuf::new(),
            asker: Asker::new(reqwest::Client::new(), String::new()),
            sessions: Mutex::default(),
            session_slots: Arc::new(Semaphore::new(MAX_SESSIONS)),
        };
        let mut pending = (0..MAX_SESSIONS)
            .map(|_| engine.reserve_session().unwrap())
            .collect::<Vec<_>>();
        assert!(engine.sessions.lock().unwrap().is_empty());
        assert!(engine.reserve_session().is_err());
        drop(pending.pop());
        let _next = engine.reserve_session().unwrap();
        assert!(engine.reserve_session().is_err());
    }

    #[test]
    fn a_lost_connection_rejects_buffered_messages_before_any_later_submission() {
        let (sender, mut commands) = mpsc::channel(3);
        let submit = |text| {
            let (receipt, result) = oneshot::channel();
            let sent = sender.try_send(Order::Prompt(QueuedPrompt {
                prompt: Prompt { text: String::from(text), images: Vec::new(), settings: None },
                receipt,
            }));
            assert!(sent.is_ok());
            result
        };
        let mut first = submit("Earlier message");
        let mut second = submit("Another waiting message");
        assert!(first.try_recv().is_err());
        assert!(second.try_recv().is_err());
        assert!(!reject_buffered(&mut commands));
        assert_eq!(first.try_recv(), Ok(Err(QUEUE_INTERRUPTED)));
        assert_eq!(second.try_recv(), Ok(Err(QUEUE_INTERRUPTED)));
        let _later = submit("Explicit continuation");
        let Ok(Order::Prompt(later)) = commands.try_recv() else { panic!("continuation not received") };
        assert_eq!(later.prompt.text, "Explicit continuation");
        assert!(sender.try_send(Order::Close).is_ok());
        assert!(reject_buffered(&mut commands));
    }

    #[test]
    fn permission_replies_follow_the_office_choice() {
        let params = json!({"options":[
            {"optionId":"a","kind":"allow_always"},{"optionId":"b","kind":"allow_once"},
            {"optionId":"c","kind":"reject_once"}]});
        let once = Decision::Allow { always: false };
        let always = Decision::Allow { always: true };
        assert_eq!(permission_result(&params, once), selected("b"));
        assert_eq!(permission_result(&params, always), selected("a"));
        assert_eq!(permission_result(&params, Decision::Denied), selected("c"));
        assert_eq!(permission_result(&params, Decision::Expired), selected("c"));
        let only_once = json!({"options":[{"optionId":"b","kind":"allow_once"}]});
        assert_eq!(permission_result(&only_once, always), selected("b"));
        let only_always = json!({"options":[{"optionId":"a","kind":"allow_always"}]});
        assert_eq!(
            permission_result(&only_always, once),
            json!({"outcome":{"outcome":"cancelled"}})
        );
    }

    #[test]
    fn office_outcomes_map_to_decisions() {
        let allow = json!({"status":"decided","behavior":"allow"});
        let always = json!({"status":"decided","behavior":"allow","suggestion":0});
        let deny = json!({"status":"decided","behavior":"deny"});
        let expired = json!({"status":"released","reason":"expired"});
        assert_eq!(decision(&allow), Decision::Allow { always: false });
        assert_eq!(decision(&always), Decision::Allow { always: true });
        assert_eq!(decision(&deny), Decision::Denied);
        assert_eq!(decision(&expired), Decision::Expired);
    }

    #[test]
    fn refused_and_expired_requests_explain_the_silent_turn() {
        assert_eq!(Decision::Allow { always: true }.notice("Run rm"), None);
        let denied = Decision::Denied.notice("Run rm").unwrap();
        assert!(denied.starts_with("Permission denied for Run rm."));
        let expired = Decision::Expired.notice("Run rm").unwrap();
        assert!(expired.starts_with("No reply within 90 s to the permission for Run rm"));
        assert!(expired.contains("send a new message to continue"));
    }
}
