use crate::{
    host_hooks::{absolute_path, home},
    office::{atomic_json, display_path},
    sources::now,
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde::{Deserialize, Serialize};
use serde_json::{Number, Value};
use std::{
    env, fs,
    io::{self, IsTerminal, Read, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

const MAX_CAPTURE: usize = 8 * 1024 * 1024;

pub fn run(args: impl Iterator<Item = String>) -> i32 {
    let mut args = args.peekable();
    let original = if args.peek().is_some_and(|arg| arg == "--encoded") {
        args.next();
        let decoded = args
            .next()
            .and_then(|text| URL_SAFE_NO_PAD.decode(text).ok())
            .and_then(|bytes| String::from_utf8(bytes).ok());
        match decoded {
            Some(original) if args.next().is_none() => original,
            _ => return 1,
        }
    } else {
        if args.peek().is_some_and(|arg| arg == "--") {
            args.next();
        }
        args.collect::<Vec<_>>().join(" ")
    };
    let has_original = !original.trim().is_empty();
    let child = has_original.then(|| shell(&original).stdin(Stdio::piped()).spawn());
    let mut pipe = match child {
        Some(Ok(mut child)) => {
            let pipe = child.stdin.take();
            (Some(child), pipe)
        }
        _ => (None, None),
    };
    if !io::stdin().is_terminal() {
        let mut input = io::stdin().lock();
        let mut captured = Vec::new();
        let mut buffer = [0; 8192];
        while let Ok(size @ 1..) = input.read(&mut buffer) {
            let chunk = &buffer[..size];
            if captured.len() <= MAX_CAPTURE {
                let take = chunk.len().min(MAX_CAPTURE + 1 - captured.len());
                captured.extend_from_slice(&chunk[..take]);
            }
            if pipe
                .1
                .as_mut()
                .is_some_and(|stdin| stdin.write_all(chunk).is_err())
            {
                pipe.1.take();
            }
        }
        drop(pipe.1.take());
        if captured.len() <= MAX_CAPTURE
            && let Ok(value) = serde_json::from_slice(&captured)
        {
            let _ = capture(&value);
        }
    }
    drop(pipe.1.take());
    match pipe.0 {
        Some(mut child) => child
            .wait()
            .ok()
            .and_then(|status| status.code())
            .unwrap_or(1),
        None if has_original => 127,
        None => 0,
    }
}

#[cfg(not(windows))]
fn shell(original: &str) -> Command {
    let mut command = Command::new("/bin/sh");
    command.args(["-c", original]);
    command
}

#[cfg(windows)]
fn shell(original: &str) -> Command {
    use std::os::windows::process::CommandExt;

    let bash = env::var_os("CLAUDE_CODE_GIT_BASH_PATH")
        .map(PathBuf::from)
        .filter(|path| path.is_file())
        .or_else(|| {
            let path = env::var_os("PATH")?;
            env::split_paths(&path)
                .filter(|dir| dir.is_absolute() && dir.join("git.exe").is_file())
                .flat_map(|dir| [dir.join("../bin/bash.exe"), dir.join("../../bin/bash.exe")])
                .find(|path| path.is_file())
        });
    if let Some(bash) = bash {
        let mut command = Command::new(bash);
        command.args(["-c", original]);
        return command;
    }
    let mut command = Command::new(env::var_os("COMSPEC").unwrap_or_else(|| "cmd.exe".into()));
    command
        .args(["/D", "/S", "/C"])
        .raw_arg(format!("\"{original}\""));
    command
}

#[derive(Debug, Deserialize, Serialize, PartialEq)]
#[serde(untagged)]
enum Reset {
    Timestamp(Number),
    Label(String),
}

#[derive(Debug, Deserialize, Serialize, PartialEq)]
struct Window {
    utilization: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    resets_at: Option<Reset>,
}

impl Window {
    fn from_statusline(sample: &Value) -> Option<Self> {
        let reading = ["used_percentage", "utilization", "used_percent"]
            .iter()
            .find_map(|field| sample.get(field).filter(|value| !value.is_null()))?;
        let utilization = reading
            .as_f64()
            .or_else(|| reading.as_str()?.trim().parse::<f64>().ok())
            .filter(|value| value.is_finite())?
            .clamp(0.0, 100.0);
        let resets_at = sample.get("resets_at").and_then(|value| match value {
            Value::Number(stamp) => Some(Reset::Timestamp(stamp.clone())),
            Value::String(label) if !label.trim().is_empty() => {
                Some(Reset::Label(label.trim().to_owned()))
            }
            _ => None,
        });
        Some(Self {
            utilization,
            resets_at,
        })
    }
}

#[derive(Debug, Deserialize, Serialize, PartialEq)]
struct QuotaWindows {
    #[serde(skip_serializing_if = "Option::is_none")]
    five_hour: Option<Window>,
    #[serde(skip_serializing_if = "Option::is_none")]
    seven_day: Option<Window>,
}

impl QuotaWindows {
    fn from_statusline(document: &Value) -> Option<Self> {
        let sample = document.get("rate_limits")?;
        let five_hour = Window::from_statusline(&sample["five_hour"]);
        let seven_day = Window::from_statusline(&sample["seven_day"]);
        (five_hour.is_some() || seven_day.is_some()).then_some(Self {
            five_hour,
            seven_day,
        })
    }
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct QuotaFile {
    account_id: String,
    config_dir: String,
    fetched_at: u64,
    #[serde(flatten)]
    windows: QuotaWindows,
}

impl QuotaFile {
    fn from_statusline(input: &Value, profile: &Path, observed_at: u64) -> Option<Self> {
        Some(Self {
            windows: QuotaWindows::from_statusline(input)?,
            account_id: profile.file_name()?.to_str()?.to_owned(),
            config_dir: display_path(profile),
            fetched_at: observed_at,
        })
    }

    fn same_measurement(&self, before: &Self) -> bool {
        self.config_dir == before.config_dir
            && self.windows == before.windows
            && self
                .fetched_at
                .checked_sub(before.fetched_at)
                .is_some_and(|age| age < 10_000)
    }
}

fn profile_path(input: &Value, home: &Path) -> PathBuf {
    let path = input["transcript_path"].as_str().unwrap_or_default();
    let roots = path
        .match_indices("/projects/")
        .chain(path.match_indices("\\projects\\"));
    let transcript = roots
        .map(|(offset, _)| offset)
        .filter(|offset| *offset != 0)
        .max();
    let configured = env::var("CLAUDE_CONFIG_DIR").ok();
    let choice = transcript.map(|index| &path[..index]).or_else(|| {
        let first = configured.as_ref()?.split(',').next()?.trim();
        (!first.is_empty()).then_some(first)
    });
    choice
        .and_then(|candidate| absolute_path(candidate, home))
        .unwrap_or_else(|| home.join(".claude"))
}

fn capture(input: &Value) -> Option<()> {
    let home = home()?;
    let location = crate::config::setting("BITBUDDIES_USAGE_DIR").ok();
    let usage = location
        .as_deref()
        .map(str::trim)
        .filter(|path| !path.is_empty())
        .and_then(|path| absolute_path(path, &home))
        .unwrap_or_else(|| home.join(".bitbuddies/usage"));
    let _ = capture_context_window(input, &usage, now());
    let profile = profile_path(input, &home);
    let sample = QuotaFile::from_statusline(input, &profile, now())?;
    let path = usage.join(format!("{}.json", sample.account_id));
    let before = fs::read(&path)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<QuotaFile>(&bytes).ok());
    if before.is_some_and(|previous| sample.same_measurement(&previous)) {
        return Some(());
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        let _ = fs::DirBuilder::new()
            .mode(0o700)
            .recursive(true)
            .create(&usage);
    }
    atomic_json(&path, &serde_json::to_value(sample).ok()?).ok()
}

/// Files older than this are left by sessions that ended long ago.
const CONTEXT_WINDOW_RETENTION_MS: u64 = 14 * 24 * 60 * 60 * 1000;

/// The transcript records the tokens in use but not the model's window. Keep only the size,
/// keyed by session, so the office can show the occupancy against the real limit.
fn capture_context_window(input: &Value, usage: &Path, observed_at: u64) -> Option<()> {
    let session = input["session_id"]
        .as_str()
        .filter(|id| crate::office::valid_context_session(id))?;
    let size = input["context_window"]["context_window_size"]
        .as_u64()
        .filter(|size| *size > 0)?;
    let folder = usage.join(crate::office::CONTEXT_WINDOW_DIR);
    let path = folder.join(format!("{session}.json"));
    let before = fs::read(&path)
        .ok()
        .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok());
    if before.is_some_and(|previous| previous["size"] == size) {
        return Some(());
    }
    if fs::create_dir_all(&folder).is_ok() {
        for entry in fs::read_dir(&folder).into_iter().flatten().flatten() {
            let stale = entry
                .metadata()
                .and_then(|info| info.modified())
                .ok()
                .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                .is_some_and(|time| observed_at.saturating_sub(time.as_millis() as u64) > CONTEXT_WINDOW_RETENTION_MS);
            if stale && entry.path().extension().is_some_and(|ext| ext == "json") {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
    atomic_json(&path, &serde_json::json!({"sessionId": session, "size": size, "observedAt": observed_at})).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn the_context_window_is_kept_per_session_without_other_fields() {
        let usage = env::temp_dir().join(format!("bitbuddies-context-window-{}", std::process::id()));
        let _ = fs::remove_dir_all(&usage);
        let input = serde_json::json!({
            "session_id": "0f6c1a52-1d2e-4c4b-9d1f-3a1c2b3d4e5f",
            "transcript_path": "/home/someone/.claude/projects/p/x.jsonl",
            "context_window": {"context_window_size": 400000, "used_percentage": 15, "current_usage": {"input_tokens": 9}},
        });
        assert!(capture_context_window(&input, &usage, 5).is_some());
        let file = usage.join(crate::office::CONTEXT_WINDOW_DIR).join("0f6c1a52-1d2e-4c4b-9d1f-3a1c2b3d4e5f.json");
        let saved: Value = serde_json::from_slice(&fs::read(&file).unwrap()).unwrap();
        assert_eq!(saved, serde_json::json!({"sessionId": "0f6c1a52-1d2e-4c4b-9d1f-3a1c2b3d4e5f", "size": 400000, "observedAt": 5}));
        let hostile = serde_json::json!({"session_id": "../escape", "context_window": {"context_window_size": 1}});
        assert!(capture_context_window(&hostile, &usage, 5).is_none());
        let _ = fs::remove_dir_all(&usage);
    }

    #[test]
    fn only_quota_windows_and_account_metadata_are_written() {
        let sample = json!({
            "rate_limits": {
                "five_hour": {"utilization": "113", "resets_at": " 2031-02-01 "},
                "seven_day": {"used_percent": -4},
            },
            "transcript_path": "/private/profile/projects/test/session.jsonl",
            "model": {"secret": "never record this"},
        });
        let file = QuotaFile::from_statusline(&sample, Path::new(".claude-test"), 10).unwrap();
        let data = serde_json::to_value(file).unwrap();
        assert_eq!(data["five_hour"]["utilization"], 100.0);
        assert_eq!(data["five_hour"]["resets_at"], "2031-02-01");
        assert_eq!(data["seven_day"]["utilization"], 0.0);
        assert_eq!(data.as_object().unwrap().len(), 5);
        assert!(
            QuotaFile::from_statusline(
                &json!({"rate_limits": {"five_hour": {"used_percentage": "NaN"}}}),
                Path::new(".claude-test"),
                10
            )
            .is_none()
        );
    }

    #[test]
    fn equivalent_updates_are_coalesced_but_future_on_disk_values_are_not_reused() {
        let make = |stamp| {
            QuotaFile::from_statusline(
                &json!({
                    "rate_limits": {"five_hour": {"utilization": 48}}
                }),
                Path::new(".claude-test"),
                stamp,
            )
            .unwrap()
        };
        assert!(make(1_000).same_measurement(&make(900)));
        assert!(!make(1_000).same_measurement(&make(1_100)));
        assert!(!make(11_001).same_measurement(&make(1_000)));
    }
}
