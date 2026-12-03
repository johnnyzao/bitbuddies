use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fs::File,
    hash::{DefaultHasher, Hash, Hasher},
    io::{self, BufRead, BufReader, Read, Seek, SeekFrom},
    path::Path,
    time::SystemTime,
};

use serde::Serialize;
use serde_json::Value;
use time::{OffsetDateTime, format_description::well_known::Rfc3339};

pub(crate) fn millis(time: &str) -> Option<u64> {
    let date = OffsetDateTime::parse(time, &Rfc3339).ok()?;
    u64::try_from(date.unix_timestamp_nanos() / 1_000_000).ok()
}

#[derive(Clone, Debug, Serialize)]
pub(crate) struct ShellJob {
    pub started_at: u64,
    pub background: bool,
    pub monitor: bool,
    #[serde(skip)]
    max_age: u64,
    #[serde(skip)]
    key: u64,
}

impl ShellJob {
    pub fn active(&self, now: u64) -> bool {
        self.started_at <= now && now - self.started_at < self.max_age
    }

    pub fn summary_view(&self) -> Value {
        serde_json::json!({
            "id":format!("{:016x}", self.key),
            "startedAt":self.started_at,
            "background":self.background,
            "kind":if self.monitor { "monitor" } else { "shell" },
        })
    }
}

pub(crate) const MAX_AGE: u64 = 24 * 3_600_000;
const MAX_RECORD: u64 = 16 * 1024 * 1024;

#[derive(Default)]
pub(crate) struct ShellLog {
    pub shells: Shells,
    pub seen: bool,
    cursor: u64,
    discarding: bool,
    metadata: Option<(u64, SystemTime, Option<SystemTime>)>,
}

impl ShellLog {
    pub fn read(
        &mut self,
        path: &Path,
        now: u64,
        mut apply: impl FnMut(&mut Shells, &Value, u64),
    ) -> io::Result<()> {
        self.seen = true;
        self.shells.prune(now);
        let file = File::open(path)?;
        let meta = file.metadata()?;
        let stamp = (meta.len(), meta.modified()?, meta.created().ok());
        if self.metadata == Some(stamp) {
            return Ok(());
        }
        if self
            .metadata
            .is_some_and(|(len, _, created)| stamp.0 <= len || stamp.2 != created)
        {
            self.shells = Shells::default();
            self.cursor = 0;
            self.discarding = false;
        }
        let mut file = file;
        file.seek(SeekFrom::Start(self.cursor))?;
        let mut reader = BufReader::new(file.take(stamp.0 - self.cursor));
        let mut line = Vec::new();
        loop {
            if self.discarding {
                let bytes = reader.fill_buf()?;
                if bytes.is_empty() {
                    break;
                }
                let consumed = bytes.iter().position(|byte| *byte == b'\n').map(|i| i + 1);
                self.discarding = consumed.is_none();
                let len = consumed.unwrap_or(bytes.len());
                reader.consume(len);
                self.cursor += len as u64;
                continue;
            }
            line.clear();
            let len = (&mut reader)
                .take(MAX_RECORD + 1)
                .read_until(b'\n', &mut line)? as u64;
            if len > MAX_RECORD {
                self.discarding = !line.ends_with(b"\n");
            } else if line.ends_with(b"\n") {
                if let Ok(entry) = serde_json::from_slice::<Value>(&line)
                    && let Some(at) = super::presence::log_time(&entry).and_then(millis)
                    && now.saturating_sub(at) < MAX_AGE
                {
                    apply(&mut self.shells, &entry, at);
                }
            } else {
                // A writer can append the rest of this record after the next scan.
                break;
            }
            self.cursor += len;
        }
        self.metadata = Some(stamp);
        self.shells.prune(now);
        Ok(())
    }
}

struct Job {
    public: ShellJob,
    task: Option<String>,
}

#[derive(serde::Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub(crate) enum CommandSignal {
    Started { id: String, process: Option<String> },
    Completed { id: String, process: Option<String> },
    Detached { id: String, process: String },
    TurnEnded { completed: bool },
}

impl CommandSignal {
    pub fn from_codex(message: &Value) -> Option<Self> {
        let parameters = &message["params"];
        let item = &parameters["item"];
        match message["method"].as_str()? {
            "item/started" | "item/completed" if item["type"] == "commandExecution" => {
                if matches!(
                    item["source"].as_str(),
                    Some("unifiedExecInteraction" | "unified_exec_interaction")
                ) {
                    return None;
                }
                let id = identifier(&item["id"])?.to_owned();
                let process = identifier(&item["processId"]).map(str::to_owned);
                if message["method"] == "item/started" {
                    Some(Self::Started { id, process })
                } else {
                    Some(Self::Completed { id, process })
                }
            }
            "turn/completed" => Some(Self::TurnEnded {
                completed: parameters["turn"]["status"] == "completed",
            }),
            "item/commandExecution/terminalInteraction" => Some(Self::Detached {
                id: identifier(&parameters["itemId"])?.to_owned(),
                process: identifier(&parameters["processId"])?.to_owned(),
            }),
            _ => None,
        }
    }

    pub fn valid(&self) -> bool {
        match self {
            Self::Started { id, process } | Self::Completed { id, process } => {
                valid_id(id).is_some() && process.as_deref().is_none_or(|id| valid_id(id).is_some())
            }
            Self::TurnEnded { .. } => true,
            Self::Detached { id, process } => valid_id(id).is_some() && valid_id(process).is_some(),
        }
    }
}

#[derive(Default)]
pub(crate) struct Shells {
    jobs: BTreeMap<String, Job>,
    stops: HashMap<String, (String, u64)>,
    finished: HashMap<String, u64>,
    polls: HashMap<String, (String, u64)>,
    agents: HashMap<String, u64>,
    pub(crate) claude_activity: Option<(u64, bool)>,
}

fn identifier(value: &Value) -> Option<&str> {
    valid_id(value.as_str()?)
}

pub(crate) fn valid_id(id: &str) -> Option<&str> {
    (!id.is_empty()
        && id.len() <= 160
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b)))
    .then_some(id)
}

impl Shells {
    fn start(&mut self, id: &str, at: u64, background: bool, monitor: bool) {
        if !self.finished.contains_key(id) {
            let max_age = if monitor { 360_000 } else { MAX_AGE };
            let mut key = DefaultHasher::new();
            id.hash(&mut key);
            self.jobs.entry(id.to_owned()).or_insert(Job {
                public: ShellJob {
                    started_at: at,
                    background,
                    monitor,
                    max_age,
                    key: key.finish(),
                },
                task: None,
            });
        }
    }

    fn finish(&mut self, id: &str, at: u64) {
        let last = self.finished.entry(id.to_owned()).or_default();
        *last = (*last).max(at);
        self.jobs.retain(|call, job| {
            call != id && (job.task.as_deref() != Some(id) || job.public.started_at > at)
        });
    }

    fn end_foreground(&mut self, at: u64) {
        self.jobs.retain(|id, job| {
            if job.public.background {
                return true;
            }
            self.finished.insert(id.clone(), at);
            false
        });
    }

    pub fn signal(&mut self, signal: CommandSignal, at: u64) {
        match signal {
            CommandSignal::Started { id, process } => {
                self.start_terminal(&id, process.as_deref(), at)
            }
            CommandSignal::Completed { id, process } => {
                self.finish_terminal(&id, process.as_deref(), at)
            }
            CommandSignal::TurnEnded { completed } => self.end_codex_turn(completed),
            CommandSignal::Detached { id, process } => self.detach(&id, &process, at, false),
        }
    }

    fn end_codex_turn(&mut self, completed: bool) {
        if completed {
            for job in self.jobs.values_mut().filter(|job| job.task.is_some()) {
                job.public.background = true;
            }
        }
        self.jobs.retain(|_, job| job.public.background);
        if !completed {
            self.polls.clear();
        }
    }

    pub fn claude(&mut self, entry: &Value, at: u64) {
        let message = &entry["message"];
        let actor = entry["type"].as_str();
        let content = &message["content"];
        let ended = (actor == Some("system") && entry["subtype"] == "turn_duration")
            || (actor == Some("assistant") && message["stop_reason"] == "end_turn");
        if ended {
            self.end_foreground(at);
        }
        if ended || matches!(actor, Some("assistant" | "user")) {
            self.claude_activity = Some((at, ended));
        }
        if entry["subtype"] == "task_notification" || actor == Some("task_notification") {
            if terminal_status(entry["status"].as_str()) {
                for key in ["toolUseId", "tool_use_id", "taskId", "task_id"] {
                    if let Some(id) = identifier(&entry[key]) {
                        self.finish(id, at);
                    }
                }
            }
        }
        let notification = match actor {
            Some("queue-operation") if entry["operation"] == "enqueue" => entry["content"].as_str(),
            Some("attachment") if entry["attachment"]["type"] == "queued_command" => {
                entry["attachment"]["prompt"].as_str()
            }
            Some("user") => content.as_str(),
            _ => None,
        };
        if let Some(text) = notification {
            self.claude_text(text, at);
        }
        if let Some(blocks) = content.as_array() {
            let structured_result = if blocks
                .iter()
                .filter(|block| block["type"] == "tool_result")
                .count()
                == 1
            {
                &entry["toolUseResult"]
            } else {
                &Value::Null
            };
            for block in blocks.iter().take(128) {
                match (actor, block["type"].as_str()) {
                    (Some("assistant"), Some("tool_use")) => self.claude_start(block, at),
                    (Some("user"), Some("tool_result")) => {
                        self.claude_result(block, structured_result, at)
                    }
                    (Some("user"), Some("text")) => {
                        if let Some(text) = block["text"].as_str() {
                            self.claude_text(text, at);
                        }
                    }
                    _ => {}
                }
            }
        }
    }

    fn claude_start(&mut self, block: &Value, at: u64) {
        let Some(id) = identifier(&block["id"]) else {
            return;
        };
        let input = &block["input"];
        match block["name"].as_str() {
            Some("Bash" | "PowerShell") => {
                self.start(id, at, input["run_in_background"] == true, false)
            }
            Some("Monitor") => {
                self.start(id, at, true, true);
                if let Some(job) = self.jobs.get_mut(id) {
                    job.public.max_age = input["timeout_ms"]
                        .as_u64()
                        .unwrap_or(300_000)
                        .min(3_600_000)
                        + 60_000;
                }
            }
            Some("TaskStop" | "KillShell" | "KillBash") => {
                if let Some(task) = ["task_id", "shell_id", "bash_id"]
                    .iter()
                    .find_map(|key| identifier(&input[key]))
                {
                    self.stops.insert(id.to_owned(), (task.to_owned(), at));
                }
            }
            Some("Agent" | "Task") => {
                self.agents.insert(id.to_owned(), at);
            }
            _ => {}
        }
    }

    fn claude_result(&mut self, block: &Value, result: &Value, at: u64) {
        let Some(id) = identifier(&block["tool_use_id"]) else {
            return;
        };
        if let Some((task, _)) = self.stops.remove(id) {
            if block["is_error"] != true {
                self.finish(&task, at);
            }
            return;
        }
        if self.agents.remove(id).is_some() || result.get("agentId").is_some() {
            if result["status"] != "async_launched" || block["is_error"] == true {
                self.finish(id, at);
                if let Some(agent) = identifier(&result["agentId"]) {
                    self.finish(agent, at);
                }
            }
            return;
        }
        if block["is_error"] == true || result["interrupted"] == true {
            self.finish(id, at);
            return;
        }
        let monitor = identifier(&result["monitorId"]).is_some()
            || self.jobs.get(id).is_some_and(|job| job.public.monitor);
        let task = ["shellId", "bash_id", "monitorId"]
            .iter()
            .find_map(|key| identifier(&result[key]));
        let task = task.or_else(|| {
            self.jobs
                .contains_key(id)
                .then(|| {
                    ["backgroundTaskId", "backgroundId"]
                        .iter()
                        .find_map(|key| identifier(&result[key]))
                })
                .flatten()
        });
        let task = task.or_else(|| {
            monitor
                .then(|| identifier(&result["taskId"]).or_else(|| identifier(&result["task_id"])))
                .flatten()
        });
        let task = task.or_else(|| {
            self.jobs.get(id)?;
            let content = &block["content"];
            let text = content
                .as_str()
                .or_else(|| content.as_array()?.first()?["text"].as_str())?;
            if result["stdout"]
                .as_str()
                .is_some_and(|stdout| stdout.trim_start().starts_with(text.trim()))
            {
                return None;
            }
            crate::sources::claude_background_id(text, monitor).and_then(valid_id)
        });
        if let Some(task) = task {
            self.start(id, at, true, monitor);
            self.detach(id, task, at, true);
        } else if self.jobs.get(id).is_some_and(|job| !job.public.background) {
            self.finish(id, at);
        }
    }

    fn detach(&mut self, id: &str, task: &str, at: u64, reset_clock: bool) {
        if self.jobs.get(id).is_some_and(|job| {
            self.finished
                .get(task)
                .is_some_and(|ended| *ended >= job.public.started_at)
        }) {
            self.finish(id, at);
        } else if let Some(job) = self.jobs.get_mut(id) {
            if reset_clock && job.task.is_none() {
                job.public.started_at = at.max(job.public.started_at);
            }
            job.public.background = true;
            job.task = Some(task.to_owned());
        }
    }

    fn claude_text(&mut self, text: &str, at: u64) {
        let text = text.trim_start();
        if text.starts_with("[Request interrupted by user") {
            self.end_foreground(at);
        }
        let Some(text) = text.strip_prefix("<task-notification>") else {
            return;
        };
        let Some(text) = text
            .split_once("</task-notification>")
            .map(|(body, _)| body)
        else {
            return;
        };
        if !terminal_status(tag(text, "<status>", "</status>")) {
            return;
        }
        for id in [
            tag(text, "<tool-use-id>", "</tool-use-id>"),
            tag(text, "<task-id>", "</task-id>"),
        ]
        .into_iter()
        .flatten()
        .filter_map(valid_id)
        {
            self.finish(id, at);
        }
    }

    pub fn codex(&mut self, entry: &Value, at: u64) {
        let payload = &entry["payload"];
        match (entry["type"].as_str(), payload["type"].as_str()) {
            (Some("response_item"), Some("function_call" | "custom_tool_call"))
                if matches!(
                    payload["name"].as_str(),
                    Some("exec_command" | "shell_command" | "shell" | "local_shell")
                ) =>
            {
                if let Some(id) = identifier(&payload["call_id"]) {
                    self.start(id, at, false, false);
                }
            }
            (Some("response_item"), Some("local_shell_call")) => {
                if let Some(id) =
                    identifier(&payload["call_id"]).or_else(|| identifier(&payload["id"]))
                {
                    if terminal_status(payload["status"].as_str()) {
                        self.finish(id, at);
                    } else {
                        self.start(id, at, false, false);
                    }
                }
            }
            (Some("response_item"), Some("function_call")) if payload["name"] == "write_stdin" => {
                if let Some(id) = identifier(&payload["call_id"])
                    && let Some(input) = payload["arguments"]
                        .as_str()
                        .filter(|input| input.len() <= 64 * 1024)
                    && let Ok(args) = serde_json::from_str::<Value>(input)
                    && let Some(process) = args["session_id"].as_u64()
                {
                    self.polls.insert(id.to_owned(), (process.to_string(), at));
                }
            }
            (Some("response_item"), Some("function_call_output" | "custom_tool_call_output")) => {
                if let Some(id) = identifier(&payload["call_id"]) {
                    self.codex_result(id, &payload["output"], at);
                }
            }
            (Some("event_msg"), Some("exec_command_begin" | "exec_command_end")) => {
                self.codex_terminal(payload, payload["type"] == "exec_command_end", at);
            }
            (Some("event_msg"), Some("item_started" | "item_completed")) => {
                let item = &payload["item"];
                if matches!(
                    item["type"].as_str(),
                    Some("CommandExecution" | "command_execution")
                ) {
                    let completed = payload["type"] == "item_completed";
                    let stamp = if completed {
                        "completed_at_ms"
                    } else {
                        "started_at_ms"
                    };
                    self.codex_terminal(item, completed, payload[stamp].as_u64().unwrap_or(at));
                }
            }
            (Some("event_msg"), Some("terminal_interaction")) => {
                if let Some(id) = identifier(&payload["call_id"])
                    && let Some(process) = identifier(&payload["process_id"])
                {
                    self.detach(id, process, at, false);
                }
            }
            (
                Some("event_msg"),
                Some(
                    "task_started" | "turn_started" | "task_complete" | "turn_completed"
                    | "turn_aborted",
                ),
            ) => self.end_codex_turn(matches!(
                payload["type"].as_str(),
                Some("task_complete" | "turn_completed")
            )),
            _ => {}
        }
    }

    fn codex_terminal(&mut self, item: &Value, completed: bool, at: u64) {
        if item["source"] == "unified_exec_interaction" {
            return;
        }
        let process = identifier(&item["process_id"]);
        let id = identifier(&item["call_id"]).or_else(|| identifier(&item["id"]));
        if let Some(id) = id.or(process) {
            if completed || terminal_status(item["status"].as_str()) {
                self.finish_terminal(id, process, at);
            } else {
                self.start_terminal(id, process, at);
            }
        }
    }

    fn start_terminal(&mut self, id: &str, process: Option<&str>, at: u64) {
        self.start(id, at, false, false);
        if let Some(job) = self.jobs.get_mut(id)
            && let Some(process) = process
        {
            job.task = Some(process.to_owned());
        }
    }

    fn finish_terminal(&mut self, id: &str, process: Option<&str>, at: u64) {
        self.finish(id, at);
        if let Some(process) = process.filter(|process| *process != id) {
            self.finish(process, at);
        }
    }

    fn codex_result(&mut self, id: &str, output: &Value, at: u64) {
        let result = codex_output(output);
        if let Some((process, _)) = self.polls.remove(id) {
            if result == Some(CodexOutput::Exited) {
                self.finish(&process, at);
            }
        } else if self.jobs.contains_key(id) {
            if let Some(CodexOutput::Running(process)) = result {
                self.detach(id, &process.to_string(), at, false);
            } else if self.jobs.get(id).is_some_and(|job| !job.public.background) {
                self.finish(id, at);
            }
        }
    }

    pub fn prune(&mut self, now: u64) {
        let recent = |at| now.saturating_sub(at) < MAX_AGE;
        self.jobs
            .retain(|_, job| now.saturating_sub(job.public.started_at) < job.public.max_age);
        self.finished.retain(|_, at| recent(*at));
        self.stops.retain(|_, (_, at)| recent(*at));
        self.polls.retain(|_, (_, at)| recent(*at));
        self.agents.retain(|_, at| recent(*at));
    }

    pub fn finishes(&self) -> impl Iterator<Item = (&str, u64)> {
        self.finished.iter().map(|(id, at)| (id.as_str(), *at))
    }

    pub fn codex_jobs(&self, live: Option<&Self>) -> Vec<ShellJob> {
        let Some(live) = live else {
            return self.jobs(&HashMap::new());
        };
        let mut jobs = BTreeMap::new();
        for (id, job) in self.jobs.iter().chain(&live.jobs) {
            if self.finished.contains_key(id) || live.finished.contains_key(id) {
                continue;
            }
            let done = |task: &str| {
                [self, live].iter().any(|source| {
                    source
                        .finished
                        .get(task)
                        .is_some_and(|at| *at >= job.public.started_at)
                })
            };
            if job.task.as_deref().is_some_and(done) {
                continue;
            }
            let key = job
                .task
                .as_deref()
                .or_else(|| self.jobs.get(id).and_then(|job| job.task.as_deref()))
                .or_else(|| live.jobs.get(id).and_then(|job| job.task.as_deref()))
                .unwrap_or(id);
            let slot = jobs.entry(key).or_insert_with(|| job.public.clone());
            slot.background |= job.public.background;
            slot.started_at = slot.started_at.min(job.public.started_at);
        }
        jobs.into_values().collect()
    }

    pub fn jobs(&self, finished: &HashMap<String, u64>) -> Vec<ShellJob> {
        let mut tasks = HashSet::new();
        self.jobs
            .iter()
            .filter_map(|(id, job)| {
                let done = |id: &str| {
                    finished
                        .get(id)
                        .is_some_and(|at| *at >= job.public.started_at)
                };
                (!done(id)
                    && job
                        .task
                        .as_deref()
                        .is_none_or(|task| !done(task) && tasks.insert(task)))
                .then(|| job.public.clone())
            })
            .collect()
    }
}

pub(crate) fn terminal_status(status: Option<&str>) -> bool {
    matches!(
        status,
        Some(
            "complete"
                | "completed"
                | "finished"
                | "done"
                | "failed"
                | "errored"
                | "error"
                | "killed"
                | "stopped"
                | "cancelled"
                | "canceled"
                | "success"
                | "succeeded"
                | "declined"
                | "aborted"
        )
    )
}

#[derive(PartialEq)]
enum CodexOutput {
    Running(u64),
    Exited,
}

fn codex_output(output: &Value) -> Option<CodexOutput> {
    let output = output
        .as_str()
        .or_else(|| output.as_array()?.first()?["text"].as_str())?;
    use crate::sources::{CommandOutput, Process};
    match CommandOutput::read(output)?.process {
        Process::Running(Some(process)) => Some(CodexOutput::Running(process)),
        Process::Exited(_) => Some(CodexOutput::Exited),
        _ => None,
    }
}

fn tag<'a>(text: &'a str, start: &str, end: &str) -> Option<&'a str> {
    Some(text.split_once(start)?.1.split_once(end)?.0.trim())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn claude_correlates_foreground_background_stop_and_notifications() {
        let start = |id, tool, input| json!({ "type":"assistant", "message":{"content":[{"type":"tool_use","id":id,"name":tool,"input":input}]} });
        let result = |id, details, error| json!({ "type":"user", "message":{"content":[{"type":"tool_result","tool_use_id":id,"is_error":error}]}, "toolUseResult":details });
        let events = [
            start("a", "Bash", json!({"command":"private"})),
            start("b", "Bash", json!({"run_in_background":true})),
            result("b", json!({"backgroundTaskId":"task_b"}), false),
            start("m", "Monitor", json!({"timeout_ms":1000})),
            result("m", json!({"monitorId":"task_m"}), false),
            start("c", "Bash", json!({})),
            result("c", json!({"backgroundTaskId":"task_c"}), false),
            start("s", "TaskStop", json!({"task_id":"task_c"})),
            result("s", json!({}), false),
            json!({"type":"system","subtype":"turn_duration"}),
            json!({"type":"queue-operation","operation":"enqueue","content":"<task-notification><task-id>task_b</task-id><status>completed</status></task-notification>"}),
            result("agent", json!({"backgroundTaskId":"child_agent"}), false),
        ];
        let mut shells = Shells::default();
        for (i, event) in events.iter().enumerate() {
            shells.claude(event, 1000 + i as u64);
        }
        let jobs = shells.jobs(&HashMap::new());
        assert_eq!(jobs.len(), 1);
        assert!(jobs[0].monitor && jobs[0].background);
        assert_eq!(jobs[0].started_at, 1004);
        assert!(!jobs[0].active(63_000));
        assert!(!serde_json::to_string(&jobs).unwrap().contains("task_m"));
    }

    #[test]
    fn codex_pairs_calls_by_id_and_keeps_other_running_tools() {
        let call = |id| json!({"type":"response_item","payload":{"type":"function_call","name":"exec_command","call_id":id}});
        let events = [
            call("first"),
            call("second"),
            json!({"type":"response_item","payload":{"type":"function_call_output","call_id":"second"}}),
        ];
        let mut shells = Shells::default();
        for (i, event) in events.iter().enumerate() {
            shells.codex(event, 10 + i as u64);
        }
        let jobs = shells.jobs(&HashMap::new());
        assert_eq!(jobs.len(), 1);
        assert!(!jobs[0].background);
        assert_eq!(jobs[0].started_at, 10);
    }

    #[test]
    fn codex_reconciles_live_events_and_rollouts_across_turns() {
        let mut disk = Shells::default();
        let mut live = Shells::default();
        let event = json!({"method":"item/started", "params":{"item":{
            "type":"commandExecution","id":"same","processId":"321",
            "command":"PRIVATE_COMMAND","aggregatedOutput":"PRIVATE_OUTPUT"
        }}});
        let signal = CommandSignal::from_codex(&event).unwrap();
        let encoded = serde_json::to_value(&signal).unwrap();
        assert_eq!(
            encoded,
            json!({"kind":"started","id":"same","process":"321"})
        );
        live.signal(signal, 2_000);
        disk.codex(
            &json!({"type":"response_item","payload":{
                "type":"function_call","name":"exec_command","call_id":"same"
            }}),
            1_900,
        );
        assert_eq!(disk.codex_jobs(Some(&live)).len(), 1);
        assert!(!disk.codex_jobs(Some(&live))[0].background);
        live.signal(CommandSignal::TurnEnded { completed: true }, 3_000);
        assert!(disk.codex_jobs(Some(&live))[0].background);
        disk.codex(&json!({"type":"event_msg","payload":{
            "type":"item_completed","item":{"type":"CommandExecution", "id":"same","process_id":"321"}
        }}), 4_000);
        assert!(disk.codex_jobs(Some(&live)).is_empty());
    }

    #[test]
    fn codex_distinguishes_yield_from_exit_and_ignores_stdout_imitations() {
        let mut shells = Shells::default();
        let command = |call_id| {
            json!({"type":"response_item","payload":{"type":"function_call",
            "name":"exec_command","call_id":call_id}})
        };
        let result = |call_id, output| {
            json!({"type":"response_item","payload":{"type":"function_call_output",
            "call_id":call_id,"output":output}})
        };
        shells.codex(&command("one"), 1);
        shells.codex(&command("two"), 2);
        shells.codex(&result("two", "Chunk ID: xx\nWall time: 0.1 seconds\nProcess exited with code 0\nFinal output:\nProcess running with session ID 345"), 3);
        shells.codex(&result("one", "Chunk ID: xx\nWall time: 0.1 seconds\nProcess running with session ID 345\nOutput:\nPRIVATE"), 4);
        shells.codex(
            &json!({"type":"event_msg","payload":{"type":"turn_completed"}}),
            5,
        );
        let jobs = shells.codex_jobs(None);
        assert_eq!(jobs.len(), 1);
        assert!(jobs[0].background);
        shells.codex(&json!({"type":"response_item","payload":{"type":"function_call",
            "name":"write_stdin","call_id":"poll","arguments":"{\"session_id\":345,\"chars\":\"\"}"
        }}), 6);
        shells.codex(
            &result(
                "poll",
                "Chunk ID: xx\nWall time: 0.1 seconds\nProcess exited with code 0\nFinal output:",
            ),
            7,
        );
        assert!(shells.codex_jobs(None).is_empty());
    }

    #[test]
    fn codex_legacy_structured_start_and_end_preserve_other_processes() {
        let mut shells = Shells::default();
        for id in ["first", "second"] {
            shells.codex(
                &json!({"type":"event_msg","payload":{
                    "type":"exec_command_begin","call_id":id,"command":["PRIVATE"]
                }}),
                10,
            );
        }
        shells.codex(
            &json!({"type":"event_msg","payload":{
                "type":"exec_command_end","call_id":"second","aggregated_output":"PRIVATE"
            }}),
            11,
        );
        assert_eq!(
            serde_json::to_value(shells.codex_jobs(None)).unwrap(),
            json!([
                {"started_at":10,"background":false,"monitor":false}
            ])
        );
        shells.prune(10 + MAX_AGE);
        assert!(shells.codex_jobs(None).is_empty());
    }
}
