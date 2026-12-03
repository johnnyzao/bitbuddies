use std::collections::{HashMap, HashSet};

use serde_json::Value;

use super::room_path;
use crate::{config::Provider, sources::Session};

pub(super) struct DeskRecord<'a> {
    pub session: &'a Session,
    pub agent: &'a str,
    pub room: String,
}

/// A snapshot's roster uses the session identity, the reported agent ID and the
/// room address for different lookups. Keep them separate to avoid cross-account aliases.
pub(super) struct ProjectionRoster<'a> {
    pub ordered: Vec<DeskRecord<'a>>,
    available_parents: HashSet<&'a str>,
    room_characters: HashMap<String, &'a str>,
    waiting_children: HashSet<(&'a str, &'a str)>,
}

impl<'a> ProjectionRoster<'a> {
    pub fn from_reports<'pref>(
        reports: &'a [Session],
        names: &Value,
        now: u64,
        room_character: impl Fn(&str) -> &'pref Value,
    ) -> Self {
        let mut ordered = Vec::new();
        let mut available_parents = HashSet::new();
        let mut waiting_children = HashSet::new();
        for session in reports {
            if session.data.parent.is_some() && session.data.waiting_shell(now) {
                waiting_children.insert((session.account.as_str(), session.id.as_str()));
            }
            let Some(agent) = session.agent.as_deref() else {
                continue;
            };
            if !matches!(session.data.status, "done" | "offline") {
                available_parents.insert(agent);
            }
            ordered.push(DeskRecord {
                session,
                agent,
                room: room_path(session.display_cwd()),
            });
        }
        ordered.sort_unstable_by_key(|row| row.agent);

        let primary = ordered
            .iter()
            .filter(|row| row.session.data.parent.is_none());
        let confirmed: HashSet<_> = primary
            .clone()
            .map(|row| (row.room.as_str(), row.session.id.as_str()))
            .collect();
        let mut room_characters = HashMap::new();
        for row in primary {
            if room_characters.contains_key(&row.room) {
                continue;
            }
            let saved = room_character(&row.room);
            if !saved["name"].is_string() {
                continue;
            }
            let session_id = row.session.id.as_str();
            let can_claim = match saved["owner"].as_str() {
                None => true,
                Some(owner) if owner == session_id => true,
                Some(owner) => {
                    !confirmed.contains(&(row.room.as_str(), owner))
                        && names.get(session_id).is_none()
                }
            };
            if can_claim {
                room_characters.insert(row.room.clone(), row.agent);
            }
        }
        Self {
            ordered,
            available_parents,
            room_characters,
            waiting_children,
        }
    }

    fn parent_present(&self, account: &str, parent: &str) -> bool {
        self.available_parents
            .contains(format!("{account}:{parent}").as_str())
    }

    /// Admit a report before projecting the JSON. Old snapshot presence only
    /// matters to a finishing Codex child, not to total shell or quota counts.
    pub(super) fn placement(
        &self,
        row: &DeskRecord<'_>,
        retained: bool,
        now: u64,
    ) -> Option<&'static str> {
        if row.room.is_empty() {
            return None;
        }
        let mut status = row.session.data.status;
        if let (Provider::Codex, Some(parent)) =
            (row.session.provider, row.session.data.parent.as_deref())
        {
            if !self.parent_present(&row.session.account, parent) {
                return None;
            }
            if matches!(status, "done" | "idle") {
                return (retained && now.saturating_sub(row.session.data.status_since) < 25_000)
                    .then_some("done");
            }
        }
        if status.is_empty() {
            status = "idle";
        }
        if status == "idle"
            && (row.session.data.waiting_shell(now) || self.inherit_shell_wait(row.session))
        {
            status = "shell";
        }
        Some(status)
    }

    pub fn represents_room(&self, row: &DeskRecord<'a>) -> bool {
        self.room_characters.get(&row.room) == Some(&row.agent)
    }

    fn inherit_shell_wait(&self, session: &Session) -> bool {
        session.data.registry_status == Some("idle")
            && self
                .waiting_children
                .contains(&(session.account.as_str(), session.id.as_str()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sources::Transcript;
    use serde_json::json;

    fn report(
        agent: &str,
        id: &str,
        cwd: &str,
        parent: Option<&str>,
        status: &'static str,
    ) -> Session {
        let mut data = Transcript::default();
        data.cwd = cwd.into();
        data.parent = parent.map(str::to_owned);
        data.status = status;
        Session {
            account: "work".into(),
            provider: Provider::Codex,
            id: id.into(),
            agent: Some(agent.into()),
            file: None,
            size: 0,
            data,
        }
    }

    #[test]
    fn prefers_a_saved_primary_in_the_same_room_and_falls_back_in_agent_order() {
        let a = report("work:a", "a", "/project", None, "working");
        let b = report("work:b", "b", "/project", None, "done");
        let c = report("work:c", "c", "/project", Some("a"), "working");
        let saved = json!({"name":"Workshop","owner":"b"});
        let names = json!({});
        let entries = [c, b, a];
        let roster = ProjectionRoster::from_reports(&entries, &names, 100, |_| &saved);
        assert_eq!(
            roster
                .ordered
                .iter()
                .map(|row| row.agent)
                .collect::<Vec<_>>(),
            ["work:a", "work:b", "work:c"]
        );
        assert_eq!(
            roster
                .ordered
                .iter()
                .filter(|row| roster.represents_room(row))
                .map(|row| row.agent)
                .collect::<Vec<_>>(),
            ["work:b"]
        );
        assert!(roster.parent_present("work", "a"));
        assert!(!roster.parent_present("work", "b"));
        assert!(!roster.parent_present("personal", "a"));

        let moved = report("work:b", "b", "/elsewhere", None, "working");
        let named = json!({"a":{"name":"Private label"}});
        let unlabelled = report("work:d", "d", "/project", None, "working");
        let next = [moved, unlabelled, entries[2].clone()];
        let roster = ProjectionRoster::from_reports(&next, &named, 100, |room| {
            if room == "/project" {
                &saved
            } else {
                &Value::Null
            }
        });
        assert!(roster.represents_room(&roster.ordered[2]));
        assert!(!roster.represents_room(&roster.ordered[0]));
    }
    #[test]
    fn child_waits_for_its_account_parent_and_only_a_known_child_can_finish() {
        let a = report("work:a", "a", "/project", None, "working");
        let mut b = report("work:b", "b", "/project", Some("a"), "idle");
        b.data.status_since = 500;
        let mut c = report("other:c", "c", "/project", Some("a"), "working");
        c.account = "other".into();
        let mut d = report("gemini:d", "d", "/project", None, "waiting");
        d.provider = Provider::Antigravity;
        let mut e = report("claude:e", "e", "/project", Some("gone"), "done");
        e.provider = Provider::Claude;
        let reports = [b, a, c, d, e];
        let roster = ProjectionRoster::from_reports(&reports, &Value::Null, 500, |_| &Value::Null);
        let row = |id| roster.ordered.iter().find(|row| row.agent == id).unwrap();
        assert_eq!(roster.placement(row("work:b"), false, 500), None);
        assert_eq!(roster.placement(row("work:b"), true, 25_499), Some("done"));
        assert_eq!(roster.placement(row("work:b"), true, 25_500), None);
        assert_eq!(roster.placement(row("other:c"), false, 500), None);
        assert_eq!(
            roster.placement(row("gemini:d"), false, 500),
            Some("waiting")
        );
        assert_eq!(roster.placement(row("claude:e"), false, 500), Some("done"));
    }
}
