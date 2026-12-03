use super::codex_output::{CommandOutput, Process};
use crate::github;
use serde_json::Value;
use std::collections::HashMap;

const MAX_LINK_AGE: u64 = 24 * 3_600_000;
const MAX_PENDING: usize = 64;
const OUTPUT_LIMIT: usize = 200_000;

#[derive(Default)]
pub(super) struct Continuations {
    launches: HashMap<String, u64>,
    active: HashMap<u64, Job>,
    polls: HashMap<String, Ticket>,
}

struct Job {
    call: github::Call,
    id: String,
    branch: String,
    opened: u64,
    partial: String,
}

struct Ticket {
    process: u64,
    original: String,
    opened: u64,
    polled: u64,
}

pub(super) struct Finished {
    pub call: github::Call,
    pub id: String,
    pub branch: String,
    pub output: String,
    pub code: i64,
}

fn within(opened: u64, now: u64) -> bool {
    now.checked_sub(opened)
        .is_some_and(|age| age < MAX_LINK_AGE)
}

fn remember<K: Clone + Eq + std::hash::Hash + Ord, V>(
    map: &mut HashMap<K, V>,
    key: K,
    value: V,
    stamp: impl Fn(&V) -> u64,
) {
    if !map.contains_key(&key) && map.len() >= MAX_PENDING {
        map.retain(|_, entry| stamp(entry) > stamp(&value).saturating_sub(MAX_LINK_AGE));
        if map.len() >= MAX_PENDING {
            let oldest = map
                .iter()
                .map(|(key, entry)| (stamp(entry), key))
                .min()
                .map(|(_, key)| key.clone());
            if let Some(oldest) = oldest {
                map.remove(&oldest);
            }
        }
    }
    map.insert(key, value);
}

impl Job {
    fn append(&mut self, text: &str) {
        let text = text.trim_end();
        if text.is_empty() || self.partial.len() >= OUTPUT_LIMIT {
            return;
        }
        if !self.partial.is_empty() {
            self.partial.push('\n');
        }
        self.partial
            .push_str(&text[..text.floor_char_boundary(OUTPUT_LIMIT - self.partial.len())]);
    }
}

impl Continuations {
    pub(super) fn expect_launch(&mut self, call: &str, at: u64) {
        remember(&mut self.launches, call.into(), at, |at| *at);
    }

    pub(super) fn was_launch(&mut self, call: &str, at: u64) -> bool {
        self.launches
            .remove(call)
            .is_some_and(|start| within(start, at))
    }

    pub(super) fn displace(&mut self, process: u64, at: u64) {
        if self
            .active
            .get(&process)
            .is_some_and(|job| at >= job.opened)
        {
            self.active.remove(&process);
        }
    }

    pub(super) fn start(
        &mut self,
        process: u64,
        call: github::Call,
        id: &str,
        branch: &str,
        body: &str,
        at: u64,
    ) {
        if self
            .active
            .get(&process)
            .is_some_and(|old| old.id == id || old.opened > at)
        {
            return;
        }
        let mut job = Job {
            call,
            id: id.into(),
            branch: branch.into(),
            opened: at,
            partial: String::new(),
        };
        job.append(body);
        remember(&mut self.active, process, job, |job| job.opened);
    }

    pub(super) fn link(&mut self, id: &str, input: &Value, at: u64) {
        let raw = &input["session_id"];
        let Some(process) = raw.as_u64().or_else(|| raw.as_str()?.parse().ok()) else {
            return;
        };
        let Some(job) = self
            .active
            .get(&process)
            .filter(|job| within(job.opened, at))
        else {
            return;
        };
        let ticket = Ticket {
            process,
            original: job.id.clone(),
            opened: job.opened,
            polled: at,
        };
        remember(&mut self.polls, id.into(), ticket, |entry| entry.polled);
    }

    pub(super) fn complete(&mut self, id: &str, output: &str, at: u64) -> Option<Finished> {
        let ticket = self.polls.remove(id)?;
        let job = self.active.get_mut(&ticket.process)?;
        if at < ticket.polled
            || !within(ticket.opened, at)
            || job.opened != ticket.opened
            || job.id != ticket.original
        {
            return None;
        }
        let report = CommandOutput::read(output)?;
        match report.process {
            Process::Running(Some(process)) if process == ticket.process => {
                job.append(report.body);
                None
            }
            Process::Exited(code) => {
                let mut job = self
                    .active
                    .remove(&ticket.process)
                    .expect("matched continuation");
                let output = if job.call.observes_checks() {
                    report.body.trim_end().to_owned()
                } else {
                    job.append(report.body);
                    job.partial
                };
                Some(Finished {
                    call: job.call,
                    id: job.id,
                    branch: job.branch,
                    output,
                    code,
                })
            }
            _ => None,
        }
    }
}
