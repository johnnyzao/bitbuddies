use crate::{api::App, office::str_at};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::HashMap, sync::Arc, time::Duration};

const MAX_ROOMS: usize = 64;
const MAX_AGENTS: usize = 128;
const MAX_LABEL: usize = 80;

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Room {
    name: String,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Status {
    Working,
    Waiting,
    Idle,
    Shell,
    Done,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Agent {
    room: usize,
    name: String,
    status: Status,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Interior {
    pub rooms: Vec<Room>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub agents: Option<Vec<Agent>>,
}

impl Interior {
    pub fn valid(&self) -> bool {
        self.rooms.len() <= MAX_ROOMS
            && self.rooms.iter().all(|room| valid_label(&room.name))
            && self.agents.as_ref().is_none_or(|agents| {
                agents.len() <= MAX_AGENTS
                    && agents
                        .iter()
                        .all(|agent| agent.room < self.rooms.len() && valid_label(&agent.name))
            })
    }
}

fn valid_label(value: &str) -> bool {
    !value.is_empty() && value.chars().count() <= MAX_LABEL && !value.chars().any(char::is_control)
}

fn label(value: &str) -> String {
    value
        .trim()
        .chars()
        .filter(|ch| !ch.is_control())
        .take(MAX_LABEL)
        .collect()
}

fn project(value: &Value) -> Interior {
    let mut rooms = Vec::new();
    let mut indices = HashMap::new();
    for room in value["rooms"].as_array().into_iter().flatten() {
        let id = str_at(room, "id");
        let name = label(str_at(room, "name"));
        if id.is_empty() || id.starts_with("demo:") || name.is_empty() || indices.contains_key(id) {
            continue;
        }
        indices.insert(id, rooms.len());
        rooms.push(Room { name });
        if rooms.len() == MAX_ROOMS {
            break;
        }
    }
    let agents = value["agents"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|row| {
            let room = *indices.get(str_at(row, "roomId"))?;
            if str_at(row, "id").starts_with("demo:") || str_at(row, "account").starts_with("demo:")
            {
                return None;
            }
            let status = match str_at(row, "status") {
                "working" => Status::Working,
                "waiting" => Status::Waiting,
                "idle" => Status::Idle,
                "shell" => Status::Shell,
                "done" => Status::Done,
                _ => return None,
            };
            let name = label(str_at(row, "name"));
            (!name.is_empty()).then_some(Agent { room, name, status })
        })
        .take(MAX_AGENTS)
        .collect();
    Interior {
        rooms,
        agents: Some(agents),
    }
}

pub(crate) async fn publish(app: Arc<App>) {
    let mut timer = tokio::time::interval(Duration::from_secs(3));
    timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    loop {
        timer.tick().await;
        let Some(circuit) = app
            .circuit
            .read()
            .expect("circuit lock")
            .clone()
            .filter(|row| row.credential.is_none())
        else {
            continue;
        };
        let Ok(url) = circuit.url.join("/v1/circuit/office") else {
            continue;
        };
        let Some(token) = circuit.account.sharing_token().await else {
            continue;
        };
        let interior = project(&app.office.lock().expect("office lock").snapshot);
        let reply = circuit
            .client
            .post(url)
            .bearer_auth(&token)
            .timeout(Duration::from_secs(2))
            .json(&interior)
            .send()
            .await;
        if reply.is_ok_and(|response| response.status() == reqwest::StatusCode::UNAUTHORIZED) {
            let _ = circuit.account.clear_if(&token).await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn public_scene_contains_labels_and_status_not_work_content() {
        let result = project(&json!({
            "rooms": [{"id":"C:/private/circuit","name":"Real project","path":"C:/private/circuit",
                "effect":{"message":"secret patch"}}],
            "agents": [{"id":"private-id","roomId":"C:/private/circuit","name":"Brígida","status":"working",
                "sessionId":"secret session","recent":[{"text":"secret conversation"}],
                "terminal":"secret terminal","tasks":["secret code"]}],
            "accounts":[{"email":"secret email"}],"ptys":["secret pty"]
        }));
        assert!(result.valid());
        assert_eq!(
            serde_json::to_value(result).unwrap(),
            json!({
                "rooms":[{"name":"Real project"}],
                "agents":[{"room":0,"name":"Brígida","status":"working"}]
            })
        );
    }
}
