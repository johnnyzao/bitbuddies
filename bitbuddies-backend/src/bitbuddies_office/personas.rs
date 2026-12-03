use std::{collections::BTreeMap, fs::File, io::Read, path::Path};

use serde::Serialize;
use serde_json::{Map, Value};

#[derive(Clone, Serialize)]
pub struct Persona {
    name: String,
    look: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    seed: Option<u32>,
    #[serde(skip_serializing_if = "Map::is_empty")]
    parts: Map<String, Value>,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    custom: bool,
}

fn uuid(key: &str) -> Option<&str> {
    let value = key.rsplit(':').next()?;
    (value.len() == 36
        && value.bytes().enumerate().all(|(i, byte)| {
            if [8, 13, 18, 23].contains(&i) {
                byte == b'-'
            } else {
                byte.is_ascii_hexdigit()
            }
        }))
    .then_some(value)
}

fn portrait(raw: &Value) -> Option<Persona> {
    let name = raw.get("name")?.as_str()?.trim();
    if name.is_empty() || name.chars().count() > 24 || name.chars().any(|c|
        c.is_control() || matches!(c, '\u{200e}' | '\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
    ) { return None; }
    let look = match raw.get("look")?.as_str()? {
        "f" => "f",
        "m" => "m",
        _ => return None,
    };
    let seed = raw
        .get("seed")
        .and_then(Value::as_u64)
        .and_then(|value| u32::try_from(value).ok());
    let mut parts = Map::new();
    if let Some(object) = raw.get("parts").and_then(Value::as_object) {
        for (key, value) in object {
            let Some(value) = value.as_str() else {
                continue;
            };
            let valid = match key.as_str() {
                "skin" | "hair" | "eyes" | "top" | "topAccent" | "bottom" | "shoes"
                | "accessoryColor" => {
                    value.len() == 7
                        && value.starts_with('#')
                        && value[1..].bytes().all(|byte| byte.is_ascii_hexdigit())
                }
                "hairStyle" | "topStyle" | "bottomStyle" | "accessory" | "facialHair" => {
                    value.len() <= 16
                        && !value.is_empty()
                        && value
                            .bytes()
                            .all(|byte| byte.is_ascii_lowercase() || byte == b'_')
                }
                _ => false,
            };
            if valid {
                parts.insert(key.clone(), Value::String(value.to_owned()));
            }
        }
    }
    Some(Persona {
        name: name.to_owned(),
        look,
        seed,
        parts,
        custom: false,
    })
}

pub fn imported(file: &Path, snapshot: &str) -> BTreeMap<String, Persona> {
    let mut output = BTreeMap::new();
    let Ok(file) = File::open(file) else {
        return output;
    };
    let mut input = Vec::new();
    if file.take(2 * 1024 * 1024).read_to_end(&mut input).is_err() {
        return output;
    }
    let Ok(disk) = serde_json::from_slice::<Value>(&input) else {
        return output;
    };
    let Ok(snapshot) = serde_json::from_str::<Value>(snapshot) else {
        return output;
    };
    let mut indexed = BTreeMap::new();
    for (key, value) in disk["names"].as_object().into_iter().flatten() {
        let Some(id) = uuid(key) else { continue };
        let old = indexed.get(id);
        if old.is_none() || key == id {
            indexed.insert(id, value);
        }
    }
    let rooms: BTreeMap<_, _> = disk
        .get("rooms")
        .and_then(Value::as_object)
        .into_iter()
        .flat_map(Map::values)
        .filter_map(|room| Some((uuid(room.get("owner")?.as_str()?)?, room)))
        .collect();
    let recent = snapshot
        .get("recent")
        .and_then(Value::as_array)
        .into_iter()
        .flatten();
    let active = snapshot
        .get("projects")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .flat_map(|project| {
            project
                .get("sessions")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
        });
    for session in active.chain(recent) {
        let Some(key) = session.get("id").and_then(Value::as_str) else {
            continue;
        };
        let Some(id) = uuid(key) else { continue };
        if let Some(alias) = rooms
            .get(id)
            .and_then(|raw| portrait(raw))
            .map(|mut persona| {
                persona.custom = true;
                persona
            })
            .or_else(|| indexed.get(id).and_then(|raw| portrait(raw)))
        {
            output.insert(key.to_owned(), alias);
        }
    }
    output
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn isolates_appearance_fields_and_rejects_control_names() {
        assert!(portrait(&json!({"name":"Nina\u{2066}", "look":"f"})).is_none());
        let person = portrait(&json!({"name":"Nina", "look":"f", "seed":42, "parts":{"skin":"#c09a83", "token":"ignore", "hair":"invalid"}})).unwrap();
        assert_eq!(
            serde_json::to_value(person).unwrap(),
            json!({"name":"Nina", "look":"f", "seed":42, "parts":{"skin":"#c09a83"}})
        );
    }
}
