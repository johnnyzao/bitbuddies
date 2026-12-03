use super::{COUNTS, Day, HOUR, Hour, Part, STATES, Times, Wait, datetime};
use crate::office::str_at;
use chrono::{NaiveDate, Timelike};
use chrono_tz::Tz;
use serde_json::{Value, json};
use std::{
    cmp::Reverse,
    collections::{BTreeMap, BTreeSet},
};

#[derive(Clone, Copy)]
pub(super) struct Window {
    pub zone: Tz,
    pub day: NaiveDate,
    pub start: u64,
    pub end: u64,
    pub at: u64,
}

impl Window {
    fn includes(&self, stamp: u64) -> bool {
        stamp
            .checked_add(HOUR / 2)
            .is_some_and(|center| center >= self.start && center < self.end)
    }

    fn chart_starts(self) -> impl Iterator<Item = u64> {
        let floor = self.start / HOUR * HOUR;
        // A stored UTC hour belongs to the civil day that contains its center.
        // For the chart, turn that rule into bounds on the UTC grid up front.
        let head = if self.start - floor > HOUR / 2 {
            floor.saturating_add(HOUR)
        } else {
            floor
        };
        (head..self.end.saturating_sub(HOUR / 2)).step_by(HOUR as usize)
    }

    fn clip(&self, mut wait: Wait) -> Option<Wait> {
        wait.start = wait.start.max(self.start);
        wait.end = wait.end.min(self.end);
        (wait.end.saturating_sub(wait.start) >= 3_000).then_some(wait)
    }
}

#[derive(Default)]
struct Measurements {
    usage: Part,
    sessions: BTreeSet<String>,
    had_hours: bool,
    waits: usize,
    longest: u64,
}

impl Measurements {
    fn sample(&mut self, data: &Part) {
        self.usage.add(data);
        self.had_hours = true;
    }

    fn waited(&mut self, duration: u64) {
        self.waits += 1;
        self.longest = self.longest.max(duration);
    }

    fn view(self) -> Value {
        let mut counts: BTreeMap<String, f64> =
            COUNTS.iter().map(|&key| (key.to_owned(), 0.0)).collect();
        let times = with_known_states(&self.usage);
        counts.extend(self.usage.counts);
        let cost = counts.entry("costUSD".into()).or_default();
        *cost = (*cost * 10_000.0).round() / 10_000.0;
        let (mut main, mut sub) = (0, 0);
        for id in self.sessions {
            if id.starts_with("m:") {
                main += 1;
            }
            if id.starts_with("s:") {
                sub += 1;
            }
        }
        json!({"ms":times,"counts":counts,"sessions":main,"subagents":sub,"waits":self.waits,"longestWaitMs":self.longest})
    }
}

fn with_known_states(part: &Part) -> Times {
    let mut time = part.ms.clone();
    for &state in STATES {
        time.entry(state.into()).or_default();
    }
    time
}

#[derive(Default)]
struct Fold {
    total: Measurements,
    groups: BTreeMap<(Scope, String), Measurements>,
    hours: BTreeMap<u64, Part>,
    project_hours: BTreeMap<u64, BTreeMap<String, Part>>,
    updated: u64,
    waiting: u64,
}

#[derive(Clone, Copy, Eq, Ord, PartialEq, PartialOrd)]
enum Scope {
    Project,
    Account,
}

impl Scope {
    fn order_metric(self) -> &'static str {
        match self {
            Self::Project => "waiting",
            Self::Account => "working",
        }
    }
}

impl Fold {
    fn cell(&mut self, scope: Scope, id: &str) -> &mut Measurements {
        self.groups.entry((scope, id.to_owned())).or_default()
    }

    fn hour(&mut self, bucket: &Hour, recorded: u64) {
        self.updated = self.updated.max(recorded);
        self.waiting += bucket.wait_wall_ms;
        self.total.sample(&bucket.part);
        self.hours.entry(bucket.t).or_default().add(&bucket.part);
        for (id, part) in &bucket.rooms {
            self.project_hours.entry(bucket.t).or_default().entry(id.clone()).or_default().add(part);
        }
        for (scope, samples) in [(Scope::Project, &bucket.rooms), (Scope::Account, &bucket.accounts)] {
            for (id, part) in samples {
                self.cell(scope, id).sample(part);
            }
        }
        for (session, room, account) in &bucket.agents {
            self.total.sessions.insert(session.clone());
            for (scope, id) in [(Scope::Project, room), (Scope::Account, account)] {
                self.cell(scope, id).sessions.insert(session.clone());
            }
        }
    }

    fn waited(&mut self, entry: &Wait) {
        let time = entry.end - entry.start;
        self.total.waited(time);
        for (scope, id) in [(Scope::Project, &entry.room_id), (Scope::Account, &entry.account)] {
            self.cell(scope, id).waited(time);
        }
    }
}

fn row_groups(
    groups: BTreeMap<(Scope, String), Measurements>,
    projects: &BTreeMap<&str, &str>,
    profiles: &BTreeMap<&str, &Value>,
) -> (Vec<Value>, Vec<Value>) {
    let mut ranked = BTreeMap::<Scope, Vec<_>>::new();
    for ((scope, id), measurements) in groups {
        if !measurements.had_hours {
            continue;
        }
        let time = &measurements.usage.ms;
        let rank = (
            time.get(scope.order_metric()).copied().unwrap_or_default(),
            STATES.iter().filter_map(|&state| time.get(state)).sum::<u64>(),
        );
        let mut row = measurements.view();
        row["id"] = json!(id);
        match scope {
            Scope::Project => row["name"] = json!(room_title(projects, &id)),
            Scope::Account => {
                let info = profiles.get(id.as_str()).copied().unwrap_or(&Value::Null);
                for (field, default) in [("name", id.as_str()), ("short", "?"), ("color", "#8b98b3")] {
                    row[field] = json!(info[field].as_str().unwrap_or(default));
                }
            }
        }
        ranked.entry(scope).or_default().push((rank, row));
    }
    let mut finish = |scope| {
        let mut rows = ranked.remove(&scope).unwrap_or_default();
        rows.sort_by(|(first, a), (second, b)| {
            second.cmp(first).then_with(|| str_at(a, "name").cmp(str_at(b, "name")))
        });
        rows.into_iter().map(|(_, row)| row).collect()
    };
    (finish(Scope::Project), finish(Scope::Account))
}

pub(super) fn summarize<'a>(
    days: impl Iterator<Item = &'a Day>,
    ongoing: impl Iterator<Item = &'a Wait>,
    window: Window,
) -> Value {
    let mut fold = Fold::default();
    let mut projects = BTreeMap::<&str, &str>::new();
    let mut profiles = BTreeMap::<&str, &Value>::new();
    let mut waiting = Vec::new();
    for day in days {
        projects.extend(
            day.rooms
                .iter()
                .map(|(id, name)| (id.as_str(), name.as_str())),
        );
        profiles.extend(day.accounts.iter().map(|(id, data)| (id.as_str(), data)));
        waiting.extend(
            day.waits
                .iter()
                .cloned()
                .filter_map(|wait| window.clip(wait)),
        );
        for hour in day.hours.iter().filter(|hour| window.includes(hour.t)) {
            fold.hour(hour, day.updated_at);
        }
    }
    waiting.extend(ongoing.cloned().filter_map(|wait| window.clip(wait)));
    waiting.sort_by_key(|wait| Reverse(wait.end - wait.start));
    for entry in &waiting {
        fold.waited(entry);
    }
    let Fold {
        total,
        groups,
        hours,
        project_hours,
        updated,
        waiting: wall,
    } = fold;
    let mut totals = total.view();
    totals["waitWallMs"] = json!(wall);

    let (room_rows, accounts) = row_groups(groups, &projects, &profiles);

    let empty = Part::default();
    let by_hour: Vec<_> = window.chart_starts()
        .map(|t| {
            let rooms: BTreeMap<_, _> = project_hours.get(&t).into_iter().flatten()
                .map(|(id, part)| (id, with_known_states(part))).collect();
            json!({"t":t, "hour":datetime(window.zone,t.max(window.start)).hour(),
            "ms":with_known_states(hours.get(&t).unwrap_or(&empty)), "rooms":rooms})
        })
        .collect();
    let reading = |w: &Wait| {
        let mut value = json!({
            "agentId":w.agent_id,"agentName":w.agent_name,"roomId":w.room_id,"account":w.account,
            "roomName":room_title(&projects,&w.room_id),"start":w.start,"end":w.end,"ms":w.end-w.start,
        });
        if !w.reason.is_empty() { value["reason"] = json!(w.reason); }
        if w.open && window.at.saturating_sub(w.end) < 10_000 { value["ongoing"] = json!(true); }
        value
    };
    let waits: Vec<_> = waiting.iter().take(10).map(reading).collect();
    let current_wait = waiting.iter().find(|w| w.open && window.at.saturating_sub(w.end) < 10_000);
    let mut report = json!({"day":window.day.to_string(),"tz":window.zone.name(),"start":window.start,"end":window.end,
        "totals":totals,"rooms":room_rows,"accounts":accounts,"hours":by_hour,"waits":waits});
    if updated != 0 {
        report["updatedAt"] = json!(updated);
    }
    if let Some(wait) = current_wait {
        report["currentWait"] = reading(wait);
    }
    report
}

fn basename(path: &str) -> &str {
    path.rsplit(['/', '\\'])
        .find(|name| !name.is_empty())
        .unwrap_or(path)
}

fn room_title<'a>(names: &BTreeMap<&str, &'a str>, id: &'a str) -> &'a str {
    names.get(id).copied().unwrap_or_else(|| basename(id))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn selects_grid_centers_on_civil_day_boundaries_and_partial_hours() {
        let day = NaiveDate::from_ymd_opt(2026, 12, 1).unwrap();
        for start_offset in [0, HOUR / 4, HOUR / 2, HOUR / 2 + 1, HOUR - 1] {
            for span in [0, 1, HOUR / 2, HOUR, HOUR * 23, HOUR * 25] {
                let start = 10 * HOUR + start_offset;
                let end = start + span;
                let window = Window { zone: Tz::UTC, day, start, end, at: end };
                let expected: Vec<_> = (0..40).map(|offset| offset * HOUR)
                    .filter(|stamp| window.includes(*stamp)).collect();
                assert_eq!(window.chart_starts().collect::<Vec<_>>(), expected);
            }
        }
        let window = Window { zone: Tz::UTC, day, start: 0, end: HOUR, at: HOUR };
        assert!(!window.includes(u64::MAX));
    }

    #[test]
    fn groups_unique_sessions_and_uses_the_same_clipped_wait_for_overall_and_room_rows() {
        let day = NaiveDate::from_ymd_opt(2026, 12, 1).unwrap();
        let mut archive = Day::new(day);
        archive.updated_at = HOUR * 2;
        archive.rooms.push(("/lab".into(), "Laboratory".into()));
        for at in [0, HOUR, HOUR * 2] {
            let hour = archive.hour(at);
            let part = Part {
                ms: [("waiting".into(), 5_000)].into(),
                counts: [("tokensIn".into(), 12.0)].into(),
            };
            hour.part.add(&part);
            hour.wait_wall_ms = 5_000;
            hour.rooms.push(("/lab".into(), part.clone()));
            hour.accounts.push((".claude".into(), part));
            hour.agents
                .push(("m:same-session".into(), "/lab".into(), ".claude".into()));
        }
        let open = Wait {
            agent_id: "agent".into(),
            agent_name: "Ana".into(),
            room_id: "/lab".into(),
            account: ".claude".into(),
            start: HOUR - 10_000,
            end: HOUR + 4_000,
            reason: "Question".into(),
            open: true,
        };
        let value = summarize(
            [&archive].into_iter(),
            [&open].into_iter(),
            Window {
                zone: Tz::UTC,
                day,
                start: HOUR,
                end: HOUR * 3,
                at: HOUR + 4_000,
            },
        );
        assert_eq!(value["totals"]["ms"]["waiting"], 10_000);
        assert_eq!(value["totals"]["waitWallMs"], 10_000);
        assert_eq!(value["totals"]["counts"]["tokensIn"], 24.0);
        assert_eq!(value["totals"]["sessions"], 1);
        assert_eq!(value["rooms"][0]["name"], "Laboratory");
        assert_eq!(value["rooms"][0]["longestWaitMs"], 4_000);
        assert_eq!(value["accounts"][0]["waits"], 1);
        assert_eq!(value["waits"][0]["ongoing"], true);
        assert_eq!(value["waits"][0]["start"], HOUR);
        assert_eq!(value["hours"].as_array().unwrap().len(), 2);
        assert_eq!(value["hours"][0]["rooms"]["/lab"]["waiting"], 5_000);
        assert_eq!(value["hours"][1]["rooms"]["/lab"]["idle"], 0);
        assert_eq!(value["currentWait"], value["waits"][0]);
    }
}
