mod report;
mod sampling;
mod session;

use crate::{
    api::{ApiResult, App, bad_input, not_found},
    office::{atomic_json, hash, select, str_at},
    sources::{now, read_json},
};
use axum::{
    Json,
    extract::{Query, State},
};
use chrono::{DateTime, NaiveDate, TimeZone};
use chrono_tz::Tz;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    fs,
    path::PathBuf,
    sync::Arc,
};

const HOUR: u64 = 3_600_000;
const RETENTION: u64 = 30;
const MAX_GAP: u64 = 120_000;
const JUMP_WINDOW: u64 = 5_000;

pub(crate) fn server_zone() -> Tz {
    std::env::var("TZ")
        .ok()
        .and_then(|zone| zone.parse().ok())
        .unwrap_or(Tz::UTC)
}
const STATES: &[&str] = &["waiting", "working", "idle", "shell"];
const COUNTS: &[&str] = &[
    "prompts",
    "toolCalls",
    "tasksDone",
    "tokensIn",
    "tokensOut",
    "costUSD",
];

type Times = BTreeMap<String, u64>;
type Counts = BTreeMap<String, f64>;

#[derive(Clone, Default, Serialize, Deserialize)]
struct Part {
    ms: Times,
    counts: Counts,
}

impl Part {
    fn add(&mut self, other: &Self) {
        for (status, value) in &other.ms {
            *self.ms.entry(status.clone()).or_default() += value;
        }
        for (key, value) in &other.counts {
            *self.counts.entry(key.clone()).or_default() += value;
        }
    }


}

#[derive(Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Hour {
    t: u64,
    #[serde(flatten)]
    part: Part,
    #[serde(default)]
    wait_wall_ms: u64,
    #[serde(default)]
    rooms: Vec<(String, Part)>,
    #[serde(default)]
    accounts: Vec<(String, Part)>,
    #[serde(default)]
    agents: Vec<(String, String, String)>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    session_times: Vec<session::SessionTime>,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Wait {
    agent_id: String,
    agent_name: String,
    room_id: String,
    account: String,
    start: u64,
    end: u64,
    #[serde(default)]
    reason: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    open: bool,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Day {
    version: u8,
    day: String,
    #[serde(default)]
    updated_at: u64,
    hours: Vec<Hour>,
    #[serde(default)]
    rooms: Vec<(String, String)>,
    #[serde(default)]
    accounts: Vec<(String, Value)>,
    #[serde(default)]
    waits: Vec<Wait>,
}

impl Day {
    fn new(day: NaiveDate) -> Self {
        Self {
            version: 1,
            day: day.to_string(),
            updated_at: 0,
            hours: Vec::new(),
            rooms: Vec::new(),
            accounts: Vec::new(),
            waits: Vec::new(),
        }
    }

    fn hour(&mut self, t: u64) -> &mut Hour {
        if let Some(index) = self.hours.iter().position(|hour| hour.t == t) {
            return &mut self.hours[index];
        }
        self.hours.push(Hour {
            t,
            ..Hour::default()
        });
        self.hours.last_mut().expect("hour inserted")
    }
}

#[derive(Clone)]
struct Agent {
    id: String,
    key: String,
    name: String,
    room: String,
    account: String,
    status: String,
    since: u64,
    started: u64,
    reason: String,
    count: Counts,
    prompts: Vec<(String, u64)>,
    tasks_done: usize,
}

impl Agent {
    fn read(agent: &Value) -> Option<Self> {
        let status = str_at(agent, "status");
        if !STATES.contains(&status) {
            return None;
        }
        let id = str_at(agent, "id").to_owned();
        let account = str_at(agent, "account").to_owned();
        let key = if agent["kind"] == "sub" {
            format!("s:{id}")
        } else {
            format!("m:{}", str_at(agent, "sessionId"))
        };
        let count = ["toolCalls", "tokensIn", "tokensOut", "costUSD"]
            .iter()
            .filter_map(|&key| {
                agent["stats"][key]
                    .as_f64()
                    .map(|value| (key.to_owned(), value))
            })
            .collect();
        let prompts = agent["recent"]
            .as_array()
            .into_iter()
            .flatten()
            .filter(|act| act["kind"] == "prompt")
            .filter_map(|act| Some((str_at(act, "id").to_owned(), act["at"].as_u64()?)))
            .collect();
        Some(Self {
            id,
            key,
            name: str_at(agent, "name").to_owned(),
            room: str_at(agent, "roomId").to_owned(),
            account,
            status: status.to_owned(),
            since: agent["statusSince"].as_u64().unwrap_or_default(),
            started: agent["startedAt"].as_u64().unwrap_or_default(),
            reason: str_at(agent, "waitingFor").to_owned(),
            count,
            prompts,
            tasks_done: agent["tasks"]
                .as_array()
                .into_iter()
                .flatten()
                .filter(|task| task["status"] == "completed")
                .count(),
        })
    }
}

struct Baseline {
    high: Counts,
    tasks_done: usize,
    seen_at: u64,
    settle_until: u64,
    prompts: std::collections::VecDeque<String>,
    cost_known: bool,
}

pub struct Stats {
    zone: Tz,
    dir: PathBuf,
    last: u64,
    saved: u64,
    started: u64,
    baselines: HashMap<(String, String), Baseline>,
    active: HashMap<session::SessionKey, Agent>,
    waits: HashMap<session::SessionKey, Wait>,
    real: BTreeMap<NaiveDate, Day>,
    demo: BTreeMap<NaiveDate, Day>,
    dirty: BTreeSet<NaiveDate>,
    retention_day: Option<NaiveDate>,
}

use sampling::{Observation, WaitCoverage};

impl Stats {
    pub fn new(dir: PathBuf) -> Self {
        let zone = server_zone();
        let mut real = BTreeMap::new();
        let cutoff = date(zone, now())
            .checked_sub_days(chrono::Days::new(RETENTION))
            .expect("valid date");
        for entry in fs::read_dir(&dir)
            .into_iter()
            .flatten()
            .filter_map(Result::ok)
        {
            let path = entry.path();
            if !entry.file_type().is_ok_and(|ty| ty.is_file())
                || path.extension().is_none_or(|ext| ext != "json")
            {
                continue;
            }
            let Some(day) = path
                .file_stem()
                .and_then(|name| name.to_str())
                .and_then(parse_date)
                .filter(|day| *day >= cutoff)
            else {
                continue;
            };
            if let Some(raw) = read_json(&path, 5 * 1024 * 1024)
                && let Ok(mut record) = serde_json::from_value::<Day>(raw)
                && record.version == 1
                && record.day == day.to_string()
            {
                for hour in &mut record.hours {
                    for (id, _, account) in &mut hour.agents {
                        if let Some(session) = id.strip_prefix(&format!("m:{account}:")) {
                            *id = format!("m:{session}");
                        }
                    }
                }
                real.insert(day, record);
            }
        }
        Self {
            zone,
            dir,
            last: 0,
            saved: 0,
            started: now(),
            baselines: HashMap::new(),
            active: HashMap::new(),
            waits: HashMap::new(),
            real,
            demo: BTreeMap::new(),
            dirty: BTreeSet::new(),
            retention_day: None,
        }
    }

    pub fn sample(&mut self, snapshot: &Value, at: u64) {
        if snapshot["meta"]["demo"] == true && self.demo.is_empty() {
            self.seed_demo(snapshot, at);
        }
        if snapshot["meta"]["demo"] != true {
            self.demo.clear();
            self.waits
                .retain(|_, wait| !wait.agent_id.starts_with("demo:"));
        } else if let Some(yesterday) = date(self.zone, at).pred_opt() {
            self.demo.retain(|day, _| *day >= yesterday);
        }
        let next: HashMap<_, _> = snapshot["agents"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Agent::read)
            .map(|a| (session::SessionKey::of(&a.account, &a.key), a))
            .collect();
        let prev = std::mem::replace(&mut self.active, next);
        let last = std::mem::replace(&mut self.last, at);
        let current = self.active.clone();
        let rooms: HashMap<_, _> = snapshot["rooms"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|r| (str_at(r, "id"), str_at(r, "name")))
            .collect();
        let accounts: HashMap<_, _> = snapshot["accounts"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|a| (str_at(a, "id"), a))
            .collect();
        self.baselines.retain(|(id, _), baseline| {
            at.saturating_sub(baseline.seen_at) <= 6 * HOUR
                && (snapshot["meta"]["demo"] == true || !id.starts_with("demo:"))
        });
        for agent in current.values() {
            self.count_delta(
                agent,
                at,
                at.saturating_sub(last),
                rooms.get(agent.room.as_str()).copied(),
                accounts.get(agent.account.as_str()).copied(),
            );
        }
        let Some(window) = Observation::between(last, at) else {
            for (_, mut wait) in std::mem::take(&mut self.waits) {
                wait.open = false;
                self.save_wait(wait);
            }
            return;
        };
        let mut waiting = WaitCoverage::default();
        for (key, agent) in &prev {
            if agent.id.starts_with("demo:") && snapshot["meta"]["demo"] != true {
                continue;
            }
            let after = current.get(key);
            let changed = window.split(&agent.status, after.map(|current| (current.status.as_str(), current.since)));
            for (start, end, item) in window.status_spans(agent, after, changed) {
                let demo = item.id.starts_with("demo:") && item.account.starts_with("demo:");
                for_each_hour(start, end, |hour, start, end| {
                    let day = date(self.zone, hour);
                    let record = if demo {
                        self.demo.entry(day).or_insert_with(|| Day::new(day))
                    } else {
                        self.dirty.insert(day);
                        self.real.entry(day).or_insert_with(|| Day::new(day))
                    };
                    record.updated_at = at;
                    if let Some(name) = rooms.get(item.room.as_str()) {
                        upsert(&mut record.rooms, &item.room).clone_from(&name.to_string());
                    }
                    if let Some(account) = accounts.get(item.account.as_str()) {
                        *upsert(&mut record.accounts, &item.account) =
                            select(account, &["name", "short", "color"]);
                    }
                    let bucket = record.hour(hour);
                    let part = Part {
                        ms: [(item.status.clone(), end - start)].into(),
                        counts: Counts::new(),
                    };
                    bucket.part.add(&part);
                    upsert(&mut bucket.rooms, &item.room).add(&part);
                    upsert(&mut bucket.accounts, &item.account).add(&part);
                    session::add(&mut bucket.session_times, key, &item.status, end - start);
                    if !bucket.agents.iter().any(|(id, _, _)| id == &item.key) {
                        bucket
                            .agents
                            .push((item.key.clone(), item.room.clone(), item.account.clone()));
                    }
                    if item.status == "waiting" {
                        waiting.record(demo, hour, start, end);
                    }
                });
            }
            if agent.status == "waiting" {
                let recovered = if !self.waits.contains_key(key) && !agent.id.starts_with("demo:") {
                    self.real.values_mut().rev().find_map(|record| {
                        let index = record.waits.iter().position(|wait| {
                            wait.open
                                && wait.agent_id == agent.id
                                && wait.end <= last
                                && last - wait.end <= MAX_GAP
                        })?;
                        let day = parse_date(&record.day)?;
                        self.dirty.insert(day);
                        Some(record.waits.remove(index))
                    })
                } else {
                    None
                };
                let wait = self.waits.entry(key.clone()).or_insert_with(|| {
                    recovered.unwrap_or_else(|| Wait {
                        agent_id: agent.id.clone(),
                        agent_name: agent.name.clone(),
                        room_id: agent.room.clone(),
                        account: agent.account.clone(),
                        start: agent.since.clamp(last, at),
                        end: at,
                        reason: agent.reason.clone(),
                        open: true,
                    })
                });
                wait.end = changed;
                if after.is_none_or(|a| a.status != "waiting") {
                    let mut done = self.waits.remove(key).expect("wait active");
                    done.open = false;
                    self.save_wait(done);
                }
            }
        }
        for (demo, hour, duration) in waiting.totals() {
            let book = if demo { &mut self.demo } else { &mut self.real };
            if let Some(day) = book.get_mut(&date(self.zone, hour)) {
                day.hour(hour).wait_wall_ms += duration;
            }
        }
        if at.saturating_sub(self.saved) >= 30_000 {
            self.flush(at);
        }
    }

    fn seed_demo(&mut self, snapshot: &Value, at: u64) {
        let Some(first) = date(self.zone, at)
            .pred_opt()
            .and_then(|day| midnight(self.zone, day))
        else {
            return;
        };
        let agents: Vec<_> = snapshot["agents"]
            .as_array()
            .into_iter()
            .flatten()
            .filter_map(Agent::read)
            .filter(|agent| agent.id.starts_with("demo:") && agent.account.starts_with("demo:"))
            .collect();
        let rooms: HashMap<_, _> = snapshot["rooms"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|room| (str_at(room, "id"), str_at(room, "name")))
            .collect();
        let accounts: HashMap<_, _> = snapshot["accounts"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|account| {
                (
                    str_at(account, "id"),
                    select(account, &["name", "short", "color"]),
                )
            })
            .collect();
        for_each_hour(first, at, |hour, start, end| {
            let day = date(self.zone, hour + HOUR / 2);
            let record = self.demo.entry(day).or_insert_with(|| Day::new(day));
            record.updated_at = at;
            let length = end - start;
            for agent in &agents {
                let variation = u64::from(hash(&format!("{}:{hour}", agent.id)));
                let waiting = length * (1 + variation % 10) / 100;
                let working = length * (20 + variation % 55) / 100;
                let count = working as f64 / HOUR as f64;
                let part = Part {
                    ms: [
                        ("waiting".into(), waiting),
                        ("working".into(), working),
                        ("idle".into(), length - waiting - working),
                    ]
                    .into(),
                    counts: [
                        ("prompts".into(), (count * 6.0).round()),
                        ("toolCalls".into(), (count * 36.0).round()),
                        (
                            "tokensIn".into(),
                            (count * (6_000 + variation % 11_000) as f64).round(),
                        ),
                        (
                            "tokensOut".into(),
                            (count * (1_000 + variation % 3_000) as f64).round(),
                        ),
                    ]
                    .into(),
                };
                if let Some(name) = rooms.get(agent.room.as_str()) {
                    *upsert(&mut record.rooms, &agent.room) = (*name).to_owned();
                }
                if let Some(account) = accounts.get(agent.account.as_str()) {
                    upsert(&mut record.accounts, &agent.account).clone_from(account);
                }
                let bucket = record.hour(hour);
                bucket.part.add(&part);
                bucket.wait_wall_ms = bucket.wait_wall_ms.max(waiting);
                bucket
                    .agents
                    .push((agent.key.clone(), agent.room.clone(), agent.account.clone()));
                upsert(&mut bucket.rooms, &agent.room).add(&part);
                upsert(&mut bucket.accounts, &agent.account).add(&part);
                if waiting >= 3_000 {
                    record.waits.push(Wait {
                        agent_id: agent.id.clone(),
                        agent_name: agent.name.clone(),
                        room_id: agent.room.clone(),
                        account: agent.account.clone(),
                        start,
                        end: start + waiting,
                        reason: "approve a permission".into(),
                        open: false,
                    });
                }
            }
        });
    }

    fn count_delta(
        &mut self,
        agent: &Agent,
        at: u64,
        dt: u64,
        room: Option<&str>,
        account: Option<&Value>,
    ) {
        let key = (agent.id.clone(), agent.key.clone());
        let fresh = agent.started >= self.started
            && (agent.key.starts_with("s:")
                || ["toolCalls", "tokensIn", "tokensOut"]
                    .iter()
                    .all(|key| agent.count.get(*key).is_none_or(|value| *value == 0.0)));
        let baseline = self.baselines.entry(key).or_insert_with(|| Baseline {
            high: if fresh {
                Counts::new()
            } else {
                agent.count.clone()
            },
            tasks_done: if fresh { 0 } else { agent.tasks_done },
            seen_at: at,
            settle_until: if fresh {
                0
            } else {
                (self.started + 90_000).max(at + 20_000)
            },
            prompts: Default::default(),
            cost_known: fresh || agent.count.contains_key("costUSD"),
        });
        baseline.seen_at = at;
        let mut by_hour = BTreeMap::<u64, Counts>::new();
        for (id, timestamp) in &agent.prompts {
            if *timestamp < self.started || baseline.prompts.contains(id) {
                continue;
            }
            baseline.prompts.push_back(id.clone());
            if baseline.prompts.len() > 64 {
                baseline.prompts.pop_front();
            }
            let hour = (*timestamp).min(at) / HOUR * HOUR;
            *by_hour
                .entry(hour)
                .or_default()
                .entry("prompts".into())
                .or_default() += 1.0;
        }
        let mut delta = Counts::new();
        let mut jump = false;
        for (field, limit) in [
            ("toolCalls", 60.0),
            ("tokensIn", 5_000_000.0),
            ("tokensOut", 500_000.0),
            ("costUSD", 50.0),
        ] {
            let Some(&current) = agent.count.get(field) else {
                continue;
            };
            let high = baseline.high.entry(field.to_owned()).or_default();
            if field == "costUSD" && !baseline.cost_known {
                baseline.cost_known = true;
                *high = high.max(current);
            }
            let change = (current - *high).max(0.0);
            *high = high.max(current);
            jump |= change > limit;
            if change > 0.0 {
                delta.insert(field.to_owned(), change);
            }
        }
        let done = agent.tasks_done.saturating_sub(baseline.tasks_done);
        baseline.tasks_done = agent.tasks_done;
        if at >= baseline.settle_until && !(dt <= JUMP_WINDOW && jump) {
            if done > 0 {
                delta.insert("tasksDone".into(), done as f64);
            }
            by_hour.entry(at / HOUR * HOUR).or_default().extend(delta);
        }
        for (hour, counts) in by_hour.into_iter().filter(|(_, counts)| !counts.is_empty()) {
            let day = date(self.zone, hour);
            let record = if agent.id.starts_with("demo:") {
                self.demo.entry(day).or_insert_with(|| Day::new(day))
            } else {
                self.dirty.insert(day);
                self.real.entry(day).or_insert_with(|| Day::new(day))
            };
            record.updated_at = at;
            if let Some(name) = room {
                *upsert(&mut record.rooms, &agent.room) = name.to_owned();
            }
            if let Some(meta) = account {
                *upsert(&mut record.accounts, &agent.account) =
                    select(meta, &["name", "color", "short"]);
            }
            let bucket = record.hour(hour);
            if !bucket.agents.iter().any(|(id, _, _)| id == &agent.key) {
                bucket
                    .agents
                    .push((agent.key.clone(), agent.room.clone(), agent.account.clone()));
            }
            let part = Part {
                ms: Times::new(),
                counts,
            };
            bucket.part.add(&part);
            upsert(&mut bucket.rooms, &agent.room).add(&part);
            upsert(&mut bucket.accounts, &agent.account).add(&part);
        }
    }

    fn save_wait(&mut self, wait: Wait) {
        if wait.end.saturating_sub(wait.start) < 3000 {
            return;
        }
        let day = date(self.zone, wait.start);
        let record = if wait.agent_id.starts_with("demo:") {
            self.demo.entry(day).or_insert_with(|| Day::new(day))
        } else {
            self.dirty.insert(day);
            self.real.entry(day).or_insert_with(|| Day::new(day))
        };
        record.waits.push(wait);
        if record.waits.len() > 1000 {
            record.waits.remove(0);
        }
    }

    pub(crate) fn flush(&mut self, at: u64) {
        self.saved = at;
        let root = &self.dir;
        let today = date(self.zone, at);
        if self.retention_day != Some(today) {
            let cutoff = today - chrono::Days::new(RETENTION);
            self.real.retain(|day, _| *day >= cutoff);
            for entry in fs::read_dir(root)
                .into_iter()
                .flatten()
                .filter_map(Result::ok)
            {
                let path = entry.path();
                if path.extension().is_some_and(|ext| ext == "json")
                    && path
                        .file_stem()
                        .and_then(|name| name.to_str())
                        .and_then(parse_date)
                        .is_some_and(|day| day < cutoff)
                    && entry.file_type().is_ok_and(|kind| kind.is_file())
                {
                    let _ = fs::remove_file(path);
                }
            }
            self.retention_day = Some(today);
        }
        self.dirty.retain(|day| {
            let Some(record) = self.real.get(day) else {
                return false;
            };
            let mut value = match serde_json::to_value(record) {
                Ok(value) => value,
                Err(_) => return true,
            };
            if let Some(waits) = value["waits"].as_array_mut() {
                waits.extend(
                    self.waits
                        .values()
                        .filter(|wait| {
                            !wait.agent_id.starts_with("demo:")
                                && date(self.zone, wait.start) == *day
                        })
                        .filter_map(|wait| serde_json::to_value(wait).ok()),
                );
            }
            atomic_json(&root.join(format!("{day}.json")), &value).is_err()
        });
    }

    fn summary(&self, zone: Tz, day: NaiveDate, start: u64, end: u64, is_demo: bool) -> Value {
        let records = if is_demo { &self.demo } else { &self.real };
        let open = self.waits.values().filter(|wait| wait.agent_id.starts_with("demo:") == is_demo);
        report::summarize(records.values(), open, report::Window { zone, day, start, end, at: now() })
    }
}

pub use session::activity as session_activity;

fn upsert<'a, T: Default>(items: &'a mut Vec<(String, T)>, id: &str) -> &'a mut T {
    if let Some(index) = items.iter().position(|(key, _)| key == id) {
        return &mut items[index].1;
    }
    items.push((id.to_owned(), T::default()));
    &mut items.last_mut().expect("added item").1
}

fn for_each_hour(mut start: u64, end: u64, mut callback: impl FnMut(u64, u64, u64)) {
    while start < end {
        let hour = start / HOUR * HOUR;
        let next = (hour + HOUR).min(end);
        callback(hour, start, next);
        start = next;
    }
}

fn datetime(zone: Tz, at: u64) -> DateTime<Tz> {
    zone.timestamp_millis_opt(at.min(i64::MAX as u64) as i64)
        .single()
        .unwrap_or_else(|| zone.timestamp_millis_opt(0).single().expect("epoch"))
}

fn date(zone: Tz, at: u64) -> NaiveDate {
    datetime(zone, at).date_naive()
}

fn parse_date(input: &str) -> Option<NaiveDate> {
    if input.len() != 10 || input < "2000-01-01" {
        return None;
    }
    NaiveDate::parse_from_str(input, "%Y-%m-%d")
        .ok()
        .filter(|day| day.to_string() == input)
}

fn midnight(zone: Tz, day: NaiveDate) -> Option<u64> {
    (0..24).find_map(|hour| {
        let time = day.and_hms_opt(hour, 0, 0)?;
        u64::try_from(
            zone.from_local_datetime(&time)
                .earliest()?
                .timestamp_millis(),
        )
        .ok()
    })
}

#[derive(Deserialize)]
pub struct StatsQuery {
    tz: Option<String>,
    day: Option<String>,
    source: Option<String>,
}

pub async fn day(State(state): State<Arc<App>>, Query(query): Query<StatsQuery>) -> ApiResult {
    let demo_available = state.office.lock().expect("office lock").demo.is_some();
    let stats = state.stats.lock().expect("stats lock");
    let zone = query
        .tz
        .as_deref()
        .map(str::parse::<Tz>)
        .transpose()
        .map_err(|_| bad_input())?
        .unwrap_or(stats.zone);
    let at = now();
    let today = date(zone, at);
    let day = query
        .day
        .as_deref()
        .map(|d| parse_date(d).ok_or_else(bad_input))
        .transpose()?
        .unwrap_or(today);
    if day > today {
        return Err(bad_input());
    }
    if today.signed_duration_since(day).num_days() > RETENTION as i64 {
        return Err(not_found());
    }
    let source = query
        .source
        .as_deref()
        .unwrap_or(if demo_available && day == today {
            "demo"
        } else {
            "real"
        });
    let is_demo = match source {
        "demo" if demo_available => true,
        "demo" => return Err(not_found()),
        "real" => false,
        _ => return Err(bad_input()),
    };
    let start = midnight(zone, day).ok_or_else(not_found)?;
    let end = midnight(zone, day.succ_opt().ok_or_else(bad_input)?).ok_or_else(not_found)?;
    let book = if is_demo { &stats.demo } else { &stats.real };
    if day != today
        && !book
            .values()
            .flat_map(|d| &d.hours)
            .any(|hour| (start..end).contains(&(hour.t + HOUR / 2)))
    {
        return Err(not_found());
    }
    Ok(Json(
        json!({"source":source,"demoAvailable":demo_available,"today":today.to_string(),"serverTime":at,
        "stats":stats.summary(zone,day,start,end,is_demo)}),
    ))
}

pub async fn days(State(state): State<Arc<App>>, Query(query): Query<StatsQuery>) -> ApiResult {
    let demo_available = state.office.lock().expect("office lock").demo.is_some();
    let stats = state.stats.lock().expect("stats lock");
    let zone = query
        .tz
        .as_deref()
        .map(str::parse::<Tz>)
        .transpose()
        .map_err(|_| bad_input())?
        .unwrap_or(stats.zone);
    let today = date(zone, now());
    let list = |book: &BTreeMap<NaiveDate, Day>| {
        let mut days: BTreeSet<_> = book
            .values()
            .flat_map(|d| &d.hours)
            .map(|h| date(zone, h.t + HOUR / 2))
            .filter(|day| {
                *day <= today && today.signed_duration_since(*day).num_days() <= RETENTION as i64
            })
            .collect();
        days.insert(today);
        days.into_iter()
            .rev()
            .map(|date| date.to_string())
            .collect::<Vec<_>>()
    };
    let mut value = json!({"tz":zone.name(),"today":today.to_string(),"demoAvailable":demo_available,"days":list(&stats.real)});
    if demo_available {
        value["demoDays"] = json!(list(&stats.demo));
    }
    Ok(Json(value))
}
