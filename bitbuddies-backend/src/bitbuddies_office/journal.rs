use std::{
    collections::{HashMap, HashSet},
    fs,
    io::Read,
    path::PathBuf,
    time::Duration,
};

use chrono::{Datelike, Timelike};
use serde::{Deserialize, Serialize};

use super::{
    presence::{Activity, Session, log_time},
    shells::millis,
};

const LIMIT: usize = 500;
const MAX_BYTES: u64 = 2 * 1024 * 1024;

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(crate) struct Actor {
    pub id: String,
    pub provider: String,
    pub account: String,
    pub project: String,
    pub parent: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub(crate) struct JournalEntry {
    sequence: u64,
    session: Actor,
    event: Activity,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    intervention: Option<String>,
}

#[derive(Clone)]
pub(crate) struct Approval {
    pub sequence: u64,
    pub thread: String,
    pub project: String,
    pub at: u64,
    pub allowed: bool,
}

impl JournalEntry {
    pub(crate) fn approval(&self) -> Option<Approval> {
        if self.session.provider != "Codex" || self.intervention.is_none() {
            return None;
        }
        let allowed = match self.event.kind.as_str() {
            "Approval confirmed" => true,
            "Denial confirmed" => false,
            _ => return None,
        };
        let time = chrono::DateTime::parse_from_rfc3339(&self.event.time).ok()?;
        Some(Approval {
            sequence: self.sequence,
            thread: self.session.id.rsplit(':').next()?.into(),
            project: self.session.project.clone(),
            at: u64::try_from(time.timestamp_millis()).ok()?,
            allowed,
        })
    }

    fn key(&self) -> (&str, &str, u64, u16, &str) {
        (
            &self.event.time,
            &self.session.id,
            self.event.offset,
            self.event.part,
            &self.event.kind,
        )
    }
}

pub(crate) struct Journal {
    path: Option<PathBuf>,
    entries: Vec<JournalEntry>,
    dirty: bool,
    reported_error: bool,
}

impl Journal {
    pub(crate) fn new(path: Option<PathBuf>) -> Self {
        let entries = path
            .as_ref()
            .and_then(|path| {
                let file = fs::File::open(path).ok()?;
                let mut bytes = Vec::new();
                file.take(MAX_BYTES + 1).read_to_end(&mut bytes).ok()?;
                if bytes.len() as u64 > MAX_BYTES {
                    return None;
                }
                let mut entries: Vec<JournalEntry> = serde_json::from_slice(&bytes).ok()?;
                if entries.len() > LIMIT
                    || !entries
                        .windows(2)
                        .all(|pair| pair[0].sequence < pair[1].sequence)
                {
                    return None;
                }
                // Normalize old labels before comparing persisted entries with newly scanned events.
                let labels: HashMap<&str, &str> =
                    serde_json::from_str(include_str!("../assets/legacy-journal-labels.json"))
                        .expect("legacy journal labels");
                for entry in &mut entries {
                    if let Some(label) = labels.get(entry.event.kind.as_str()) {
                        entry.event.kind = (*label).to_owned();
                    }
                    if let Some(label) = entry
                        .event
                        .detail
                        .as_deref()
                        .and_then(|label| labels.get(label))
                    {
                        entry.event.detail = Some((*label).to_owned());
                    }
                }
                Some(entries)
            })
            .unwrap_or_default();
        Self {
            path,
            entries,
            dirty: false,
            reported_error: false,
        }
    }

    pub(crate) fn update<'a>(&mut self, sessions: impl Iterator<Item = &'a Session>) {
        let sessions: Vec<_> = sessions.collect();
        let mut incoming: Vec<_> = sessions
            .iter()
            .flat_map(|session| {
                session.activities().iter().map(|event| JournalEntry {
                    sequence: 0,
                    session: session.actor(),
                    event: event.clone(),
                    intervention: None,
                })
            })
            .collect();
        let processed = self.collect_signals(&sessions, &mut incoming);
        incoming.sort_by(|a, b| a.key().cmp(&b.key()));
        incoming.dedup_by(|a, b| a.key() == b.key());
        let known: HashSet<_> = self.entries.iter().map(JournalEntry::key).collect();
        let cutoff = (self.entries.len() == LIMIT)
            .then(|| self.entries.iter().map(JournalEntry::key).min())
            .flatten();
        incoming.retain(|entry| {
            !known.contains(&entry.key()) && cutoff.is_none_or(|first| entry.key() > first)
        });
        if !incoming.is_empty() {
            let previous = self.entries.last().map_or(0, |entry| entry.sequence);
            for (index, entry) in incoming.iter_mut().enumerate() {
                entry.sequence = previous + index as u64 + 1;
            }
            self.entries.extend(incoming);
            let excess = self.entries.len().saturating_sub(LIMIT);
            self.entries.drain(..excess);
            self.dirty = self.path.is_some();
        }
        self.flush();
        if !self.dirty {
            for path in processed {
                let _ = fs::remove_file(path);
            }
        }
    }

    pub(crate) fn record_decision(&mut self, actor: Actor, id: String, kind: &str, at: u64) {
        if self.entries.iter().any(|entry| entry.session.id == actor.id
            && entry.intervention.as_ref() == Some(&id))
        {
            return;
        }
        let Some(time) = i64::try_from(at).ok().and_then(chrono::DateTime::from_timestamp_millis) else {
            return;
        };
        let sequence = self.entries.last().map_or(1, |entry| entry.sequence + 1);
        self.entries.push(JournalEntry {
            sequence,
            session: actor,
            event: Activity {
                offset: sequence,
                part: u16::MAX - 1,
                kind: kind.into(),
                time: format!(
                    "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.{:03}Z",
                    time.year(), time.month(), time.day(), time.hour(), time.minute(), time.second(),
                    time.timestamp_subsec_millis(),
                ),
                detail: None,
            },
            intervention: Some(id),
        });
        let excess = self.entries.len().saturating_sub(LIMIT);
        self.entries.drain(..excess);
        self.dirty = self.path.is_some();
        self.flush();
    }

    fn flush(&mut self) {
        if self.dirty {
            match self.save() {
                Ok(()) => {
                    self.dirty = false;
                    self.reported_error = false;
                }
                Err(error) if !self.reported_error => {
                    eprintln!(
                        "Could not save the journal: {:?}",
                        error.kind()
                    );
                    self.reported_error = true;
                }
                Err(_) => {}
            }
        }
    }

    fn collect_signals(
        &self,
        sessions: &[&Session],
        incoming: &mut Vec<JournalEntry>,
    ) -> Vec<PathBuf> {
        let Some(folder) = self
            .path
            .as_ref()
            .map(|path| path.with_file_name("activity-signals"))
        else {
            return Vec::new();
        };
        let Ok(files) = fs::read_dir(folder) else {
            return Vec::new();
        };
        let mut actors: HashMap<_, _> = self
            .entries
            .iter()
            .map(|entry| (entry.session.id.clone(), entry.session.clone()))
            .collect();
        for session in sessions {
            let actor = session.actor();
            actors.insert(actor.id.clone(), actor);
        }
        let mut processed = Vec::new();
        for file in files.flatten() {
            if !file.file_type().is_ok_and(|kind| kind.is_file()) {
                continue;
            }
            let path = file.path();
            let Some(stem) = path.file_stem().and_then(|name| name.to_str()) else {
                continue;
            };
            if stem.len() != 32 || !stem.bytes().all(|byte| byte.is_ascii_hexdigit()) {
                continue;
            }
            let Ok(meta) = file.metadata() else {
                continue;
            };
            if meta
                .modified()
                .ok()
                .and_then(|time| time.elapsed().ok())
                .is_some_and(|age| age > Duration::from_hours(24))
            {
                processed.push(path);
                continue;
            }
            if path.extension().is_none_or(|ext| ext != "json") || meta.len() > 1024 {
                continue;
            }
            let Ok(handle) = fs::File::open(&path) else {
                continue;
            };
            let mut bytes = Vec::new();
            if handle.take(1025).read_to_end(&mut bytes).is_err() || bytes.len() > 1024 {
                continue;
            }
            let Ok(value) = serde_json::from_slice::<serde_json::Value>(&bytes) else {
                continue;
            };
            let Some(time) = log_time(&value) else {
                continue;
            };
            let Some(actor) = value["session"]
                .as_str()
                .and_then(|session| actors.get(session))
            else {
                continue;
            };
            let kind = match value["kind"].as_str() {
                Some("permission_requested") => "Approval requested",
                Some("permission_denied") => "Approval denied",
                _ => continue,
            };
            let Ok(offset) = u64::from_str_radix(&stem[..12], 16) else {
                continue;
            };
            incoming.push(JournalEntry {
                sequence: 0,
                session: actor.clone(),
                event: Activity {
                    offset,
                    part: u16::MAX,
                    kind: kind.into(),
                    time: time.into(),
                    detail: None,
                },
                intervention: None,
            });
            processed.push(path);
        }
        processed
    }

    fn save(&self) -> std::io::Result<()> {
        let Some(path) = &self.path else {
            return Ok(());
        };
        if let Some(parent) = path.parent() {
            fs::create_dir_all(parent)?;
        }
        let temporary = path.with_extension("json.tmp");
        fs::write(&temporary, serde_json::to_vec(&self.entries)?)?;
        fs::rename(temporary, path)
    }

    pub(crate) fn entries(&self) -> &[JournalEntry] {
        &self.entries
    }

    pub(crate) fn pending_permissions(&self) -> HashMap<&str, u64> {
        let mut latest = HashMap::new();
        for entry in &self.entries {
            if entry.event.part != u16::MAX {
                continue;
            }
            let denied = match entry.event.kind.as_str() {
                "Approval requested" => false,
                "Approval denied" => true,
                _ => continue,
            };
            let Some(at) = millis(&entry.event.time) else {
                continue;
            };
            let mark = latest
                .entry(entry.session.id.as_str())
                .or_insert((0, false));
            *mark = (*mark).max((at, denied));
        }
        latest
            .into_iter()
            .filter_map(|(id, (at, denied))| (!denied).then_some((id, at)))
            .collect()
    }
}
