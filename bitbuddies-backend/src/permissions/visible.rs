use super::{Permission, Permissions};
use crate::office::select;
use serde_json::{Value, json};
use std::collections::{BTreeMap, BTreeSet, btree_map::Entry};

const CARD_FIELDS: &[&str] = &[
    "id",
    "provider",
    "tool",
    "title",
    "text",
    "icon",
    "suggestions",
    "questions",
    "subagent",
    "createdAt",
    "expiresAt",
];
const WATCHER_GRACE: u64 = 3_000;
const RECEIPT_GRACE: u64 = 30_000;

struct FrontOfQueue<'a> {
    first: &'a Permission,
    behind: usize,
}

pub(super) fn project(
    permissions: &mut Permissions,
    agents: &Value,
    at: u64,
    viewers: bool,
) -> BTreeMap<String, Value> {
    let active_sessions: BTreeSet<_> = agents
        .as_array()
        .into_iter()
        .flatten()
        .filter(|model| model["status"] != "offline")
        .filter_map(|model| Some((model["id"].as_str()?, model["sessionId"].as_str()?)))
        .collect();
    let mut by_agent = BTreeMap::new();
    for request in permissions.values().filter(|request| request.is_open()) {
        let pair = (request.agent.as_str(), request.session.as_str());
        let release = match () {
            _ if request.expires <= at => Some("expired"),
            _ if !active_sessions.contains(&pair) => Some("session-ended"),
            _ if !viewers && at.saturating_sub(request.created) > WATCHER_GRACE => {
                Some("unwatched")
            }
            _ => None,
        };
        if let Some(reason) = release {
            request.release(reason);
            continue;
        }
        match by_agent.entry(request.agent.as_str()) {
            Entry::Vacant(slot) => {
                slot.insert(FrontOfQueue {
                    first: request,
                    behind: 0,
                });
            }
            Entry::Occupied(mut slot) => {
                let queue = slot.get_mut();
                if request.created < queue.first.created {
                    queue.first = request;
                }
                queue.behind += 1;
            }
        }
    }
    let cards = by_agent
        .into_iter()
        .map(|(agent, queue)| {
            let mut card = select(&queue.first.info, CARD_FIELDS);
            if card["tool"] == "AskUserQuestion"
                && let Some(id) = queue.first.terminal.as_ref().and_then(|reply| reply.call_id())
            {
                card["questionUseId"] = json!(id);
            }
            if queue.behind != 0 {
                card["queued"] = json!(queue.behind);
            }
            (agent.to_owned(), card)
        })
        .collect();
    permissions.retain(|_, request| {
        request.is_open() || at < request.expires.saturating_add(RECEIPT_GRACE)
    });
    cards
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::sync::watch;

    fn permission(id: &str, agent: &str, session: &str, created: u64, expires: u64) -> Permission {
        Permission {
            agent: agent.into(),
            session: session.into(),
            created,
            expires,
            info: json!({"id":id,"input":"private","title":id}),
            outcome: watch::channel(None).0,
            terminal: None,
            operation: None,
            turn: None,
            decided_at: None,
        }
    }

    #[test]
    fn keeps_only_the_oldest_preview_and_matches_active_agent_session() {
        let mut items = Permissions::from([
            ("a-new".into(), permission("a-new", "a", "s", 700, 900)),
            ("expired".into(), permission("expired", "a", "s", 200, 450)),
            ("wrong".into(), permission("wrong", "a", "prior", 100, 900)),
            ("z-old".into(), permission("z-old", "a", "s", 310, 900)),
        ]);
        let snapshots = json!([{"id":"a","sessionId":"s","status":"waiting"}]);
        let visible = project(&mut items, &snapshots, 800, true);
        assert_eq!(
            visible["a"],
            json!({"id":"z-old","title":"z-old","queued":1})
        );
        assert_eq!(
            items["wrong"].outcome.borrow().as_ref().unwrap()["reason"],
            "session-ended"
        );
        assert_eq!(
            items["expired"].outcome.borrow().as_ref().unwrap()["reason"],
            "expired"
        );
    }
}
