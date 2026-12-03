use serde_json::{Map, Value};

/// Validate exactly the parts accepted by the local character editor.
pub(crate) fn parse_parts(raw: &Value) -> Option<Value> {
    let pairs = raw.as_object()?.iter().map(|(key, part)| {
        let part = part.as_str()?;
        let valid = match key.as_str() {
            "skin" | "hair" | "eyes" | "top" | "topAccent" | "bottom" | "shoes"
            | "accessoryColor" => part.strip_prefix('#').is_some_and(|hex| {
                hex.len() == 6 && hex.bytes().all(|digit| digit.is_ascii_hexdigit())
            }),
            "hairStyle" => matches!(
                part,
                "short" | "buzz" | "spiky" | "side_part" | "curly" | "afro" | "bob" | "long"
                    | "ponytail" | "bun" | "pigtails" | "mohawk" | "bald" | "wavy"
            ),
            "topStyle" => matches!(
                part,
                "tshirt" | "hoodie" | "shirt_tie" | "sweater" | "jacket" | "blouse" | "polo"
            ),
            "bottomStyle" => matches!(part, "pants" | "shorts" | "skirt"),
            "accessory" => matches!(
                part,
                "none" | "glasses" | "sunglasses" | "headphones" | "cap" | "beanie" | "earrings" | "bow"
            ),
            "facialHair" => matches!(part, "none" | "stubble" | "beard" | "mustache" | "goatee"),
            _ => false,
        };
        valid.then(|| (key.clone(), Value::String(part.to_ascii_lowercase())))
    });
    pairs.collect::<Option<Map<String, Value>>>().map(Value::Object)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn normalizes_colors_and_preserves_every_selected_style() {
        let selected = json!({"hairStyle":"side_part","topStyle":"shirt_tie","bottomStyle":"skirt","accessory":"bow","facialHair":"goatee"});
        let mut colored = selected.clone();
        colored["skin"] = json!("#FFE2CC");
        let mut normalized = selected;
        normalized["skin"] = json!("#ffe2cc");
        assert_eq!(parse_parts(&colored), Some(normalized));
        assert_eq!(parse_parts(&json!({})), Some(json!({})));
    }

    #[test]
    fn rejects_invalid_or_unrecognized_parts_without_accepting_a_partial_result() {
        for invalid in [
            json!(null),
            json!([]),
            json!({"unknown":"short"}),
            json!({"skin":"#invalid"}),
            json!({"skin":23}),
            json!({"hairStyle":"Short"}),
            json!({"hairStyle":"short","topStyle":"made_up"}),
        ] {
            assert_eq!(parse_parts(&invalid), None);
        }
    }
}
