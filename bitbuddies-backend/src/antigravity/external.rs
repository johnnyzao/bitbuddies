//! Reads a bounded, display-safe transcript for a locally observed Antigravity conversation.
use super::valid_key;
use crate::sources::clean;
use serde_json::{Value, json};
use std::{
    collections::{HashMap, VecDeque},
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::{Arc, LazyLock, Mutex},
    time::SystemTime,
};
use time::{OffsetDateTime, format_description::well_known::Rfc3339};

pub(crate) const DOCKER_BRAIN: &str = "/antigravity-brain";
const INPUT_BYTES: u64 = 4 * 1024 * 1024;
const ENTRY_LIMIT: usize = 200;
const TEXT_LIMIT: usize = 4_000;
const USAGE_READ_BYTES: u64 = 1024 * 1024;

pub(super) fn brain(home: &Path) -> PathBuf {
    home.join(".gemini").join("antigravity-cli").join("brain")
}

type Cached = (SystemTime, u64, Arc<Value>);
static CACHE: LazyLock<Mutex<HashMap<PathBuf, Cached>>> = LazyLock::new(Mutex::default);

pub(super) fn read(brain: &Path, id: &str, fallback_at: u64) -> Option<(Arc<Value>, u64)> {
    let path = conversation_path(brain, id)?;
    let metadata = path.symlink_metadata().ok()?;
    if !metadata.is_file() {
        return None;
    }
    let (modified, len) = (metadata.modified().ok()?, metadata.len());
    let mut cache = CACHE.lock().expect("Antigravity CLI transcript cache");
    if let Some((stamp, size, log)) = cache.get(&path)
        && (*stamp, *size) == (modified, len)
    {
        return Some((Arc::clone(log), len));
    }
    let log = Arc::new(read_tail(&path, len, fallback_at)?);
    if cache.len() >= 16 && !cache.contains_key(&path) {
        cache.clear();
    }
    cache.insert(path, (modified, len, Arc::clone(&log)));
    Some((log, len))
}

fn conversation_path(brain: &Path, id: &str) -> Option<PathBuf> {
    if !valid_key(id) {
        return None;
    }
    let path = brain.join(id).join(".system_generated").join("logs").join("transcript.jsonl");
    // Only this conversation's own file is allowed, never a path from the hook payload.
    (path.canonicalize().ok()? == path).then_some(path)
}

#[derive(Default)]
struct TokenScan {
    stamp: Option<(SystemTime, u64)>,
    cursor: u64,
    skip_partial: bool,
    latest: HashMap<u64, (u64, u64)>,
    total: (u64, u64),
}

impl TokenScan {
    fn add(&mut self, line: &[u8]) {
        let Ok(step) = serde_json::from_slice::<Value>(line) else { return };
        if step["type"] != "PLANNER_RESPONSE" || step["source"] != "MODEL" {
            return;
        }
        let (Some(index), Some(input), Some(output)) = (step["step_index"].as_u64(),
            step["input_tokens"].as_u64(), step["output_tokens"].as_u64()) else { return };
        let input = input.saturating_add(step["cache_read_tokens"].as_u64().unwrap_or_default());
        let last = self.latest.entry(index).or_default();
        self.total.0 = self.total.0.saturating_add(input.saturating_sub(last.0));
        self.total.1 = self.total.1.saturating_add(output.saturating_sub(last.1));
        *last = (last.0.max(input), last.1.max(output));
    }
}

/// Native Agy records the input, cached input and output of each planner response,
/// including for sessions started/resumed over ACP. Parse only the per-turn counts.
pub(super) fn tokens(brain: &Path, id: &str) -> Option<(u64, u64)> {
    static SCANS: LazyLock<Mutex<HashMap<PathBuf, TokenScan>>> = LazyLock::new(|| Mutex::new(HashMap::new()));
    let path = conversation_path(brain, id)?;
    let metadata = path.symlink_metadata().ok()?;
    if !metadata.is_file() { return None }
    let stamp = (metadata.modified().ok()?, metadata.len());
    let mut scans = SCANS.lock().ok()?;
    if scans.len() >= 32 && !scans.contains_key(&path) {
        scans.retain(|known, _| known.exists());
        if scans.len() >= 32 { scans.clear(); }
    }
    let scan = scans.entry(path.clone()).or_default();
    if scan.stamp.is_some_and(|old| stamp != old && stamp.1 <= old.1) {
        *scan = TokenScan::default();
    }
    if scan.cursor < stamp.1 {
        let mut file = File::open(path).ok()?;
        file.seek(SeekFrom::Start(scan.cursor)).ok()?;
        let mut bytes = Vec::new();
        file.take(USAGE_READ_BYTES).read_to_end(&mut bytes).ok()?;
        if let Some(end) = bytes.iter().rposition(|b| *b == b'\n') {
            for line in bytes[..end].split(|b| *b == b'\n').skip(usize::from(scan.skip_partial)) {
                scan.add(line);
            }
            scan.cursor += end as u64 + 1;
            scan.skip_partial = false;
        } else if bytes.len() as u64 == USAGE_READ_BYTES {
            scan.cursor += USAGE_READ_BYTES;
            scan.skip_partial = true;
        }
    }
    scan.stamp = Some(stamp);
    (!scan.latest.is_empty()).then_some(scan.total)
}

fn read_tail(path: &Path, len: u64, fallback_at: u64) -> Option<Value> {
    let mut file = File::open(path).ok()?;
    let offset = len.saturating_sub(INPUT_BYTES);
    file.seek(SeekFrom::Start(offset)).ok()?;
    let mut bytes = Vec::new();
    file.take(INPUT_BYTES).read_to_end(&mut bytes).ok()?;
    Some(decode(&bytes, offset > 0, fallback_at))
}

fn decode(bytes: &[u8], mut truncated: bool, fallback_at: u64) -> Value {
    let mut entries = VecDeque::new();
    let mut title = None;
    for line in bytes.split(|byte| *byte == b'\n').skip(usize::from(truncated)) {
        let Ok(step) = serde_json::from_slice::<Value>(line) else { continue };
        let Some(index) = step["step_index"].as_u64() else { continue };
        let at = step["created_at"]
            .as_str()
            .and_then(|date| OffsetDateTime::parse(date, &Rfc3339).ok())
            .and_then(|date| u64::try_from(date.unix_timestamp_nanos() / 1_000_000).ok())
            .unwrap_or(fallback_at);
        let mut push = |entry| {
            entries.push_back(entry);
            if entries.len() > ENTRY_LIMIT {
                entries.pop_front();
                truncated = true;
            }
        };
        let kind = match (step["type"].as_str(), step["source"].as_str()) {
            (Some("USER_INPUT"), Some("USER_EXPLICIT")) => "user",
            (Some("PLANNER_RESPONSE"), Some("MODEL")) => "assistant",
            _ => continue,
        };
        if let Some(content) = step["content"].as_str()
            .map(|value| if kind == "user" { user_request(value) } else { value })
            .filter(|value| !value.trim().is_empty())
        {
            if title.is_none() && kind == "user" {
                title = content.lines().map(str::trim).find(|line| !line.is_empty())
                    .map(|line| clean(line, 120));
            }
            push(json!({"kind":kind,"id":format!("agy-{index}"),"at":at,"text":clean(content,TEXT_LIMIT)}));
        }
        if kind == "assistant" {
            for (number, call) in step["tool_calls"].as_array().into_iter().flatten().take(32).enumerate() {
                if let Some(name) = call["name"].as_str().filter(|value| !value.trim().is_empty()) {
                    let name = clean(name, 100);
                    push(json!({"kind":"tool","id":format!("agy-{index}-tool-{number}"),"at":at,"title":name,"tool":name}));
                }
            }
        }
    }
    json!({"entries":entries,"truncated":truncated,"title":title})
}

fn user_request(content: &str) -> &str {
    let Some(wrapped) = content.trim_start().strip_prefix("<USER_REQUEST>") else {
        return content;
    };
    wrapped.rsplit_once("</USER_REQUEST>").map_or(wrapped, |(text, _)| text).trim()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_each_model_step_once_and_includes_cache_reads() {
        let mut scan = TokenScan::default();
        for line in [
            br#"{"step_index":1,"type":"USER_INPUT","source":"USER_EXPLICIT","input_tokens":10000,"output_tokens":0}"#.as_slice(),
            br#"{"step_index":2,"type":"PLANNER_RESPONSE","source":"MODEL","input_tokens":121,"cache_read_tokens":900,"output_tokens":7}"#,
            br#"{"step_index":2,"type":"PLANNER_RESPONSE","source":"MODEL","input_tokens":121,"cache_read_tokens":900,"output_tokens":7}"#,
            br#"{"step_index":2,"type":"PLANNER_RESPONSE","source":"MODEL","input_tokens":121,"cache_read_tokens":900,"output_tokens":11}"#,
            br#"{"step_index":3,"type":"PLANNER_RESPONSE","source":"MODEL","input_tokens":300,"cache_read_tokens":null,"output_tokens":12}"#,
        ] { scan.add(line); }
        assert_eq!(scan.total, (1321, 23));
    }

    #[test]
    fn decodes_a_saved_conversation_without_internal_steps_or_tool_arguments() {
        let sample = br#"{"step_index":1,"type":"USER_INPUT","source":"USER_EXPLICIT","content":"Hello","created_at":"2026-12-06T17:00:00Z"}
{"step_index":2,"type":"SYSTEM_MESSAGE","source":"SYSTEM","content":"internal"}
{"step_index":3,"type":"PLANNER_RESPONSE","source":"MODEL","content":"I can help","thinking":"private reasoning","tool_calls":[{"name":"read_file","args":{"path":"private"}}]}
{"step_index":4,"type":"GENERIC","source":"MODEL","content":"raw output"}
{"step_index":5"#;
        let log = decode(sample, false, 15);
        assert_eq!(log["title"], "Hello");
        let entries = log["entries"].as_array().unwrap();
        assert_eq!(entries.len(), 3);
        assert_eq!(entries[0]["kind"], "user");
        assert_eq!(entries[0]["at"], 1_796_576_400_000_u64);
        assert_eq!(entries[1]["text"], "I can help");
        assert_eq!(entries[2]["title"], "read_file");
        assert!(!log.to_string().contains("private"));
    }

    #[test]
    fn limits_large_transcript_windows_without_changing_entry_ids() {
        let mut sample = String::new();
        for index in 0..=ENTRY_LIMIT {
            sample.push_str(&format!(
                "{}\n",
                json!({"step_index":index,"type":"USER_INPUT","source":"USER_EXPLICIT","content":"Hello"})
            ));
        }
        let full = decode(sample.as_bytes(), false, 15);
        assert_eq!(full["truncated"], true);
        assert_eq!(full["entries"].as_array().unwrap().len(), ENTRY_LIMIT);
        assert_eq!(full["entries"][0]["id"], "agy-1");
    }

    #[test]
    fn shows_the_user_request_without_the_cli_wrapper_or_metadata() {
        let line = json!({"step_index":1,"type":"USER_INPUT","source":"USER_EXPLICIT",
            "content":"<USER_REQUEST>\nCheck the project\nSecond line\n</USER_REQUEST>\n<ADDITIONAL_METADATA>internal</ADDITIONAL_METADATA>"});
        let log = decode(line.to_string().as_bytes(), false, 1);
        assert_eq!(log["title"], "Check the project");
        assert_eq!(log["entries"][0]["text"], "Check the project\nSecond line");
        assert_eq!(user_request("Keep <USER_REQUEST> in this example"), "Keep <USER_REQUEST> in this example");
    }
}
