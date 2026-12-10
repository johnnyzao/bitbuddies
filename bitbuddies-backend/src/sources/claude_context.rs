//! Read the display-only report left by Claude Code's native `/context` command.
//! The report is text, not an API. Only allowlisted category IDs and numbers leave here.

use serde::Serialize;
use serde_json::Value;

const MAX_REPORT_BYTES: usize = 96 * 1024;
const MAX_TOKENS: u64 = 100_000_000;

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Breakdown {
    pub read_at: u64,
    categories: Vec<Category>,
    #[serde(skip_serializing_if = "Option::is_none")]
    compaction_window: Option<u64>,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
enum Kind {
    SystemPrompt,
    SystemTools,
    McpTools,
    McpInstructions,
    CustomAgents,
    MemoryFiles,
    Skills,
    Messages,
    FreeSpace,
    CompactionReserve,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
struct Category {
    kind: Kind,
    tokens: u64,
}

pub(super) fn is_command(row: &Value) -> bool {
    row["type"] == "system"
        && row["subtype"] == "local_command"
        && row["isSidechain"] != true
        && row["commandRun"]["command"] == "context"
        && matches!(row["commandRun"]["args"].as_str().map(str::trim), Some("" | "all"))
}

pub(super) fn parse(text: &str, at: u64) -> Option<Breakdown> {
    if text.len() > MAX_REPORT_BYTES {
        return None;
    }
    let report = text.trim().strip_prefix("<local-command-stdout>")?
        .strip_suffix("</local-command-stdout>")?;
    let mut lines = report.trim().lines();
    if lines.next()?.trim() != "Context usage" {
        return None;
    }
    let mut lines = lines.map(grid_text);
    lines.by_ref().take(40).find(|line| *line == "Estimated tokens by category")?;

    let mut categories = Vec::new();
    for line in lines.by_ref().take(32) {
        if line.is_empty() {
            break;
        }
        if let Some(category) = category(line) {
            if categories.iter().any(|entry: &Category| entry.kind == category.kind) {
                return None;
            }
            categories.push(category);
        }
    }
    if categories.is_empty() {
        return None;
    }
    let compaction_window = lines.take(8).find_map(|line| {
        let value = line.strip_prefix("Auto-compact window:")?.trim();
        let value = value.strip_prefix("auto (")
            .and_then(|value| value.strip_suffix(')')).unwrap_or(value);
        token_count(value.strip_suffix(" tokens")?).filter(|count| *count > 0)
    });
    Some(Breakdown { read_at: at, categories, compaction_window })
}

fn grid_text(line: &str) -> &str {
    line.trim_start_matches(|c: char| c.is_whitespace() || matches!(c, '⛀' | '⛁' | '⛂' | '⛃' | '⛶' | '⛝')).trim_end()
}

fn category(line: &str) -> Option<Category> {
    let (label, amount) = line.split_once(": ")?;
    let kind = match label {
        "System prompt" => Kind::SystemPrompt,
        "System tools" => Kind::SystemTools,
        "MCP tools" => Kind::McpTools,
        "MCP server instructions" => Kind::McpInstructions,
        "Custom agents" => Kind::CustomAgents,
        "Memory files" => Kind::MemoryFiles,
        "Skills" => Kind::Skills,
        "Messages" => Kind::Messages,
        "Free space" => Kind::FreeSpace,
        "Autocompact buffer" => Kind::CompactionReserve,
        _ => return None,
    };
    let (count, percentage) = amount.split_once(" (")?;
    let percentage = percentage.strip_suffix("%)")?.trim_start_matches('<');
    let _ = percentage.parse::<f64>().ok().filter(|value| (0.0..=100.0).contains(value))?;
    Some(Category { kind, tokens: token_count(count)? })
}

fn token_count(text: &str) -> Option<u64> {
    let (number, scale) = if let Some(number) = text.strip_suffix('k') {
        (number, 1_000u64)
    } else if let Some(number) = text.strip_suffix('m') {
        (number, 1_000_000u64)
    } else {
        (text, 1u64)
    };
    let (units, fraction) = number.split_once('.').unwrap_or((number, ""));
    if units.is_empty() || !units.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let base = units.parse::<u64>().ok()?.checked_mul(scale)?;
    let extra = if fraction.is_empty() {
        if number.ends_with('.') { return None; }
        0
    } else {
        if fraction.len() > 3 || !fraction.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        let divisor = 10u64.pow(fraction.len() as u32);
        let scaled = fraction.parse::<u64>().ok()? * scale;
        if scaled % divisor != 0 { return None; }
        scaled / divisor
    };
    base.checked_add(extra).filter(|count| *count <= MAX_TOKENS)
}
