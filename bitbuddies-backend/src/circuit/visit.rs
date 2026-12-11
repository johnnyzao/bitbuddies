use crate::{api::App, office::str_at};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::HashMap, sync::Arc, time::Duration};

const MAX_ROOMS: usize = 64;
const MAX_AGENTS: usize = 128;
const MAX_LABEL: usize = 80;

const HAIR_STYLES: &[&str] = &[
    "short", "buzz", "spiky", "side_part", "curly", "afro", "bob", "long", "ponytail", "bun",
    "pigtails", "mohawk", "bald", "wavy",
];
const TOP_STYLES: &[&str] = &[
    "tshirt", "hoodie", "shirt_tie", "sweater", "jacket", "blouse", "polo",
];
const BOTTOM_STYLES: &[&str] = &["pants", "shorts", "skirt"];
const ACCESSORIES: &[&str] = &[
    "none", "glasses", "sunglasses", "headphones", "cap", "beanie", "earrings", "bow",
];
const FACIAL_HAIR: &[&str] = &["none", "stubble", "beard", "mustache", "goatee"];

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Room {
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    slot: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    seed: Option<u32>,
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
#[serde(rename_all = "lowercase")]
enum AgentKind {
    Main,
    Sub,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Provider {
    Claude,
    Codex,
    Antigravity,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Look {
    F,
    M,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum ActivityKind {
    Prompt,
    Think,
    Respond,
    Read,
    Search,
    Edit,
    Write,
    Run,
    Test,
    Git,
    Web,
    Browser,
    Plan,
    Delegate,
    Communicate,
    Ask,
    Mcp,
    Skill,
    Wait,
    Error,
    Compact,
    Done,
    Other,
}

#[derive(Clone, Debug, Default, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(crate) struct AppearanceParts {
    #[serde(skip_serializing_if = "Option::is_none")]
    skin: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    hair: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    hair_style: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    eyes: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    top: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    top_accent: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    top_style: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    bottom: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    bottom_style: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    shoes: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    accessory: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    accessory_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    facial_hair: Option<String>,
}

impl AppearanceParts {
    pub(crate) fn valid(&self) -> bool {
        self.skin.as_deref().is_none_or(valid_hex)
            && self.hair.as_deref().is_none_or(valid_hex)
            && self.hair_style.as_deref().is_none_or(|v| HAIR_STYLES.contains(&v))
            && self.eyes.as_deref().is_none_or(valid_hex)
            && self.top.as_deref().is_none_or(valid_hex)
            && self.top_accent.as_deref().is_none_or(valid_hex)
            && self.top_style.as_deref().is_none_or(|v| TOP_STYLES.contains(&v))
            && self.bottom.as_deref().is_none_or(valid_hex)
            && self.bottom_style.as_deref().is_none_or(|v| BOTTOM_STYLES.contains(&v))
            && self.shoes.as_deref().is_none_or(valid_hex)
            && self.accessory.as_deref().is_none_or(|v| ACCESSORIES.contains(&v))
            && self.accessory_color.as_deref().is_none_or(valid_hex)
            && self.facial_hair.as_deref().is_none_or(|v| FACIAL_HAIR.contains(&v))
    }

    fn is_empty(&self) -> bool {
        self.skin.is_none()
            && self.hair.is_none()
            && self.hair_style.is_none()
            && self.eyes.is_none()
            && self.top.is_none()
            && self.top_accent.is_none()
            && self.top_style.is_none()
            && self.bottom.is_none()
            && self.bottom_style.is_none()
            && self.shoes.is_none()
            && self.accessory.is_none()
            && self.accessory_color.is_none()
            && self.facial_hair.is_none()
    }
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub(super) struct Agent {
    room: usize,
    name: String,
    status: Status,
    #[serde(skip_serializing_if = "Option::is_none")]
    kind: Option<AgentKind>,
    #[serde(skip_serializing_if = "Option::is_none")]
    provider: Option<Provider>,
    #[serde(skip_serializing_if = "Option::is_none")]
    look: Option<Look>,
    #[serde(skip_serializing_if = "Option::is_none")]
    seed: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    appearance_seed: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    parts: Option<AppearanceParts>,
    #[serde(skip_serializing_if = "Option::is_none")]
    activity_kind: Option<ActivityKind>,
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
                    && agents.iter().all(|agent| {
                        agent.room < self.rooms.len()
                            && valid_label(&agent.name)
                            && agent.parts.as_ref().is_none_or(AppearanceParts::valid)
                    })
            })
    }
}

fn valid_hex(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 7 && bytes[0] == b'#' && bytes[1..].iter().all(u8::is_ascii_hexdigit)
}

fn hex_at(value: &Value, key: &str) -> Option<String> {
    let raw = value.get(key).and_then(Value::as_str)?;
    valid_hex(raw).then(|| raw.to_ascii_lowercase())
}

fn enum_at(value: &Value, key: &str, allowed: &[&str]) -> Option<String> {
    let raw = value.get(key).and_then(Value::as_str)?;
    allowed.contains(&raw).then(|| raw.to_string())
}

fn u32_at(value: &Value, key: &str) -> Option<u32> {
    value
        .get(key)
        .and_then(Value::as_u64)
        .and_then(|n| u32::try_from(n).ok())
}

fn project_parts(value: &Value) -> Option<AppearanceParts> {
    if !value.is_object() {
        return None;
    }
    let parts = AppearanceParts {
        skin: hex_at(value, "skin"),
        hair: hex_at(value, "hair"),
        hair_style: enum_at(value, "hairStyle", HAIR_STYLES),
        eyes: hex_at(value, "eyes"),
        top: hex_at(value, "top"),
        top_accent: hex_at(value, "topAccent"),
        top_style: enum_at(value, "topStyle", TOP_STYLES),
        bottom: hex_at(value, "bottom"),
        bottom_style: enum_at(value, "bottomStyle", BOTTOM_STYLES),
        shoes: hex_at(value, "shoes"),
        accessory: enum_at(value, "accessory", ACCESSORIES),
        accessory_color: hex_at(value, "accessoryColor"),
        facial_hair: enum_at(value, "facialHair", FACIAL_HAIR),
    };
    (!parts.is_empty()).then_some(parts)
}

fn activity_kind(value: &Value) -> Option<ActivityKind> {
    let kind = value.get("activity").and_then(|a| a.get("kind")).and_then(Value::as_str)?;
    match kind {
        "prompt" => Some(ActivityKind::Prompt),
        "think" => Some(ActivityKind::Think),
        "respond" => Some(ActivityKind::Respond),
        "read" => Some(ActivityKind::Read),
        "search" => Some(ActivityKind::Search),
        "edit" => Some(ActivityKind::Edit),
        "write" => Some(ActivityKind::Write),
        "run" => Some(ActivityKind::Run),
        "test" => Some(ActivityKind::Test),
        "git" => Some(ActivityKind::Git),
        "web" => Some(ActivityKind::Web),
        "browser" => Some(ActivityKind::Browser),
        "plan" => Some(ActivityKind::Plan),
        "delegate" => Some(ActivityKind::Delegate),
        "communicate" => Some(ActivityKind::Communicate),
        "ask" => Some(ActivityKind::Ask),
        "mcp" => Some(ActivityKind::Mcp),
        "skill" => Some(ActivityKind::Skill),
        "wait" => Some(ActivityKind::Wait),
        "error" => Some(ActivityKind::Error),
        "compact" => Some(ActivityKind::Compact),
        "done" => Some(ActivityKind::Done),
        "other" => Some(ActivityKind::Other),
        _ => None,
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
        rooms.push(Room {
            name,
            slot: u32_at(room, "slot"),
            seed: u32_at(room, "seed"),
        });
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
            if name.is_empty() {
                return None;
            }
            let kind = match str_at(row, "kind") {
                "main" => Some(AgentKind::Main),
                "sub" => Some(AgentKind::Sub),
                _ => None,
            };
            let provider = match str_at(row, "provider") {
                "claude" => Some(Provider::Claude),
                "codex" => Some(Provider::Codex),
                "antigravity" => Some(Provider::Antigravity),
                _ => None,
            };
            let look = match str_at(row, "look") {
                "f" => Some(Look::F),
                "m" => Some(Look::M),
                _ => None,
            };
            Some(Agent {
                room,
                name,
                status,
                kind,
                provider,
                look,
                seed: u32_at(row, "seed"),
                appearance_seed: u32_at(row, "appearanceSeed"),
                parts: row.get("parts").and_then(project_parts),
                activity_kind: activity_kind(row),
            })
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
        if circuit.ensure_protocol().await.is_err() {
            continue;
        }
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
                "slot":2,"seed":4242,"effect":{"message":"secret patch"}}],
            "agents": [{"id":"private-id","roomId":"C:/private/circuit","name":"Brígida","status":"working",
                "kind":"main","provider":"claude","look":"f","seed":77,"appearanceSeed":88,
                "parts":{"hairStyle":"bob","top":"#1234AB","unknown":"secret"},
                "activity":{"kind":"edit","text":"secret file.ts","detail":"secret diff"},
                "sessionId":"secret session","recent":[{"text":"secret conversation"}],
                "terminal":"secret terminal","tasks":["secret code"]}],
            "accounts":[{"email":"secret email"}],"ptys":["secret pty"]
        }));
        assert!(result.valid());
        assert_eq!(
            serde_json::to_value(result).unwrap(),
            json!({
                "rooms":[{"name":"Real project","slot":2,"seed":4242}],
                "agents":[{
                    "room":0,"name":"Brígida","status":"working",
                    "kind":"main","provider":"claude","look":"f","seed":77,"appearanceSeed":88,
                    "parts":{"hairStyle":"bob","top":"#1234ab"},
                    "activityKind":"edit"
                }]
            })
        );
    }
}
