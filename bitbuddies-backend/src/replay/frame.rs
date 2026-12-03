use serde::Serialize;
use serde_json::{Map, Value, json};
use std::collections::{BTreeMap, BTreeSet};

const ROOM: &[&str] = &["id", "name", "path", "slot", "seed", "createdAt"];
const ACTOR: &[&str] = &[
    "id",
    "kind",
    "provider",
    "parentId",
    "roomId",
    "name",
    "look",
    "role",
    "account",
    "status",
    "statusSince",
    "startedAt",
    "waitingFor",
    "seed",
    "parts",
    "title",
    "background",
];
const ACTIVITY: &[&str] = &["kind", "icon", "text", "at", "tool", "error"];
const PROCESS: &[&str] = &["id", "label", "startedAt", "background", "kind"];
const PROFILE: &[&str] = &[
    "id",
    "provider",
    "short",
    "name",
    "color",
    "plan",
    "sessions",
    "usageStatus",
];
const QUOTA: &[&str] = &["fiveHour", "sevenDay", "source", "noQuota"];

/// Replay is a separate allowlisted projection, never a copy of the full snapshot.
#[derive(Default, Serialize)]
pub(super) struct RecordedFrame {
    rooms: Vec<Value>,
    agents: Vec<Value>,
    accounts: Vec<Value>,
}

impl RecordedFrame {
    pub(super) fn capture(snapshot: &Value) -> Self {
        let project = |category: &str, compact: fn(&Value) -> Value| {
            snapshot[category]
                .as_array()
                .into_iter()
                .flatten()
                .map(compact)
                .collect()
        };
        Self {
            rooms: project("rooms", |room| Value::Object(with_identity(room, ROOM))),
            agents: project("agents", actor),
            accounts: project("accounts", account),
        }
    }

    pub(super) fn keyframe(&self, spacing: u64, boot: bool) -> Value {
        let mut frame = json!(self);
        frame["v"] = json!(1);
        frame["every"] = json!(spacing);
        if boot {
            frame["boot"] = json!(true);
        }
        frame
    }

    pub(super) fn changes(&self, next: &Self) -> Option<Value> {
        let mut changes = Map::new();
        for (name, left, right, partial) in [
            ("rooms", &self.rooms, &next.rooms, false),
            ("agents", &self.agents, &next.agents, true),
            ("accounts", &self.accounts, &next.accounts, false),
        ] {
            let entries = compare(left, right, partial);
            if !entries.is_empty() {
                changes.insert(name.to_owned(), Value::Array(entries));
            }
        }
        (!changes.is_empty()).then_some(Value::Object(changes))
    }
}

fn project(value: &Value, fields: &[&str]) -> Map<String, Value> {
    fields
        .iter()
        .filter_map(|&key| value.get(key).map(|child| (key.to_owned(), child.clone())))
        .collect()
}

fn with_identity(value: &Value, fields: &[&str]) -> Map<String, Value> {
    let mut out = project(value, fields);
    if identifier(value).starts_with("demo:") {
        out.insert("demo".into(), Value::Bool(true));
    }
    out
}

fn shorten(fields: &mut Map<String, Value>, key: &str, limit: usize) {
    let text = fields.get(key).and_then(Value::as_str);
    if let Some(text) = text {
        let mut chars = text.char_indices();
        if let Some(start) = chars.nth(limit - 1).map(|(index, _)| index)
            && chars.next().is_some()
        {
            let truncated = format!("{}…", &text[..start]);
            fields.insert(key.into(), Value::String(truncated));
        }
    }
}

fn actor(value: &Value) -> Value {
    let mut out = with_identity(value, ACTOR);
    shorten(&mut out, "title", 160);
    if let Some(data) = value.get("activity") {
        let mut entry = project(data, ACTIVITY);
        shorten(&mut entry, "text", 120);
        out.insert("activity".into(), Value::Object(entry));
    }
    if let Some(shells) = value["shells"].as_array() {
        let processes = shells
            .iter()
            .map(|shell| {
                let mut entry = project(shell, PROCESS);
                shorten(&mut entry, "label", 120);
                Value::Object(entry)
            })
            .collect();
        out.insert("shells".into(), Value::Array(processes));
    }
    Value::Object(out)
}

fn account(value: &Value) -> Value {
    let mut out = with_identity(value, PROFILE);
    if let Some(data) = value.get("usage") {
        out.insert("usage".into(), Value::Object(project(data, QUOTA)));
    }
    Value::Object(out)
}

fn identifier(value: &Value) -> &str {
    value.get("id").and_then(Value::as_str).unwrap_or_default()
}

#[derive(Default)]
struct Versions<'a> {
    recorded: Option<&'a Value>,
    observed: Option<&'a Value>,
}

impl Versions<'_> {
    fn emit(&self, id: &str, partial: bool) -> Option<Value> {
        match (self.recorded, self.observed) {
            (None, None) => None,
            (Some(_), None) => Some(json!([id, null])),
            (None, Some(entry)) => Some(json!([id, entry])),
            (Some(previous), Some(entry)) if previous == entry => None,
            (Some(previous), Some(entry)) if partial => {
                Some(json!([id, field_patch(previous, entry)]))
            }
            (_, Some(entry)) => Some(json!([id, entry])),
        }
    }
}

fn compare(before: &[Value], after: &[Value], partial: bool) -> Vec<Value> {
    // Both sides of an ID occupy one slot. Later duplicates take precedence
    // within either snapshot, but never erase the other side of the change.
    let mut changes = BTreeMap::<&str, Versions<'_>>::new();
    for item in before {
        changes.entry(identifier(item)).or_default().recorded = Some(item);
    }
    for item in after {
        changes.entry(identifier(item)).or_default().observed = Some(item);
    }
    changes
        .into_iter()
        .filter_map(|(id, versions)| versions.emit(id, partial))
        .collect()
}

fn field_patch(old: &Value, next: &Value) -> Map<String, Value> {
    // The v1 reader treats a null entry as removal. Keep that wire operation
    // distinct from a missing edit, including when a field is explicitly null.
    let fields = [old, next]
        .into_iter()
        .filter_map(Value::as_object)
        .flat_map(Map::keys)
        .collect::<BTreeSet<_>>();
    fields
        .into_iter()
        .filter_map(|field| {
            let incoming = next.get(field);
            (old.get(field) != incoming)
                .then(|| (field.clone(), incoming.cloned().unwrap_or(Value::Null)))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn removes_private_fields_before_recording_and_shortens_by_unicode_scalar() {
        let safe = RecordedFrame::capture(&json!({
            "agents": [{
                "id": "demo:a", "name": "A", "title": "á".repeat(161), "sessionId": "private",
                "activity": {"text": "é".repeat(120), "transcript": "private"},
                "shells": [{"id":"s","label":"ç".repeat(121),"command":"private"}],
            }],
            "rooms": [{"id":"demo:r","name":"R","credentials":"private"}],
            "accounts": [{"id":"q","usage":{"source":"local","token":"private"}}],
        }));
        let frame = safe.keyframe(300_000, true);
        assert_eq!(frame["agents"][0]["demo"], true);
        assert_eq!(frame["agents"][0]["title"], format!("{}…", "á".repeat(159)));
        assert_eq!(frame["agents"][0]["activity"]["text"], "é".repeat(120));
        assert_eq!(
            frame["agents"][0]["shells"][0]["label"],
            format!("{}…", "ç".repeat(119))
        );
        assert!(!frame.to_string().contains("private"));
    }

    #[test]
    fn keeps_an_explicit_account_badge_in_the_v1_recording() {
        let safe = RecordedFrame::capture(&json!({
            "accounts":[{"id":"historical","color":"#f08a3c"}]
        }));
        let line = safe.keyframe(300_000, false);
        assert_eq!(line["v"], 1);
        assert_eq!(line["accounts"][0]["color"], "#f08a3c");
    }

    #[test]
    fn writes_sorted_changes_and_preserves_partial_agent_updates() {
        let before = RecordedFrame::capture(&json!({
            "agents":[{"id":"z","name":"Z"},{"id":"a","name":"A","title":"old"}],
            "accounts":[{"id":"q","plan":"pro","name":"Account"}],
        }));
        let after = RecordedFrame::capture(&json!({
            "agents":[{"id":"g","name":"G"},{"id":"a","name":"A","status":"working"}],
            "accounts":[{"id":"q","name":"Account"}],
        }));
        let changes = before.changes(&after).unwrap();
        assert_eq!(
            changes,
            json!({
                "accounts":[["q",{"id":"q","name":"Account"}]],
                "agents":[["a",{"status":"working","title":null}],["g",{"id":"g","name":"G"}],["z",null]]
            })
        );
        assert!(after.changes(&after).is_none());
    }

    #[test]
    fn merges_duplicate_ids_and_distinguishes_unchanged_nulls_from_removals() {
        let before = [
            json!({"id":"a","label":"obsolete"}),
            json!({"id":"a","activity":{"text":"before"},"title":null,"waitingFor":"input"}),
            json!({"id":"z","status":"working"}),
        ];
        let after = [
            json!({"id":"a","status":"idle"}),
            json!({"id":"b","name":"new"}),
            json!({"id":"a","activity":{"text":"after"},"title":null}),
        ];
        assert_eq!(
            compare(&before, &after, true),
            vec![
                json!(["a", {"activity":{"text":"after"}, "waitingFor":null}]),
                json!(["b", {"id":"b","name":"new"}]),
                json!(["z", null]),
            ]
        );
        assert_eq!(compare(&before, &after, false)[0], json!(["a", after[2]]));
    }
}
