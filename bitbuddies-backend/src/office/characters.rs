use super::{path_key, str_at};
use serde_json::{Map, Value, json};

#[derive(Default)]
pub(super) struct CharacterLedger {
    document: Value,
}

impl CharacterLedger {
    pub(super) fn load(value: Option<Value>) -> Self {
        Self {
            document: value
                .filter(Value::is_object)
                .unwrap_or_else(|| json!({"version":1,"names":{},"rooms":{}})),
        }
    }

    pub(super) fn names(&self) -> &Value {
        &self.document["names"]
    }

    pub(super) fn rooms(&self) -> &Value {
        &self.document["rooms"]
    }

    pub(super) fn for_room(&self, room: &str) -> &Value {
        self.rooms()
            .get(room)
            .or_else(|| self.rooms().get(path_key(room)))
            .unwrap_or(&Value::Null)
    }

    pub(super) fn view(&self) -> &Value {
        &self.document
    }

    /// Prepare a single disk transaction. The new claim and any carried name
    /// become visible together only after the caller has committed this document.
    pub(super) fn update(
        &self,
        editor: &Value,
        occupants: &[Value],
        next: Option<&Value>,
        at: u64,
    ) -> Option<Self> {
        let room = str_at(editor, "roomId");
        let session = str_at(editor, "sessionId");
        let old_owner = self.for_room(room)["owner"].as_str();
        if next.is_none() && editor["custom"] != true && old_owner.is_some_and(|id| id != session) {
            return None;
        }
        let mut document = self.document.clone();
        let change = next.cloned().map(|mut new| {
            let replaced = occupants.iter().find(|candidate| {
                candidate["id"] != editor["id"]
                    && candidate["roomId"] == room
                    && candidate["kind"] == "main"
                    && candidate["custom"] == true
            });
            if let Some(previous) = replaced {
                let key = str_at(previous, "sessionId");
                object_slot(&mut document, "names").insert(
                    key.into(),
                    json!({
                        "name":previous["name"], "look":previous["look"], "at":at
                    }),
                );
            }
            new["owner"] = editor["sessionId"].clone();
            new["look"] = editor["look"].clone();
            new["at"] = json!(at);
            if new["parts"].as_object().is_some_and(Map::is_empty) {
                new.as_object_mut()
                    .expect("character fields")
                    .remove("parts");
            }
            new
        });
        let rooms = object_slot(&mut document, "rooms");
        rooms.remove(&path_key(room));
        match change {
            Some(data) => {
                rooms.insert(room.to_owned(), data);
            }
            None => {
                rooms.remove(room);
            }
        }
        Some(Self { document })
    }
}

fn object_slot<'a>(document: &'a mut Value, key: &str) -> &'a mut Map<String, Value> {
    if !document[key].is_object() {
        document[key] = json!({});
    }
    document[key].as_object_mut().expect("initialized")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn handover_and_reset_preserve_identity_across_a_legacy_round_trip() {
        let first = json!({"id":"work:a","sessionId":"a","roomId":"C:/Project","look":"m","kind":"main",
            "name":"Manuel","custom":true});
        let second = json!({"id":"work:b","sessionId":"b","roomId":"C:/Project","look":"f","kind":"main","name":"Lina"});
        let normalized = path_key("C:/Project");
        let rooms = Map::from_iter([
            (
                normalized.clone(),
                json!({"name":"Manuel","owner":"a","look":"m","seed":12}),
            ),
            (
                "/irrelevant".into(),
                json!({"name":"Anton","owner":"c","look":"m","seed":44}),
            ),
        ]);
        let original = CharacterLedger::load(Some(
            json!({"version":1,"rooms":rooms,"extension":{"source":"legacy"}}),
        ));
        assert!(original.update(&second, &[], None, 100).is_none());
        let next = original
            .update(
                &second,
                &[first.clone()],
                Some(&json!({"name":"Marta","seed":92,"parts":{}})),
                250,
            )
            .unwrap();
        assert_eq!(original.for_room("C:/Project")["owner"], "a");
        let reopened = CharacterLedger::load(Some(
            serde_json::from_slice(&serde_json::to_vec(next.view()).unwrap()).unwrap(),
        ));
        assert_eq!(
            reopened.for_room("C:/Project"),
            &json!({"owner":"b","name":"Marta","look":"f","seed":92,"at":250})
        );
        assert_eq!(
            reopened.names()["a"],
            json!({"look":"m","name":"Manuel","at":250})
        );
        assert_eq!(reopened.view()["extension"]["source"], "legacy");
        if normalized != "C:/Project" {
            assert!(reopened.rooms().get(&normalized).is_none());
        }
        let mut first_after = first;
        first_after["custom"] = json!(false);
        assert!(reopened.update(&first_after, &[], None, 300).is_none());
        let cleared = reopened.update(&second, &[], None, 301).unwrap();
        assert!(cleared.for_room("C:/Project").is_null());
        assert_eq!(cleared.for_room("/irrelevant")["owner"], "c");
        assert_eq!(cleared.names()["a"]["name"], "Manuel");
    }
}
