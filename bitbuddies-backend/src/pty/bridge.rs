//! A reverse PTY connection through the existing loopback Docker host helper.
use super::{
    Terminal, TerminalPlan, Terminals, resize_terminal, send_input, terminal_capacity,
    terminal_command, terminate,
};
use crate::{
    antigravity,
    api::{ApiError, App, bad_input, error, event, not_found, sse},
    codex_workspace::BRIDGE_HEADER,
    project_association,
    sources::now,
};
use axum::{
    Json,
    extract::{Request, State},
    http::{HeaderMap, StatusCode, header, uri::Authority},
    response::{
        IntoResponse, Response, Sse,
        sse::{Event, KeepAlive},
    },
};
use hyper_util::rt::TokioIo;
use portable_pty::PtySize;
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    convert::Infallible,
    io,
    path::PathBuf,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWrite, AsyncWriteExt},
    sync::{broadcast, mpsc, oneshot},
    time::{sleep, timeout},
};

const PROTOCOL: &str = "bitbuddies-terminal-v1";
const ROUTE: &str = "/api/host/antigravity-pty";
const FRAME_BYTES: usize = 2 * 1024 * 1024;
const RESPONSE_TIME: Duration = Duration::from_secs(8);
const PING_TIME: Duration = Duration::from_secs(5);
/// Sent by host helpers that can attach to Claude Code background sessions.
const CLAUDE_ATTACH_HEADER: &str = "x-bitbuddies-claude-attach";

#[derive(Clone, Copy, Deserialize, Serialize)]
struct Size {
    cols: u16,
    rows: u16,
}
impl Size {
    fn new(body: &Value) -> Self {
        let size = super::size(body);
        Self {
            cols: size.cols,
            rows: size.rows,
        }
    }

    fn checked(self) -> PtySize {
        PtySize {
            cols: self.cols.clamp(20, 400),
            rows: self.rows.clamp(5, 200),
            pixel_width: 0,
            pixel_height: 0,
        }
    }
}

#[derive(Deserialize, Serialize)]
enum Operation {
    Open { project: String, size: Size },
    /// Runs `claude attach` for a background job without stopping it.
    Attach { job: String, agent: String, size: Size },
    Input { id: String, data: String },
    Resize { id: String, size: Size },
    Close { id: String },
    Ping,
}

#[derive(Deserialize, Serialize)]
struct Opened {
    info: Value,
    size: Size,
}

#[derive(Deserialize, Serialize)]
enum Output {
    Data(String),
    Reset { screen: String, size: Size },
    Size(Size),
    Exit(u32),
}

#[derive(Deserialize, Serialize)]
enum Frame {
    Reply(Result<Option<Opened>, Failure>),
    Output { id: String, event: Output },
}

#[derive(Clone, Copy, Deserialize, Serialize)]
enum Failure {
    Project,
    Terminal,
    Busy,
    Launch,
    Claude,
}
impl Failure {
    fn api(self) -> ApiError {
        match self {
            Self::Project => error(
                StatusCode::BAD_REQUEST,
                "Antigravity needs a project folder on the host",
            ),
            Self::Terminal => not_found(),
            Self::Busy => error(StatusCode::TOO_MANY_REQUESTS, "terminal busy"),
            Self::Launch => error(
                StatusCode::SERVICE_UNAVAILABLE,
                "Could not open the Antigravity terminal",
            ),
            Self::Claude => error(
                StatusCode::SERVICE_UNAVAILABLE,
                "Could not open Claude Code on the host",
            ),
        }
    }
}

type Reply = Result<Option<Value>, ApiError>;
type Job = (Operation, oneshot::Sender<Reply>);
type EventSender = broadcast::Sender<(&'static str, Value)>;

#[derive(Default)]
pub(crate) struct Server(Mutex<Option<Arc<Link>>>);

struct Link {
    jobs: mpsc::Sender<Job>,
    claude_attach: bool,
    sessions: Mutex<BTreeMap<String, Arc<Mirror>>>,
    viewers: Arc<tokio::sync::Semaphore>,
}

struct Mirror {
    info: Mutex<Value>,
    screen: Mutex<vt100::Parser>,
    events: EventSender,
}

fn unavailable() -> ApiError {
    error(
        StatusCode::SERVICE_UNAVAILABLE,
        "Antigravity terminal is not connected to the host",
    )
}

fn finished(info: &Value) -> bool {
    info.get("exitedAt").is_some()
}

fn valid_id(id: &str) -> bool {
    id.starts_with("ag-")
        && id.len() <= 100
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
}

impl Server {
    fn link(&self) -> Result<Arc<Link>, ApiError> {
        self.0
            .lock()
            .expect("Antigravity bridge")
            .clone()
            .ok_or_else(unavailable)
    }

    pub(crate) fn snapshot(&self, config: &crate::config::Config) -> (bool, Vec<Value>) {
        let Ok(link) = self.link() else {
            return (false, Vec::new());
        };
        let at = now();
        let mut sessions = link.sessions.lock().expect("Antigravity terminals");
        sessions.retain(|_, term| {
            term.info.lock().expect("terminal info")["exitedAt"]
                .as_u64()
                .is_none_or(|left| at.saturating_sub(left) < super::KEEP_AFTER_EXIT)
        });
        let list = sessions
            .iter()
            .map(|(id, term)| {
                let mut info = term.info.lock().expect("terminal info");
                if !finished(&info) && info["provider"] != "claude" {
                    info["agentId"] = json!(
                        antigravity::managed_agent(config, id, at)
                            .unwrap_or_else(|| format!("{}:{id}", antigravity::ACCOUNT))
                    );
                }
                info.clone()
            })
            .collect();
        (true, list)
    }
}

impl Link {
    fn find(&self, id: &str) -> Result<Arc<Mirror>, ApiError> {
        self.sessions
            .lock()
            .expect("Antigravity terminals")
            .get(id)
            .cloned()
            .ok_or_else(not_found)
    }

    fn attach(&self, opened: Opened) -> Reply {
        let id = opened.info["id"]
            .as_str()
            .filter(|id| valid_id(id))
            .ok_or_else(bad_input)?
            .to_owned();
        let size = opened.size.checked();
        let (events, _) = broadcast::channel(128);
        let mut terminals = self.sessions.lock().expect("Antigravity terminals");
        if terminals.contains_key(&id) || terminals.len() >= 64 {
            return Err(bad_input());
        }
        terminals.insert(
            id,
            Arc::new(Mirror {
                info: Mutex::new(opened.info.clone()),
                screen: Mutex::new(vt100::Parser::new(size.rows, size.cols, 0)),
                events,
            }),
        );
        Ok(Some(opened.info))
    }

    async fn call(&self, op: Operation) -> Reply {
        let (reply, result) = oneshot::channel();
        self.jobs.try_send((op, reply)).map_err(|err| match err {
            mpsc::error::TrySendError::Full(_) => Failure::Busy.api(),
            mpsc::error::TrySendError::Closed(_) => unavailable(),
        })?;
        timeout(RESPONSE_TIME, result)
            .await
            .map_err(|_| unavailable())?
            .map_err(|_| unavailable())?
    }
}

impl Mirror {
    fn apply(&self, event: Output) {
        match event {
            Output::Data(data) => {
                let mut screen = self.screen.lock().expect("terminal screen");
                screen.process(data.as_bytes());
                let _ = self.events.send(("data", json!(data)));
            }
            Output::Reset { screen, size } => {
                let mut parser = self.screen.lock().expect("terminal screen");
                let size = size.checked();
                *parser = vt100::Parser::new(size.rows, size.cols, 0);
                parser.process(screen.as_bytes());
                let _ = self.events.send(("reset", json!(screen)));
            }
            Output::Size(size) => {
                let size = size.checked();
                self.screen
                    .lock()
                    .expect("terminal screen")
                    .screen_mut()
                    .set_size(size.rows, size.cols);
            }
            Output::Exit(code) => {
                let mut info = self.info.lock().expect("terminal info");
                if finished(&info) {
                    return;
                }
                info["exitedAt"] = json!(now());
                info["exitCode"] = json!(code);
                let _ = self.events.send(("exit", json!({"code":code})));
            }
        }
    }
}

pub(crate) fn local(headers: &HeaderMap, state: &App) -> bool {
    state.config.docker
        && state.config.local
        && headers
            .get(header::HOST)
            .and_then(|host| host.to_str().ok())
            .and_then(|host| host.parse::<Authority>().ok())
            .is_some_and(|host| {
                let name = host.host().trim_matches(['[', ']']);
                matches!(name, "localhost" | "bitbuddies.localhost")
                    || name
                        .parse::<std::net::IpAddr>()
                        .is_ok_and(|ip| ip.is_loopback())
            })
}

/// Whether the request comes from the office owner's browser: on the host itself or through a
/// full-access remote session. The host helper keeps its own, stricter check.
pub(crate) fn viewer(
    headers: &HeaderMap,
    remote: Option<&crate::remote::Access>,
    state: &App,
) -> bool {
    match remote {
        Some(_) => {
            state.config.docker && state.config.local && crate::remote::Access::remote_owner(remote)
        }
        None => local(headers, state),
    }
}

pub(crate) fn require_local(
    headers: &HeaderMap,
    remote: Option<&crate::remote::Access>,
    state: &App,
) -> Result<(), ApiError> {
    if !viewer(headers, remote, state) {
        return Err(error(
            StatusCode::FORBIDDEN,
            "Antigravity terminal is local only",
        ));
    }
    Ok(())
}

fn helper(headers: &HeaderMap, state: &App) -> bool {
    local(headers, state)
        && !headers.contains_key(header::ORIGIN)
        && !headers.contains_key("sec-fetch-site")
        && headers
            .get(BRIDGE_HEADER)
            .is_some_and(|value| value == PROTOCOL)
        && headers
            .get(header::UPGRADE)
            .is_some_and(|value| value == PROTOCOL)
        && headers
            .get(header::CONNECTION)
            .and_then(|value| value.to_str().ok())
            .is_some_and(|value| {
                value
                    .split(',')
                    .any(|token| token.trim().eq_ignore_ascii_case("upgrade"))
            })
}

pub(crate) async fn upgrade(
    State(state): State<Arc<App>>,
    mut request: Request,
) -> Result<Response, ApiError> {
    if request
        .extensions()
        .get::<crate::remote::Access>()
        .is_some()
        || !helper(request.headers(), &state)
    {
        return Err(error(
            StatusCode::FORBIDDEN,
            "Access is restricted to the host helper.",
        ));
    }
    let claude_attach = request
        .headers()
        .get(CLAUDE_ATTACH_HEADER)
        .is_some_and(|value| value == "1");
    let upgrade = hyper::upgrade::on(&mut request);
    tokio::spawn(async move {
        if let Ok(Ok(socket)) = timeout(RESPONSE_TIME, upgrade).await {
            let _ = server(state, TokioIo::new(socket), claude_attach).await;
        }
    });
    Ok((
        StatusCode::SWITCHING_PROTOCOLS,
        [(header::CONNECTION, "upgrade"), (header::UPGRADE, PROTOCOL)],
    )
        .into_response())
}

async fn server(
    state: Arc<App>,
    socket: impl AsyncRead + AsyncWrite + Unpin + Send + 'static,
    claude_attach: bool,
) -> io::Result<()> {
    let (jobs, mut queue) = mpsc::channel::<Job>(24);
    let link = Arc::new(Link {
        jobs,
        claude_attach,
        sessions: Mutex::default(),
        viewers: Arc::new(tokio::sync::Semaphore::new(8)),
    });
    {
        let mut current = state.antigravity_pty.0.lock().expect("Antigravity bridge");
        if current.is_some() {
            return Ok(());
        }
        *current = Some(link.clone());
    }
    state.publish_snapshot();
    let (reader, mut writer) = tokio::io::split(socket);
    let (mut incoming, _reader_guard) = frames::<Frame>(reader);
    let result = async {
        let mut heartbeat = tokio::time::interval(PING_TIME);
        heartbeat.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        loop {
            let (op, response) = tokio::select! {
                job = queue.recv() => {
                    let Some((op, response)) = job else { break; };
                    if response.is_closed() { continue; }
                    (op, Some(response))
                }
                _ = heartbeat.tick() => (Operation::Ping, None),
                frame = incoming.recv() => {
                    accept_output(&state, &link, frame.ok_or_else(disconnected)?)?;
                    continue;
                }
            };
            timeout(RESPONSE_TIME, async {
                write_frame(&mut writer, &op).await?;
                loop {
                    match incoming.recv().await.ok_or_else(disconnected)? {
                        Frame::Reply(result) => {
                            let reply = match result {
                                Ok(Some(opened)) if matches!(op, Operation::Open { .. } | Operation::Attach { .. }) => {
                                    let result = link.attach(opened);
                                    state.publish_snapshot();
                                    result
                                }
                                Ok(None) => Ok(None),
                                Ok(Some(_)) => return Err(disconnected()),
                                Err(reason) => Err(reason.api()),
                            };
                            if let Some(response) = response {
                                let _ = response.send(reply);
                            }
                            break;
                        }
                        frame => accept_output(&state, &link, frame)?,
                    }
                }
                Ok::<_, io::Error>(())
            })
            .await??;
        }
        Ok(())
    }
    .await;
    state
        .antigravity_pty
        .0
        .lock()
        .expect("Antigravity bridge")
        .take();
    let sessions = std::mem::take(&mut *link.sessions.lock().expect("Antigravity terminals"));
    for terminal in sessions.into_values() {
        terminal.apply(Output::Exit(1));
    }
    state.publish_snapshot();
    result
}

fn accept_output(state: &App, link: &Link, frame: Frame) -> io::Result<()> {
    let Frame::Output { id, event } = frame else {
        return Err(disconnected());
    };
    if let Ok(terminal) = link.find(&id) {
        let exit = matches!(event, Output::Exit(_));
        terminal.apply(event);
        if exit {
            state.publish_snapshot();
        }
    }
    Ok(())
}

fn disconnected() -> io::Error {
    io::Error::other("Antigravity terminal bridge disconnected")
}

struct ReaderTask(tokio::task::JoinHandle<()>);
impl Drop for ReaderTask {
    fn drop(&mut self) {
        self.0.abort();
    }
}

fn frames<T: DeserializeOwned + Send + 'static>(
    mut socket: impl AsyncRead + Unpin + Send + 'static,
) -> (mpsc::Receiver<T>, ReaderTask) {
    let (send, receive) = mpsc::channel(32);
    let task = tokio::spawn(async move {
        while let Ok(size) = socket.read_u32().await {
            if size == 0 || size as usize > FRAME_BYTES {
                break;
            }
            let mut bytes = vec![0; size as usize];
            if socket.read_exact(&mut bytes).await.is_err() {
                break;
            }
            let Ok(frame) = serde_json::from_slice(&bytes) else {
                break;
            };
            if send.send(frame).await.is_err() {
                break;
            }
        }
    });
    (receive, ReaderTask(task))
}

async fn write_frame(
    socket: &mut (impl AsyncWrite + Unpin),
    value: &impl Serialize,
) -> io::Result<()> {
    let data = serde_json::to_vec(value)?;
    if data.len() > FRAME_BYTES {
        return Err(io::Error::other("terminal frame too large"));
    }
    socket.write_u32(data.len() as u32).await?;
    socket.write_all(&data).await?;
    socket.flush().await
}

#[derive(Default)]
struct HostTerminals(Mutex<Terminals>);
impl Drop for HostTerminals {
    fn drop(&mut self) {
        if let Ok(registry) = self.0.get_mut() {
            for terminal in registry.sessions.values() {
                let _ = terminate(terminal);
            }
        }
    }
}

fn host_terminal(registry: &HostTerminals, id: &str) -> Result<Arc<Terminal>, Failure> {
    registry
        .0
        .lock()
        .expect("host terminals")
        .sessions
        .get(id)
        .cloned()
        .ok_or(Failure::Terminal)
}

fn perform(
    registry: &HostTerminals,
    bins: &HostBins,
    root: &std::path::Path,
    op: Operation,
) -> Result<(Option<Opened>, Option<Arc<Terminal>>), Failure> {
    let bin = bins.antigravity.as_path();
    match op {
        Operation::Open { project, size } => {
            let cwd =
                project_association::project_folder(root, &project).ok_or(Failure::Project)?;
            {
                let mut terminals = registry.0.lock().expect("host terminals");
                terminals
                    .sessions
                    .retain(|_, term| !finished(&term.info.lock().expect("terminal info")));
            }
            terminal_capacity(&registry.0).map_err(|_| Failure::Busy)?;
            let plan = TerminalPlan {
                command: terminal_command(bin, &cwd),
                cwd,
                account: antigravity::ACCOUNT.into(),
                antigravity: true,
                bridged: true,
                resume: None,
                size: size.checked(),
            };
            let mut info = plan
                .prepare()
                .and_then(|plan| plan.open(&registry.0))
                .map_err(|_| Failure::Launch)?;
            info["project"] = json!(project);
            let term = host_terminal(registry, info["id"].as_str().unwrap_or_default())?;
            Ok((Some(Opened { info, size }), Some(term)))
        }
        Operation::Attach { job, agent, size } => {
            let claude = bins.claude.as_deref().ok_or(Failure::Claude)?;
            if !crate::jobs::valid_job_id(&job) || agent.len() > 200 {
                return Err(Failure::Claude);
            }
            {
                let mut terminals = registry.0.lock().expect("host terminals");
                terminals
                    .sessions
                    .retain(|_, term| !finished(&term.info.lock().expect("terminal info")));
            }
            terminal_capacity(&registry.0).map_err(|_| Failure::Busy)?;
            let mut command = terminal_command(claude, root);
            command.args(["attach", job.as_str()]);
            for key in super::INHERITED_SESSION_VARS {
                command.env_remove(key);
            }
            let plan = TerminalPlan {
                command,
                cwd: root.to_path_buf(),
                account: agent.split(':').next().unwrap_or_default().to_owned(),
                antigravity: false,
                bridged: true,
                resume: None,
                size: size.checked(),
            };
            let mut info = plan
                .prepare()
                .and_then(|plan| plan.open(&registry.0))
                .map_err(|_| Failure::Claude)?;
            info["provider"] = json!("claude");
            info["agentId"] = json!(agent);
            info["fromAgent"] = json!(agent);
            info["attachedJob"] = json!(job);
            let id = info["id"].as_str().unwrap_or_default().to_owned();
            let term = host_terminal(registry, &id)?;
            *term.info.lock().expect("terminal info") = info.clone();
            Ok((Some(Opened { info, size }), Some(term)))
        }
        Operation::Input { id, data } => {
            if data.len() > 65_536 {
                return Err(Failure::Busy);
            }
            let term = host_terminal(registry, &id)?;
            send_input(&term, &data).map_err(|_| Failure::Busy)?;
            Ok((None, None))
        }
        Operation::Resize { id, size } => {
            let term = host_terminal(registry, &id)?;
            resize_terminal(&term, size.checked()).map_err(|_| Failure::Terminal)?;
            Ok((None, None))
        }
        Operation::Close { id } => {
            let term = host_terminal(registry, &id)?;
            terminate(&term).map_err(|_| Failure::Terminal)?;
            Ok((None, None))
        }
        Operation::Ping => Ok((None, None)),
    }
}

fn terminal_reset(screen: &vt100::Parser) -> Output {
    let (rows, cols) = screen.screen().size();
    Output::Reset {
        screen: String::from_utf8_lossy(&screen.screen().state_formatted()).into_owned(),
        size: Size { rows, cols },
    }
}

async fn relay(id: String, term: Arc<Terminal>, tx: mpsc::Sender<Frame>) {
    let (mut updates, initial) = {
        let screen = term.screen.lock().expect("terminal screen");
        (term.events.subscribe(), terminal_reset(&screen))
    };
    let send = |event| {
        tx.send(Frame::Output {
            id: id.clone(),
            event,
        })
    };
    if send(initial).await.is_err() {
        return;
    }
    let code = term.info.lock().expect("terminal info")["exitCode"].as_u64();
    if let Some(code) = code {
        let _ = send(Output::Exit(code as u32)).await;
        return;
    }
    while let Ok(event) = async {
        loop {
            match updates.recv().await {
                Ok(("data", value)) => {
                    break Ok(Output::Data(value.as_str().unwrap_or_default().into()));
                }
                Ok(("exit", value)) => {
                    break Ok(Output::Exit(value["code"].as_u64().unwrap_or(1) as u32));
                }
                Ok(("size", value)) => break Ok(Output::Size(Size::new(&value))),
                Err(broadcast::error::RecvError::Lagged(_)) => {
                    let screen = term.screen.lock().expect("terminal screen");
                    updates = term.events.subscribe();
                    break Ok(terminal_reset(&screen));
                }
                Err(broadcast::error::RecvError::Closed) => break Err(()),
                Ok(_) => {}
            }
        }
    }
    .await
    {
        let ended = matches!(event, Output::Exit(_));
        if send(event).await.is_err() || ended {
            break;
        }
        let exit = term.info.lock().expect("terminal info")["exitCode"].as_u64();
        if let Some(code) = exit {
            let _ = send(Output::Exit(code as u32)).await;
            break;
        }
    }
}

struct HostBins {
    antigravity: PathBuf,
    claude: Option<PathBuf>,
}

async fn host(
    socket: impl AsyncRead + AsyncWrite + Unpin + Send + 'static,
    bins: Arc<HostBins>,
    root: PathBuf,
) -> io::Result<()> {
    let registry = Arc::new(HostTerminals::default());
    let (reader, mut writer) = tokio::io::split(socket);
    let (mut incoming, _reader_guard) = frames::<Operation>(reader);
    let (tx, mut outputs) = mpsc::channel(32);
    let mut relays = tokio::task::JoinSet::new();
    loop {
        tokio::select! {
            op = incoming.recv() => {
                let op = op.ok_or_else(disconnected)?;
                let (registry, bins, root) = (registry.clone(), bins.clone(), root.clone());
                let result = tokio::task::spawn_blocking(move || perform(&registry, &bins, &root, op))
                    .await.map_err(io::Error::other)?;
                match result {
                    Ok((opened, terminal)) => {
                        let id = opened.as_ref().and_then(|value| value.info["id"].as_str()).map(str::to_owned);
                        timeout(RESPONSE_TIME, write_frame(&mut writer, &Frame::Reply(Ok(opened)))).await??;
                        if let (Some(terminal), Some(id)) = (terminal, id) {
                            relays.spawn(relay(id, terminal, tx.clone()));
                        }
                    }
                    Err(reason) => timeout(RESPONSE_TIME, write_frame(&mut writer, &Frame::Reply(Err(reason)))).await??,
                }
            }
            frame = outputs.recv() => {
                timeout(RESPONSE_TIME, write_frame(&mut writer, &frame.ok_or_else(disconnected)?)).await??;
            }
            _ = relays.join_next(), if !relays.is_empty() => {}
        }
    }
}

pub(crate) async fn connect(client: &reqwest::Client, base: &str) {
    let Some(antigravity) = crate::config::executable("BITBUDDIES_ANTIGRAVITY_BIN", "agy") else {
        return;
    };
    let claude = crate::config::executable("BITBUDDIES_CLAUDE_BIN", "claude");
    let attach = if claude.is_some() { "1" } else { "0" };
    let bins = Arc::new(HostBins { antigravity, claude });
    let Some(root) = project_association::local_root() else {
        return;
    };
    loop {
        let response = client
            .get(format!("{base}{ROUTE}"))
            .header(BRIDGE_HEADER, PROTOCOL)
            .header(header::CONNECTION, "upgrade")
            .header(header::UPGRADE, PROTOCOL)
            .header(CLAUDE_ATTACH_HEADER, attach)
            .timeout(RESPONSE_TIME)
            .send()
            .await;
        if let Ok(response) = response
            && response.status() == StatusCode::SWITCHING_PROTOCOLS
            && response
                .headers()
                .get(header::UPGRADE)
                .is_some_and(|value| value == PROTOCOL)
            && let Ok(Ok(socket)) = timeout(RESPONSE_TIME, response.upgrade()).await
        {
            let _ = host(socket, bins.clone(), root.clone()).await;
        }
        sleep(Duration::from_secs(2)).await;
    }
}

pub(crate) async fn create(
    State(state): State<Arc<App>>,
    remote: Option<axum::Extension<crate::remote::Access>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    require_local(&headers, remote.as_deref(), &state)?;
    let project = body["project"]
        .as_str()
        .filter(|project| project_association::valid_project(project))
        .ok_or_else(|| Failure::Project.api())?
        .to_owned();
    let receipt = state
        .antigravity_pty
        .link()?
        .call(Operation::Open {
            project,
            size: Size::new(&body),
        })
        .await?;
    Ok((StatusCode::CREATED, Json(receipt.ok_or_else(unavailable)?)))
}

/// Opens a host terminal attached to a Claude Code background session, reusing one already open.
pub(crate) async fn attach_agent(
    State(state): State<Arc<App>>,
    axum::extract::Path(agent): axum::extract::Path<String>,
    remote: Option<axum::Extension<crate::remote::Access>>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> Result<(StatusCode, Json<Value>), ApiError> {
    require_local(&headers, remote.as_deref(), &state)?;
    let job = {
        let office = state.office.lock().expect("office lock");
        let record = office
            .agent(&agent)
            .filter(|record| record["status"] != "offline" && record["provider"] == "claude")
            .ok_or_else(not_found)?;
        record["claudeJobId"]
            .as_str()
            .filter(|job| crate::jobs::valid_job_id(job))
            .ok_or_else(bad_input)?
            .to_owned()
    };
    let link = state.antigravity_pty.link()?;
    if !link.claude_attach {
        return Err(error(
            StatusCode::SERVICE_UNAVAILABLE,
            "The host bridge cannot open Claude Code sessions. Restart it with npm run docker:start",
        ));
    }
    let open = link
        .sessions
        .lock()
        .expect("Antigravity terminals")
        .values()
        .find_map(|term| {
            let info = term.info.lock().expect("terminal info");
            (!finished(&info) && info["fromAgent"] == agent.as_str()).then(|| info.clone())
        });
    if let Some(info) = open {
        return Ok((StatusCode::OK, Json(info)));
    }
    let receipt = link
        .call(Operation::Attach {
            job,
            agent,
            size: Size::new(&body),
        })
        .await?;
    Ok((StatusCode::CREATED, Json(receipt.ok_or_else(unavailable)?)))
}

pub(crate) async fn input(state: &App, id: String, data: &str) -> Result<StatusCode, ApiError> {
    action(
        state,
        &id,
        Operation::Input {
            id: id.clone(),
            data: data.into(),
        },
    )
    .await
}

pub(crate) async fn resize(state: &App, id: String, body: &Value) -> Result<StatusCode, ApiError> {
    action(
        state,
        &id,
        Operation::Resize {
            id: id.clone(),
            size: Size::new(body),
        },
    )
    .await
}

pub(crate) async fn close(state: &App, id: String) -> Result<StatusCode, ApiError> {
    action(state, &id, Operation::Close { id: id.clone() }).await
}

async fn action(state: &App, id: &str, operation: Operation) -> Result<StatusCode, ApiError> {
    let link = state.antigravity_pty.link()?;
    let term = link.find(id)?;
    if finished(&term.info.lock().expect("terminal info")) {
        return Err(not_found());
    }
    link.call(operation).await?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) fn stream(state: &App, id: &str) -> Result<Response, ApiError> {
    let link = state.antigravity_pty.link()?;
    let permit = link
        .viewers
        .clone()
        .try_acquire_owned()
        .map_err(|_| Failure::Busy.api())?;
    let term = link.find(id)?;
    let (mut updates, reset) = {
        let screen = term.screen.lock().expect("terminal screen");
        (
            term.events.subscribe(),
            String::from_utf8_lossy(&screen.screen().state_formatted()).into_owned(),
        )
    };
    let events = async_stream::stream! {
        let _permit = permit;
        yield Ok::<_, Infallible>(Event::default().retry(Duration::from_secs(2)));
        yield Ok(event("reset", &json!(reset)));
        let exit = term.info.lock().expect("terminal info")["exitCode"].as_u64();
        if let Some(code) = exit {
            yield Ok(event("exit", &json!({"code": code})));
            return;
        }
        loop {
            match updates.recv().await {
                Ok((kind, data)) => {
                    yield Ok(event(kind, &data));
                    if kind == "exit" { break; }
                }
                Err(broadcast::error::RecvError::Lagged(_)) => {
                    let reset = String::from_utf8_lossy(&term.screen.lock().expect("terminal screen").screen().state_formatted()).into_owned();
                    yield Ok(event("reset", &json!(reset)));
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

#[cfg(test)]
mod tests {
    use super::*;

    fn command() -> PathBuf {
        #[cfg(windows)]
        {
            std::env::var_os("ComSpec").map(PathBuf::from).unwrap()
        }
        #[cfg(not(windows))]
        {
            PathBuf::from("/bin/sh")
        }
    }

    #[test]
    fn attaches_a_host_terminal_to_a_claude_background_job_only() {
        let root = std::env::temp_dir();
        let registry = HostTerminals::default();
        let size = Size { cols: 80, rows: 24 };
        let attach = |job: &str| Operation::Attach { job: job.into(), agent: ".claude:42".into(), size };
        let without = HostBins { antigravity: command(), claude: None };
        assert!(matches!(perform(&registry, &without, &root, attach("fixture1")), Err(Failure::Claude)));
        let bins = HostBins { antigravity: command(), claude: Some(command()) };
        assert!(matches!(perform(&registry, &bins, &root, attach("../escape")), Err(Failure::Claude)));
        let Ok((opened, term)) = perform(&registry, &bins, &root, attach("fixture1")) else {
            panic!("the host terminal opens");
        };
        let info = opened.unwrap().info;
        assert!(valid_id(info["id"].as_str().unwrap()));
        assert_eq!(info["provider"], "claude");
        assert_eq!(info["agentId"], ".claude:42");
        assert_eq!(info["fromAgent"], ".claude:42");
        assert_eq!(info["attachedJob"], "fixture1");
        assert_eq!(info["account"], ".claude");
        let _ = terminate(&term.unwrap());
    }

    #[tokio::test]
    async fn serves_a_host_pty_and_rejects_browser_handshakes_and_outside_folders() {
        let mut fixture = crate::tests::Fixture::new();
        fixture.config.docker = true;
        std::fs::create_dir(fixture.root.join("project")).unwrap();
        let state = App::new(Arc::new(fixture.config.clone()), crate::tests::PORT);
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let app = crate::api::router(state.clone());
        let _server = ReaderTask(tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        }));
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        let upgrade = || {
            client
                .get(format!("{base}{ROUTE}"))
                .header(BRIDGE_HEADER, PROTOCOL)
                .header(header::CONNECTION, "upgrade")
                .header(header::UPGRADE, PROTOCOL)
        };
        let bad = upgrade()
            .header(header::ORIGIN, &base)
            .send()
            .await
            .unwrap();
        assert_eq!(bad.status(), StatusCode::FORBIDDEN);
        assert!(state.antigravity_pty.link().is_err());
        let response = upgrade().send().await.unwrap();
        assert_eq!(response.status(), StatusCode::SWITCHING_PROTOCOLS);
        let socket = response.upgrade().await.unwrap();
        let root = fixture.root.canonicalize().unwrap();
        let helper = ReaderTask(tokio::spawn(async move {
            let bins = Arc::new(HostBins { antigravity: command(), claude: None });
            let _ = host(socket, bins, root).await;
        }));
        timeout(RESPONSE_TIME, async {
            while state.antigravity_pty.link().is_err() {
                sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .unwrap();
        let create = || client.post(format!("{base}/api/pty/antigravity"));
        let invalid = create()
            .json(&json!({"project":".."}))
            .send()
            .await
            .unwrap();
        assert_eq!(invalid.status(), StatusCode::BAD_REQUEST);
        let missing = create()
            .json(&json!({"project":"missing"}))
            .send()
            .await
            .unwrap();
        assert_eq!(missing.status(), StatusCode::BAD_REQUEST);
        let opened = create()
            .json(&json!({"project":"project"}))
            .send()
            .await
            .unwrap();
        assert_eq!(opened.status(), StatusCode::CREATED);
        let info: Value = opened.json().await.unwrap();
        let id = info["id"].as_str().unwrap();
        assert_eq!(info["provider"], "antigravity");
        let link = state.antigravity_pty.link().unwrap();
        let term = link.find(id).unwrap();
        let mut output = term.events.subscribe();
        let post = |path| client.post(format!("{base}/api/pty/{id}/{path}"));
        let resized = post("resize")
            .json(&json!({"cols":98,"rows":22}))
            .send()
            .await
            .unwrap();
        assert_eq!(resized.status(), StatusCode::NO_CONTENT);
        let input = post("input")
            .json(&json!({"data":"echo BB-PTY-HOST-OK\r"}))
            .send()
            .await
            .unwrap();
        assert_eq!(input.status(), StatusCode::NO_CONTENT);
        timeout(RESPONSE_TIME, async {
            let mut observed = String::new();
            while !observed.contains("BB-PTY-HOST-OK") {
                let (_, value) = output.recv().await.unwrap();
                if let Some(text) = value.as_str() {
                    observed.push_str(text);
                }
            }
        })
        .await
        .unwrap();
        let denied = post("input")
            .header("sec-fetch-site", "cross-site")
            .json(&json!({"data":"not written"}))
            .send()
            .await
            .unwrap();
        assert_eq!(denied.status(), StatusCode::FORBIDDEN);
        let close = post("close").json(&json!({})).send().await.unwrap();
        assert_eq!(close.status(), StatusCode::NO_CONTENT);
        timeout(RESPONSE_TIME, async {
            loop {
                if output.recv().await.unwrap().0 == "exit" {
                    break;
                }
            }
        })
        .await
        .unwrap();
        drop(helper);
        timeout(RESPONSE_TIME, async {
            while state.antigravity_pty.link().is_ok() {
                sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .unwrap();
    }
}
