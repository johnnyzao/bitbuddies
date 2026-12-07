use super::{ci_watch::RESULT_ID_PREFIX, target_room};
use crate::{office::str_at, sources::clean};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashMap, HashSet};

const ALARM_MS: u64 = 600_000;
const PARTY_MS: u64 = 12_000;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Signal {
    Open,
    Merge,
    Release,
    Failure,
    Green,
    WatchedGreen,
}

struct Receipt {
    agent: String,
    activity: String,
    room: String,
    at: u64,
    signal: Signal,
    subject: String,
}

impl Receipt {
    fn read(agent: &str, room: &str, activity: &Value, now: u64) -> Option<Self> {
        let at = activity["at"].as_u64().unwrap_or_default();
        if at > now || now - at >= ALARM_MS {
            return None;
        }
        let github = &activity["github"];
        let signal = match str_at(github, "kind") {
            "pr_opened" => Signal::Open,
            "pr_merged" => Signal::Merge,
            "release" => Signal::Release,
            "ci_failed" => Signal::Failure,
            "ci_passed" if str_at(activity, "id").starts_with(RESULT_ID_PREFIX) => Signal::WatchedGreen,
            "ci_passed" => Signal::Green,
            _ => return None,
        };
        Some(Self {
            agent: agent.to_owned(),
            activity: str_at(activity, "id").to_owned(),
            room: target_room(activity).unwrap_or(room).to_owned(),
            at,
            signal,
            subject: str_at(github, "subject").to_owned(),
        })
    }

    fn identity(&self) -> (String, String, u64) {
        (self.agent.clone(), self.activity.clone(), self.at)
    }

    fn paint(&self) -> Value {
        let (kind, duration, text) = match self.signal {
            Signal::Failure => (
                "alarm",
                ALARM_MS,
                if self.subject.is_empty() {
                    "CI failed".into()
                } else {
                    format!("CI failed ({})", self.subject)
                },
            ),
            Signal::Green => ("party", PARTY_MS, "CI recovered. Lights back on.".into()),
            Signal::WatchedGreen => ("party", PARTY_MS, "CI passed".into()),
            Signal::Open => ("party", PARTY_MS, format!("{} opened!", self.subject)),
            Signal::Merge => ("party", PARTY_MS, format!("{} merged!", self.subject)),
            Signal::Release => (
                "party",
                PARTY_MS,
                format!("{} on the release board", self.subject),
            ),
        };
        json!({"kind":kind,"text":clean(&text,30),"at":self.at,
            "until":self.at.saturating_add(duration),"agentId":self.agent})
    }
}

#[derive(Default)]
pub(crate) struct RoomEffects {
    // At equal timestamps, keep arrival order even if the next report changes rooms.
    ledger: BTreeMap<u64, Vec<Receipt>>,
}

impl RoomEffects {
    #[cfg(test)]
    pub(crate) fn sample<'a>(
        &mut self,
        agents: impl Iterator<Item = &'a Value>,
        now: u64,
    ) -> HashMap<String, Value> {
        self.sample_with_outcomes(agents, std::iter::empty(), now)
    }

    pub(crate) fn sample_with_outcomes<'a>(
        &mut self,
        agents: impl Iterator<Item = &'a Value>,
        outcomes: impl Iterator<Item = (&'a str, &'a Value)>,
        now: u64,
    ) -> HashMap<String, Value> {
        if now >= ALARM_MS {
            self.ledger = self.ledger.split_off(&(now - ALARM_MS + 1));
        }
        let mut known: HashSet<_> = self
            .ledger
            .values()
            .flatten()
            .map(Receipt::identity)
            .collect();
        let mut demo = false;
        let mut record = |receipt: Option<Receipt>| {
            if let Some(receipt) = receipt
                && known.insert(receipt.identity())
            {
                self.ledger.entry(receipt.at).or_default().push(receipt);
            }
        };
        for agent in agents {
            let id = str_at(agent, "id");
            let room = str_at(agent, "roomId");
            demo |= id.starts_with("demo:");
            for recent in agent["recent"].as_array().into_iter().flatten() {
                record(Receipt::read(id, room, recent, now));
            }
        }
        for (agent, outcome) in outcomes {
            record(Receipt::read(agent, "", outcome, now));
        }
        if !demo {
            self.ledger.retain(|_, receipts| {
                receipts.retain(|receipt| !receipt.agent.starts_with("demo:"));
                !receipts.is_empty()
            });
        }
        let mut rooms: HashMap<&str, Vec<&Receipt>> = HashMap::new();
        for receipt in self.ledger.range(..=now).flat_map(|(_, receipts)| receipts) {
            rooms.entry(&receipt.room).or_default().push(receipt);
        }
        rooms
            .into_iter()
            .filter_map(|(room, receipts)| {
                Some((room.to_owned(), visible(&receipts, now)?.paint()))
            })
            .collect()
    }
}

/// A failure discards everything before it. The first subsequent green receipt
/// closes that alarm. The latest party wins while it is still within its own window.
fn visible<'a>(receipts: &[&'a Receipt], now: u64) -> Option<&'a Receipt> {
    let failure = receipts.iter().rposition(|r| r.signal == Signal::Failure);
    let later = &receipts[failure.map_or(0, |index| index + 1)..];
    let recovery = failure.and_then(|_| {
        later.iter().position(|r| matches!(r.signal, Signal::Green | Signal::WatchedGreen))
    });
    let party = later
        .iter()
        .rposition(|r| matches!(r.signal, Signal::Open | Signal::Merge | Signal::Release | Signal::WatchedGreen));
    if let Some(index) = party.into_iter().chain(recovery).max()
        && later[index].at.saturating_add(PARTY_MS) > now
    {
        return Some(later[index]);
    }
    match (failure, recovery) {
        (Some(index), None) if receipts[index].at.saturating_add(ALARM_MS) > now => {
            Some(receipts[index])
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(id: &str, kind: &str, at: u64) -> Value {
        json!({"id":id,"at":at,"github":{"kind":kind,"subject":"main"}})
    }

    fn agent(id: &str, room: &str, recent: &[Value]) -> Value {
        json!({"id":id,"roomId":room,"recent":recent})
    }

    #[test]
    fn late_failure_pairs_with_a_green_receipt_and_dedupes_a_moved_agent() {
        let green = item("same-green", "ci_passed", 111);
        let red = item("late-red", "ci_failed", 100);
        let release = item("ship", "release", 101);
        let mut effects = RoomEffects::default();
        let before = effects.sample(
            [&agent("a", "here", &[release, green.clone()])].into_iter(),
            120,
        );
        assert_eq!(before["here"]["text"], "main on the release board");
        assert_eq!(before["here"]["kind"], "party");
        let effects_now = effects.sample(
            [&agent("a", "here", &[red]), &agent("a", "there", &[green])].into_iter(),
            120,
        );
        assert_eq!(effects_now["here"]["text"], "CI recovered. Lights back on.");
        assert_eq!(effects_now["here"]["at"], 111);
        assert!(!effects_now.contains_key("there"));
        assert!(
            effects
                .sample(std::iter::empty(), 111 + PARTY_MS)
                .is_empty()
        );
    }

    #[test]
    fn newer_celebration_hides_an_alarm_until_exactly_its_deadline() {
        let mut effects = RoomEffects::default();
        let report = agent(
            "a",
            "here",
            &[item("red", "ci_failed", 20), item("pr", "pr_opened", 20)],
        );
        assert_eq!(
            effects.sample([&report].into_iter(), 20)["here"]["kind"],
            "party"
        );
        assert_eq!(
            effects.sample(std::iter::empty(), 20 + PARTY_MS)["here"]["kind"],
            "alarm"
        );
        assert!(effects.sample(std::iter::empty(), 20 + ALARM_MS).is_empty());
    }

    #[test]
    fn demo_signals_are_discarded_on_exit_and_future_receipts_wait() {
        let mut effects = RoomEffects::default();
        let report = agent("demo:a", "demo:studio", &[item("red", "ci_failed", 200)]);
        assert!(effects.sample([&report].into_iter(), 199).is_empty());
        assert_eq!(
            effects.sample([&report].into_iter(), 200)["demo:studio"]["until"],
            200 + ALARM_MS
        );
        assert!(effects.sample([&report].into_iter(), 199).is_empty());
        assert!(effects.sample(std::iter::empty(), 201).is_empty());
    }
}
