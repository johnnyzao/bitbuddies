//! The office connects outbound. Only the configured relay, the local owner and the
//! Project Center catalog can participate. The offline connector remains separate.
use super::*;
use reqwest::{Client, Url, redirect::Policy};
use std::sync::OnceLock;

const POLL: Duration = Duration::from_secs(3);
const MAX_REPLY_BODY: usize = 96 * 1024;

pub(super) struct Pending {
    name: String,
    key: String,
    expires: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Ticket { key: String, code: String, expires_at: u64 }

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Confirmed { profile_id: String, linked_at: u64 }

#[derive(Deserialize)]
struct Queue { jobs: Vec<Work> }

#[derive(Deserialize)]
struct Work { id: String, project: String, task: String, created: u64 }

static CLIENT: OnceLock<Client> = OnceLock::new();

pub(super) fn configuration() -> Option<Url> {
    let value = crate::config::setting("BITBUDDIES_DOT_RELAY_URL").ok().filter(|s| !s.trim().is_empty())
        .or_else(|| option_env!("BITBUDDIES_PUBLIC_DOT_RELAY_URL").map(str::to_owned))?;
    let url = Url::parse(&value).ok()?;
    let transport = url.scheme() == "https" || (cfg!(debug_assertions) && url.scheme() == "http" && url.host_str() == Some("127.0.0.1"));
    (transport && url.path() == "/" && url.host_str().is_some() && url.username().is_empty() &&
        url.password().is_none() && url.query().is_none() && url.fragment().is_none()).then_some(url)
}

pub(super) fn plugin_url() -> Option<String> {
    let value = crate::config::setting("BITBUDDIES_DOT_PLUGIN_URL").ok().filter(|s| !s.trim().is_empty())
        .or_else(|| option_env!("BITBUDDIES_PUBLIC_DOT_PLUGIN_URL").map(str::to_owned))?;
    let url = Url::parse(&value).ok()?;
    (url.scheme() == "https" && url.host_str() == Some("chatgpt.com") && url.port().is_none() &&
        url.username().is_empty() && url.password().is_none() && url.path() != "/" && url.fragment().is_none())
        .then(|| url.to_string())
}

pub(super) fn routes() -> Router<Arc<App>> {
    Router::new()
        .route("/api/dot/pair/open", post(open))
        .route("/api/dot/pair/poll", get(poll))
        .route("/api/dot/pair/confirm", post(confirm))
        .layer(DefaultBodyLimit::max(2048))
}

async fn call<T: serde::de::DeserializeOwned>(base: &Url, path: &str, key: Option<&str>, body: Value) -> Result<T, StatusCode> {
    let client = CLIENT.get_or_init(|| Client::builder().redirect(Policy::none()).timeout(Duration::from_secs(7))
        .build().expect("Dot relay client"));
    let mut request = client.post(base.join(path).expect("fixed relay path")).json(&body);
    if let Some(key) = key { request = request.bearer_auth(key); }
    let mut response = request.send().await.map_err(|_| StatusCode::BAD_GATEWAY)?;
    let status = response.status();
    if !status.is_success() { return Err(status); }
    if response.content_length().is_some_and(|len| len > MAX_REPLY_BODY as u64) { return Err(StatusCode::BAD_GATEWAY); }
    let mut data = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| StatusCode::BAD_GATEWAY)? {
        if data.len() + chunk.len() > MAX_REPLY_BODY { return Err(StatusCode::BAD_GATEWAY); }
        data.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&data).map_err(|_| StatusCode::BAD_GATEWAY)
}

fn bad_relay(status: StatusCode) -> ApiError {
    if status == StatusCode::CONFLICT { error(status, "this account already has an office or the code expired") }
    else if status == StatusCode::TOO_MANY_REQUESTS { error(status, "too many pairing attempts") }
    else if status == StatusCode::UNAUTHORIZED { error(StatusCode::CONFLICT, "the pairing expired or was revoked") }
    else { error(StatusCode::BAD_GATEWAY, "the BitBuddies relay is not available") }
}

fn base() -> Result<Url, ApiError> {
    configuration().ok_or_else(|| error(StatusCode::SERVICE_UNAVAILABLE, "Dot pairing is not configured in this installation"))
}

fn hex_n(s: &str, size: usize) -> bool {
    s.len() == size && s.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Open { name: String }

async fn open(State(app): State<Arc<App>>, Json(body): Json<Open>) -> ApiResult {
    let name = body.name.trim();
    if name.is_empty() || name.chars().count() > 40 || name.chars().any(char::is_control) { return Err(bad_input()); }
    let relay = base()?;
    {
        let registry = app.dot.lock().expect("dot lock");
        if registry.store.link.is_some() { return Err(error(StatusCode::CONFLICT, "disconnect the active Dot before pairing another")); }
    }
    let ticket: Ticket = call(&relay, "/office/pair/open", None, json!({})).await.map_err(bad_relay)?;
    if !hex_n(&ticket.key, 64) || ticket.code.len() != 8 || !ticket.code.bytes().all(|b| b.is_ascii_uppercase() || (b'2'..=b'9').contains(&b)) ||
        ticket.expires_at <= now() || ticket.expires_at.saturating_sub(now()) > 6 * 60_000 {
        return Err(bad_relay(StatusCode::BAD_GATEWAY));
    }
    app.dot.lock().expect("dot lock").pairing = Some(Pending { name: name.to_owned(), key: ticket.key, expires: ticket.expires_at });
    Ok(Json(json!({ "code": ticket.code, "expiresAt": ticket.expires_at })))
}

fn pending(app: &App) -> Option<(String, String)> {
    let registry = app.dot.lock().expect("dot lock");
    let pair = registry.pairing.as_ref().filter(|p| p.expires > now())?;
    Some((pair.key.clone(), pair.name.clone()))
}

async fn poll(State(app): State<Arc<App>>) -> ApiResult {
    let Some((key, _)) = pending(&app) else { return Ok(Json(json!({"status":"expired"}))); };
    let reply: Value = call(&base()?, "/office/pair/poll", Some(&key), json!({})).await.map_err(bad_relay)?;
    Ok(Json(json!({"status":reply["status"], "fingerprint":reply["fingerprint"]})))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Accept { fingerprint: String }

async fn confirm(State(app): State<Arc<App>>, Json(body): Json<Accept>) -> ApiResult {
    if body.fingerprint.len() != 6 || !body.fingerprint.bytes().all(|b| b.is_ascii_hexdigit()) { return Err(bad_input()); }
    let Some((key, name)) = pending(&app) else { return Err(error(StatusCode::CONFLICT, "pairing expired")); };
    let relay = base()?;
    let answer: Confirmed = call(&relay, "/office/pair/confirm", Some(&key), json!({"fingerprint":body.fingerprint})).await.map_err(bad_relay)?;
    if !hex_n(&answer.profile_id, 64) || answer.linked_at == 0 { return Err(bad_relay(StatusCode::BAD_GATEWAY)); }
    let result = {
        let mut registry = app.dot.lock().expect("dot lock");
        if registry.store.link.as_ref().is_some_and(|link| link.relay_key.as_ref() == Some(&key)) {
            return Ok(Json(json!({"linked": true})));
        }
        if registry.store.link.is_some() || !registry.pairing.as_ref().is_some_and(|pair| pair.key == key) {
            Err(error(StatusCode::CONFLICT, "the pairing changed while confirming"))
        } else {
            registry.store.link = Some(Link {
                id: random_hex(8), dot: name, token_sha256: String::new(), created_at: now(),
                profile_id: Some(answer.profile_id), relay_key: Some(key.clone()),
            });
            registry.pairing = None;
            let result = registry.save();
            if result.is_err() { registry.store.link = None; }
            result
        }
    };
    if let Err(failure) = result {
        let _ = call::<Value>(&relay, "/office/pair/revoke", Some(&key), json!({})).await;
        return Err(failure);
    }
    Ok(Json(json!({"linked": true})))
}

pub(super) async fn revoke(app: &App) -> Result<(), ApiError> {
    let before = app.dot.lock().expect("dot lock").store.link.clone();
    let Some(before) = before else { return Ok(()); };
    if let Some(key) = before.relay_key.as_deref() {
        match call::<Value>(&base()?, "/office/pair/revoke", Some(key), json!({})).await {
            Ok(_) | Err(StatusCode::UNAUTHORIZED) => (),
            Err(status) => return Err(bad_relay(status)),
        }
    }
    let mut registry = app.dot.lock().expect("dot lock");
    if registry.store.link.as_ref().is_some_and(|link| link.id == before.id) {
        registry.store.link = None;
        if let Err(failure) = registry.save() { registry.store.link = Some(before); return Err(failure); }
    }
    Ok(())
}

fn publishable_projects(app: &App) -> HashMap<String, String> {
    codex_workspace::projects(app).unwrap_or_default().into_iter().filter(|project| {
        !project.is_empty() && project.len() <= 100 && !project.contains(['\\', '/']) && !project.chars().any(char::is_control)
    }).take(200).map(|name| (digest(&name), name)).collect()
}

fn launch_once(app: &Arc<App>, expected: &Link, work: Work, projects: &HashMap<String, String>) -> Value {
    if !work.id.strip_prefix("dot_").is_some_and(|id| hex_n(id, 24)) || work.task.trim().is_empty() ||
        work.task.len() > MAX_TASK || work.task.contains('\0') {
        return json!({"status":"failed", "result":"Invalid request."});
    }
    // Both connector transports use the durable reservation before launching Codex.
    if find(app, expected, &work.id).is_none() {
        let Some(project) = projects.get(&work.project) else {
            return json!({"status":"failed", "result":"Project is no longer shared."});
        };
    if now().saturating_sub(work.created) > 10 * 60_000 && find(app, expected, &work.id).is_none() {
        return json!({"status":"failed", "result":"This request is too old to launch."});
    }
    if let Err(message) = launch(app, expected, &work.id, project, &work.task) {
            return json!({"status":"failed", "result":message});
        }
    }
    let row = follow(app, expected, &json!({"request_id":work.id}));
    match row {
        Ok(d) => {
            let status = match d["status"].as_str() { Some("completed") => "completed", Some("failed" | "closed" | "interrupted") => "failed", _ => "running" };
            let output = if status == "failed" { &d["error"] } else { &d["reply"] };
            json!({"status":status,"sessionId":d["session_id"],"result":output})
        }
        Err(_) => json!({"status":"failed"}),
    }
}

pub(crate) async fn run(app: Arc<App>) {
    let Some(base) = configuration() else { return };
    loop {
        let link = app.dot.lock().expect("dot lock").store.link.clone();
        if let Some(link) = link && let Some(key) = link.relay_key.as_deref() {
            let projects = publishable_projects(&app);
            let catalog: Vec<_> = projects.iter().map(|(id, label)| json!({"id":id,"label":label})).collect();
            if let Ok(queue) = call::<Queue>(&base, "/office/work/poll", Some(key), json!({"projects":catalog})).await {
                for work in queue.jobs.into_iter().take(3) {
                    let id = work.id.clone();
                    let update = launch_once(&app, &link, work, &projects);
                    let _ = call::<Value>(&base, "/office/work/report", Some(key), json!({"requestId": id, "update": update})).await;
                }
            }
        }
        tokio::time::sleep(POLL).await;
    }
}
