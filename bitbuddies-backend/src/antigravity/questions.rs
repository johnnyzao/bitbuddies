//! Antigravity's `ask_question` in the shape the office already answers.
//!
//! Terminal sessions pass the tool arguments to a `PreToolUse` hook; ACP sessions send the same
//! questions as an `elicitation/create` form. Both become `{question, multiSelect, options:[{label}]}`
//! and the office's answers (`{question, options:[index], other}`) are mapped back.
use serde_json::{Map, Value, json};

pub(crate) const TOOL: &str = "ask_question";
const MAX_QUESTIONS: usize = 4;

/// The tool arguments of `ask_question`: `{questions:[{question, options:[text], is_multi_select}]}`.
pub(crate) fn from_tool(args: &Value) -> Option<Value> {
    let questions = args["questions"].as_array().filter(|list| !list.is_empty() && list.len() <= MAX_QUESTIONS)?;
    let questions = questions
        .iter()
        .map(|question| {
            let text = nonempty(&question["question"])?;
            let options = question["options"]
                .as_array()?
                .iter()
                .map(|option| nonempty(option).map(|label| json!({"label":label})))
                .collect::<Option<Vec<_>>>()?;
            Some(json!({"question":text,"multiSelect":question["is_multi_select"] == true,"options":options}))
        })
        .collect::<Option<Vec<_>>>()?;
    Some(json!(questions))
}

/// One question of an `elicitation/create` form.
#[derive(Debug, PartialEq)]
pub(crate) struct Field {
    key: String,
    multi: bool,
    /// The `const` Antigravity expects for each option, in display order.
    values: Vec<String>,
}

/// An `elicitation/create` form made of `q1`, `q1_other`, `q2`, … Any other form is not a question.
pub(crate) fn from_form(params: &Value) -> Option<(Value, Vec<Field>)> {
    if params["mode"].as_str().is_some_and(|mode| mode != "form") {
        return None;
    }
    let properties = params["requestedSchema"]["properties"].as_object()?;
    let mut questions = Vec::new();
    let mut fields = Vec::new();
    for position in 1..=MAX_QUESTIONS {
        let key = format!("q{position}");
        let Some(field) = properties.get(&key) else { break };
        let multi = field["type"] == "array";
        let choices = if multi { &field["items"]["anyOf"] } else { &field["oneOf"] };
        let (labels, values): (Vec<_>, Vec<_>) = choices
            .as_array()?
            .iter()
            .map(|choice| Some((nonempty(&choice["title"])?, choice["const"].as_str()?.to_owned())))
            .collect::<Option<Vec<_>>>()?
            .into_iter()
            .unzip();
        let text = nonempty(&field["title"])?;
        questions.push(json!({"question":text,"multiSelect":multi,
            "options":labels.into_iter().map(|label| json!({"label":label})).collect::<Vec<_>>()}));
        fields.push(Field { key, multi, values });
    }
    // Anything left over means a form this mapping does not understand.
    let known = properties.keys().all(|key| {
        let base = key.strip_suffix("_other").unwrap_or(key);
        fields.iter().any(|field| field.key == base)
    });
    (!fields.is_empty() && known).then(|| (json!(questions), fields))
}

/// The `content` of an accepted form, or `None` when the answers don't fit the form.
pub(crate) fn form_content(fields: &[Field], answers: &Value) -> Option<Value> {
    let mut content = Map::new();
    for answer in answers.as_array()? {
        let field = fields.get(usize::try_from(answer["question"].as_u64()?).ok()?)?;
        let picks = answer["options"]
            .as_array()
            .into_iter()
            .flatten()
            .map(|pick| field.values.get(usize::try_from(pick.as_u64()?).ok()?).cloned())
            .collect::<Option<Vec<_>>>()?;
        let other = nonempty(&answer["other"]);
        if picks.is_empty() && other.is_none() || !field.multi && picks.len() > 1 {
            return None;
        }
        if field.multi {
            content.insert(field.key.clone(), json!(picks));
        } else if let Some(pick) = picks.into_iter().next() {
            content.insert(field.key.clone(), json!(pick));
        }
        if let Some(other) = other {
            content.insert(format!("{}_other", field.key), json!(other));
        }
    }
    Some(Value::Object(content))
}

/// What the agent reads when the person answered in BitBuddies instead of the terminal dialog.
pub(crate) fn answer_reason(answers: &Map<String, Value>) -> String {
    let mut reason = String::from(
        "The user answered these questions in BitBuddies, so the question dialog did not open. Use these answers:",
    );
    for (question, answer) in answers {
        reason.push_str(&format!("\n- {question} → {}", answer.as_str().unwrap_or_default()));
    }
    reason
}

fn nonempty(value: &Value) -> Option<&str> {
    value.as_str().map(str::trim).filter(|text| !text.is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tool_arguments_become_office_questions() {
        let args = json!({"questions":[
            {"question":"Pick colours","options":["Red","Blue"],"is_multi_select":true},
            {"question":"Size","options":["S"]}]});
        assert_eq!(from_tool(&args).unwrap(), json!([
            {"question":"Pick colours","multiSelect":true,"options":[{"label":"Red"},{"label":"Blue"}]},
            {"question":"Size","multiSelect":false,"options":[{"label":"S"}]}]));
        assert!(from_tool(&json!({"questions":[{"question":" ","options":["A"]}]})).is_none());
        assert!(from_tool(&json!({"questions":[]})).is_none());
    }

    fn form() -> Value {
        // Recorded from `agy acp` 1.5.26 for two questions.
        json!({"mode":"form","message":"The agent has 2 questions.","requestedSchema":{"type":"object","properties":{
            "q1":{"type":"array","title":"Pick colours","items":{"anyOf":[{"const":"1","title":"Red"},{"const":"2","title":"Blue"},{"const":"3","title":"Green"}]}},
            "q1_other":{"type":"string","title":"Other"},
            "q2":{"type":"string","title":"Pick a size","oneOf":[{"const":"1","title":"S"},{"const":"2","title":"M"}]},
            "q2_other":{"type":"string","title":"Other"}}}})
    }

    #[test]
    fn question_forms_round_trip_to_antigravity_values() {
        let (questions, fields) = from_form(&form()).unwrap();
        assert_eq!(questions[0]["multiSelect"], true);
        assert_eq!(questions[1]["options"][1]["label"], "M");
        let answers = json!([{"question":0,"options":[0,2],"other":" teal "},{"question":1,"options":[1]}]);
        assert_eq!(form_content(&fields, &answers).unwrap(),
            json!({"q1":["1","3"],"q1_other":"teal","q2":"2"}));
        assert!(form_content(&fields, &json!([{"question":1,"options":[0,1]}])).is_none());
        assert!(form_content(&fields, &json!([{"question":0,"options":[7]}])).is_none());
    }

    #[test]
    fn other_forms_are_not_questions() {
        let mut other = form();
        other["requestedSchema"]["properties"]["email"] = json!({"type":"string"});
        assert!(from_form(&other).is_none());
        assert!(from_form(&json!({"mode":"url","url":"https://example.test"})).is_none());
        assert!(from_form(&json!({"requestedSchema":{"properties":{}}})).is_none());
    }

    #[test]
    fn the_reason_lists_every_answer() {
        let answers = Map::from_iter([("Size".into(), json!("M"))]);
        assert!(answer_reason(&answers).ends_with("\n- Size → M"));
    }
}
