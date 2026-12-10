use crate::{
    api::{ApiError, ApiResult, App, bad_input, error, not_found},
    office::{atomic_json, str_at},
    remote::Access,
    sources::{Session, now},
};
use axum::{
    Extension, Json,
    extract::{Path, State},
    http::StatusCode,
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{collections::BTreeMap, fs, path::PathBuf, sync::Arc};

const REQUEST: &str = "[[BB_RECEPTION_REQUEST:";
const ANSWER: &str = "[[BB_RECEPTION:";
const END: &str = "[[/BB_RECEPTION]]";
const REQUEST_AGE: u64 = 7 * 86_400_000;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Note {
    id: String,
    area: String,
    text: String,
    account: String,
    session_id: String,
    project: String,
    at: u64,
    day: Option<String>,
    #[serde(default)]
    edited: bool,
    #[serde(default)]
    excluded: bool,
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(default)]
struct Data {
    pending: BTreeMap<String, u64>,
    notes: BTreeMap<String, Note>,
}

pub(crate) struct Book {
    path: PathBuf,
    data: Option<Data>,
}

impl Book {
    pub(crate) fn load(path: PathBuf) -> Self {
        let data = match fs::read(&path) {
            Ok(raw) => serde_json::from_slice(&raw).ok(),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Some(Data::default()),
            Err(_) => None,
        };
        Self { path, data }
    }

    fn write(&mut self, data: Data) -> std::io::Result<()> {
        atomic_json(&self.path, &json!(data))?;
        self.data = Some(data);
        Ok(())
    }

    fn issue(&mut self, at: u64) -> Option<String> {
        let mut bytes = [0; 16];
        getrandom::fill(&mut bytes).ok()?;
        let id = bytes.iter().map(|b| format!("{b:02x}")).collect::<String>();
        let mut data = self.data.clone()?;
        data.pending
            .retain(|_, time| at.saturating_sub(*time) < REQUEST_AGE);
        if data.pending.len() >= 8192 {
            return None;
        }
        data.pending.insert(id.clone(), at);
        self.write(data).ok()?;
        Some(id)
    }

    pub(crate) fn collect(&mut self, sessions: &[Session], at: u64) {
        let Some(data) = self.data.as_ref() else {
            return;
        };
        if data.pending.is_empty() {
            return;
        }
        let mut next = None;
        for session in sessions.iter().filter(|s| s.data.parent.is_none()) {
            let mut active = None;
            for entry in &session.data.entries {
                let text = str_at(entry, "text");
                match str_at(entry, "kind") {
                    "user" => {
                        active = marker(text, REQUEST).filter(|token| {
                            next.as_ref()
                                .unwrap_or(data)
                                .pending
                                .get(*token)
                                .is_some_and(|sent| at.saturating_sub(*sent) < REQUEST_AGE)
                        })
                    }
                    "assistant" => {
                        let Some(token) = active else { continue };
                        let Some(rows) = parse_notes(text, token) else {
                            continue;
                        };
                        active = None;
                        let data = next.get_or_insert_with(|| data.clone());
                        if data.pending.remove(token).is_none() {
                            continue;
                        }
                        let when = entry["at"].as_u64().filter(|t| *t > 0).unwrap_or(at);
                        for (key, area, text) in rows {
                            let id = format!("{}:{}:{key}", session.account, session.id);
                            if let Some(note) = data.notes.get_mut(&id) {
                                if !note.edited && !note.excluded {
                                    note.area = area;
                                    note.text = text;
                                }
                            } else {
                                data.notes.insert(
                                    id.clone(),
                                    Note {
                                        id,
                                        area,
                                        text,
                                        account: session.account.clone(),
                                        session_id: session.id.clone(),
                                        project: project_name(&session.data.cwd),
                                        at: when,
                                        day: None,
                                        edited: false,
                                        excluded: false,
                                    },
                                );
                            }
                        }
                    }
                    _ => {}
                }
            }
        }
        if let Some(data) = next
            && self.write(data).is_err()
        {
            eprintln!("Could not save reception notes.");
        }
    }
}

fn project_name(path: &str) -> String {
    path.trim_end_matches(['/', '\\'])
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or_default()
        .chars()
        .take(120)
        .collect()
}

pub(crate) fn requested(
    app: &App,
    remote: Option<&Access>,
    enabled: bool,
    text: &str,
) -> Option<String> {
    if !enabled
        || !Access::owner(remote)
        || text.len() > 18_500
        || text.lines().any(|line| line.starts_with(REQUEST))
        || text.trim_start().starts_with(['/', '$'])
    {
        return None;
    }
    let token = app.reception.lock().ok()?.issue(now())?;
    Some(format!(
        "{text}\n\n{REQUEST}{token}]]\n\
        BitBuddies notebook metadata. Answer normally. Only when this turn produces a concrete work outcome, append a separate block as shown below. \
        Use Portuguese (Portugal), the visible menu or area name, and a concise result. Exclude plans, attempts without a concrete result, validation builds and test counts. Distinguish an observed diagnosis from a completed fix. \
        Keep one short ASCII slug per task, reusing it for the same task within this conversation. Do not repeat previous work unless this turn changes it. \
        Omit the block if there is no result. Output the block as plain text with no code fence, no extra prose after it:\n\
        {ANSWER}{token}]]\n- [task-key] Área: resultado concreto.\n{END}"
    ))
}

fn marker<'a>(text: &'a str, prefix: &str) -> Option<&'a str> {
    if !text.contains(prefix) {
        return None;
    }
    text.lines()
        .find_map(|line| line.trim().strip_prefix(prefix)?.strip_suffix("]]"))
        .filter(|id| id.len() == 32 && id.bytes().all(|c| c.is_ascii_hexdigit()))
}

fn clean_field(value: &str, limit: usize) -> Option<String> {
    let value = value.trim();
    (!value.is_empty() && value.chars().count() <= limit && !value.chars().any(char::is_control))
        .then(|| value.to_owned())
}

fn parse_notes(text: &str, token: &str) -> Option<Vec<(String, String, String)>> {
    let opening = format!("{ANSWER}{token}]]");
    let mut lines = text.lines().skip_while(|line| line.trim() != opening);
    lines.next()?;
    let mut result = Vec::new();
    for line in lines {
        let line = line.trim();
        if line == END {
            return (!result.is_empty()).then_some(result);
        }
        if line.is_empty() {
            continue;
        }
        if result.len() >= 12 {
            return None;
        }
        let (key, value) = line.strip_prefix("- [")?.split_once("] ")?;
        if key.is_empty()
            || key.len() > 48
            || !key
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || c == b'-' || c == b'_')
        {
            return None;
        }
        let (area, result_text) = value.split_once(':')?;
        result.push((
            key.to_ascii_lowercase(),
            clean_field(area, 80)?,
            clean_field(result_text, 600)?,
        ));
    }
    None
}

pub(crate) fn display_text(text: &str) -> &str {
    let offset = [REQUEST, ANSWER]
        .into_iter()
        .filter_map(|prefix| {
            if marker(text, prefix).is_none() {
                return None;
            }
            if text.starts_with(prefix) {
                Some(0)
            } else {
                text.find(&format!("\n{prefix}"))
            }
        })
        .min();
    offset.map_or(text, |i| text[..i].trim_end())
}

pub(crate) fn hide_entries<'a>(entries: impl IntoIterator<Item = &'a mut Value>) {
    for entry in entries {
        for key in ["text", "detail"] {
            let Some(raw) = entry[key].as_str() else {
                continue;
            };
            let shown = display_text(raw);
            if shown.len() != raw.len() {
                entry[key] = json!(shown);
            }
        }
    }
}

pub(crate) fn hide_metadata(sessions: &mut [Session]) {
    for session in sessions {
        hide_entries(
            session
                .data
                .entries
                .iter_mut()
                .chain(session.data.activities.iter_mut()),
        );
        if let Some(turn) = session.data.completed_codex_turn.as_mut() {
            let shown = display_text(&turn.reply);
            if shown.len() != turn.reply.len() {
                turn.reply = shown.to_owned();
            }
        }
    }
}

fn owner(remote: Option<Extension<Access>>) -> Result<(), ApiError> {
    if Access::owner(remote.as_ref().map(|Extension(value)| value)) {
        Ok(())
    } else {
        Err(error(
            StatusCode::FORBIDDEN,
            "reception notebook is private",
        ))
    }
}
fn storage() -> ApiError {
    error(
        StatusCode::SERVICE_UNAVAILABLE,
        "reception notebook is unavailable",
    )
}

pub(crate) async fn list(
    State(app): State<Arc<App>>,
    remote: Option<Extension<Access>>,
) -> ApiResult {
    owner(remote)?;
    let book = app.reception.lock().expect("reception book");
    let data = book.data.as_ref().ok_or_else(storage)?;
    Ok(Json(
        json!({"notes":data.notes.values().collect::<Vec<_>>()}),
    ))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Edit {
    area: Option<String>,
    text: Option<String>,
    day: Option<String>,
    excluded: Option<bool>,
}

fn valid_day(day: &str) -> bool {
    if day.len() != 10 {
        return false;
    }
    chrono::NaiveDate::parse_from_str(day, "%Y-%m-%d").is_ok()
}

pub(crate) async fn edit(
    State(app): State<Arc<App>>,
    remote: Option<Extension<Access>>,
    Path(id): Path<String>,
    Json(edit): Json<Edit>,
) -> ApiResult {
    owner(remote)?;
    let mut book = app.reception.lock().expect("reception book");
    let mut data = book.data.clone().ok_or_else(storage)?;
    let note = data.notes.get_mut(&id).ok_or_else(not_found)?;
    if let Some(area) = edit.area {
        note.area = clean_field(&area, 80).ok_or_else(bad_input)?;
        note.edited = true;
    }
    if let Some(text) = edit.text {
        note.text = clean_field(&text, 600).ok_or_else(bad_input)?;
        note.edited = true;
    }
    if let Some(day) = edit.day {
        if !valid_day(&day) {
            return Err(bad_input());
        }
        note.day = Some(day);
    }
    if let Some(excluded) = edit.excluded {
        note.excluded = excluded;
    }
    let result = json!(note);
    book.write(data).map_err(|_| storage())?;
    Ok(Json(result))
}

#[cfg(test)]
mod tests {
    use super::*;
    const TOKEN: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    #[test]
    fn complete_known_block_only_and_hide_protocol_text() {
        let text =
            format!("Done.\n{ANSWER}{TOKEN}]]\n- [filter] Exportação: Adicionado filtro.\n{END}");
        assert_eq!(
            parse_notes(&text, TOKEN).unwrap(),
            vec![(
                "filter".into(),
                "Exportação".into(),
                "Adicionado filtro.".into()
            )]
        );
        assert!(parse_notes(&text, "other").is_none());
        assert!(parse_notes(text.trim_end_matches(END), TOKEN).is_none());
        assert_eq!(display_text(&text), "Done.");
        assert_eq!(
            display_text(&format!("Original\n\n{REQUEST}{TOKEN}]]\nPrompt")),
            "Original"
        );
        assert!(!valid_day("2026-02-31"));
    }
}

#[cfg(test)]
mod persistence_tests {
    use super::*;
    use crate::{
        config::Provider,
        sources::Transcript,
        tests::{Fixture, json_body, request},
    };
    use axum::http::Method;

    fn session(token: &str, result: &str, from_chat: bool) -> Session {
        let prompt = if from_chat {
            format!("Do the work.\n\n{REQUEST}{token}]]")
        } else {
            "A terminal message".into()
        };
        let at = now();
        let mut data = Transcript::default();
        data.cwd = "/work/project".into();
        data.entries = vec![
            json!({"kind":"user","text":prompt,"at":at}),
            json!({"kind":"assistant","text":format!("Done.\n{ANSWER}{token}]]\n- [export] Exportação: {result}\n{END}"),"at":at}),
        ];
        Session {
            account: "work".into(),
            id: "thread".into(),
            provider: Provider::Codex,
            agent: None,
            file: None,
            size: 0,
            data,
        }
    }

    #[tokio::test]
    async fn reception_notes_are_durable_editable_and_only_collected_from_tagged_chat() {
        let fixture = Fixture::new();
        let (app, routes) = fixture.app();
        let at = now();
        let token = app.reception.lock().unwrap().issue(at).unwrap();
        app.reception
            .lock()
            .unwrap()
            .collect(&[session(&token, "Não importar", false)], at);
        assert_eq!(
            json_body(request(&routes, Method::GET, "/api/reception", None).await).await["notes"],
            json!([])
        );
        let source = session(&token, "Corrigida a exportação.", true);
        app.reception
            .lock()
            .unwrap()
            .collect(std::slice::from_ref(&source), at);
        app.reception.lock().unwrap().collect(&[source], at);
        let notes = json_body(request(&routes, Method::GET, "/api/reception", None).await).await;
        assert_eq!(notes["notes"].as_array().unwrap().len(), 1);
        assert_eq!(notes["notes"][0]["project"], "project");
        let route = "/api/reception/work:thread:export";
        assert_eq!(
            request(
                &routes,
                Method::PATCH,
                route,
                Some(json!({"day":"2026-12-11","text":"Texto revisto."}))
            )
            .await
            .status(),
            StatusCode::OK
        );
        assert_eq!(
            request(
                &routes,
                Method::PATCH,
                route,
                Some(json!({"day":"2026-02-31"}))
            )
            .await
            .status(),
            StatusCode::BAD_REQUEST
        );
        let (restarted, routes) = fixture.app();
        let token2 = restarted.reception.lock().unwrap().issue(at).unwrap();
        restarted
            .reception
            .lock()
            .unwrap()
            .collect(&[session(&token2, "Não substituir edição", true)], at);
        let data = json_body(request(&routes, Method::GET, "/api/reception", None).await).await;
        assert_eq!(data["notes"][0]["text"], "Texto revisto.");
        assert_eq!(data["notes"][0]["day"], "2026-12-11");
        let restricted = routes.layer(Extension(Access {
            permissions: true,
            terminal: true,
            messages: true,
            spawn: true,
            full: false,
        }));
        assert_eq!(
            request(&restricted, Method::GET, "/api/reception", None)
                .await
                .status(),
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            request(
                &restricted,
                Method::PATCH,
                route,
                Some(json!({"excluded":true}))
            )
            .await
            .status(),
            StatusCode::FORBIDDEN
        );
    }
}
