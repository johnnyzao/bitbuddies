use super::transcript_events::{self, ToolEvent};
use crate::sources::Session;
use serde_json::Value;
use std::{collections::HashMap, ops::ControlFlow, path::PathBuf};

const CALL_LOOKBACK_MS: u64 = 10 * 60_000;
const REGISTRY_SETTLE_MS: u64 = 3_000;

pub(super) struct TerminalReply {
    account: String,
    tool: String,
    input: CallInput,
    log: Option<Log>,
    dialog: Dialog,
}

struct Log {
    path: PathBuf,
    initial_end: u64,
    call_id: Option<String>,
}

enum Dialog {
    Disabled,
    NotSeen,
    Waiting,
    Settling(u64),
}

enum Evidence {
    Open(String),
    Answered,
}

impl TerminalReply {
    pub(super) fn new(account: &str, tool: &str, input: Value, primary: bool) -> Self {
        Self {
            account: account.to_owned(),
            tool: tool.to_owned(),
            input: CallInput::new(tool, input),
            log: None,
            dialog: if primary {
                Dialog::NotSeen
            } else {
                Dialog::Disabled
            },
        }
    }

    pub(super) fn owns(&self, session: &Session) -> bool {
        session.provider == crate::config::Provider::Claude && session.account == self.account
    }

    pub(super) fn call_id(&self) -> Option<&str> {
        self.log.as_ref()?.call_id.as_deref()
    }

    pub(super) fn observed(&mut self, session: &Session, created: u64, now: u64) -> bool {
        if self.read_evidence(session, created) {
            return true;
        }
        // Once the call is identified, registry state cannot tell which dialog ended.
        if self.log.as_ref().is_some_and(|log| log.call_id.is_some()) {
            return false;
        }
        self.dialog.observe(session.data.registry_status, now)
    }

    fn read_evidence(&mut self, session: &Session, created: u64) -> bool {
        let Some(path) = session.file.as_ref() else {
            return false;
        };
        if self
            .log
            .as_ref()
            .is_some_and(|log| log.path != *path && log.call_id.is_some())
        {
            return false;
        }
        let Some((tail, start)) = session.claude_permission_tail() else {
            return false;
        };
        let end = start + tail.len() as u64;
        let prior = self.log.as_ref().filter(|log| log.path == *path);
        let known = prior.and_then(|log| log.call_id.as_deref());
        let floor = prior
            .map(|log| log.initial_end)
            .filter(|floor| *floor <= end);
        let evidence = self.find_evidence(&tail, end, known, floor, created);
        let log = self.log.get_or_insert_with(|| Log {
            path: path.clone(),
            initial_end: end,
            call_id: None,
        });
        if log.call_id.is_none() && (log.path != *path || end < log.initial_end) {
            *log = Log {
                path: path.clone(),
                initial_end: end,
                call_id: None,
            };
        }
        match evidence {
            Some(Evidence::Answered) => true,
            Some(Evidence::Open(id)) => {
                log.call_id = Some(id);
                false
            }
            None => false,
        }
    }

    fn find_evidence(
        &self,
        tail: &[u8],
        end: u64,
        known: Option<&str>,
        floor: Option<u64>,
        created: u64,
    ) -> Option<Evidence> {
        let mut results = HashMap::new();
        // Walk from the newest row so an unbound request sees only results after a call.
        // A byte checkpoint distinguishes an append from an older identical completed call.
        transcript_events::latest(tail, end, |position, event| {
            match event {
                ToolEvent::Result { id } => {
                    if let Some(known) = known {
                        if id == known {
                            return ControlFlow::Break(Evidence::Answered);
                        }
                    } else {
                        results.entry(id.to_owned()).or_insert(position);
                    }
                }
                ToolEvent::Call { id, tool, input } if known.is_none() => {
                    if tool != self.tool
                        || position.timestamp.is_some_and(|at| at < created.saturating_sub(CALL_LOOKBACK_MS))
                        || !self.input.matches(input)
                    {
                        return ControlFlow::Continue(());
                    }
                    match results.get(id) {
                        None => return ControlFlow::Break(Evidence::Open(id.to_owned())),
                        Some(result) if floor.map_or_else(
                            || result.timestamp.or(position.timestamp).is_some_and(|at| at >= created),
                            |floor| result.end > floor,
                        ) => return ControlFlow::Break(Evidence::Answered),
                        Some(_) => {}
                    }
                }
                ToolEvent::Call { .. } => {}
            }
            ControlFlow::Continue(())
        })
    }
}

impl Dialog {
    fn observe(&mut self, status: Option<&str>, now: u64) -> bool {
        *self = match (&*self, status) {
            (Self::Disabled, _) => return false,
            (_, Some("waiting")) => Self::Waiting,
            (Self::NotSeen, _) => return false,
            (_, None) => Self::Waiting,
            (Self::Waiting, Some(_)) => Self::Settling(now),
            (Self::Settling(since), Some(_)) => {
                return now.saturating_sub(*since) >= REGISTRY_SETTLE_MS;
            }
        };
        false
    }
}

enum CallInput {
    Field(&'static [&'static str], String),
    Search { pattern: String, path: String },
    Structured(Value),
}

impl CallInput {
    fn new(tool: &str, mut input: Value) -> Self {
        // Keep only identifying fields for tools that enrich the recorded input.
        let aliases: &'static [&'static str] = match tool {
            "Bash" => &["command"],
            "WebFetch" => &["url"],
            "WebSearch" => &["query"],
            "Read" | "Edit" | "MultiEdit" | "Write" | "NotebookEdit" | "LS" => {
                &["file_path", "notebook_path", "path"]
            }
            "Glob" | "Grep" => {
                return Self::Search {
                    pattern: prefix(text(&input, &["pattern"])).to_owned(),
                    path: prefix(text(&input, &["path"])).to_owned(),
                };
            }
            _ => {
                limit_strings(&mut input);
                return Self::Structured(input);
            }
        };
        Self::Field(aliases, prefix(text(&input, aliases)).to_owned())
    }

    fn matches(&self, recorded: &Value) -> bool {
        match self {
            Self::Field(keys, expected) => expected == prefix(text(recorded, keys)),
            Self::Search { pattern, path } => {
                pattern == prefix(text(recorded, &["pattern"]))
                    && path == prefix(text(recorded, &["path"]))
            }
            Self::Structured(expected) if !recorded.is_object() => {
                expected.as_object().is_some_and(|input| input.is_empty())
            }
            Self::Structured(expected) => same_value(expected, recorded),
        }
    }
}

fn text<'a>(input: &'a Value, keys: &[&str]) -> &'a str {
    keys.iter()
        .filter_map(|key| input[*key].as_str())
        .find(|value| !value.is_empty())
        .unwrap_or_default()
}

fn prefix(text: &str) -> &str {
    let mut units = 0;
    let end = text.char_indices().find_map(|(offset, ch)| {
        units += ch.len_utf16();
        (units > 2_000).then_some(offset)
    });
    &text[..end.unwrap_or(text.len())]
}

fn limit_strings(value: &mut Value) {
    match value {
        Value::String(text) if text.len() > 2_000 => {
            let len = prefix(text).len();
            if len < text.len() {
                *text = text[..len].to_owned();
            }
        }
        Value::Array(values) => values.iter_mut().for_each(limit_strings),
        Value::Object(values) => values.values_mut().for_each(limit_strings),
        _ => {}
    }
}

fn same_value(left: &Value, right: &Value) -> bool {
    match (left, right) {
        (Value::String(left), Value::String(right)) => left == prefix(right),
        (Value::Array(left), Value::Array(right)) => {
            left.len() == right.len() && left.iter().zip(right).all(|(a, b)| same_value(a, b))
        }
        (Value::Object(left), Value::Object(right)) => {
            left.len() == right.len()
                && left
                    .iter()
                    .all(|(key, a)| right.get(key).is_some_and(|b| same_value(a, b)))
        }
        _ => left == right,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn terminal_dialog_fallback_requires_a_continuous_exit_after_waiting() {
        let mut dialog = Dialog::NotSeen;
        assert!(!dialog.observe(Some("working"), 0));
        assert!(!dialog.observe(Some("waiting"), 1));
        assert!(!dialog.observe(Some("working"), 2));
        assert!(!dialog.observe(None, 4_000));
        assert!(!dialog.observe(Some("idle"), 5_000));
        assert!(!dialog.observe(Some("idle"), 7_999));
        assert!(dialog.observe(Some("idle"), 8_000));
        assert!(!Dialog::Disabled.observe(Some("waiting"), 1));
    }

    #[test]
    fn terminal_argument_matching_preserves_enriched_fields_aliases_and_the_prefix_limit() {
        let same_input = |tool, requested: &Value, recorded: &Value| {
            CallInput::new(tool, requested.clone()).matches(recorded)
        };
        assert!(same_input(
            "Bash",
            &json!({"command":"sample"}),
            &json!({"command":"sample","description":"Synthetic"})
        ));
        assert!(same_input(
            "Read",
            &json!({"file_path":"sample.txt"}),
            &json!({"path":"sample.txt"})
        ));
        assert!(!same_input(
            "Grep",
            &json!({"pattern":"x","path":"a"}),
            &json!({"pattern":"x","path":"b"})
        ));
        let prefix = "\u{1f642}".repeat(1_000);
        assert!(same_input(
            "fixture_tool",
            &json!({"a":[format!("{prefix}x")],"b":true}),
            &json!({"b":true,"a":[prefix]})
        ));
        assert!(!same_input(
            "fixture_tool",
            &json!({"a":[1]}),
            &json!({"a":[1,2]})
        ));
    }
}
