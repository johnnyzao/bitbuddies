mod frame;
mod policy;

use crate::office::str_at;
use chrono::TimeZone;
use chrono_tz::Tz;
use frame::RecordedFrame;
use policy::{MAX_BYTES, RecordIntent, Sample};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    fs::{self, File, OpenOptions},
    io::{self, BufReader, Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
};
use time::{Date, Duration, Month};

const RETENTION_DAYS: u64 = 7;
#[derive(Deserialize)]
struct Timestamp {
    at: u64,
}

pub struct Recorder {
    zone: Tz,
    date: String,
    last: u64,
    revision: Option<u64>,
    keyframe: u64,
    previous: RecordedFrame,
    booted: bool,
    limited: bool,
    retry_at: u64,
}

impl Default for Recorder {
    fn default() -> Self {
        Self {
            zone: crate::stats::server_zone(),
            date: String::new(),
            last: 0,
            revision: None,
            keyframe: 0,
            previous: RecordedFrame::default(),
            booted: false,
            limited: false,
            retry_at: 0,
        }
    }
}

impl Recorder {
    pub fn sample(&mut self, dir: &Path, snapshot: &Value, at: u64) -> io::Result<()> {
        if at < self.retry_at {
            return Ok(());
        }
        let result = self.record(dir, snapshot, at, false);
        if result.is_err() {
            self.retry_at = at.saturating_add(60_000);
            self.keyframe = 0;
        }
        result
    }

    fn record(&mut self, dir: &Path, snapshot: &Value, at: u64, finishing: bool) -> io::Result<()> {
        let Some(timestamp) = i64::try_from(at)
            .ok()
            .and_then(|ms| self.zone.timestamp_millis_opt(ms).single())
        else {
            return Ok(());
        };
        let date = timestamp.date_naive().to_string();
        let new_day = date != self.date;
        let path = dir.join(format!("{date}.jsonl"));
        let size = fs::metadata(&path).map_or(0, |meta| meta.len());
        if new_day {
            fs::create_dir_all(dir)?;
            let cutoff = parse_day(&date).expect("valid timeline day")
                - Duration::days(RETENTION_DAYS as i64 - 1);
            for entry in fs::read_dir(dir)?.filter_map(Result::ok) {
                let path = entry.path();
                if path.extension().is_some_and(|ext| ext == "jsonl")
                    && path
                        .file_stem()
                        .and_then(|name| name.to_str())
                        .and_then(parse_day)
                        .is_some_and(|day| day < cutoff)
                    && entry.file_type().is_ok_and(|kind| kind.is_file())
                {
                    let _ = fs::remove_file(path);
                }
            }
            self.limited = size >= MAX_BYTES;
        }
        if self.limited {
            self.date = date;
            return Ok(());
        }
        let rev = snapshot["rev"].as_u64();
        let intent = Sample {
            bytes: size,
            moment: at,
            last_write: self.last,
            last_full: self.keyframe,
            rollover: new_day,
            changed: rev != self.revision,
            closing: finishing,
        }
        .intent();
        match intent {
            RecordIntent::Nothing => return Ok(()),
            RecordIntent::LimitReached => {
                append(&path, "end", at, &json!({"reason":"limit"}))?;
                self.limited = true;
                return Ok(());
            }
            _ => {}
        }
        let next = RecordedFrame::capture(snapshot);
        let (kind, record) = match intent {
            RecordIntent::Full { interval } => ("k", next.keyframe(interval, !self.booted)),
            _ => match self.previous.changes(&next) {
                Some(changes) => ("d", changes),
                None => {
                    self.revision = rev;
                    return Ok(());
                }
            },
        };
        append(&path, kind, at, &record)?;
        self.date = date;
        self.last = at;
        self.revision = rev;
        self.previous = next;
        if matches!(intent, RecordIntent::Full { .. }) {
            self.keyframe = at;
            self.booted = true;
        }
        Ok(())
    }

    pub fn stop(&mut self, dir: &Path, snapshot: &Value, at: u64) -> io::Result<()> {
        let today = i64::try_from(at)
            .ok()
            .and_then(|ms| self.zone.timestamp_millis_opt(ms).single())
            .map(|time| time.date_naive().to_string());
        if self.booted
            && !self.limited
            && at >= self.retry_at
            && today.as_deref() == Some(&self.date)
        {
            self.record(dir, snapshot, at, true)?;
            if !self.limited {
                append(
                    &dir.join(format!("{}.jsonl", self.date)),
                    "end",
                    at,
                    &json!({}),
                )?;
            }
        }
        Ok(())
    }
}

fn append(path: &Path, kind: &str, at: u64, fields: &Value) -> io::Result<()> {
    // Keep the timestamp near the start for the Node recording index.
    let mut bytes = format!(r#"{{"t":"{kind}","at":{at}"#).into_bytes();
    if fields.as_object().is_some_and(|fields| fields.is_empty()) {
        bytes.push(b'}');
    } else {
        bytes.push(b',');
        bytes.extend_from_slice(&serde_json::to_vec(fields)?[1..]);
    }
    bytes.push(b'\n');
    OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)?
        .write_all(&bytes)
}

pub fn parse_day(day: &str) -> Option<Date> {
    if day.len() != 10 || day < "2000-01-01" {
        return None;
    }
    let (year, rest) = day.split_once('-')?;
    let (month, day_of_month) = rest.split_once('-')?;
    let date = Date::from_calendar_date(
        year.parse().ok()?,
        Month::try_from(month.parse::<u8>().ok()?).ok()?,
        day_of_month.parse().ok()?,
    )
    .ok()?;
    (date.to_string() == day).then_some(date)
}

pub fn path(dir: &Path, day: &str) -> Option<PathBuf> {
    parse_day(day)?;
    Some(dir.join(format!("{day}.jsonl")))
}

pub fn days(dir: &Path) -> Vec<Value> {
    let mut result = Vec::new();
    for entry in fs::read_dir(dir)
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
    {
        let path = entry.path();
        let Some(day) = path
            .file_stem()
            .and_then(|p| p.to_str())
            .filter(|p| parse_day(p).is_some())
        else {
            continue;
        };
        if path.extension().is_none_or(|ext| ext != "jsonl")
            || !entry.file_type().is_ok_and(|kind| kind.is_file())
        {
            continue;
        }
        if let Ok((start, end, len)) = bounds(&path) {
            result.push(json!({"day":day,"bytes":len,"from":start,"to":end}));
        }
    }
    result.sort_by(|a, b| str_at(b, "day").cmp(str_at(a, "day")));
    result
}

fn bounds(path: &Path) -> io::Result<(u64, u64, u64)> {
    let mut file = File::open(path)?;
    let len = file.metadata()?.len();
    let first = serde_json::Deserializer::from_reader(BufReader::new((&mut file).take(len)))
        .into_iter::<Timestamp>()
        .next()
        .and_then(Result::ok)
        .ok_or_else(|| io::Error::other("Invalid timeline."))?
        .at;
    let mut window = 64 * 1024;
    loop {
        let tail_start = len.saturating_sub(window);
        file.seek(SeekFrom::Start(tail_start))?;
        let mut tail = Vec::new();
        (&mut file).take(len - tail_start).read_to_end(&mut tail)?;
        let mut lines = tail.split(|b| *b == b'\n');
        if tail_start > 0 {
            lines.next();
        }
        let last = lines
            .rev()
            .map(|line| line.trim_ascii_end())
            .filter(|line| line.ends_with(b"}"))
            .find_map(|line| {
                serde_json::from_slice::<Timestamp>(line)
                    .ok()
                    .map(|record| record.at)
            });
        if let Some(last) = last {
            return Ok((first, first.max(last), len));
        }
        if tail_start == 0 {
            return Ok((first, first, len));
        }
        window = window.saturating_mul(2);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use policy::{SLOW_BYTES, SLOW_EVERY};

    #[test]
    fn indexes_a_large_last_record_even_with_a_partial_append() {
        let fixture = crate::tests::Fixture::new();
        let path = fixture.root.join("2026-12-01.jsonl");
        append(&path, "k", 1000, &json!({"rooms":[]})).unwrap();
        append(
            &path,
            "k",
            2000,
            &json!({"agents":[{"text":"x".repeat(75_000)}]}),
        )
        .unwrap();
        OpenOptions::new()
            .append(true)
            .open(&path)
            .unwrap()
            .write_all(br#"{"t":"k","at":3000,"meta":{}"#)
            .unwrap();
        assert_eq!(
            bounds(&path).unwrap(),
            (1000, 2000, fs::metadata(&path).unwrap().len())
        );
    }

    #[test]
    fn records_keyframes_deltas_slow_mode_and_end_markers() {
        let fixture = crate::tests::Fixture::new();
        let dir = fixture.root.join("timeline");
        let mut recorder = Recorder {
            zone: Tz::UTC,
            ..Recorder::default()
        };
        let start = u64::try_from(
            chrono::DateTime::parse_from_rfc3339("2026-11-28T05:00:00Z")
                .unwrap()
                .timestamp_millis(),
        )
        .unwrap();
        let first = json!({"rev":1,"agents":[],"rooms":[],"accounts":[
            {"id":"account","name":"Claude","sessions":1,"usageStatus":"ok"},
        ]});
        recorder.sample(&dir, &first, start).unwrap();
        let mut second = first.clone();
        second["rev"] = json!(2);
        second["accounts"][0]["usageStatus"] = json!("stale");
        recorder.sample(&dir, &second, start + 1_000).unwrap();
        let path = dir.join("2026-11-28.jsonl");
        let lines: Vec<Value> = fs::read_to_string(&path)
            .unwrap()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect();
        assert_eq!(lines[0]["boot"], true);
        assert_eq!(lines[1]["t"], "d");
        assert_eq!(lines[1]["accounts"][0][1]["name"], "Claude");
        let file = OpenOptions::new().write(true).open(&path).unwrap();
        file.set_len(SLOW_BYTES).unwrap();
        recorder.sample(&dir, &second, start + SLOW_EVERY).unwrap();
        drop(file);
        let mut file = OpenOptions::new()
            .read(true)
            .write(true)
            .open(&path)
            .unwrap();
        file.seek(SeekFrom::Start(SLOW_BYTES)).unwrap();
        let mut last = String::new();
        file.read_to_string(&mut last).unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&last).unwrap()["every"],
            SLOW_EVERY
        );
        file.set_len(MAX_BYTES).unwrap();
        recorder
            .sample(&dir, &second, start + SLOW_EVERY + 1)
            .unwrap();
        recorder
            .stop(&dir, &second, start + SLOW_EVERY + 2)
            .unwrap();
        file.seek(SeekFrom::Start(MAX_BYTES)).unwrap();
        last.clear();
        file.read_to_string(&mut last).unwrap();
        assert_eq!(
            serde_json::from_str::<Value>(&last).unwrap()["reason"],
            "limit"
        );
        recorder.sample(&dir, &second, start + 86_400_000).unwrap();
        recorder.stop(&dir, &second, start + 86_400_001).unwrap();
        let lines: Vec<Value> = fs::read_to_string(dir.join("2026-11-29.jsonl"))
            .unwrap()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect();
        assert!(lines[0].get("boot").is_none());
        assert_eq!(lines[1]["t"], "end");
    }
}
