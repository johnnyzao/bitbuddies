use crate::{
    api::{ApiError, bad_input},
    sources::clean,
};
use serde::Serialize;
use serde_json::{Value, json};
use std::collections::BTreeSet;

enum Intent<'a> {
    Approve(Option<&'a Value>),
    Decline {
        message: Option<&'a str>,
        interrupt: bool,
    },
    ReturnToTerminal,
    Reply(&'a Value),
}

impl<'a> Intent<'a> {
    fn read(value: &'a Value) -> Option<Self> {
        Some(match value.get("behavior")?.as_str()? {
            "allow" => Self::Approve(value.get("suggestion")),
            "deny" => Self::Decline {
                message: value.get("message").and_then(Value::as_str),
                interrupt: value.get("interrupt").and_then(Value::as_bool) == Some(true),
            },
            "answer" => Self::Reply(value.get("answers")?),
            "terminal" => Self::ReturnToTerminal,
            _ => return None,
        })
    }
}

#[derive(Serialize)]
struct Answer<'a> {
    question: u64,
    options: BTreeSet<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    other: Option<&'a str>,
}

pub(super) fn commit(info: &Value, proposal: &Value) -> Result<Value, ApiError> {
    let response = match Intent::read(proposal).ok_or_else(bad_input)? {
        Intent::ReturnToTerminal => json!({"status":"released", "reason":"terminal"}),
        Intent::Approve(rule) => {
            if !info["questions"].is_null() {
                return Err(bad_input());
            }
            let mut receipt = json!({"status":"decided", "behavior":"allow"});
            if let Some(selected) = rule {
                let offered = info["suggestions"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .any(|entry| &entry["index"] == selected);
                if !offered {
                    return Err(bad_input());
                }
                receipt["suggestion"] = selected.clone();
            }
            receipt
        }
        Intent::Decline { message, interrupt } => {
            if interrupt && matches!(info["provider"].as_str(), Some("codex" | "antigravity")) {
                return Err(bad_input());
            }
            let mut receipt = json!({"status":"decided","behavior":"deny"});
            if let Some(text) = message {
                receipt["message"] = json!(clean(text, 1_000));
            }
            if interrupt {
                receipt["interrupt"] = json!(true);
            }
            receipt
        }
        Intent::Reply(body) => {
            let answers = match_answers(&info["questions"], body).ok_or_else(bad_input)?;
            json!({"status":"decided", "behavior":"answer", "answers":answers})
        }
    };
    Ok(response)
}

fn match_answers<'a>(questionnaire: &Value, body: &'a Value) -> Option<Vec<Answer<'a>>> {
    let questions = questionnaire.as_array()?;
    let answers = body.as_array()?;
    if answers.len() != questions.len() {
        return None;
    }
    let mut unfilled = vec![true; questions.len()];
    let mut selected = Vec::with_capacity(questions.len());
    for submitted in answers {
        let question = submitted.get("question")?.as_u64()?;
        let slot = usize::try_from(question).ok()?;
        let expected = questions.get(slot)?;
        if !std::mem::replace(&mut unfilled[slot], false) {
            return None;
        }
        let mut options = BTreeSet::new();
        if let Some(picks) = submitted["options"].as_array() {
            for pick in picks {
                let id = pick.as_u64()?;
                let known = expected["options"]
                    .as_array()?
                    .iter()
                    .any(|entry| entry["index"] == id);
                if !known || !options.insert(id) {
                    return None;
                }
            }
        }
        let other = submitted["other"]
            .as_str()
            .map(str::trim)
            .filter(|text| !text.is_empty());
        if other.is_some_and(|text| text.chars().nth(1_000).is_some()) {
            return None;
        }
        match options.len() + usize::from(other.is_some()) {
            0 => return None,
            1 => {}
            _ if expected["multiSelect"] == true => {}
            _ => return None,
        }
        selected.push(Answer {
            question,
            options,
            other,
        });
    }
    Some(selected)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn free_answers_count_unicode_scalars_after_trimming() {
        let info = json!({"questions":[{"options":[]}]});
        for unit in ["x", "🎹"] {
            for length in [1000, 1001] {
                let other = format!(" {} ", unit.repeat(length));
                let body = json!({"behavior":"answer","answers":[{"question":0,"other":other}]});
                assert_eq!(commit(&info, &body).is_ok(), length == 1000);
            }
        }
    }

    #[test]
    fn only_a_rule_offered_by_the_host_can_be_included_in_the_receipt() {
        let rules = json!({"suggestions":[{"index":3}]});
        let decision = commit(
            &rules,
            &json!({"behavior":"allow","suggestion":3, "message":"ignored"}),
        )
        .unwrap();
        assert_eq!(
            decision,
            json!({"status":"decided","behavior":"allow","suggestion":3})
        );
        assert!(commit(&rules, &json!({"behavior":"allow","suggestion":0})).is_err());
        assert!(
            commit(
                &json!({"provider":"codex"}),
                &json!({"behavior":"deny","interrupt":true})
            )
            .is_err()
        );
    }

    #[test]
    fn questionnaires_require_every_question_once_and_preserve_original_choice_positions() {
        let info = json!({"questions":[
            {"multiSelect":true,"options":[{"index":0},{"index":3}]},
            {"multiSelect":false,"options":[{"index":0}]},
        ]});
        let answer = json!({"behavior":"answer","answers":[{"question":1,"other":" note "},{"question":0,"options":[3,0]}]});
        assert_eq!(
            commit(&info, &answer).unwrap(),
            json!({
                "status":"decided","behavior":"answer","answers":[{"question":1,"options":[],"other":"note"},{"question":0,"options":[0,3]}]
            })
        );
        assert!(commit(&info, &json!({"behavior":"allow"})).is_err());
        assert!(commit(&info, &json!({"behavior":"answer","answers":[{"question":0,"options":[3,3]},{"question":1,"other":"note"}]})).is_err());
        assert!(commit(&info, &json!({"behavior":"answer","answers":[{"question":1,"other":"duplicate"},{"question":1,"other":"note"}]})).is_err());
        assert_eq!(
            commit(&info, &json!({"behavior":"terminal"})).unwrap(),
            json!({"status":"released","reason":"terminal"})
        );
    }
}
