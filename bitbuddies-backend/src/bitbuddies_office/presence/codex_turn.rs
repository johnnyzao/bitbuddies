use serde_json::Value;

use super::{Attention, Session, Status, log_time, millis};

/// Evidence for the currently visible turn. Discovery from a writer lock alone
/// cannot prove progress or tell whether the user's answer is still missing.
#[derive(Default)]
pub(super) struct CodexTurn<'a> {
    pending: Option<(&'a str, u64)>,
    progress: Option<u64>,
}

enum Signal<'a> {
    Boundary,
    Question(Option<&'a str>),
    Answer(Option<&'a str>),
    Item { answers_question: bool },
}

fn signal(event: &Value) -> Option<Signal<'_>> {
    let payload = &event["payload"];
    match (event["type"].as_str()?, payload["type"].as_str()?) {
        (
            "event_msg",
            "task_started" | "turn_started" | "task_complete" | "turn_completed" | "turn_aborted"
            | "user_message",
        ) => Some(Signal::Boundary),
        ("response_item", "function_call") if payload["name"] == "request_user_input" => {
            Some(Signal::Question(payload["call_id"].as_str()))
        }
        ("response_item", "function_call_output") => Some(Signal::Answer(payload["call_id"].as_str())),
        ("event_msg", "exec_command_end" | "item_completed") => Some(Signal::Item {
            answers_question: matches!(
                payload["item"]["type"].as_str(),
                Some("RequestUserInput" | "UserInput")
            ),
        }),
        _ => None,
    }
}

impl<'a> CodexTurn<'a> {
    pub(super) fn observe(&mut self, event: &'a Value) {
        let Some((at, action)) = log_time(event).and_then(millis).zip(signal(event)) else {
            return;
        };
        match action {
            Signal::Boundary | Signal::Item { answers_question: true } => self.pending = None,
            Signal::Question(call_id) => self.pending = call_id.map(|id| (id, at)),
            Signal::Answer(call_id) => self.pending = self.pending.filter(|(id, _)| Some(*id) != call_id),
            Signal::Item { answers_question: false } => {}
        }
        self.progress = Some(at);
    }

    pub(super) fn project(self, session: &mut Session) {
        session.progress_at = self.progress;
        if session.status == Status::Working
            && let Some((_, requested)) = self.pending
        {
            session.status = Status::Waiting;
            session.attention = Some(Attention::Question);
            session.status_since = Some(requested);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn only_a_matching_answer_or_explicit_boundary_clears_the_question() {
        let question = json!({"timestamp":"2026-12-03T11:00:02Z","type":"response_item",
            "payload":{"type":"function_call","name":"request_user_input","call_id":"q"}});
        let other_answer = json!({"timestamp":"2026-12-03T11:00:03Z","type":"response_item",
            "payload":{"type":"function_call_output","call_id":"unrelated"}});
        let answer = json!({"timestamp":"2026-12-03T11:00:04Z","type":"response_item",
            "payload":{"type":"function_call_output","call_id":"q"}});
        let boundary = json!({"timestamp":"2026-12-03T11:00:05Z","type":"event_msg",
            "payload":{"type":"turn_aborted"}});
        let undated = json!({"type":"event_msg","payload":{"type":"turn_completed"}});
        let mut turn = CodexTurn::default();
        turn.observe(&question);
        let requested = millis("2026-12-03T11:00:02Z");
        assert_eq!(turn.pending.map(|(_, at)| at), requested);
        turn.observe(&undated);
        turn.observe(&other_answer);
        assert_eq!(turn.pending.map(|(_, at)| at), requested);
        assert_eq!(turn.progress, millis("2026-12-03T11:00:03Z"));
        turn.observe(&answer);
        assert!(turn.pending.is_none());
        turn.observe(&question);
        turn.observe(&boundary);
        assert!(turn.pending.is_none());
    }
}
