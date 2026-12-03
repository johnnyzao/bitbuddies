use super::{Day, HOUR, Stats, datetime};
use crate::{
    api::{ApiResult, App, bad_input, not_found},
    office::str_at,
};
use axum::{Json, extract::{Path, Query, State}};
use chrono::Timelike;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::sync::Arc;

const MAX_SESSIONS_PER_HOUR: usize = 256;
const STATUS: [&str; 4] = ["working", "waiting", "shell", "idle"];

#[derive(Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub(super) struct SessionKey(String, String);

impl SessionKey {
    pub(super) fn of(account: &str, session: &str) -> Self {
        Self(account.into(), session.into())
    }
}

#[derive(Serialize, Deserialize)]
pub(super) struct SessionTime(SessionKey, [u64; 4]);

pub(super) fn add(entries: &mut Vec<SessionTime>, key: &SessionKey, status: &str, ms: u64) {
    let Some(slot) = STATUS.iter().position(|&label| label == status) else { return };
    let index = if let Some(index) = entries.iter().position(|record| &record.0 == key) {
        index
    } else if entries.len() < MAX_SESSIONS_PER_HOUR {
        entries.push(SessionTime(key.clone(), [0; 4]));
        entries.len() - 1
    } else {
        return;
    };
    let values = &mut entries[index].1;
    values[slot] += ms.min(HOUR.saturating_sub(values.iter().copied().fold(0, u64::saturating_add)));
}

fn plot<'a>(stats: &Stats, days: impl Iterator<Item = &'a Day>, scope: &SessionKey) -> Value {
    let mut measurements: Vec<_> = days.flat_map(|day| &day.hours).filter_map(|hour| {
        let session = hour.session_times.iter().find(|row| &row.0 == scope)?;
        let total = session.1.into_iter().fold(0, u64::saturating_add);
        if total == 0 || total > HOUR { return None }
        let time: std::collections::BTreeMap<_, _> = STATUS.into_iter().zip(session.1).collect();
        Some((hour.t, time))
    }).collect();
    measurements.sort_unstable_by_key(|(time, _)| *time);
    let hours: Vec<_> = measurements.into_iter().map(|(at, ms)| {
        let from = datetime(stats.zone, at);
        let to = datetime(stats.zone, at + HOUR);
        let clock = |value: chrono::DateTime<_>| format!("{:02}:{:02}", value.hour(), value.minute());
        let day = from.date_naive().to_string();
        json!({"at":at,"from":clock(from),"to":clock(to),"day":day,"ms":ms})
    }).collect();
    json!({"hours":hours})
}

#[derive(Deserialize)]
pub struct SessionQuery {
    session: String,
}

pub async fn activity(State(state): State<Arc<App>>, Path(id): Path<String>, Query(query): Query<SessionQuery>) -> ApiResult {
    if id.is_empty() || id.len() > 512 || query.session.is_empty() || query.session.len() > 256 {
        return Err(bad_input());
    }
    // Accounts and session ownership come from the agent currently in this office, never from a query parameter.
    let (scope, demo) = {
        let office = state.office.lock().expect("office lock");
        let agent = office.agent(&id).filter(|agent| agent["sessionId"].as_str() == Some(query.session.as_str())).ok_or_else(not_found)?;
        let account = str_at(agent, "account");
        let key = if agent["kind"] == "sub" { format!("s:{id}") } else { format!("m:{}", query.session) };
        (SessionKey::of(account, &key), id.starts_with("demo:") && account.starts_with("demo:"))
    };
    let stats = state.stats.lock().expect("stats lock");
    let records = if demo { &stats.demo } else { &stats.real };
    Ok(Json(plot(&stats, records.values(), &scope)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_session_time_scoped_and_caps_each_hour() {
        let left = SessionKey::of("claude-a", "m:id");
        let right = SessionKey::of("claude-b", "m:id");
        let mut rows = vec![];
        add(&mut rows, &left, "working", 900);
        add(&mut rows, &right, "idle", 1100);
        add(&mut rows, &left, "waiting", HOUR);
        assert_eq!(rows[0].1, [900, HOUR - 900, 0, 0]);
        assert_eq!(rows[1].1, [0, 0, 0, 1100]);
    }

    #[test]
    fn reads_old_hours_without_inventing_session_times() {
        let row: super::super::Hour = serde_json::from_value(json!({"t":0,"ms":{"working":60000},"counts":{},"agents":[["m:id","room","account"]]})).unwrap();
        assert!(row.session_times.is_empty());
        assert!(serde_json::to_value(row).unwrap().get("sessionTimes").is_none());
    }
}
