pub(crate) mod bridge;
#[cfg(windows)]
mod console;
mod process;

use self::process::Process;
#[cfg(windows)]
pub(crate) use self::process::run_console_helper;
use crate::{
    api::{ApiError, ApiResult, App, bad_input, error, event, not_found, sse},
    config::{Config, Provider},
    office::{display_path, str_at, unique_id},
    sources::{now, read_json},
};
use axum::{
    Extension, Json,
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    response::{
        Response, Sse,
        sse::{Event, KeepAlive},
    },
};
#[cfg(not(windows))]
use portable_pty::ChildKiller;
use portable_pty::{CommandBuilder, MasterPty, PtyPair, PtySize, native_pty_system};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    convert::Infallible,
    io::{Read, Write},
    path::{Path as FsPath, PathBuf},
    sync::{Arc, Mutex, mpsc},
    thread,
    time::Duration,
};
use tokio::sync::broadcast;

const MAX_TERMINALS: usize = 6;
const KEEP_AFTER_EXIT: u64 = 30_000;
pub(crate) const INHERITED_SESSION_VARS: &[&str] = &[
    "CLAUDECODE",
    "AI_AGENT",
    "CLAUDE_PID",
    "CLAUDE_EFFORT",
    "CLAUDE_CODE_CHILD_SESSION",
    "CLAUDE_CODE_SESSION_ID",
    "CLAUDE_CODE_SESSION_ATTENDED",
    "CLAUDE_CODE_ENTRYPOINT",
    "CLAUDE_CODE_EXECPATH",
    "CLAUDE_CODE_MESSAGING_SOCKET",
    "CLAUDE_CODE_MESSAGING_TOKEN",
    "CLAUDE_CODE_SSE_PORT",
];

#[derive(Default)]
pub struct Terminals {
    sessions: BTreeMap<String, Arc<Terminal>>,
}

struct Terminal {
    info: Mutex<Value>,
    master: Mutex<Option<Box<dyn MasterPty + Send>>>,
    #[cfg(windows)]
    killer: Process,
    #[cfg(not(windows))]
    killer: Mutex<Box<dyn ChildKiller + Send + Sync>>,
    input: Mutex<Option<mpsc::SyncSender<String>>>,
    screen: Mutex<vt100::Parser>,
    events: broadcast::Sender<(&'static str, Value)>,
}

impl Terminals {
    pub fn snapshot(&mut self, config: &Config) -> (Value, Vec<Value>) {
        let at = now();
        self.sessions.retain(|_, t| {
            t.info
                .lock()
                .expect("pty info")
                .get("exitedAt")
                .and_then(Value::as_u64)
                .is_none_or(|left| at.saturating_sub(left) < KEEP_AFTER_EXIT)
        });
        let info = self
            .sessions
            .values()
            .map(|pty| pty.info.lock().expect("pty info").clone())
            .collect();
        let enabled = enabled(config).is_ok();
        (
            json!({"enabled":enabled,"reason":if enabled {Value::Null} else {json!("Set BITBUDDIES_PTY=1 and install Claude Code")}}),
            info,
        )
    }
}

fn enabled(config: &Config) -> Result<&FsPath, ApiError> {
    config
        .claude_bin
        .as_deref()
        .filter(|_| config.host.is_loopback() && !config.docker)
        .ok_or_else(|| error(StatusCode::FORBIDDEN, "interactive terminal is disabled"))
}

pub(crate) fn snapshot(state: &App) -> (Value, Vec<Value>) {
    let (mut status, mut ptys) = state
        .pty
        .lock()
        .expect("pty registry")
        .snapshot(&state.config);
    let (antigravity, sessions) = state.antigravity_pty.snapshot(&state.config);
    status["antigravity"] = json!(antigravity);
    ptys.extend(sessions);
    (status, ptys)
}

pub async fn status(
    State(state): State<Arc<App>>,
    remote: Option<Extension<crate::remote::Access>>,
    headers: HeaderMap,
) -> ApiResult {
    let (mut status, mut ptys) = snapshot(&state);
    if !bridge::viewer(&headers, remote.as_deref(), &state) {
        status["antigravity"] = json!(false);
        ptys.retain(|term| term["provider"] != "antigravity");
    }
    Ok(Json(json!({"status":status,"ptys":ptys})))
}

pub async fn create(
    State(state): State<Arc<App>>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    enabled(&state.config)?;
    let result = tokio::task::spawn_blocking(move || {
        let _action = state.pty_actions.lock().expect("pty action lock");
        terminal_capacity(&state.pty)?;
        let cwd = folder(body["cwd"].as_str())?;
        let account = body["account"].as_str().filter(|id| !id.is_empty());
        TerminalPlan::new(&state, cwd, account, size(&body))?
            .prepare()?
            .open(&state.pty)
    })
    .await
    .map_err(pty_error)??;
    Ok((StatusCode::CREATED, Json(result)))
}

fn pty_error(_: impl std::fmt::Display) -> ApiError {
    error(
        StatusCode::INTERNAL_SERVER_ERROR,
        "the interactive terminal did not respond",
    )
}

fn size(body: &Value) -> PtySize {
    PtySize {
        cols: body["cols"].as_u64().unwrap_or(100).clamp(20, 400) as u16,
        rows: body["rows"].as_u64().unwrap_or(30).clamp(5, 200) as u16,
        pixel_width: 0,
        pixel_height: 0,
    }
}

fn folder(value: Option<&str>) -> Result<PathBuf, ApiError> {
    let raw = value
        .filter(|text| text.len() <= 4096 && !text.contains('\0'))
        .ok_or_else(bad_input)?;
    let path = FsPath::new(raw);
    if !path.is_absolute() {
        return Err(bad_input());
    }
    path.canonicalize()
        .ok()
        .filter(|path| path.is_dir())
        .ok_or_else(bad_input)
}

struct TerminalPlan {
    command: CommandBuilder,
    cwd: PathBuf,
    account: String,
    antigravity: bool,
    /// Runs on the host behind the Docker bridge, so its ID uses the bridge prefix.
    bridged: bool,
    size: PtySize,
    resume: Option<Resume>,
}

struct Resume {
    session: String,
    agent: String,
}

struct PreparedTerminal {
    plan: TerminalPlan,
    pair: PtyPair,
    reader: Box<dyn Read + Send>,
    writer: Box<dyn Write + Send>,
}

impl TerminalPlan {
    fn new(
        state: &App,
        cwd: PathBuf,
        account: Option<&str>,
        size: PtySize,
    ) -> Result<Self, ApiError> {
        let bin = enabled(&state.config)?;
        if !bin.is_file() {
            return Err(error(
                StatusCode::SERVICE_UNAVAILABLE,
                "Claude Code executable unavailable",
            ));
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            if !bin
                .metadata()
                .is_ok_and(|metadata| metadata.permissions().mode() & 0o111 != 0)
            {
                return Err(error(
                    StatusCode::SERVICE_UNAVAILABLE,
                    "Claude Code executable unavailable",
                ));
            }
        }
        let profile = state
            .config
            .profiles
            .iter()
            .find(|p| p.provider == Provider::Claude && account.is_none_or(|id| p.id == id));
        let Some(profile) = profile else {
            return Err(error(
                StatusCode::BAD_REQUEST,
                "unknown Claude Code account",
            ));
        };
        let mut command = terminal_command(bin, &cwd);
        for key in INHERITED_SESSION_VARS {
            command.env_remove(key);
        }
        command.env("CLAUDE_CONFIG_DIR", display_path(&profile.path));
        Ok(Self {
            command,
            cwd,
            account: profile.id.clone(),
            antigravity: false,
            bridged: false,
            size,
            resume: None,
        })
    }

    fn for_resume(mut self, resume: Resume) -> Self {
        self.command.args(["--resume", resume.session.as_str()]);
        self.resume = Some(resume);
        self
    }

    fn prepare(self) -> Result<PreparedTerminal, ApiError> {
        let pair = native_pty_system().openpty(self.size).map_err(pty_error)?;
        let reader = pair.master.try_clone_reader().map_err(pty_error)?;
        let writer = pair.master.take_writer().map_err(pty_error)?;
        Ok(PreparedTerminal {
            plan: self,
            pair,
            reader,
            writer,
        })
    }
}

fn terminal_command(bin: &FsPath, cwd: &FsPath) -> CommandBuilder {
    let mut command = CommandBuilder::new(bin);
    command.cwd(display_path(cwd));
    command.env("TERM", "xterm-256color");
    command.env("COLORTERM", "truecolor");
    command
}

fn terminal_capacity(registry: &Mutex<Terminals>) -> Result<(), ApiError> {
    let running = registry.lock().expect("pty registry").sessions.values()
        .filter(|p| p.info.lock().expect("pty info").get("exitedAt").is_none()).count();
    if running >= MAX_TERMINALS {
        return Err(error(StatusCode::TOO_MANY_REQUESTS, "too many open interactive terminals"));
    }
    Ok(())
}

impl PreparedTerminal {
    fn open(self, registry: &Mutex<Terminals>) -> Result<Value, ApiError> {
        let PreparedTerminal {
            plan,
            pair,
            mut reader,
            mut writer,
        } = self;
        let TerminalPlan {
            mut command,
            cwd,
            account,
            antigravity,
            bridged,
            size: initial,
            resume,
        } = plan;
        let id = format!("{}-{}", if antigravity || bridged { "ag" } else { "p" }, unique_id());
        let presence = antigravity.then(|| {
            command.env("BITBUDDIES_ANTIGRAVITY_LAUNCH", &id);
            crate::antigravity::ManagedPresence::start(id.clone())
        });
        let mut child = pair.slave.spawn_command(command).map_err(pty_error)?;
        drop(pair.slave);
        #[cfg(windows)]
        let killer = Process::from_child(&*child).map_err(|error| {
            let _ = child.kill();
            pty_error(error)
        })?;
        #[cfg(not(windows))]
        let killer = Mutex::new(child.clone_killer());
        let pid = child.process_id().unwrap_or_default();
        let mut info = json!({"id":id,"pid":pid,"cwd":display_path(&cwd),"account":account,
        "agentId":if antigravity { format!("{account}:{id}") } else { format!("{account}:{pid}") },"startedAt":now()});
        if antigravity { info["provider"] = json!("antigravity"); }
        if let Some(resume) = resume {
            info["resumed"] = json!(resume.session);
            info["fromAgent"] = json!(resume.agent);
        }
        let (input, incoming) = mpsc::sync_channel::<String>(32);
        let (events, _) = broadcast::channel(128);
        let terminal = Arc::new(Terminal {
            info: Mutex::new(info.clone()),
            master: Mutex::new(Some(pair.master)),
            killer,
            input: Mutex::new(Some(input)),
            screen: Mutex::new(vt100::Parser::new(initial.rows, initial.cols, 100)),
            events,
        });
        registry.lock()
            .expect("pty registry")
            .sessions
            .insert(id, terminal.clone());
        #[cfg(windows)]
        let (cursor_request, cursor_ready) = mpsc::sync_channel(1);
        thread::spawn(move || {
            #[cfg(windows)]
            if cursor_ready.recv_timeout(Duration::from_secs(3)) == Ok(true)
                && writer.write_all(b"\x1b[1;1R").is_err()
            {
                return;
            }
            while let Ok(data) = incoming.recv() {
                if writer
                    .write_all(data.as_bytes())
                    .and_then(|_| writer.flush())
                    .is_err()
                {
                    break;
                }
            }
        });
        let output = terminal.clone();
        let read = thread::spawn(move || {
            let mut bytes = [0u8; 16_384];
            let mut text = Vec::new();
            #[cfg(windows)]
            let mut cursor_request = Some(cursor_request);
            while let Ok(len) = reader.read(&mut bytes) {
                if len == 0 {
                    break;
                }
                let mut screen = output.screen.lock().expect("pty screen");
                #[cfg(not(windows))]
                screen.process(&bytes[..len]);
                text.extend_from_slice(&bytes[..len]);
                #[cfg(windows)]
                if let Some(sender) = cursor_request.take() {
                    // ConPTY can request its starting cursor position before the browser connects.
                    let query = b"\x1b[6n";
                    if text.len() < query.len() && query.starts_with(&text) {
                        cursor_request = Some(sender);
                        continue;
                    }
                    let inherits_cursor = text.starts_with(query);
                    if inherits_cursor {
                        text.drain(..query.len());
                    }
                    let _ = sender.send(inherits_cursor);
                    screen.process(&text);
                } else {
                    screen.process(&bytes[..len]);
                }
                let boundary = std::str::from_utf8(&text)
                    .err()
                    .filter(|err| err.error_len().is_none())
                    .map_or(text.len(), |err| err.valid_up_to());
                if boundary > 0 {
                    let data = String::from_utf8_lossy(&text[..boundary]);
                    let _ = output.events.send(("data", json!(data)));
                    text.drain(..boundary);
                }
            }
        });
        thread::spawn(move || {
            let code = child.wait().map(|status| status.exit_code()).unwrap_or(1);
            drop(presence);
            {
                let mut info = terminal.info.lock().expect("pty info");
                info["exitedAt"] = json!(now());
                info["exitCode"] = json!(code);
            }
            terminal.input.lock().expect("pty input").take();
            let master = terminal.master.lock().expect("pty master").take();
            drop(master);
            let _ = read.join();
            let _ = terminal.events.send(("exit", json!({"code":code})));
        });
        Ok(info)
    }
}

fn find(state: &App, id: &str) -> Result<Arc<Terminal>, ApiError> {
    enabled(&state.config)?;
    state
        .pty
        .lock()
        .expect("pty registry")
        .sessions
        .get(id)
        .cloned()
        .ok_or_else(not_found)
}

pub async fn input(
    State(state): State<Arc<App>>,
    Path(id): Path<String>,
    remote: Option<Extension<crate::remote::Access>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Result<StatusCode, ApiError> {
    let data = body["data"]
        .as_str()
        .filter(|data| data.len() <= 65_536)
        .ok_or_else(bad_input)?;
    if id.starts_with("ag-") {
        bridge::require_local(&headers, remote.as_deref(), &state)?;
        return bridge::input(&state, id, data).await;
    }
    let terminal = find(&state, &id)?;
    send_input(&terminal, data)?;
    Ok(StatusCode::NO_CONTENT)
}

fn send_input(terminal: &Terminal, data: &str) -> Result<(), ApiError> {
    if terminal
        .info
        .lock()
        .expect("pty info")
        .get("exitedAt")
        .is_some()
    {
        return Err(not_found());
    }
    terminal
        .input
        .lock()
        .expect("pty input")
        .as_ref()
        .ok_or_else(not_found)?
        .try_send(data.to_owned())
        .map_err(|_| error(StatusCode::TOO_MANY_REQUESTS, "terminal busy"))?;
    Ok(())
}

pub async fn resize(
    State(state): State<Arc<App>>,
    Path(id): Path<String>,
    remote: Option<Extension<crate::remote::Access>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Result<StatusCode, ApiError> {
    if id.starts_with("ag-") {
        bridge::require_local(&headers, remote.as_deref(), &state)?;
        return bridge::resize(&state, id, &body).await;
    }
    let terminal = find(&state, &id)?;
    let size = size(&body);
    tokio::task::spawn_blocking(move || resize_terminal(&terminal, size))
        .await
        .map_err(pty_error)??;
    Ok(StatusCode::NO_CONTENT)
}

fn resize_terminal(terminal: &Terminal, size: PtySize) -> Result<(), ApiError> {
    terminal
            .master
            .lock()
            .expect("pty master")
            .as_ref()
            .ok_or_else(not_found)?
            .resize(size)
            .map_err(pty_error)?;
        let mut screen = terminal.screen.lock().expect("pty screen");
        screen.screen_mut().set_size(size.rows, size.cols);
        if terminal.info.lock().expect("pty info")["provider"] == "antigravity" {
            let _ = terminal.events.send(("size", json!({"cols":size.cols, "rows":size.rows})));
        }
    Ok(())
}

fn terminate(terminal: &Terminal) -> Result<(), ApiError> {
    if terminal
        .info
        .lock()
        .expect("pty info")
        .get("exitedAt")
        .is_some()
    {
        return Ok(());
    }
    #[cfg(windows)]
    let result = terminal.killer.stop(false);
    #[cfg(not(windows))]
    let result = terminal.killer.lock().expect("pty child").kill();
    result.map_err(pty_error)
}

pub async fn close(
    State(state): State<Arc<App>>,
    Path(id): Path<String>,
    remote: Option<Extension<crate::remote::Access>>,
    headers: HeaderMap,
    Json(_): Json<Value>,
) -> Result<StatusCode, ApiError> {
    if id.starts_with("ag-") {
        bridge::require_local(&headers, remote.as_deref(), &state)?;
        return bridge::close(&state, id).await;
    }
    let terminal = find(&state, &id)?;
    tokio::task::spawn_blocking(move || terminate(&terminal))
        .await
        .map_err(pty_error)??;
    Ok(StatusCode::NO_CONTENT)
}

fn by_agent(state: &App, id: &str, resumed: bool) -> Option<Arc<Terminal>> {
    state
        .pty
        .lock()
        .expect("pty registry")
        .sessions
        .values()
        .find(|p| {
            let info = p.info.lock().expect("pty info");
            info.get("exitedAt").is_none()
                && (info["agentId"] == id || (resumed && info["fromAgent"] == id))
        })
        .cloned()
}

pub async fn stop(
    State(state): State<Arc<App>>,
    Path(id): Path<String>,
    Json(_): Json<Value>,
) -> Result<StatusCode, ApiError> {
    enabled(&state.config)?;
    tokio::task::spawn_blocking(move || {
        let _action = state.pty_actions.lock().expect("pty action lock");
        if let Some(terminal) = by_agent(&state, &id, false) {
            return terminate(&terminal);
        }
        let session = external(&state, &id)?;
        session.process.stop_external(false).map_err(pty_error)
    })
    .await
    .map_err(pty_error)??;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn takeover(
    State(state): State<Arc<App>>,
    Path(id): Path<String>,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    enabled(&state.config)?;
    if !body.is_object() {
        return Err(bad_input());
    }
    let result = tokio::task::spawn_blocking(move || {
        let _action = state.pty_actions.lock().expect("pty action lock");
        if let Some(terminal) = by_agent(&state, &id, true) {
            return Ok(terminal.info.lock().expect("pty info").clone());
        }
        let session = external(&state, &id)?;
        session.move_to_terminal(&state, id, size(&body))
    })
    .await
    .map_err(pty_error)??;
    Ok((StatusCode::CREATED, Json(result)))
}

struct External {
    id: String,
    account: String,
    cwd: String,
    process: Process,
}

impl External {
    fn move_to_terminal(
        self,
        state: &App,
        agent: String,
        size: PtySize,
    ) -> Result<Value, ApiError> {
        if !valid_resume_id(&self.id) {
            return Err(error(
                StatusCode::CONFLICT,
                "session has no valid ID to resume",
            ));
        }
        // Validate and acquire the PTY before asking the confirmed process to exit.
        // Start Claude only after it exits, so both processes cannot write the same session.
        terminal_capacity(&state.pty)?;
        let target = TerminalPlan::new(state, folder(Some(&self.cwd))?, Some(&self.account), size)?
            .for_resume(Resume {
                session: self.id,
                agent,
            })
            .prepare()?;
        self.process.stop_external(true).map_err(pty_error)?;
        target.open(&state.pty).map_err(|_| {
            error(StatusCode::INTERNAL_SERVER_ERROR,
                "the previous session ended but the terminal did not open. Resume it in Claude Code")
        })
    }
}

fn external(state: &App, agent_id: &str) -> Result<External, ApiError> {
    let bin = enabled(&state.config)?;
    let (account, id) = {
        let office = state.office.lock().expect("office lock");
        let agent = office
            .agent(agent_id)
            .filter(|agent| agent["status"] != "offline")
            .ok_or_else(not_found)?;
        if agent["provider"] != "claude" || agent["kind"] != "main" || agent_id.starts_with("demo:")
        {
            return Err(bad_input());
        }
        (
            str_at(agent, "account").to_owned(),
            str_at(agent, "sessionId").to_owned(),
        )
    };
    let pid = agent_id
        .strip_prefix(&account)
        .and_then(|pid| pid.strip_prefix(':'))
        .and_then(|pid| pid.parse::<u32>().ok())
        .filter(|pid| *pid > 0 && *pid != std::process::id())
        .ok_or_else(bad_input)?;
    let profile = state
        .config
        .profiles
        .iter()
        .find(|profile| profile.id == account && profile.provider == Provider::Claude)
        .ok_or_else(bad_input)?;
    let stale = || {
        error(
            StatusCode::CONFLICT,
            "the process no longer matches the Claude Code session",
        )
    };
    let registration_path = profile
        .path
        .join("sessions")
        .join(format!("{pid}.json"))
        .canonicalize()
        .ok()
        .filter(|path| path.starts_with(&profile.path))
        .ok_or_else(stale)?;
    let registration = read_json(&registration_path, 32_768)
        .filter(|record| record["pid"] == pid && record["sessionId"] == id)
        .ok_or_else(stale)?;
    let cwd = str_at(&registration, "cwd").to_owned();
    let process = Process::confirm(pid, &registration, bin).ok_or_else(stale)?;
    Ok(External {
        id,
        account,
        cwd,
        process,
    })
}

fn valid_resume_id(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(index, byte)| {
            if matches!(index, 8 | 13 | 18 | 23) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit()
            }
        })
}

pub async fn stream(
    State(state): State<Arc<App>>,
    Path(id): Path<String>,
    remote: Option<Extension<crate::remote::Access>>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    if id.starts_with("ag-") {
        bridge::require_local(&headers, remote.as_deref(), &state)?;
        return bridge::stream(&state, &id);
    }
    let terminal = find(&state, &id)?;
    let (mut updates, reset) = {
        let screen = terminal.screen.lock().expect("pty screen");
        (
            terminal.events.subscribe(),
            String::from_utf8_lossy(&screen.screen().state_formatted()).to_string(),
        )
    };
    let events = async_stream::stream! {
        yield Ok::<_,Infallible>(Event::default().retry(Duration::from_secs(2)));
        yield Ok(event("reset",&json!(reset)));
        let exit = terminal.info.lock().expect("pty info").get("exitCode").cloned();
        if let Some(code) = exit {
            yield Ok(event("exit",&json!({"code":code})));
            return;
        }
        loop {
            match updates.recv().await {
                Ok((kind,data)) => {
                    yield Ok(event(kind,&data));
                    if kind == "exit" { break; }
                }
                Err(broadcast::error::RecvError::Lagged(_)) => {
                    let reset = String::from_utf8_lossy(&terminal.screen.lock().expect("pty screen").screen().state_formatted()).to_string();
                    yield Ok(event("reset",&json!(reset)));
                }
                Err(broadcast::error::RecvError::Closed) => break,
            }
        }
    };
    Ok(sse(Sse::new(events).keep_alive(
        KeepAlive::new()
            .interval(Duration::from_secs(15))
            .text("ping"),
    )))
}
