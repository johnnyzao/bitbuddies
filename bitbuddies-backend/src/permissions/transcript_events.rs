use crate::sources::time;
use serde_json::Value;
use std::ops::ControlFlow;

#[derive(Clone, Copy)]
pub(super) struct Position {
    pub end: u64,
    pub timestamp: Option<u64>,
}

pub(super) enum ToolEvent<'a> {
    Call {
        id: &'a str,
        tool: &'a str,
        input: &'a Value,
    },
    Result {
        id: &'a str,
    },
}

/// Read provider events backwards, retaining their end offset in the original file.
pub(super) fn latest<R>(
    tail: &[u8],
    mut end: u64,
    mut inspect: impl FnMut(Position, ToolEvent<'_>) -> ControlFlow<R>,
) -> Option<R> {
    for line in tail.rsplit(|&byte| byte == b'\n') {
        let line_end = end;
        end = end.saturating_sub(line.len() as u64 + 1);
        let Ok(row) = serde_json::from_slice::<Value>(line) else {
            continue;
        };
        let Some(blocks) = row["message"]["content"].as_array() else {
            continue;
        };
        let timestamp = time(&row, u64::MAX);
        let position = Position {
            end: line_end,
            timestamp: (timestamp != u64::MAX).then_some(timestamp),
        };
        let kind = row["type"].as_str();
        for block in blocks.iter().rev() {
            let event = match (kind, block["type"].as_str()) {
                (Some("user"), Some("tool_result")) => block["tool_use_id"]
                    .as_str()
                    .map(|id| ToolEvent::Result { id }),
                (Some("assistant"), Some("tool_use")) => {
                    let id = block["id"].as_str().filter(|id| !id.is_empty());
                    id.zip(block["name"].as_str())
                        .map(|(id, tool)| ToolEvent::Call {
                            id,
                            tool,
                            input: &block["input"],
                        })
                }
                _ => None,
            };
            if let Some(event) = event
                && let ControlFlow::Break(value) = inspect(position, event)
            {
                return Some(value);
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_provider_event_order_and_offsets_across_partial_rows() {
        let call = r#"{"type":"assistant","timestamp":123,"message":{"content":[{"type":"tool_use","id":"a","name":"Read"},{"type":"tool_use","id":"b","name":"Read"}]}}"#;
        let result = r#"{"type":"user","message":{"content":[{"type":"tool_result","tool_use_id":"b"}]}}"#;
        let log = format!("older fragment\n{call}\n{result}\nunfinished");
        let start = 10_000;
        let mut events = Vec::new();
        latest::<()>(log.as_bytes(), start + log.len() as u64, |position, event| {
            let id = match event {
                ToolEvent::Call { id, .. } | ToolEvent::Result { id } => id,
            };
            events.push((id.to_owned(), position.end, position.timestamp));
            ControlFlow::Continue(())
        });
        let call_end = start + "older fragment\n".len() as u64 + call.len() as u64;
        assert_eq!(
            events,
            [
                ("b".to_owned(), call_end + 1 + result.len() as u64, None),
                ("b".to_owned(), call_end, Some(123)),
                ("a".to_owned(), call_end, Some(123)),
            ]
        );
    }
}
