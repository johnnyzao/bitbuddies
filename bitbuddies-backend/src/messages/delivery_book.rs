use crate::{config::Provider, sources::clean};
use serde_json::{Value, json};
use std::collections::{HashSet, VecDeque};

pub(super) const MAX_OPEN: usize = 5;
const QUEUE_LIMIT: u64 = 45_000;
pub(super) const CONFIRMATION_LIMIT: u64 = 45_000;
pub(super) const CONVERSATION_LEFT: &str = "the session changed or left the office";
const OUTCOME_LIFETIME: u64 = 600_000;

#[derive(Debug, PartialEq, Eq)]
enum Phase {
    Waiting,
    Reserved,
    Confirmed,
    ExpiredReservation,
    Unconfirmed,
    Rejected(String),
}

impl Phase {
    fn status(&self) -> &'static str {
        match self {
            Self::Waiting => "queued",
            Self::Reserved => "sent",
            Self::Confirmed => "delivered",
            Self::ExpiredReservation | Self::Unconfirmed => "uncertain",
            Self::Rejected(_) => "failed",
        }
    }

    fn description(&self) -> Option<&str> {
        match self {
            Self::ExpiredReservation | Self::Unconfirmed => Some("the session didn't confirm delivery"),
            Self::Rejected(detail) => Some(detail),
            _ => None,
        }
    }
}

pub(super) struct Target {
    pub agent: String,
    pub session: String,
    pub account: String,
    pub provider: Provider,
}

pub(super) struct Delivery {
    pub id: String,
    pub target: Target,
    pub text: String,
    pub settings: Option<Value>,
    pub created: u64,
    pub changed: u64,
    last_contact: u64,
    pub local_worker: bool,
    /// Waits in the queue for as long as the session lasts: an Antigravity terminal session
    /// only collects messages while it runs a turn.
    pub patient: bool,
    phase: Phase,
}

impl Delivery {
    pub fn new(id: String, target: Target, text: String, at: u64) -> Self {
        Self {
            id,
            target,
            text,
            settings: None,
            created: at,
            changed: at,
            last_contact: at,
            local_worker: false,
            patient: false,
            phase: Phase::Waiting,
        }
    }

    pub fn waiting(&self) -> bool {
        self.phase == Phase::Waiting
    }
    fn reserved(&self) -> bool {
        self.phase == Phase::Reserved
    }
    pub fn awaits_receipt(&self) -> bool {
        matches!(self.phase, Phase::Reserved | Phase::ExpiredReservation)
    }
    pub fn open(&self) -> bool {
        self.waiting() || self.reserved()
    }
    pub fn simulated(&self) -> bool {
        self.target.agent.starts_with("demo:")
    }
    pub fn retained(&self, now: u64) -> bool {
        self.open()
            || (self.local_worker && self.awaits_receipt())
            || now.saturating_sub(self.changed.max(self.last_contact)) < OUTCOME_LIFETIME
    }

    pub fn report_active(&mut self, now: u64) {
        if self.awaits_receipt() {
            self.last_contact = now;
        }
    }

    #[cfg(test)]
    pub fn unconfirmed(&self) -> bool {
        self.phase == Phase::ExpiredReservation
    }

    pub fn view(&self) -> Value {
        let mut status = json!({
            "id":self.id,"agentId":self.target.agent,"status":self.phase.status(),
            "createdAt":self.created,"updatedAt":self.changed,
        });
        if let Some(reason) = self.phase.description() {
            status["error"] = json!(reason);
        }
        status
    }

    fn advance(&mut self, phase: Phase, now: u64) {
        self.phase = phase;
        self.changed = now;
    }

    pub fn reserve(&mut self, now: u64) {
        self.advance(Phase::Reserved, now);
    }

    /// Re-queues a reserved message after host staging completed, so the session plugin can claim it.
    pub fn release_with_text(&mut self, text: String, now: u64) {
        self.text = text;
        self.advance(Phase::Waiting, now);
    }

    pub fn confirm(&mut self, now: u64) {
        self.advance(Phase::Confirmed, now);
    }

    pub fn mark_unconfirmed(&mut self, now: u64) {
        self.advance(Phase::Unconfirmed, now);
    }

    pub fn reject(&mut self, now: u64, reason: &str) {
        self.advance(Phase::Rejected(clean(reason, 300)), now);
    }

    pub fn expire(&mut self, now: u64, target_present: impl FnOnce(&Target) -> bool) {
        if self.waiting() {
            if !target_present(&self.target) {
                self.reject(now, CONVERSATION_LEFT);
            } else if !self.patient && now.saturating_sub(self.changed) >= QUEUE_LIMIT {
                self.reject(now, "the session did not retrieve the message");
            }
        }
        self.expire_reservation(now);
    }

    pub fn expire_reservation(&mut self, now: u64) {
        if self.reserved() && now.saturating_sub(self.changed) >= CONFIRMATION_LIMIT {
            self.advance(Phase::ExpiredReservation, now);
        }
    }
}

pub(super) fn claude_claims(
    queue: &mut VecDeque<Delivery>,
    agent: &str,
    session: &str,
    outstanding: Option<&Vec<Value>>,
    now: u64,
) -> Vec<Value> {
    let reservations: HashSet<_> = outstanding
        .into_iter()
        .flatten()
        .take(MAX_OPEN)
        .filter_map(Value::as_str)
        .collect();
    let mut batch = Vec::new();
    for delivery in queue
        .iter_mut()
        .filter(|row| row.target.agent == agent && row.target.session == session)
    {
        if delivery.waiting() && batch.len() < MAX_OPEN {
            delivery.reserve(now);
            let mut item = json!({"id":delivery.id, "text":delivery.text});
            if let Some(settings) = &delivery.settings {
                item["settings"] = settings.clone();
            }
            batch.push(item);
        } else if reservations.contains(delivery.id.as_str()) && delivery.awaits_receipt()
        {
            delivery.reserve(now);
        }
    }
    batch
}

pub(super) fn bridge_claims(
    queue: &mut VecDeque<Delivery>,
    now: u64,
    limit: usize,
    mut route: impl FnMut(&Target) -> Option<String>,
) -> Vec<Value> {
    let codex = |delivery: &&mut Delivery| {
        delivery.target.provider == Provider::Codex && delivery.waiting() && !delivery.simulated()
    };
    let mut claimed: HashSet<_> = queue
        .iter()
        .filter(|row| row.target.provider == Provider::Codex && row.reserved())
        .map(|row| row.target.agent.clone())
        .collect();
    let mut result = Vec::new();
    for delivery in queue.iter_mut().filter(codex) {
        if result.len() >= limit.min(MAX_OPEN) {
            break;
        }
        if !claimed.insert(delivery.target.agent.clone()) {
            continue;
        }
        let Some(home) = route(&delivery.target) else {
            delivery.reject(now, "Codex session unavailable");
            continue;
        };
        delivery.reserve(now);
        result.push(json!({"id":delivery.id, "account":delivery.target.account,
            "thread":delivery.target.session, "text":delivery.text, "codexHome":home}));
    }
    result
}

pub(super) enum ReceiptChannel<'a> {
    Claude(&'a str),
    Bridge,
}

impl ReceiptChannel<'_> {
    fn owns(&self, delivery: &Delivery) -> bool {
        delivery.awaits_receipt() && match self {
            Self::Claude(session) => {
                delivery.target.provider == Provider::Claude
                    && delivery.target.session == *session
            }
            Self::Bridge => delivery.target.provider == Provider::Codex,
        }
    }
}

pub(super) fn commit_receipts(
    queue: &mut VecDeque<Delivery>,
    channel: ReceiptChannel<'_>,
    results: &[Value],
    now: u64,
) {
    let receipts = results.iter().take(50).filter_map(|row| {
        let id = row.get("id")?.as_str()?;
        let ok = row.get("ok")?.as_bool()?;
        Some((id, ok, row["uncertain"] == true, row["error"].as_str()))
    });
    for (id, accepted, uncertain, reason) in receipts {
        if let Some(delivery) = queue
            .iter_mut()
            .find(|row| row.id == id && channel.owns(row))
        {
            if accepted {
                delivery.confirm(now);
            } else if uncertain {
                delivery.mark_unconfirmed(now);
            } else {
                delivery.reject(
                    now,
                    reason.unwrap_or("the session didn't accept the message"),
                );
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make(id: &str, agent: &str, provider: Provider) -> Delivery {
        Delivery::new(
            id.into(),
            Target {
                agent: agent.into(),
                session: "session-1".into(),
                account: "test-profile".into(),
                provider,
            },
            "fixture text".into(),
            1,
        )
    }

    #[test]
    fn bridge_reservations_deliver_at_most_one_message_to_each_available_agent() {
        let mut queue = VecDeque::from([
            make("a1", "m:a", Provider::Codex),
            make("a2", "m:a", Provider::Codex),
            make("b1", "m:b", Provider::Codex),
            make("demo", "demo:a", Provider::Codex),
            make("cc", "m:c", Provider::Claude),
        ]);
        let claim = bridge_claims(&mut queue, 75, MAX_OPEN, |_| Some("/fixture/profile".to_owned()));
        assert_eq!(
            claim
                .iter()
                .map(|message| message["id"].as_str().unwrap())
                .collect::<Vec<_>>(),
            ["a1", "b1"]
        );
        assert!(bridge_claims(&mut queue, 80, MAX_OPEN, |_| Some("/fixture/profile".into())).is_empty());
        commit_receipts(
            &mut queue,
            ReceiptChannel::Bridge,
            &[json!({"id":"a1","ok":true})],
            91,
        );
        assert_eq!(
            bridge_claims(&mut queue, 93, 1, |_| Some("/fixture/profile".into()))[0]["id"],
            "a2"
        );
    }

    #[test]
    fn late_codex_receipts_settle_original_claims_without_reissuing_them() {
        let mut queue: VecDeque<_> = (0..5)
            .map(|index| make(&format!("m-{index}"), &format!("agent-{index}"), Provider::Codex))
            .collect();
        assert_eq!(bridge_claims(&mut queue, 100, MAX_OPEN, |_| Some("/fixture/profile".into())).len(), 5);
        for index in 0..5 {
            let at = 100 + (index + 1) as u64 * 16_000;
            queue[index].expire_reservation(at);
            assert_eq!(queue[index].view()["status"], if index < 2 { "sent" } else { "uncertain" });
            let id = format!("m-{index}");
            commit_receipts(&mut queue, ReceiptChannel::Bridge, &[json!({"id":id,"ok":true})], at);
            commit_receipts(&mut queue, ReceiptChannel::Bridge, &[json!({"id":id,"ok":false})], at + 1);
            assert_eq!(queue[index].view()["status"], "delivered");
            assert_eq!(queue[index].changed, at);
        }
        assert!(bridge_claims(&mut queue, 81_000, MAX_OPEN, |_| Some("/fixture/profile".into())).is_empty());
    }

    #[test]
    fn an_explicit_rejection_is_not_a_lease_expiry_even_if_its_message_matches() {
        let mut queue = VecDeque::from([
            make("c1", "m:c", Provider::Claude),
            make("c2", "m:c", Provider::Claude),
        ]);
        claude_claims(&mut queue, "m:c", "session-1", None, 100);
        let a = json!({"id":"c1", "ok":false, "error":"the session didn't confirm delivery"});
        commit_receipts(&mut queue, ReceiptChannel::Claude("session-1"), &[a], 105);
        let expired = 100 + CONFIRMATION_LIMIT;
        queue[1].expire(expired, |_| {
            panic!("a reservation does not reread session availability")
        });
        assert!(!queue[0].unconfirmed());
        assert!(queue[1].unconfirmed());
        let pending = vec![json!("c1"), json!("c2")];
        assert!(
            claude_claims(&mut queue, "m:c", "session-1", Some(&pending), expired + 1).is_empty()
        );
        assert_eq!(queue[0].view()["status"], "failed");
        assert_eq!(queue[1].view()["status"], "sent");
        assert!(queue[1].view().get("text").is_none());
    }
}
