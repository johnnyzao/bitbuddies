use crate::{
    office::str_at,
    sources::{Transcript, clean},
};
use serde_json::Value;
use std::collections::{HashSet, VecDeque};

const CAPTURE_TURNS: usize = 4;

#[derive(Default)]
pub(super) struct Turn {
    pub id: String,
    pub request: String,
    pub text: String,
    pub start: u64,
    pub end: u64,
    pub tools: usize,
    pub edited: HashSet<String>,
    pub links: Vec<(String, Option<String>)>,
    pub results: Vec<String>,
    ended: Option<bool>,
}

impl Turn {
    fn start(entry: &Value) -> Self {
        Self {
            id: str_at(entry, "id").into(),
            request: str_at(entry, "text").into(),
            start: entry["at"].as_u64().unwrap_or_default(),
            ..Self::default()
        }
    }

    fn note(&mut self, entry: &Value, data: &Transcript) {
        match str_at(entry, "kind") {
            "assistant" => {
                self.text = str_at(entry, "text").trim().into();
                self.end = entry["at"].as_u64().unwrap_or(self.start);
                if let Some(&ended) = data.response_ends.get(str_at(entry, "id")) {
                    self.ended = Some(ended);
                }
            }
            "result" => self.results.push(str_at(entry, "id").into()),
            "tool" => self.note_tool(entry),
            _ => {}
        }
    }

    fn note_tool(&mut self, entry: &Value) {
        self.tools += 1;
        const EDITS: &[&str] = &["Edit", "Write", "MultiEdit", "NotebookEdit", "apply_patch"];
        let tool = str_at(entry, "tool");
        if EDITS.contains(&tool) {
            self.edited.insert(str_at(entry, "title").into());
        }
        if (tool == "SendUserFile" || tool.ends_with("__send_user_file"))
            && let Ok(args) = serde_json::from_str::<Value>(str_at(entry, "input"))
            && let Some(files) = args["files"].as_array()
        {
            let caption = args["caption"].as_str().map(|text| clean(text, 300));
            self.links.extend(
                files
                    .iter()
                    .filter_map(Value::as_str)
                    .map(|path| (path.to_owned(), caption.clone())),
            );
        }
    }

    fn is_delivery(&self) -> bool {
        !self.id.is_empty()
            && self.tools != 0
            && self.ended != Some(false)
            && self.text.chars().count() >= 30
    }
}

/// Projects the transcript window without resolving any attachment paths.
pub(super) fn project(data: &Transcript, include_last: bool) -> Vec<Turn> {
    let mut deliveries = Vec::new();
    let mut recent = VecDeque::with_capacity(CAPTURE_TURNS + 1);
    let mut archive = |turn: Turn| {
        recent.push_back(turn);
        // The capture window counts turns even when they are not deliveries.
        if recent.len() > CAPTURE_TURNS
            && let Some(mut past) = recent.pop_front()
            && past.is_delivery()
        {
            past.results.clear();
            deliveries.push(past);
        }
    };
    let mut active: Option<Turn> = None;
    for entry in &data.entries {
        if str_at(entry, "kind") == "user" {
            if let Some(prior) = active.replace(Turn::start(entry)) {
                archive(prior);
            }
        } else if let Some(turn) = &mut active {
            turn.note(entry, data);
        }
    }
    if include_last && let Some(turn) = active {
        archive(turn);
    }
    deliveries.extend(recent.into_iter().filter(Turn::is_delivery));
    deliveries
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn capture_window_counts_ineligible_turns_but_not_an_unfinished_live_turn() {
        let mut data = Transcript::default();
        for i in 1..=6 {
            data.entries.push(json!({"kind":"user","id":format!("u{i}"),"at":i}));
            if matches!(i, 1 | 2 | 6) {
                data.entries.push(json!({"kind":"tool","tool":"Edit","title":"draft"}));
                data.entries.push(json!({"kind":"result","id":format!("r{i}")}));
            }
            data.entries.push(json!({"kind":"assistant","id":format!("a{i}"),
                "text":"This synthetic delivery is long enough to show in the office."}));
        }
        let busy = project(&data, false);
        assert_eq!(
            busy.iter().map(|turn| turn.id.as_str()).collect::<Vec<_>>(),
            ["u1", "u2"]
        );
        assert!(busy[0].results.is_empty());
        assert_eq!(busy[1].results, ["r2"]);

        let closed = project(&data, true);
        assert_eq!(
            closed.iter().map(|turn| turn.id.as_str()).collect::<Vec<_>>(),
            ["u1", "u2", "u6"]
        );
        assert!(closed[1].results.is_empty());
        assert_eq!(closed[2].results, ["r6"]);
    }

    #[test]
    fn preserves_provider_stop_markers_and_order_of_explicit_files() {
        let mut data = Transcript::default();
        data.entries = vec![
            json!({"kind":"user","id":"u1","at":1}),
            json!({"kind":"tool","tool":"SendUserFile","input":"{\"files\":[\"second.html\",\"first.html\"],\"caption\":\"Draft\"}"}),
            json!({"kind":"tool","tool":"Edit","title":"draft"}),
            json!({"kind":"tool","tool":"Write","title":"draft"}),
            json!({"kind":"assistant","id":"partial",
                "text":"This synthetic response is long enough to appear as a delivery."}),
            json!({"kind":"assistant","id":"final","at":10,
                "text":"  This synthetic response is the final delivery for the turn.  "}),
        ];
        data.response_ends.insert("partial".into(), false);
        assert!(project(&data, true).is_empty());
        data.response_ends.insert("final".into(), true);
        let projected = project(&data, true);
        let [turn] = projected.as_slice() else {
            panic!("expected one delivery");
        };
        assert_eq!(
            turn.links,
            [
                ("second.html".to_owned(), Some("Draft".to_owned())),
                ("first.html".to_owned(), Some("Draft".to_owned())),
            ]
        );
        assert_eq!(turn.tools, 3);
        assert_eq!(turn.edited.len(), 1);
        assert_eq!(turn.end, 10);
        assert_eq!(
            turn.text,
            "This synthetic response is the final delivery for the turn."
        );
    }
}
