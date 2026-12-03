use super::{Event, ci};
use serde_json::Value;

pub(super) enum Reading {
    Known(Event),
    Unfinished,
    Missing,
}

impl Reading {
    pub(super) fn event(self) -> Option<Event> {
        match self {
            Self::Known(event) => Some(event),
            _ => None,
        }
    }

    fn or_else(self, next: impl FnOnce() -> Self) -> Self {
        match self {
            Self::Missing => next(),
            reading => reading,
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Vote {
    Unknown,
    Green,
    Waiting,
    Red,
}

impl Vote {
    fn parse(value: &str) -> Self {
        match value.trim().to_ascii_lowercase().as_str() {
            "pass" | "success" => Self::Green,
            "pending" | "queued" | "in_progress" | "waiting" | "requested" | "expected" => {
                Self::Waiting
            }
            "failure" | "fail" | "error" | "timed_out" | "startup_failure" => Self::Red,
            _ => Self::Unknown,
        }
    }

    fn reading(self, subject: &str) -> Reading {
        match self {
            Self::Green => Reading::Known(ci(true, subject)),
            Self::Red => Reading::Known(ci(false, subject)),
            Self::Waiting => Reading::Unfinished,
            Self::Unknown => Reading::Missing,
        }
    }
}

fn first_field<'a>(item: &'a Value, fields: &[&str]) -> Option<&'a str> {
    fields.iter().find_map(|field| item.get(field)?.as_str())
}

fn tally<'a>(rows: impl Iterator<Item = &'a str>, subject: &str) -> Reading {
    rows.map(Vote::parse)
        .max()
        .unwrap_or(Vote::Unknown)
        .reading(subject)
}

pub(super) fn structured(body: &Value, subject: &str) -> Reading {
    if let Some(rows) = body.as_array() {
        return tally(
            rows.iter()
                .filter_map(|row| first_field(row, &["bucket", "conclusion", "state"])),
            subject,
        );
    }
    if let Some(runs) = body["check_runs"].as_array() {
        return tally(
            runs.iter().filter_map(|run| {
                (if run["status"] == "completed" {
                    &run["conclusion"]
                } else {
                    &run["status"]
                })
                .as_str()
            }),
            subject,
        );
    }
    if body["statuses"].is_array() {
        return body["state"]
            .as_str()
            .map_or(Vote::Unknown, Vote::parse)
            .reading(subject);
    }
    let status = body["status"].as_str();
    if status.is_some_and(|s| Vote::parse(s) == Vote::Waiting) {
        return Reading::Unfinished;
    }
    if status.is_some_and(|s| s != "completed") {
        return Reading::Missing;
    }
    let branch = first_field(body, &["headBranch", "head_branch"]).unwrap_or(subject);
    let mut reading = body["conclusion"]
        .as_str()
        .map_or(Vote::Unknown, Vote::parse)
        .reading(branch);
    if let Reading::Known(event) = &mut reading
        && let Some(workflow) = first_field(body, &["workflowName", "name"])
            .filter(|name| !name.eq_ignore_ascii_case("ci"))
    {
        event.title = ci(event.kind == "ci_passed", workflow).title;
    }
    reading
}

fn table(text: &str, subject: &str) -> Reading {
    let rows = text.lines().filter_map(|row| {
        let (_, columns) = row.trim_start().split_once('\t')?;
        // GitHub CLI emits a tab after the state even when duration is absent.
        Some(columns.split('\t').next()?)
    });
    let summary = || {
        if text.contains("Some checks were not successful") {
            Vote::Red
        } else if text.contains("Some checks are still pending") {
            Vote::Waiting
        } else if text.contains("All checks were successful") {
            Vote::Green
        } else {
            Vote::Unknown
        }
    };
    let vote = rows
        .map(Vote::parse)
        .chain(std::iter::once_with(summary))
        .max()
        .unwrap_or(Vote::Unknown);
    vote.reading(subject)
}

fn watch_header(line: &str) -> Option<(Vote, &str)> {
    let (label, run) = line.rsplit_once(" \u{b7} ")?;
    if run.is_empty() || !run.trim_end().bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let mut parts = label.split_whitespace();
    let state = match parts.next()? {
        "\u{2713}" | "\u{2714}" => Vote::Green,
        "X" | "\u{2717}" => Vote::Red,
        "*" => Vote::Waiting,
        _ => return None,
    };
    let branch = parts.next()?;
    parts.next()?;
    Some((state, branch))
}

fn completed_line(line: &str, branch: &str) -> Reading {
    let Some((workflow, tail)) = line
        .trim_start()
        .strip_prefix("Run ")
        .and_then(|line| line.rsplit_once(" ("))
    else {
        return Reading::Missing;
    };
    let Some((id, status)) = tail.split_once(") completed with '") else {
        return Reading::Missing;
    };
    if id.is_empty() || !id.bytes().all(|b| b.is_ascii_digit()) {
        return Reading::Missing;
    }
    status
        .split_once('\'')
        .map_or(Reading::Missing, |(status, _)| {
            Vote::parse(status).reading(if branch.is_empty() { workflow } else { branch })
        })
}

pub(super) fn read(text: &str, checks: bool, subject: &str) -> Reading {
    if let Ok(body) = serde_json::from_str::<Value>(text) {
        return structured(&body, subject);
    }
    if checks {
        return table(text, subject);
    }
    text.lines()
        .rev()
        .find_map(watch_header)
        .map_or(Reading::Missing, |(vote, branch)| vote.reading(branch))
        .or_else(|| {
            text.lines()
                .map(|line| completed_line(line, subject))
                .find(|reading| !matches!(reading, Reading::Missing))
                .unwrap_or(Reading::Missing)
        })
        .or_else(|| {
            text.lines()
                .take(20)
                .filter_map(|line| serde_json::from_str::<Value>(line).ok())
                .map(|body| structured(&body, subject))
                .find(|reading| !matches!(reading, Reading::Missing))
                .unwrap_or(Reading::Missing)
        })
        .or_else(|| Vote::parse(text).reading(subject))
}
