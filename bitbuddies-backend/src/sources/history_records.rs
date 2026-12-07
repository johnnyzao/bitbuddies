use serde_json::Value;
use std::borrow::Cow;

pub(super) struct ClaudeRecord<'a> {
    pub message: &'a Value,
    pub speaker: Option<&'static str>,
    pub ended: Option<bool>,
    pub queued: Option<&'a str>,
}

pub(super) enum ClaudeEntry<'a> {
    Text(&'a str),
    Call {
        name: &'a str,
        id: Option<&'a str>,
        input: &'a Value,
    },
    Result {
        call: &'a str,
        output: &'a Value,
        failed: bool,
    },
    Thinking,
}

impl<'a> ClaudeRecord<'a> {
    pub fn from_row(row: &'a Value) -> Self {
        static NOTHING: Value = Value::Null;
        // Claude Code also logs copies of the messages it sent to the API. They have
        // no timestamp, so replaying their tool calls would bury the real activity.
        let message = if row["type"] == "api-request-blob" {
            &NOTHING
        } else {
            &row["message"]
        };
        let (speaker, queued) = match row["type"].as_str() {
            Some("user") => (Some("user"), None),
            Some("assistant") => (Some("assistant"), None),
            Some("queue-operation") if row["operation"] == "enqueue" => {
                (None, row["content"].as_str())
            }
            Some("attachment") if row["attachment"]["type"] == "queued_command" => {
                (None, row["attachment"]["prompt"].as_str())
            }
            _ => (None, None),
        };
        Self {
            message,
            speaker,
            queued,
            ended: message["stop_reason"]
                .as_str()
                .map(|reason| reason == "end_turn"),
        }
    }

    pub fn entries(&self) -> impl Iterator<Item = (Option<usize>, ClaudeEntry<'a>)> + use<'a> {
        let content = &self.message["content"];
        let text = self.speaker.and(content.as_str());
        let speaker = self.speaker;
        text.into_iter()
            .map(|text| (None, ClaudeEntry::Text(text)))
            .chain(
                content
                    .as_array()
                    .into_iter()
                    .flatten()
                    .enumerate()
                    .filter_map(move |(index, block)| {
                        let entry = match block["type"].as_str()? {
                            "text" if speaker.is_some() => {
                                ClaudeEntry::Text(block["text"].as_str().unwrap_or_default())
                            }
                            "tool_use" => ClaudeEntry::Call {
                                name: block["name"].as_str().unwrap_or("Tool"),
                                id: block["id"].as_str(),
                                input: &block["input"],
                            },
                            "tool_result" => ClaudeEntry::Result {
                                call: block["tool_use_id"].as_str().unwrap_or_default(),
                                output: &block["content"],
                                failed: block["is_error"].as_bool().unwrap_or(false),
                            },
                            "thinking" | "redacted_thinking" => ClaudeEntry::Thinking,
                            _ => return None,
                        };
                        Some((Some(index), entry))
                    }),
            )
    }
}

pub(super) enum CodexRecord<'a> {
    Plan(&'a Value),
    Item(&'a Value),
    Turn(bool),
    Message(&'static str, Cow<'a, str>, Option<&'a str>),
    Usage(&'a Value),
    Call(&'a Value),
    Output(&'a Value),
    Thinking,
    Ignore,
}

pub(super) enum CodexItem<'a> {
    Message(&'static str, Cow<'a, str>),
    Thinking,
    Command {
        input: Value,
        output: &'a Value,
        exit: Option<i64>,
        failed: bool,
        declined: bool,
    },
    Tool {
        name: Cow<'a, str>,
        input: Cow<'a, Value>,
        result: Option<(&'a Value, bool)>,
    },
    Plan(&'a Value),
    Compaction,
    Ignore,
}

impl<'a> CodexItem<'a> {
    pub fn from_item(item: &'a Value) -> Self {
        let borrowed_tool = |name: &'a str, input: &'a Value| Self::Tool {
            name: name.into(),
            input: Cow::Borrowed(input),
            result: None,
        };
        let synthetic_tool = |name: &'static str, input: Value| Self::Tool {
            name: name.into(),
            input: Cow::Owned(input),
            result: None,
        };
        match item["type"].as_str() {
            Some("UserMessage") => {
                let text = super::codex_content_text(&item["content"]);
                if super::injected_codex_prompt(&text) {
                    Self::Ignore
                } else {
                    Self::Message("user", text.into())
                }
            }
            Some("AgentMessage") => Self::Message(
                "assistant",
                super::codex_content_text(&item["content"]).into(),
            ),
            Some("Plan") => Self::Message(
                "assistant",
                item["text"].as_str().unwrap_or_default().into(),
            ),
            Some("Reasoning") => Self::Thinking,
            Some("ContextCompaction") => Self::Compaction,
            Some("CommandExecution") => {
                let exit = item["exit_code"].as_i64();
                let declined = item["status"] == "declined";
                Self::Command {
                    input: serde_json::json!({"cmd":super::codex_command(&item["command"]), "workdir":item["cwd"]}),
                    output: &item["aggregated_output"],
                    exit,
                    failed: declined
                        || item["status"] == "failed"
                        || exit.is_some_and(|code| code != 0),
                    declined,
                }
            }
            Some("FileChange") => borrowed_tool("Edit", &item["changes"]),
            Some("WebSearch") => {
                synthetic_tool("WebSearch", serde_json::json!({"query":item["query"]}))
            }
            Some("ImageView") => {
                synthetic_tool("Read", serde_json::json!({"file_path":item["path"]}))
            }
            Some("CollabAgentToolCall") => {
                borrowed_tool(item["tool"].as_str().unwrap_or("spawn_agent"), item)
            }
            Some("DynamicToolCall")
                if item["tool"] == "update_plan"
                    && item["status"] != "failed"
                    && item["success"] != false =>
            {
                Self::Plan(&item["arguments"])
            }
            Some("McpToolCall") => {
                let tool = item["tool"].as_str().unwrap_or("tool");
                let input = &item["arguments"];
                if tool == "send_message_to_user_async"
                    && let Some(text) = input["message"].as_str()
                {
                    return Self::Message("assistant", text.into());
                }
                let server = item["server"].as_str().unwrap_or("server");
                let error = item.get("error").filter(|value| !value.is_null());
                let result = error.or_else(|| item.get("result").filter(|value| !value.is_null()));
                Self::Tool {
                    name: format!("mcp__{server}__{tool}").into(),
                    input: Cow::Borrowed(input),
                    result: result.map(|value| {
                        (
                            value,
                            error.is_some()
                                || item["status"] == "failed"
                                || value["isError"] == true
                                || value["is_error"] == true,
                        )
                    }),
                }
            }
            _ => Self::Ignore,
        }
    }
}

impl<'a> CodexRecord<'a> {
    pub fn from_row(row: &'a Value, paginated: bool) -> Self {
        let payload = &row["payload"];
        let Some(event) = payload["type"].as_str() else {
            return Self::Ignore;
        };
        if row["type"] == "event_msg" {
            return match event {
                "item_completed" => Self::Item(&payload["item"]),
                "plan_update" => Self::Plan(payload),
                "task_started" | "turn_started" => Self::Turn(true),
                "task_complete" | "turn_complete" | "turn_aborted" => Self::Turn(false),
                "token_count" => Self::Usage(payload),
                "agent_message" | "user_message" if !paginated => {
                    let text = payload["message"].as_str().unwrap_or_default();
                    if event == "agent_message" {
                        Self::Message("assistant", text.into(), None)
                    } else if super::injected_codex_prompt(text) {
                        Self::Ignore
                    } else {
                        Self::Message("user", text.into(), None)
                    }
                }
                _ => Self::Ignore,
            };
        }
        if row["type"] != "response_item" {
            return Self::Ignore;
        }
        // The app may record a delivered reply in the model stream in either history mode.
        if event == "message"
            && payload["role"] == "assistant"
            && let Some(marker) = row["metadata"]["delivered_assistant_message"].as_str()
        {
            let text: Cow<'_, str> = match marker.split_once(":v1:") {
                Some(("codex:code-mode-delivery", "complete")) => {
                    super::codex_content_text(&payload["content"]).into()
                }
                Some(("codex:code-mode-delivery", tail)) => {
                    tail.strip_prefix("incomplete:").unwrap_or_default().into()
                }
                _ => "".into(),
            };
            if !text.trim().is_empty() {
                return Self::Message("assistant", text, payload["id"].as_str());
            }
        }
        // Calls still carry plans and app-directed messages in paginated histories.
        match event {
            "function_call" | "custom_tool_call" => Self::Call(payload),
            "function_call_output" | "custom_tool_call_output" => Self::Output(payload),
            "reasoning" if !paginated => Self::Thinking,
            _ => Self::Ignore,
        }
    }
}

#[cfg(test)]
mod tests {
    use crate::{
        config::{Profile, Provider},
        sources::HistoryFile,
        tests::Fixture,
    };
    use serde_json::{Value, json};
    use std::{fs, path::Path};

    const ID: &str = "54100000-0000-4000-8000-000000000001";

    fn write_rows(file: &Path, rows: &[Value]) {
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        let body = rows
            .iter()
            .map(|row| format!("{row}\n"))
            .collect::<String>();
        let bytes = if file.extension().is_some_and(|ext| ext == "zst") {
            ruzstd::encoding::compress_to_vec(
                body.as_bytes(),
                ruzstd::encoding::CompressionLevel::Uncompressed,
            )
        } else {
            body.into_bytes()
        };
        fs::write(file, bytes).unwrap();
    }

    #[test]
    fn history_replays_each_account_and_format_without_rewriting_it() {
        let fixture = Fixture::new();
        let folder = fixture.root.join("claude-profile");
        let claude = folder.join("projects/example").join(format!("{ID}.jsonl"));
        write_rows(
            &claude,
            &[
                json!({"type":"user","uuid":"ask","message":{"content":"Claude request"}}),
                json!({"type":"assistant","uuid":"tools","message":{"content":[
                    {"type":"tool_use","id":"cmd","name":"Bash","input":{"command":"fixture --read"}},
                    {"type":"tool_use","id":"edit","name":"Edit","input":{"file_path":"note.txt","old_string":"before","new_string":"after"}}
                ]}}),
                json!({"type":"user","uuid":"output","message":{"content":[
                    {"type":"tool_result","tool_use_id":"cmd","content":[{"type":"text","text":"Claude result"}]}
                ]}}),
                json!({"type":"assistant","uuid":"reply","message":{"stop_reason":"end_turn","content":[
                    {"type":"thinking"},{"type":"text","text":"Claude response"}
                ]}}),
            ],
        );
        let claude_profile = Profile {
            id: "claude".into(),
            provider: Provider::Claude,
            path: folder.canonicalize().unwrap(),
        };
        let rollout = format!("rollout-2026-11-28T13-14-15-{ID}.jsonl");
        let folder = fixture.root.join("old-codex");
        let legacy = folder.join("archived_sessions").join(&rollout);
        write_rows(
            &legacy,
            &[
                json!({"type":"session_meta","payload":{"id":ID}}),
                json!({"type":"event_msg","payload":{"type":"user_message","message":"Legacy request"}}),
                json!({"type":"response_item","payload":{"type":"function_call","name":"exec_command","call_id":"legacy-cmd","arguments":"{\"cmd\":\"fixture --legacy\"}"}}),
                json!({"type":"response_item","payload":{"type":"function_call_output","call_id":"legacy-cmd","output":"Legacy result"}}),
                json!({"type":"event_msg","payload":{"type":"agent_message","message":"Legacy response"}}),
            ],
        );
        let old_profile = Profile {
            id: "legacy".into(),
            provider: Provider::Codex,
            path: folder.canonicalize().unwrap(),
        };
        let folder = fixture.root.join("new-codex");
        let compact = folder
            .join("archived_sessions")
            .join(format!("{rollout}.zst"));
        write_rows(
            &compact,
            &[
                json!({"type":"session_meta","payload":{"id":ID,"history_mode":"paginated"}}),
                json!({"type":"event_msg","payload":{"type":"user_message","message":"Do not show duplicate"}}),
                json!({"type":"event_msg","payload":{"type":"item_completed","item":{"type":"UserMessage","id":"page-ask","content":[{"Text":{"text":"Page request"}}]}}}),
                json!({"type":"event_msg","payload":{"type":"item_completed","item":{"type":"CommandExecution","id":"page-cmd","command":["sh","-c","fixture --page"],"aggregated_output":"Page result","exit_code":0}}}),
                json!({"type":"event_msg","payload":{"type":"item_completed","item":{"type":"ContextCompaction","id":"compact"}}}),
                json!({"type":"response_item","metadata":{"delivered_assistant_message":"codex:code-mode-delivery:v1:complete"},
                "payload":{"type":"message","role":"assistant","id":"page-reply","content":[{"text":"Page response"}]}}),
            ],
        );
        let new_profile = Profile {
            id: "paged".into(),
            provider: Provider::Codex,
            path: folder.canonicalize().unwrap(),
        };
        let profiles = [claude_profile, old_profile, new_profile];
        let read = |account| {
            HistoryFile::open(&profiles, account, ID)
                .unwrap()
                .read()
                .unwrap()
        };
        let (claude_entries, _) = read("claude");
        assert_eq!(claude_entries[0]["text"], "Claude request");
        assert_eq!(claude_entries[1]["input"], "fixture --read");
        assert_eq!(claude_entries[2]["inputKind"], "diff");
        let diff = claude_entries[2]["input"].as_str().unwrap();
        assert!(diff.contains("before") && diff.contains("after"));
        assert_eq!(claude_entries[3]["toolUseId"], "cmd");
        let output: Value =
            serde_json::from_str(claude_entries[3]["text"].as_str().unwrap()).unwrap();
        assert_eq!(output, json!([{"type":"text","text":"Claude result"}]));
        assert_eq!(claude_entries[5]["text"], "Claude response");

        let (legacy_entries, _) = read("legacy");
        assert_eq!(legacy_entries[0]["text"], "Legacy request");
        assert_eq!(legacy_entries[1]["input"], "fixture --legacy");
        assert_eq!(legacy_entries[2]["toolUseId"], "legacy-cmd");
        assert_eq!(legacy_entries[2]["text"], "Legacy result");
        assert_eq!(legacy_entries[3]["text"], "Legacy response");

        let unchanged = fs::read(&compact).unwrap();
        let (paged_entries, _) = read("paged");
        assert_eq!(paged_entries.len(), 5);
        assert_eq!(paged_entries[0]["text"], "Page request");
        assert_eq!(paged_entries[1]["input"], "fixture --page");
        assert_eq!(paged_entries[2]["toolUseId"], "page-cmd");
        assert_eq!(paged_entries[2]["text"], "Page result");
        assert_eq!(paged_entries[3]["kind"], "system");
        assert_eq!(paged_entries[4]["text"], "Page response");
        assert_eq!(fs::read(compact).unwrap(), unchanged);
        assert!(HistoryFile::open(&profiles, "missing", ID).is_none());
        assert!(HistoryFile::open(&profiles, "claude", "../wrong").is_none());
    }
}
