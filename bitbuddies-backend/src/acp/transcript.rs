//! Turns ACP `session/update` notifications into office terminal entries.
use crate::sources::{clean, file_changes::FileChanges};
use serde_json::{Value, json};
use std::collections::{HashMap, HashSet, VecDeque};

const ENTRY_LIMIT: usize = 200;
const TEXT_LIMIT: usize = 20_000;
const INPUT_LIMIT: usize = 8_000;
const OUTPUT_LIMIT: usize = 4_000;

#[derive(Default)]
pub(super) struct Log {
    cwd: String,
    entries: VecDeque<Value>,
    skills: Vec<Value>,
    turn_options: Option<Value>,
    truncated: bool,
    prompt: Option<String>,
    activity: Option<Value>,
    /// The assistant entry that receives the next text chunk.
    open: Option<String>,
    finished: HashSet<String>,
    pending_edits: HashMap<String, PendingEdit>,
    file_changes: FileChanges,
    next: u64,
    revision: u64,
    saved: u64,
}

#[derive(Default)]
struct PendingEdit {
    editing: bool,
    paths: FileChanges,
}

impl Log {
    pub fn for_workspace(cwd: String) -> Self {
        Self { cwd, ..Self::default() }
    }

    pub fn dirty(&self) -> bool {
        self.revision != self.saved
    }

    pub fn saved(&mut self) {
        self.saved = self.revision;
    }

    pub fn set_turn_options(&mut self, options: Option<Value>) {
        if self.turn_options != options {
            self.turn_options = options;
            self.revision += 1;
        }
    }

    pub fn snapshot(&self) -> Value {
        let mut value = json!({"entries":self.entries,"truncated":self.truncated,"prompt":self.prompt,"activity":self.activity,"skills":self.skills});
        if let Some(options) = &self.turn_options {
            value["turnOptions"] = options.clone();
        }
        if !self.file_changes.paths().is_empty() {
            value["changedFiles"] = json!(self.file_changes.paths());
        }
        value
    }

    fn id(&mut self, prefix: &str) -> String {
        self.next += 1;
        format!("{prefix}-{}", self.next)
    }

    fn push(&mut self, entry: Value) {
        self.revision += 1;
        self.entries.push_back(entry);
        if self.entries.len() > ENTRY_LIMIT {
            self.entries.pop_front();
            self.truncated = true;
        }
    }

    fn act(&mut self, kind: &str, icon: &str, text: &str, id: &str, at: u64, detail: Option<&str>) {
        let mut value = json!({"id":id,"kind":kind,"icon":icon,"text":text,"at":at});
        if let Some(detail) = detail.filter(|detail| !detail.is_empty()) {
            value["detail"] = json!(clean(detail, 300));
        }
        self.activity = Some(value);
        self.revision += 1;
    }

    pub fn user(&mut self, text: &str, at: u64) {
        self.open = None;
        let id = self.id("user");
        let text = clean(text, TEXT_LIMIT);
        self.prompt = Some(clean(text.lines().find(|line| !line.trim().is_empty()).unwrap_or(""), 200));
        self.act("prompt", "💬", "New instruction", &id, at, Some(&text));
        self.push(json!({"kind":"user","id":id,"at":at,"text":text}));
    }

    pub fn system(&mut self, text: &str, at: u64) {
        self.open = None;
        let id = self.id("system");
        self.push(json!({"kind":"system","id":id,"at":at,"text":clean(text, 1_000)}));
    }

    pub fn turn_end(&mut self, at: u64) {
        self.open = None;
        let id = self.id("done");
        self.act("done", "✅", "Turn completed", &id, at, None);
    }

    pub fn update(&mut self, update: &Value, at: u64) {
        match update["sessionUpdate"].as_str() {
            Some("available_commands_update") => {
                let mut skills = crate::messages::skill_commands(&update["availableCommands"]);
                // ACP currently gives these built-in controls no separate type from skills.
                skills.retain(|skill| !matches!(skill["name"].as_str(), Some(
                    "goal" | "compact" | "schedule" | "browser" | "plan" | "grill-me" | "teamwork" | "learn" | "boost"
                )));
                if self.skills != skills {
                    self.skills = skills;
                    self.revision += 1;
                }
            }
            Some("agent_message_chunk") => {
                if let Some(text) = chunk_text(update) {
                    self.text(text, at);
                }
            }
            Some("agent_thought_chunk") => {
                self.open = None;
                if self.entries.back().is_none_or(|last| last["kind"] != "thinking") {
                    let id = self.id("thinking");
                    self.push(json!({"kind":"thinking","id":id,"at":at}));
                }
            }
            Some("tool_call") => self.tool(update, at),
            Some("tool_call_update") => self.tool_update(update, at),
            Some("plan") => self.plan(update, at),
            _ => {}
        }
    }

    fn text(&mut self, text: &str, at: u64) {
        if let Some(open) = &self.open
            && let Some(entry) = self.entries.back_mut().filter(|entry| entry["id"] == *open)
        {
            let joined = format!("{}{text}", entry["text"].as_str().unwrap_or_default());
            entry["text"] = json!(clean(&joined, TEXT_LIMIT));
            self.revision += 1;
            return;
        }
        let id = self.id("assistant");
        self.open = Some(id.clone());
        self.act("respond", "✍️", "Writing a response", &id, at, None);
        self.push(json!({"kind":"assistant","id":id,"at":at,"text":clean(text, TEXT_LIMIT)}));
    }

    fn tool(&mut self, update: &Value, at: u64) {
        self.open = None;
        let Some(id) = tool_id(update) else { return };
        let title = clean(update["title"].as_str().unwrap_or("Tool"), 100);
        let (kind, icon, label) = activity(update["kind"].as_str().unwrap_or_default());
        let (input, input_kind) = tool_input(update);
        self.act(kind, icon, label, &id, at, Some(&title));
        self.push(json!({"kind":"tool","id":id,"at":at,"tool":title,"title":title,
            "input":input,"inputKind":input_kind}));
        self.tool_update(update, at);
    }

    fn tool_update(&mut self, update: &Value, at: u64) {
        let Some(id) = tool_id(update) else { return };
        if let Some(title) = update["title"].as_str()
            && let Some(entry) = self
                .entries
                .iter_mut()
                .find(|entry| entry["kind"] == "tool" && entry["id"] == id.as_str())
            && entry["title"] != title
        {
            entry["title"] = json!(clean(title, 100));
            self.revision += 1;
        }
        let failed = update["status"] == "failed";
        if !(failed || update["status"] == "completed") || !self.finished.insert(id.clone()) {
            if !self.finished.contains(&id) {
                self.track_edit(&id, update);
            }
            return;
        }
        if !failed {
            self.track_edit(&id, update);
        }
        if let Some(edit) = self.pending_edits.remove(&id).filter(|_| !failed) {
            for path in edit.paths.paths().iter().rev() {
                self.file_changes.record(&self.cwd, path);
            }
        }
        let text = tool_output(update);
        self.push(json!({"kind":"result","id":format!("{id}:result"),"at":at,"toolUseId":id,
            "text":if text.is_empty() {"(no output)"} else {&text},"error":failed,"truncated":false}));
    }

    fn track_edit(&mut self, id: &str, update: &Value) {
        let diffs = update["content"].as_array().into_iter().flatten().take(32)
            .filter(|item| item["type"] == "diff")
            .filter_map(|item| item["path"].as_str());
        let mut diffs = diffs.peekable();
        let editing = matches!(update["kind"].as_str(), Some("edit" | "delete" | "move"));
        if let Some(edit) = self.pending_edits.get_mut(id) {
            edit.editing |= editing;
        } else if (editing || diffs.peek().is_some()) && self.pending_edits.len() < 64 {
            self.pending_edits.insert(id.to_owned(), PendingEdit { editing, ..PendingEdit::default() });
        }
        let Some(edit) = self.pending_edits.get_mut(id) else { return };
        if edit.editing {
            for path in update["locations"].as_array().into_iter().flatten().take(32)
                .filter_map(|location| location["path"].as_str())
            {
                edit.paths.record(&self.cwd, path);
            }
        }
        for path in diffs {
            edit.paths.record(&self.cwd, path);
        }
    }

    fn plan(&mut self, update: &Value, at: u64) {
        let steps: Vec<String> = update["entries"]
            .as_array()
            .into_iter()
            .flatten()
            .take(30)
            .filter_map(|step| {
                let mark = match step["status"].as_str() {
                    Some("completed") => "[x]",
                    Some("in_progress") => "[~]",
                    _ => "[ ]",
                };
                Some(format!("{mark} {}", clean(step["content"].as_str()?, 200)))
            })
            .collect();
        if steps.is_empty() {
            return;
        }
        let text = format!("Plan\n{}", steps.join("\n"));
        self.open = None;
        if let Some(entry) = self.entries.back_mut().filter(|entry| entry["plan"] == true) {
            entry["text"] = json!(text);
            self.revision += 1;
            return;
        }
        let id = self.id("plan");
        self.push(json!({"kind":"system","id":id,"at":at,"text":text,"plan":true}));
    }
}

fn chunk_text(update: &Value) -> Option<&str> {
    (update["content"]["type"] == "text")
        .then(|| update["content"]["text"].as_str())
        .flatten()
        .filter(|text| !text.is_empty())
}

fn tool_id(update: &Value) -> Option<String> {
    update["toolCallId"]
        .as_str()
        .filter(|id| !id.is_empty() && id.len() <= 200)
        .map(|id| format!("tool-{}", clean(id, 200)))
}

fn activity(kind: &str) -> (&'static str, &'static str, &'static str) {
    match kind {
        "read" => ("read", "📖", "Reading a file"),
        "edit" | "delete" | "move" => ("edit", "📝", "Editing a file"),
        "search" => ("search", "🔎", "Searching"),
        "execute" => ("run", "⚙️", "Running a command"),
        _ => ("other", "🔧", "Using a tool"),
    }
}

fn tool_input(update: &Value) -> (String, &'static str) {
    let raw = &update["rawInput"];
    if let Some(command) = raw["command"].as_str().or_else(|| raw["cmd"].as_str()) {
        return (clean(command, INPUT_LIMIT), "command");
    }
    if raw.is_object() || raw.is_array() {
        return (clean(&raw.to_string(), INPUT_LIMIT), "json");
    }
    let paths: Vec<_> = update["locations"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|location| location["path"].as_str())
        .take(8)
        .collect();
    (clean(&paths.join("\n"), INPUT_LIMIT), "json")
}

fn tool_output(update: &Value) -> String {
    let mut parts = Vec::new();
    for item in update["content"].as_array().into_iter().flatten().take(16) {
        match item["type"].as_str() {
            Some("content") if item["content"]["type"] == "text" => {
                if let Some(text) = item["content"]["text"].as_str() {
                    parts.push(text.to_owned());
                }
            }
            Some("diff") => {
                if let Some(path) = item["path"].as_str() {
                    parts.push(format!("Edited {path}"));
                }
            }
            _ => {}
        }
    }
    if parts.is_empty() {
        match &update["rawOutput"] {
            Value::String(text) => parts.push(text.clone()),
            Value::Null => {}
            other => parts.push(other.to_string()),
        }
    }
    clean(&parts.join("\n"), OUTPUT_LIMIT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn publishes_acp_diff_paths_after_success_even_when_the_tool_is_not_an_edit() {
        let mut log = Log::for_workspace("C:/Projects/work".into());
        let call = |id, kind, path| json!({"sessionUpdate":"tool_call","toolCallId":id,"kind":kind,
            "status":"in_progress","locations":[{"path":path}]});
        let diff = |id, status, path| json!({"sessionUpdate":"tool_call_update","toolCallId":id,"status":status,
            "content":[{"type":"diff","path":path,"oldText":"before","newText":"after"}]});
        let finish = |id, status| json!({"sessionUpdate":"tool_call_update","toolCallId":id,"status":status});
        log.update(&call("read", "read", "/C:/Projects/work/read.txt"), 1);
        log.update(&finish("read", "completed"), 2);
        log.update(&call("edit", "other", "/C:/Projects/work/real.txt"), 3);
        log.update(&diff("edit", "in_progress", "/C:/Projects/work/real.txt"), 4);
        log.update(&diff("failed", "in_progress", "/C:/Projects/work/failed.txt"), 5);
        assert!(log.snapshot()["changedFiles"].is_null());
        log.update(&finish("failed", "failed"), 6);
        log.update(&finish("edit", "completed"), 7);
        log.update(&call("second", "edit", "src/real.txt"), 8);
        log.update(&finish("second", "completed"), 9);
        log.update(&diff("outside", "completed", "/C:/Projects/other/outside.txt"), 10);
        log.turn_end(11);
        assert_eq!(log.snapshot()["activity"]["kind"], "done");
        assert_eq!(log.snapshot()["changedFiles"], json!(["src/real.txt", "real.txt"]));
    }

    #[test]
    fn publishes_the_latest_session_skill_catalog_without_recording_transcript_entries() {
        let mut log = Log::default();
        let commands = |commands| json!({"sessionUpdate":"available_commands_update","availableCommands":commands});
        log.update(&commands(json!([
            {"name":"compact","description":"Compact"},
            {"name":"workspace-skill","description":"Skill from this workspace","path":"/private/SKILL.md"},
            {"name":"bad/path","description":"Invalid"}
        ])), 0);
        assert!(log.dirty());
        assert_eq!(log.snapshot()["entries"], json!([]));
        assert_eq!(log.snapshot()["skills"], json!([
            {"id":"workspace-skill","name":"workspace-skill","description":"Skill from this workspace","scope":"","pluginId":null}
        ]));
        log.update(&commands(json!([])), 1);
        assert_eq!(log.snapshot()["skills"], json!([]));
    }

    #[test]
    fn joins_message_chunks_and_pairs_tool_results() {
        let mut log = Log::default();
        log.user("Fix the build\nplease", 1);
        log.update(&json!({"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Look"}}), 2);
        log.update(&json!({"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"ing."}}), 3);
        log.update(&json!({"sessionUpdate":"tool_call","toolCallId":"t1","title":"Run tests","kind":"execute",
            "status":"pending","rawInput":{"command":"cargo test"}}), 4);
        log.update(&json!({"sessionUpdate":"tool_call_update","toolCallId":"t1","status":"completed",
            "content":[{"type":"content","content":{"type":"text","text":"ok"}}]}), 5);
        log.update(&json!({"sessionUpdate":"tool_call_update","toolCallId":"t1","status":"completed"}), 6);
        log.update(&json!({"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Done"}}), 7);
        let snapshot = log.snapshot();
        let entries = snapshot["entries"].as_array().unwrap();
        let kinds: Vec<_> = entries.iter().map(|entry| entry["kind"].as_str().unwrap()).collect();
        assert_eq!(kinds, ["user", "assistant", "tool", "result", "assistant"]);
        assert_eq!(entries[1]["text"], "Looking.");
        assert_eq!(entries[2]["input"], "cargo test");
        assert_eq!(entries[2]["inputKind"], "command");
        assert_eq!(entries[3]["toolUseId"], entries[2]["id"]);
        assert_eq!(entries[3]["text"], "ok");
        assert_eq!(snapshot["prompt"], "Fix the build");
        assert_eq!(snapshot["activity"]["kind"], "respond");
    }

    #[test]
    fn updates_the_plan_in_place_and_bounds_the_history() {
        let mut log = Log::default();
        let plan = |status: &str| json!({"sessionUpdate":"plan","entries":[{"content":"Read","status":status}]});
        log.update(&plan("pending"), 1);
        log.update(&plan("completed"), 2);
        assert_eq!(log.snapshot()["entries"].as_array().unwrap().len(), 1);
        assert_eq!(log.snapshot()["entries"][0]["text"], "Plan\n[x] Read");
        for at in 0..(ENTRY_LIMIT as u64 + 5) {
            log.system("note", at);
        }
        let snapshot = log.snapshot();
        assert_eq!(snapshot["entries"].as_array().unwrap().len(), ENTRY_LIMIT);
        assert_eq!(snapshot["truncated"], true);
        assert!(log.dirty());
        log.saved();
        assert!(!log.dirty());
    }
}
