use regex::Regex;
use std::sync::LazyLock;

const FIELD_TAGS: [(&str, &str); 4] = [
    ("<tool-use-id>", "</tool-use-id>"),
    ("<task-id>", "</task-id>"),
    ("<status>", "</status>"),
    ("<summary>", "</summary>"),
];

/// Read the first occurrence of each displayed field without interpreting the summary as XML.
pub(super) fn notification_fields(text: &str) -> Option<[Option<&str>; 4]> {
    let body = text.trim_start().strip_prefix("<task-notification>")?;
    let mut opened = [None; FIELD_TAGS.len()];
    let mut fields = [None; FIELD_TAGS.len()];
    for (position, _) in body.match_indices('<') {
        let token = &body[position..];
        for (index, (open, close)) in FIELD_TAGS.into_iter().enumerate() {
            if fields[index].is_some() {
                continue;
            }
            if let Some(start) = opened[index] {
                if token.starts_with(close) {
                    fields[index] = Some(body[start..position].trim());
                }
            } else if token.starts_with(open) {
                opened[index] = Some(position + open.len());
            }
        }
    }
    Some(fields.map(|field| field.filter(|value| !value.is_empty())))
}

/// Recognize a Claude launch receipt on its first line only. The remainder
/// of the tool result belongs to the command and must not introduce a job.
pub(crate) fn claude_background_id(text: &str, monitor: bool) -> Option<&str> {
    let line = text.trim_start().lines().next()?;
    let line = &line[..line.floor_char_boundary(300)];
    let word = |c: char| c.is_ascii_alphanumeric() || c == '_';
    let mut tokens = line
        .split(|c: char| !word(c))
        .filter(|token| !token.is_empty());
    let first = tokens.next()?;
    if monitor {
        if !["Monitor", "Started", "Watching", "Task"]
            .iter()
            .any(|tag| first.eq_ignore_ascii_case(tag))
        {
            return None;
        }
    } else if !first.eq_ignore_ascii_case("Command") {
        return None;
    }
    let position = |piece: &str| piece.as_ptr() as usize - line.as_ptr() as usize;
    if position(first) != 0 {
        return None;
    }
    let start = if monitor {
        0
    } else {
        let marker = tokens.find(|token| {
            position(token) <= first.len() + 60
                && token
                    .get(..10)
                    .is_some_and(|word| word.eq_ignore_ascii_case("background"))
        })?;
        position(marker) + marker.len()
    };
    let budget = if monitor {
        first.len() + 80
    } else {
        start + 60
    };
    for token in tokens.take_while(|token| position(token) <= budget) {
        if !token.eq_ignore_ascii_case("id") {
            continue;
        }
        let rest = &line[position(token) + token.len()..];
        let value = if monitor {
            rest.trim_start_matches(|c: char| c.is_whitespace() || c == '\'' || c == ':')
        } else if let Some(value) = rest.strip_prefix(':') {
            value.trim_start()
        } else {
            continue;
        };
        let end = value
            .find(|c: char| !word(c) && c != '-')
            .unwrap_or(value.len());
        if end >= 4 {
            return Some(&value[..end]);
        }
    }
    None
}

pub(crate) fn exit_status_text(summary: &str) -> Option<&str> {
    static EXIT: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?i)\bexit(?:ed with)? code (-?\d+)").unwrap());
    EXIT.captures(summary)?.get(1).map(|code| code.as_str())
}

#[derive(Clone, Copy)]
enum Report {
    Complete,
    Failure,
    Stopped,
    Untyped,
    Progress,
}

impl Report {
    fn read(status: &str) -> Self {
        match status.trim().to_ascii_lowercase().as_str() {
            "complete" | "completed" | "success" | "succeeded" | "done" | "finished" | "exited" => {
                Self::Complete
            }
            "failed" | "failure" | "error" | "errored" | "timeout" | "timed_out" | "timed out"
            | "timed-out" => Self::Failure,
            "killed" | "stopped" | "cancelled" | "canceled" | "aborted" | "interrupted"
            | "terminated" => Self::Stopped,
            "" => Self::Untyped,
            _ => Self::Progress,
        }
    }
}

pub fn shell_outcome(monitor: bool, status: &str, summary: &str) -> Option<&'static str> {
    let read_exit = || {
        if exit_status_text(summary)
            .and_then(|code| code.parse::<i32>().ok())
            .is_some_and(|code| code != 0)
        {
            "failed"
        } else {
            "ok"
        }
    };
    match (Report::read(status), monitor) {
        (Report::Failure, _) => Some("failed"),
        (Report::Stopped, _) => Some("killed"),
        (Report::Complete, _) => Some(read_exit()),
        (Report::Progress, _) | (Report::Untyped, true) => None,
        (Report::Untyped, false) => {
            let summary_lower = summary.to_ascii_lowercase();
            let stopped = ["killed", "stopped", "interrupted", "cancelled", "canceled"];
            Some(
                if summary_lower
                    .split_whitespace()
                    .any(|word| stopped.contains(&word))
                {
                    "killed"
                } else if summary_lower.contains("failed") {
                    "failed"
                } else {
                    read_exit()
                },
            )
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_first_line_launch_receipt_can_supply_a_background_id() {
        assert_eq!(
            claude_background_id(
                "Command running in background with ID: launch_5. Output follows",
                false
            ),
            Some("launch_5")
        );
        assert_eq!(
            claude_background_id("Monitor started with ID: mon-33.", true),
            Some("mon-33")
        );
        assert_eq!(
            claude_background_id("stdout\nCommand running in background with ID: nope", false),
            None
        );
        assert_eq!(
            claude_background_id("[Command running in background with ID: nope]", false),
            None
        );
        assert_eq!(
            claude_background_id("Command completed with ID: nope", false),
            None
        );
    }

    #[test]
    fn notification_reads_raw_multiline_fields_once() {
        assert_eq!(
            notification_fields(concat!(
                " \n<task-notification><summary> A\n<literal> B </summary>",
                "<task-id> task_5 </task-id><status></status><status>done</status><tool-use-id> use_5 "
            )),
            Some([None, Some("task_5"), None, Some("A\n<literal> B")]),
        );
        assert_eq!(
            notification_fields("note <task-notification><task-id>x</task-id>"),
            None
        );
    }

    #[test]
    fn shell_status_precedence_keeps_monitors_open_until_terminal() {
        for (monitor, status, summary, outcome) in [
            (false, " Completed ", "Exited with code -2", Some("failed")),
            (false, "done", "stopped but exit code 0", Some("ok")),
            (false, "timed-out", "irrelevant", Some("failed")),
            (false, "", "FAILED and stopped", Some("killed")),
            (false, "", "was stopped.", Some("ok")),
            (false, "", "exit code 2147483648", Some("ok")),
            (true, "", "exit code 7", None),
            (true, "running", "exit code 7", None),
            (true, "cancelled", "exit code 0", Some("killed")),
        ] {
            assert_eq!(shell_outcome(monitor, status, summary), outcome);
        }
        assert_eq!(exit_status_text("Exit code -003"), Some("-003"));
    }
}
