use crate::{
    config::{self, Provider},
    deliveries::{read_host_file, read_project_file},
    host_docker,
    host_files::private_dir,
    host_hooks::home,
    jobs::{self, Whisper},
    messages::{CODEX_NO_CONFIRMATION, queue_codex},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use futures_util::{StreamExt, stream::FuturesUnordered};
use reqwest::{Client, StatusCode, redirect::Policy};
use serde_json::{Value, json};
use std::{
    collections::HashSet,
    fs::{File, OpenOptions, TryLockError},
    io,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};
use tokio::sync::watch;
use tokio::time::{Instant, sleep_until};

const HELP: &str = "bitbuddies-backend bitbuddies-host-bridge [--port PORT] [--once | --workspace]";
const SMALL_REPLY: usize = 256 * 1024;
const POLL_INTERVAL: Duration = Duration::from_secs(2);
const CONNECTOR_INTERVAL: Duration = Duration::from_secs(10);
const DISABLED_INTERVAL: Duration = Duration::from_secs(60);
const RECEIPT_LIMIT: usize = 32;
const RECEIPT_WINDOW: Duration = Duration::from_secs(600);

#[derive(Clone, Copy)]
enum Queue {
    Codex,
    Spawn,
    ClaudeImages,
    Antigravity,
    Dictation,
    File,
    ProjectGit,
    ProjectHub,
}

struct Lane {
    path: &'static str,
    query: &'static str,
    key: &'static str,
    reply_limit: usize,
    wait: bool,
}

impl Queue {
    fn parallelism(self) -> Option<usize> {
        match self {
            Self::Codex => Some(5),
            Self::Spawn | Self::Antigravity => Some(4),
            Self::ClaudeImages => Some(1),
            _ => None,
        }
    }

    fn lane(self) -> Lane {
        let (path, query, key, reply_limit, wait) = match self {
            Self::Codex => ("/api/codex/bridge", "", "messages", SMALL_REPLY, false),
            Self::Spawn => ("/api/host/spawn", "?limit=1&claude_office=1", "spawns", 8 * jobs::ATTACHMENT_BODY, false),
            Self::ClaudeImages => ("/api/host/claude-images", "", "jobs", crate::messages::BODY_LIMIT, false),
            Self::Antigravity => ("/api/host/antigravity", "?limit=1&native_images=1", "jobs", crate::messages::BODY_LIMIT, false),
            Self::Dictation => ("/api/host/dictation", "?wait=1&limit=1", "dictations", jobs::AUDIO_BODY, true),
            Self::File => ("/api/host/files", "?wait=1", "files", SMALL_REPLY, true),
            Self::ProjectGit => ("/api/host/files", "?wait=1&git=1", "files", SMALL_REPLY, true),
            Self::ProjectHub => ("/api/host/files", "?wait=1&github=1", "files", SMALL_REPLY, true),
        };
        Lane { path, query, key, reply_limit, wait }
    }
}

struct Claim {
    id: String,
    payload: Value,
}

struct Batch {
    listed: usize,
    malformed: bool,
    claims: Vec<Claim>,
}

impl Batch {
    fn read(mut value: Value, key: &str) -> Option<Self> {
        let Value::Array(rows) = value.as_object_mut()?.remove(key)? else {
            return None;
        };
        let listed = rows.len();
        let mut malformed = false;
        let claims = rows.into_iter().take(16).filter_map(|payload| {
            let Some(id) = payload["id"].as_str().filter(|id| !id.is_empty() && id.len() <= 128) else {
                malformed = true;
                return None;
            };
            Some(Claim { id: id.to_owned(), payload })
        }).collect();
        Some(Self { listed, malformed, claims })
    }
}

impl Claim {
    fn receipt(self, result: Result<Value, &'static str>) -> (bool, Value) {
        let ok = result.is_ok();
        let mut receipt = result.unwrap_or_else(|error| {
            if error == CODEX_NO_CONFIRMATION {
                json!({"error":error,"uncertain":true})
            } else {
                json!({"error":error})
            }
        });
        receipt["id"] = json!(self.id);
        receipt["ok"] = json!(ok);
        (ok, json!({"results": [receipt]}))
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Round {
    Complete,
    Failed,
    Disabled,
    Offline,
}

#[derive(Clone, Copy)]
struct PollSchedule {
    regular: Duration,
    disabled: Duration,
    when_available: Duration,
}

impl PollSchedule {
    fn for_queue(queue: Queue) -> Self {
        Self {
            regular: POLL_INTERVAL,
            disabled: DISABLED_INTERVAL,
            when_available: if queue.lane().wait {
                Duration::from_millis(500)
            } else {
                POLL_INTERVAL
            },
        }
    }

    fn next_start(self, started: Instant, state: Round) -> Instant {
        started
            + match state {
                Round::Complete | Round::Failed => self.when_available,
                Round::Disabled => self.disabled,
                Round::Offline => self.regular,
            }
    }
}

struct Bridge {
    client: Client,
    base: String,
    codex: Option<PathBuf>,
    codex_processes: std::sync::Mutex<Arc<crate::codex_workspace::Processes>>,
    claude: Option<PathBuf>,
    /// Runs Antigravity sessions over ACP for the server in Docker.
    antigravity: Option<Arc<crate::acp::Engine>>,
    whisper: Option<Whisper>,
    codex_profiles: Vec<PathBuf>,
    claude_profiles: Vec<PathBuf>,
    attachments: PathBuf,
    audio_temp: PathBuf,
    delivery_roots: Vec<PathBuf>,
}

impl Bridge {
    fn load(port: u16) -> Result<Self, Box<dyn std::error::Error>> {
        let home = home().ok_or_else(|| io::Error::other("Home directory unavailable."))?;
        let state = home.join(".bitbuddies");
        let attachments = config::setting_os("BITBUDDIES_ATTACHMENTS_DIR")
            .filter(|path| !path.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| state.join("attachments"));
        let profile_paths = config::profiles(&home);
        let profiles = |provider| {
            profile_paths
                .iter()
                .filter(|p| p.provider == provider)
                .map(|p| p.path.clone())
                .collect()
        };
        let mut delivery_roots = vec![std::env::temp_dir(), attachments.clone()];
        #[cfg(unix)]
        delivery_roots.extend(
            [
                "/tmp",
                "/private/tmp",
                "/var/folders",
                "/private/var/folders",
            ]
            .map(PathBuf::from),
        );
        #[cfg(windows)]
        delivery_roots.dedup();
        let client = Client::builder()
            .no_proxy()
            .redirect(Policy::none())
            .build()?;
        let base = format!("http://127.0.0.1:{port}");
        let antigravity = config::executable("BITBUDDIES_ANTIGRAVITY_BIN", "agy").map(|bin| {
            crate::acp::Engine::new(bin, crate::acp::Asker::new(client.clone(), base.clone()))
        });
        crate::antigravity::ensure_installed(port);
        Ok(Self {
            client,
            base,
            antigravity,
            codex: config::executable("BITBUDDIES_CODEX_BIN", "codex"),
            codex_processes: Default::default(),
            claude: config::executable("BITBUDDIES_CLAUDE_BIN", "claude"),
            whisper: Whisper::find(&home),
            codex_profiles: profiles(Provider::Codex),
            claude_profiles: profiles(Provider::Claude),
            attachments,
            audio_temp: state.join("dictation-temp"),
            delivery_roots,
        })
    }

    async fn execute(&self, queue: Queue, job: &Value) -> Result<Value, &'static str> {
        match queue {
            Queue::Codex => {
                let bin = self.codex.as_deref().ok_or("Codex unavailable")?;
                let profile = job["codexHome"].as_str().and_then(|home| self.codex_profile(home))
                    .ok_or("Codex profile unavailable on the host")?;
                let thread = job["thread"].as_str().ok_or("Invalid Codex session")?;
                let text = job["text"].as_str().ok_or("invalid message")?;
                queue_codex(bin, &profile, thread, text).await?;
                Ok(json!({}))
            }
            Queue::Spawn => jobs::launch_host(self.claude.as_deref(), &self.attachments, job).await,
            Queue::ClaudeImages => jobs::run_claude_images(self.claude.as_deref(), &self.attachments, job).await,
            Queue::Antigravity => {
                let engine = self.antigravity.as_ref().ok_or("Antigravity unavailable")?;
                engine.handle(job).await
            }
            Queue::Dictation => {
                let whisper = self.whisper.as_ref().ok_or("Whisper unavailable")?;
                jobs::transcribe_host(whisper, &self.audio_temp, job).await
            }
            Queue::ProjectGit => {
                let project = job["project"].as_str().ok_or("Project folder unavailable")?;
                let inspection = serde_json::from_value(job["git"].clone()).map_err(|_| "Invalid Git inspection")?;
                let result = crate::project_changes::inspect_project(project, inspection).await?;
                let data = serde_json::to_vec(&result).map_err(|_| "Could not encode Git status")?;
                Ok(json!({"data": STANDARD.encode(data)}))
            }
            Queue::ProjectHub => {
                let read = serde_json::from_value(job["github"].clone()).map_err(|_| "Invalid GitHub read")?;
                let result = crate::github::project_hub::host_read(read).await?;
                let data = serde_json::to_vec(&result).map_err(|_| "Could not encode GitHub data")?;
                if data.len() > crate::github::project_hub::BRIDGE_LIMIT {
                    return Err("GitHub data is too large");
                }
                Ok(json!({"data": STANDARD.encode(data)}))
            }
            Queue::File => {
                let path = job["path"].as_str().ok_or("invalid file path")?.to_owned();
                let roots = self.delivery_roots.clone();
                let profiles = self.claude_profiles.clone();
                let project = job["project"].as_str().map(str::to_owned);
                if job["compileSass"] == true {
                    let project = project.as_deref().ok_or("preview project unavailable")?;
                    let root = crate::project_association::local_root()
                        .and_then(|root| crate::project_association::project_folder(&root, project))
                        .ok_or("project folder unavailable")?;
                    let bytes = crate::review_sass::compile(&root, Path::new(&path)).await
                        .map_err(|_| "could not compile preview stylesheet")?;
                    return Ok(json!({"data": STANDARD.encode(bytes)}));
                }
                tokio::task::spawn_blocking(move || {
                    let bytes = if let Some(project) = project {
                        let root = crate::project_association::local_root()
                            .and_then(|root| {
                                crate::project_association::project_folder(&root, &project)
                            })
                            .ok_or("project folder unavailable")?;
                        read_project_file(&root, Path::new(&path))?
                    } else {
                        read_host_file(&path, &roots, &profiles)?
                    };
                    Ok(json!({"data": STANDARD.encode(bytes)}))
                })
                .await
                .map_err(|_| "unreadable file")?
            }
        }
    }

    async fn claim(&self, lane: &Lane, body: Value) -> Result<Batch, Round> {
        let request = self
            .client
            .post(format!("{}{}/poll{}", self.base, lane.path, lane.query));
        let reply = helper_header(request, lane)
            .json(&body)
            .timeout(Duration::from_secs(if lane.wait { 30 } else { 5 }))
            .send()
            .await
            .map_err(|_| Round::Offline)?;
        match reply.status() {
            StatusCode::OK => read_reply(reply, lane.reply_limit)
                .await
                .and_then(|value| Batch::read(value, lane.key))
                .ok_or(Round::Failed),
            StatusCode::FORBIDDEN | StatusCode::NOT_FOUND => Err(Round::Disabled),
            _ => Err(Round::Failed),
        }
    }

    async fn acknowledge(&self, lane: &Lane, body: &Value) -> Result<StatusCode, reqwest::Error> {
        let query = if lane.query.contains("github=1") { "?github=1" }
            else if lane.query.contains("git=1") { "?git=1" } else { "" };
        let request = self.client.post(format!("{}{}/ack{query}", self.base, lane.path));
        helper_header(request, lane)
            .json(body)
            .timeout(Duration::from_secs(5))
            .send()
            .await
            .map(|response| response.status())
    }

    async fn retry_receipt(&self, lane: &Lane, receipt: Value, window: Duration) -> bool {
        let deadline = Instant::now() + window;
        let mut delay = Duration::from_secs(1);
        loop {
            let Ok(result) = tokio::time::timeout_at(deadline, self.acknowledge(lane, &receipt)).await else {
                return false;
            };
            if let Ok(status) = result {
                if status.is_success() {
                    return true;
                }
                if status.is_client_error()
                    && !matches!(status, StatusCode::REQUEST_TIMEOUT | StatusCode::TOO_MANY_REQUESTS)
                {
                    return false;
                }
            }
            sleep_until((Instant::now() + delay).min(deadline)).await;
            if Instant::now() >= deadline {
                return false;
            }
            delay = (delay * 2).min(Duration::from_secs(15));
        }
    }

    async fn round(&self, queue: Queue) -> (Round, usize) {
        let lane = queue.lane();
        let Batch { listed, malformed, claims } = match self.claim(&lane, json!({})).await {
            Ok(batch) => batch,
            Err(state) => return (state, 0),
        };
        let mut complete = !malformed;
        for claim in claims {
            let result = self.execute(queue, &claim.payload).await;
            let (executed, receipt) = claim.receipt(result);
            let acknowledged = if queue.parallelism().is_some() {
                self.retry_receipt(&lane, receipt, Duration::from_secs(20)).await
            } else {
                self.acknowledge(&lane, &receipt).await.is_ok_and(|status| status.is_success())
            };
            complete &= executed && acknowledged;
        }
        let state = if complete { Round::Complete } else { Round::Failed };
        (state, listed)
    }

    async fn listen(&self, queue: Queue) {
        if let Some(parallelism) = queue.parallelism() {
            return self.listen_claims(queue, parallelism).await;
        }
        let name = queue.lane().key;
        let schedule = PollSchedule::for_queue(queue);
        let mut previous = None;
        loop {
            let started = Instant::now();
            let (round, _) = self.round(queue).await;
            if previous != Some(round) {
                report_round(name, round);
                previous = Some(round);
            }
            sleep_until(schedule.next_start(started, round)).await;
        }
    }

    async fn listen_claims(&self, queue: Queue, parallelism: usize) {
        let lane = queue.lane();
        let mut work = FuturesUnordered::new();
        let mut receipts = FuturesUnordered::new();
        let mut active = HashSet::new();
        let mut next = Instant::now();
        let schedule = PollSchedule::for_queue(queue);
        let mut previous = None;
        // An empty ACK only refreshes presence when all execution slots are occupied.
        loop {
            tokio::select! {
                _ = sleep_until(next) => {
                    let started = Instant::now();
                    let room = parallelism.saturating_sub(work.len());
                    let round = if room == 0 || receipts.len() >= RECEIPT_LIMIT {
                        let heartbeat = json!({"results":[],"nativeImages":matches!(queue, Queue::Antigravity),"active":active});
                        match self.acknowledge(&lane, &heartbeat).await {
                            Ok(status) if status.is_success() => Round::Complete,
                            Ok(StatusCode::FORBIDDEN | StatusCode::NOT_FOUND) => Round::Disabled,
                            Ok(_) => Round::Failed,
                            Err(_) => Round::Offline,
                        }
                    } else {
                        match self.claim(&lane, json!({"limit":room,"active":active})).await {
                            Ok(batch) => {
                                for claim in batch.claims {
                                    active.insert(claim.id.clone());
                                    work.push(async move {
                                        let result = self.execute(queue, &claim.payload).await;
                                        let id = claim.id.clone();
                                        (id, claim.receipt(result).1)
                                    });
                                }
                                if batch.malformed { Round::Failed } else { Round::Complete }
                            }
                            Err(round) => round,
                        }
                    };
                    if previous != Some(round) {
                        report_round(lane.key, round);
                        previous = Some(round);
                    }
                    next = schedule.next_start(started, round);
                }
                Some((id, receipt)) = work.next() => {
                    let lane = &lane;
                    receipts.push(async move { (id, self.retry_receipt(lane, receipt, RECEIPT_WINDOW).await) });
                }
                Some((id, delivered)) = receipts.next() => {
                    active.remove(&id);
                    if !delivered {
                        eprintln!("[{}] could not confirm a request", lane.key);
                    }
                }
            }
        }
    }

    fn codex_profile(&self, home: &str) -> Option<PathBuf> {
        let path = Path::new(home);
        path.is_absolute().then(|| path.canonicalize().ok()).flatten().filter(|path| {
            self.codex_profiles.contains(path) && !path.join("projects").is_dir()
        })
    }

    async fn listen_workspace(&self) {
        use crate::codex_workspace::{BRIDGE_HEADER, effort, resets, skills};
        let Some(bin) = self.codex.as_ref() else {
            return;
        };
        let mut catalog = match workspace_catalog() {
            Ok(catalog) => catalog,
            Err(error) => {
                eprintln!("Could not refresh the workspace catalog: {error}");
                return;
            }
        };
        if catalog.wait_for(Option::is_some).await.is_err() {
            return;
        }
        let mut processes = self.codex_processes.lock().expect("bridge processes").clone();
        let mut generation = String::new();
        let (office, _) = watch::channel(());
        let mut active = Vec::<(String, tokio::task::JoinHandle<()>)>::new();
        let bridge_id = crate::office::unique_id();
        let prefix = format!("{}/api/host/bitbuddies-codex", self.base);
        let mut team_roster = crate::team::host_codex_roster();
        let mut team_checked = std::time::Instant::now();
        loop {
            if team_checked.elapsed() >= Duration::from_secs(30) {
                team_roster = crate::team::host_codex_roster();
                team_checked = std::time::Instant::now();
            }
            active.retain(|(_, task)| !task.is_finished());
            let running: Vec<_> = active.iter().map(|(id, _)| id).collect();
            let (projects, github_origins) = catalog.borrow().clone().unwrap_or_default();
            if let Ok(response) = self
                .client
                .post(format!("{prefix}/poll"))
                .header(BRIDGE_HEADER, &bridge_id)
                .json(&json!({"active":running,"started":processes.active_threads(),"interrupt":true,"projects":projects,"githubOrigins":github_origins,"githubCli":crate::github::project_hub::gh_enabled(),"attachments":true,"nativeImages":true,"skills":true,"bankedResets":true,"effort":true,
                    "team":true,"teamRoster":team_roster,
                    "claudeImagePilot":crate::codex_workspace::claude_pilot::available(self.claude.as_deref())}))
                .timeout(Duration::from_secs(5))
                .send()
                .await
                && response.status().is_success()
                && let Some(mut payload) =
                    read_reply(response, crate::codex_workspace::POLL_BYTES).await
                && let Ok(batch) = serde_json::from_value::<Vec<crate::codex_workspace::Work>>(
                    payload["work"].take(),
                )
            {
                if let Some(id) = payload["generation"].as_str()
                    && generation != id
                {
                    processes = std::sync::Arc::default();
                    *self.codex_processes.lock().expect("bridge processes") = processes.clone();
                    generation = id.to_owned();
                    office.send_replace(());
                }
                if let Some(requests) = payload["interrupts"].as_array() {
                    for work in requests.iter().filter_map(Value::as_str) {
                        processes.interrupt(work);
                    }
                }
                let requests = serde_json::from_value::<Vec<skills::CatalogRequest>>(
                    payload["skillRequests"].take(),
                )
                .unwrap_or_default();
                for request in requests.into_iter().take(2) {
                    let client = self.client.clone();
                    let bin = bin.clone();
                    let bridge_id = bridge_id.clone();
                    let endpoint = format!("{prefix}/skills");
                    let home = request.session.as_ref().and_then(|target| self.codex_profile(&target.home));
                    tokio::spawn(async move {
                        let skills = match request.session {
                            Some(mut target) => match home {
                                Some(home) => {
                                    target.home = crate::office::display_path(&home);
                                    skills::session_catalog(Some(&bin), &target).await
                                }
                                None => None,
                            },
                            None => skills::catalog(Some(&bin), &request.project).await,
                        };
                        let _ = client
                            .post(endpoint)
                            .header(BRIDGE_HEADER, bridge_id)
                            .json(&skills::CatalogReply {
                                id: request.id,
                                skills,
                            })
                            .timeout(Duration::from_secs(3))
                            .send()
                            .await;
                    });
                }
                let effort_requests = serde_json::from_value::<Vec<effort::CatalogRequest>>(
                    payload["effortRequests"].take(),
                ).unwrap_or_default();
                for request in effort_requests.into_iter().take(2) {
                    let client = self.client.clone();
                    let bin = bin.clone();
                    let bridge_id = bridge_id.clone();
                    let endpoint = format!("{prefix}/effort");
                    tokio::spawn(async move {
                        let catalog = effort::catalog(Some(&bin), &request.project).await;
                        let _ = client.post(endpoint).header(BRIDGE_HEADER, bridge_id)
                            .json(&effort::CatalogReply { id: request.id, catalog })
                            .timeout(Duration::from_secs(3)).send().await;
                    });
                }
                let reset_requests = serde_json::from_value::<Vec<resets::HostRequest>>(
                    payload["resetRequests"].take(),
                )
                .unwrap_or_default();
                for request in reset_requests.into_iter().take(4) {
                    let client = self.client.clone();
                    let bin = bin.clone();
                    let bridge_id = bridge_id.clone();
                    let endpoint = format!("{prefix}/resets");
                    tokio::spawn(async move {
                        let reply = resets::execute(Some(&bin), request).await;
                        let _ = client
                            .post(endpoint)
                            .header(BRIDGE_HEADER, bridge_id)
                            .json(&reply)
                            .timeout(Duration::from_secs(4))
                            .send()
                            .await;
                    });
                }
                for work in batch.into_iter().take(8) {
                    let processes = processes.clone();
                    let client = self.client.clone();
                    let ack = format!("{prefix}/ack");
                    let reporter = crate::codex_workspace::Reporter::Host(
                        client.clone(),
                        prefix.clone(),
                        bridge_id.clone(),
                    );
                    let id = bridge_id.clone();
                    let bin = bin.clone();
                    let claude = self.claude.clone();
                    let work_id = work.id.clone();
                    let current_office = office.subscribe();
                    let task = tokio::spawn(async move {
                        let completed = processes.execute(Some(&bin), claude.as_deref(), work, reporter).await;
                        deliver_completion(&client, &ack, &id, &completed, current_office).await;
                    });
                    active.push((work_id, task));
                }
            }
            tokio::time::sleep(Duration::from_millis(750)).await;
        }
    }

    async fn report_claude_presence(&self) {
        let endpoint = format!("{}/api/host/claude-presence", self.base);
        loop {
            let profiles = self.claude_profiles.clone();
            if let Ok(sessions) = tokio::task::spawn_blocking(move || {
                crate::sources::live_host_claude(&profiles).collect::<Vec<_>>()
            })
            .await
            {
                let _ = self
                    .client
                    .post(&endpoint)
                    .header(crate::codex_workspace::BRIDGE_HEADER, "claude-presence")
                    .json(&sessions)
                    .timeout(Duration::from_secs(3))
                    .send()
                    .await;
            }
            tokio::time::sleep(POLL_INTERVAL).await;
        }
    }

    /// Read the MCP configuration of the sessions the server names, on the host, and send back
    /// only names, transports, origins and states.
    async fn report_connectors(&self) {
        let endpoint = format!("{}/api/host/connectors", self.base);
        let mut reports: Vec<(crate::connectors::Target, Vec<crate::connectors::Connector>)> = Vec::new();
        let mut runtime_threads = Vec::new();
        loop {
            let processes = self.codex_processes.lock().expect("bridge processes").clone();
            let runtime = processes.connector_readings(runtime_threads).await;
            let reply = self
                .client
                .post(&endpoint)
                .header(crate::codex_workspace::BRIDGE_HEADER, "connectors")
                .json(&serde_json::json!({"reports": reports, "runtime": runtime}))
                .timeout(Duration::from_secs(3))
                .send()
                .await
                .ok()
                .filter(|reply| reply.status().is_success());
            let mut payload = match reply {
                Some(reply) => read_reply(reply, 256 * 1024).await.unwrap_or_default(),
                None => Default::default(),
            };
            runtime_threads = serde_json::from_value(payload["runtimeThreads"].take()).unwrap_or_default();
            let targets: Vec<crate::connectors::Target> = serde_json::from_value(payload["targets"].take()).unwrap_or_default();
            let first = reports.is_empty();
            reports = tokio::task::spawn_blocking(move || {
                targets
                    .into_iter()
                    .filter(crate::connectors::Target::valid)
                    .take(crate::connectors::MAX_TARGETS)
                    .map(|target| {
                        let connectors = crate::connectors::collect(&target);
                        (target, connectors)
                    })
                    .collect()
            })
            .await
            .unwrap_or_default();
            // Send the first inventory at once instead of a full interval later.
            if !(first && !reports.is_empty()) {
                tokio::time::sleep(CONNECTOR_INTERVAL).await;
            }
        }
    }

    async fn listen_workspace_queues(&self) {
        tokio::join!(
            crate::pty::bridge::connect(&self.client, &self.base),
            crate::previews::tunnel::connect(&self.client, &self.base),
            self.report_claude_presence(),
            self.report_connectors(),
            self.listen_workspace(),
            self.listen(Queue::File),
            self.listen(Queue::ProjectGit),
            self.listen_project_hub(),
            async {
                if self.claude.is_some() {
                    tokio::join!(self.listen(Queue::Spawn), self.listen(Queue::ClaudeImages));
                }
            },
            async {
                if self.antigravity.is_some() {
                    self.listen(Queue::Antigravity).await;
                }
            },
            async {
                if self.codex.is_some() {
                    self.listen(Queue::Codex).await;
                }
            },
            async {
                if self.whisper.is_some() {
                    self.listen(Queue::Dictation).await;
                }
            },
        );
    }

    async fn listen_project_hub(&self) {
        if crate::github::project_hub::gh_enabled() {
            self.listen(Queue::ProjectHub).await;
        }
    }
}

fn helper_header(request: reqwest::RequestBuilder, lane: &Lane) -> reqwest::RequestBuilder {
    if lane.path == Queue::ClaudeImages.lane().path { request.header(jobs::CLAUDE_IMAGES_HELPER, "1") }
    else if lane.query.contains("github=1") { request.header(crate::codex_workspace::BRIDGE_HEADER, "project-hub") }
    else if lane.query.contains("git=1") { request.header(crate::codex_workspace::BRIDGE_HEADER, "project-git") }
    else { request }
}

fn report_round(name: &str, round: Round) {
    let label = match round {
        Round::Complete => "enabled",
        Round::Disabled => "inactive on server",
        Round::Offline => "server unavailable",
        Round::Failed => "could not process requests",
    };
    eprintln!("[{name}] {label}");
}

// A transient outage must not turn a finished request into a lost one. Only retry
// the idempotent receipt, never the turn, and only for the office that issued it.
async fn deliver_completion(
    client: &Client,
    endpoint: &str,
    bridge: &str,
    completion: &crate::codex_workspace::Completion,
    mut office: watch::Receiver<()>,
) {
    let mut delay = Duration::from_secs(1);
    loop {
        tokio::select! {
            biased;
            _ = office.changed() => return,
            result = client.post(endpoint)
                .header(crate::codex_workspace::BRIDGE_HEADER, bridge)
                .json(completion)
                .timeout(Duration::from_secs(5))
                .send() => {
                if let Ok(response) = result {
                    let status = response.status();
                    if status.is_success() || (status.is_client_error()
                        && !matches!(status, StatusCode::REQUEST_TIMEOUT | StatusCode::TOO_MANY_REQUESTS)) {
                        return;
                    }
                }
            }
        }
        tokio::select! {
            _ = office.changed() => return,
            _ = tokio::time::sleep(delay) => {}
        }
        delay = (delay * 2).min(Duration::from_secs(15));
    }
}

async fn read_reply(mut reply: reqwest::Response, limit: usize) -> Option<Value> {
    if reply
        .content_length()
        .is_some_and(|size| size > limit as u64)
    {
        return None;
    }
    let mut body = Vec::new();
    while let Some(chunk) = reply.chunk().await.ok()? {
        if body.len() + chunk.len() > limit {
            return None;
        }
        body.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&body).ok()
}

type HostCatalog = (Vec<String>, Vec<crate::github::project_hub::LocalProject>);

fn workspace_catalog() -> io::Result<watch::Receiver<Option<HostCatalog>>> {
    let (sender, receiver) = watch::channel(None);
    let runtime = tokio::runtime::Handle::current();
    // Keep serving the last project list while filesystem discovery is in progress.
    // The thread must not hold up the bridge when its container stops.
    std::thread::Builder::new()
        .name("bitbuddies-host-projects".into())
        .spawn(move || {
            let mut origins = Vec::new();
            let mut checked = None::<std::time::Instant>;
            while !sender.is_closed() {
                let root = crate::project_association::local_root();
                let projects = root.as_deref()
                    .map(crate::project_association::folders)
                    .unwrap_or_default();
                if sender.send(Some((projects.clone(), origins.clone()))).is_err() {
                    break;
                }
                if checked.is_none_or(|at| at.elapsed() >= Duration::from_secs(60)) {
                    origins = root.map(|root| runtime.block_on(
                        crate::github::project_hub::discover_origins(root, projects.clone())
                    )).unwrap_or_default();
                    checked = Some(std::time::Instant::now());
                    if sender.send(Some((projects, origins.clone()))).is_err() {
                        break;
                    }
                }
                std::thread::sleep(Duration::from_secs(10));
            }
        })?;
    Ok(receiver)
}

fn lock_instance(directory: &Path, port: u16) -> io::Result<Option<File>> {
    private_dir(directory)?;
    let lock = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .open(directory.join(format!("{port}.lock")))?;
    match lock.try_lock() {
        Ok(()) => Ok(Some(lock)),
        Err(TryLockError::WouldBlock) => Ok(None),
        Err(TryLockError::Error(error)) => Err(error),
    }
}

#[tokio::main]
pub async fn run(mut args: impl Iterator<Item = String>) -> Result<(), Box<dyn std::error::Error>> {
    let mut port = config::setting("BITBUDDIES_PORT")
        .ok()
        .and_then(|port| port.trim().parse().ok())
        .filter(|&port| port != 0)
        .unwrap_or(4747);
    let mut once = false;
    let mut workspace_only = false;
    let mut container = None;
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "-h" | "--help" => {
                println!("{HELP}");
                return Ok(());
            }
            "--port" => {
                port = args
                    .next()
                    .and_then(|port| port.parse().ok())
                    .filter(|&port| port != 0)
                    .ok_or_else(|| io::Error::other("The port must be between 1 and 65535."))?;
            }
            "--once" => once = true,
            "--workspace" => workspace_only = true,
            "--docker-container" => {
                container = Some(
                    args.next()
                        .filter(|id| host_docker::valid_container_id(id))
                        .ok_or_else(|| io::Error::other("Invalid Docker container ID."))?,
                );
            }
            _ => return Err(io::Error::other(HELP).into()),
        }
    }
    let bridge = Bridge::load(port)?;
    if let Some(id) = container.as_deref() {
        if once || !workspace_only {
            return Err(io::Error::other(HELP).into());
        }
        let directory = home()
            .ok_or_else(|| io::Error::other("Home directory unavailable."))?
            .join(".bitbuddies")
            .join("bridge-locks");
        let Some(_lock) = lock_instance(&directory, port)? else {
            return Ok(());
        };
        let mut watcher = host_docker::watch_container(id)?;
        tokio::select! {
            result = watcher.wait() => {
                if !result?.success() {
                    return Err(io::Error::other("Could not watch the BitBuddies container.").into());
                }
            }
            result = crate::shutdown_signal() => result?,
            _ = bridge.listen_workspace_queues() => {},
        }
        return Ok(());
    }
    if workspace_only {
        tokio::select! {
            result = crate::shutdown_signal() => result?,
            _ = bridge.listen_workspace_queues() => {},
        }
        return Ok(());
    }
    if once {
        let (spawn, codex) = tokio::join!(
            async {
                // The server allows five jobs in flight. Fetch them individually to bound attachments in memory.
                let mut pending = Round::Complete;
                for _ in 0..5 {
                    let (round, count) = bridge.round(Queue::Spawn).await;
                    if round != Round::Complete {
                        pending = round;
                    }
                    if count == 0 {
                        break;
                    }
                }
                pending
            },
            async {
                if bridge.codex.is_some() {
                    bridge.round(Queue::Codex).await.0
                } else {
                    Round::Disabled
                }
            }
        );
        if [spawn, codex].contains(&Round::Complete)
            && [spawn, codex]
                .iter()
                .all(|round| matches!(round, Round::Complete | Round::Disabled))
        {
            return Ok(());
        }
        return Err(io::Error::other("The host helper did not complete its check.").into());
    }
    eprintln!("Rust host helper running. Server: {}.", bridge.base);
    if bridge.codex.is_none() {
        eprintln!(
            "Message delivery is unavailable. Set BITBUDDIES_CODEX_BIN or add Codex to PATH."
        );
    }
    if bridge.whisper.is_none() {
        eprintln!(
            "Dictation is unavailable. Configure Whisper, FFmpeg and a multilingual model on the host."
        );
    }
    tokio::select! {
        result = crate::shutdown_signal() => result?,
        _ = async {
            tokio::join!(bridge.listen(Queue::Spawn), async { if bridge.claude.is_some() { bridge.listen(Queue::ClaudeImages).await; } }, bridge.listen(Queue::File), bridge.listen(Queue::ProjectGit), bridge.listen_project_hub(), bridge.listen_workspace(), bridge.report_claude_presence(), bridge.report_connectors(), crate::pty::bridge::connect(&bridge.client, &bridge.base), crate::previews::tunnel::connect(&bridge.client, &bridge.base), async {
                if bridge.codex.is_some() { bridge.listen(Queue::Codex).await; }
            }, async {
                if bridge.whisper.is_some() { bridge.listen(Queue::Dictation).await; }
            });
        } => {}
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn polling_is_anchored_to_the_round_start_for_each_queue() {
        let started = Instant::now();
        for (queue, available_ms) in [
            (Queue::Codex, 2_000),
            (Queue::Spawn, 2_000),
            (Queue::Dictation, 500),
            (Queue::File, 500),
        ] {
            let policy = PollSchedule::for_queue(queue);
            for (state, interval) in [
                (Round::Complete, available_ms),
                (Round::Failed, available_ms),
                (Round::Offline, 2_000),
                (Round::Disabled, 60_000),
            ] {
                assert_eq!(
                    policy.next_start(started, state).duration_since(started),
                    Duration::from_millis(interval)
                );
            }
        }
    }

    #[tokio::test]
    async fn completion_survives_three_failed_deliveries_but_never_crosses_offices() {
        use axum::{Json, Router, routing::post};
        use std::sync::atomic::{AtomicUsize, Ordering};

        let attempts = Arc::new(AtomicUsize::new(0));
        let count = attempts.clone();
        let receipt = json!({"tab":"tab","id":"request","result":{"thread":"thread","reply":"Done"}});
        let completion = serde_json::from_value(receipt.clone()).unwrap();
        let app = Router::new().route("/ack", post(move |Json(body): Json<Value>| {
            assert_eq!(body["id"], receipt["id"]);
            assert_eq!(body["result"]["reply"], receipt["result"]["reply"]);
            let attempt = count.fetch_add(1, Ordering::SeqCst);
            async move { if attempt < 3 { StatusCode::SERVICE_UNAVAILABLE } else { StatusCode::OK } }
        }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let endpoint = format!("http://{}/ack", listener.local_addr().unwrap());
        let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let client = Client::builder().no_proxy().build().unwrap();
        let (office, current) = watch::channel(());
        let delivered = tokio::time::timeout(Duration::from_secs(15),
            deliver_completion(&client, &endpoint, "bridge", &completion, current)).await;
        let old = office.subscribe();
        office.send_replace(());
        deliver_completion(&client, &endpoint, "bridge", &completion, old).await;
        server.abort();
        delivered.unwrap();
        assert_eq!(attempts.load(Ordering::SeqCst), 4);
    }

    #[tokio::test]
    async fn file_lane_settles_successes_and_refusals_in_order() {
        use axum::{Json, Router, routing::post};
        use std::sync::{Arc, Mutex};

        let fixture = crate::tests::Fixture::new();
        let deliverable = fixture.root.join("report.pdf");
        std::fs::write(&deliverable, b"%PDF-1.7 synthetic report").unwrap();

        let receipts = Arc::new(Mutex::new(Vec::new()));
        let observed = receipts.clone();
        let app = Router::new()
            .route("/api/host/files/poll", post(move |uri: axum::http::Uri| {
                assert_eq!(uri.query(), Some("wait=1"));
                let batch = json!({"files": [
                    {"id":"good", "path":deliverable},
                    {"path":deliverable},
                    {"id":"missing", "path":deliverable.with_file_name("missing.pdf")},
                    {"id":"final", "path":deliverable},
                ]});
                async move { Json(batch) }
            }))
            .route("/api/host/files/ack", post(move |Json(body): Json<Value>| {
                let observed = observed.clone();
                async move { observed.lock().unwrap().push(body); }
            }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let bridge = Bridge {
            client: Client::builder().no_proxy().redirect(Policy::none()).build().unwrap(),
            base,
            codex: None,
            codex_processes: Default::default(),
            claude: None,
            antigravity: None,
            whisper: None,
            codex_profiles: vec![],
            claude_profiles: vec![],
            attachments: fixture.root.join("attachments"),
            audio_temp: fixture.root.join("audio"),
            delivery_roots: vec![fixture.root.clone()],
        };
        let outcome = bridge.round(Queue::File).await;
        server.abort();

        assert_eq!(outcome, (Round::Failed, 4));
        let receipts = receipts.lock().unwrap();
        assert_eq!(receipts.len(), 3);
        assert!(receipts.iter().all(|body| body["results"].as_array().unwrap().len() == 1));
        let data = STANDARD.encode(b"%PDF-1.7 synthetic report");
        assert_eq!(receipts[0]["results"][0], json!({"id":"good","ok":true,"data":data}));
        assert_eq!(receipts[1]["results"][0]["id"], "missing");
        assert_eq!(receipts[1]["results"][0]["ok"], false);
        assert!(receipts[1]["results"][0]["error"].is_string());
        assert_eq!(receipts[2]["results"][0], json!({"id":"final","ok":true,"data":data}));
    }

    #[tokio::test]
    async fn codex_lane_keeps_checking_out_work_while_retrying_the_original_receipt() {
        use axum::{Json, Router, routing::post};
        use std::sync::atomic::{AtomicUsize, Ordering};
        use tokio::sync::Notify;

        let polls = Arc::new(AtomicUsize::new(0));
        let first = Arc::new(AtomicUsize::new(0));
        let second = Arc::new(AtomicUsize::new(0));
        let done = Arc::new(Notify::new());
        let (seen_first, seen_second, saw_done) = (first.clone(), second.clone(), done.clone());
        let app = Router::new()
            .route("/api/codex/bridge/poll", post(move || {
                let job = match polls.fetch_add(1, Ordering::SeqCst) {
                    0 => json!([{"id":"first"}]),
                    1 => json!([{"id":"second"}]),
                    _ => json!([]),
                };
                async move { Json(json!({"messages":job})) }
            }))
            .route("/api/codex/bridge/ack", post(move |Json(body): Json<Value>| {
                let (first, second, done) = (seen_first.clone(), seen_second.clone(), saw_done.clone());
                async move {
                    let receipt = &body["results"][0];
                    let id = receipt["id"].as_str().unwrap();
                    assert_eq!(*receipt, json!({"id":id,"ok":false,"error":"Codex unavailable"}));
                    if id == "second" {
                        second.fetch_add(1, Ordering::SeqCst);
                    } else {
                        first.fetch_add(1, Ordering::SeqCst);
                        if second.load(Ordering::SeqCst) == 0 {
                            return StatusCode::SERVICE_UNAVAILABLE;
                        }
                        done.notify_one();
                    }
                    StatusCode::OK
                }
            }));
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let bridge = Bridge {
            client: Client::builder().no_proxy().build().unwrap(),
            base: format!("http://{}", listener.local_addr().unwrap()),
            codex: None,
            codex_processes: Default::default(),
            claude: None,
            antigravity: None,
            whisper: None,
            codex_profiles: vec![],
            claude_profiles: vec![],
            attachments: PathBuf::new(),
            audio_temp: PathBuf::new(),
            delivery_roots: vec![],
        };
        let server = tokio::spawn(async move { axum::serve(listener, app).await.unwrap() });
        let observed = tokio::time::timeout(Duration::from_secs(8), async {
            tokio::select! {
                _ = bridge.listen(Queue::Codex) => unreachable!(),
                _ = done.notified() => {}
            }
        }).await;
        server.abort();
        observed.unwrap();
        assert!(first.load(Ordering::SeqCst) >= 2);
        assert_eq!(second.load(Ordering::SeqCst), 1);
    }

    #[test]
    fn managed_bridge_lock_releases_on_exit_and_is_scoped_by_port() {
        let directory = std::env::temp_dir().join(crate::office::unique_id());
        let first = lock_instance(&directory, 4747).unwrap().unwrap();
        assert!(lock_instance(&directory, 4747).unwrap().is_none());
        let other_port = lock_instance(&directory, 4748).unwrap().unwrap();
        drop(first);
        assert!(lock_instance(&directory, 4747).unwrap().is_some());
        drop(other_port);
        std::fs::remove_dir_all(directory).unwrap();
    }
}
