use super::*;

const TIMEOUT: Duration = Duration::from_secs(8);
pub(super) const UNSUPPORTED: &str = "This reasoning level is no longer available for the Codex model.";
pub(super) const UNAVAILABLE: &str = "Could not load Codex reasoning levels.";

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Effort {
    Low,
    Medium,
    High,
    XHigh,
    Max,
    Ultra,
}

#[derive(Deserialize, Serialize)]
pub(crate) struct Catalog {
    model: String,
    levels: Vec<Effort>,
    default: Option<Effort>,
}

#[derive(Deserialize)]
pub(crate) struct Project {
    project: String,
}

pub(crate) use super::skills::CatalogRequest;

#[derive(Deserialize, Serialize)]
pub(crate) struct CatalogReply {
    pub(crate) id: String,
    pub(crate) catalog: Option<Catalog>,
}

type Pending = (CatalogRequest, oneshot::Sender<Option<Catalog>>, bool);

#[derive(Default)]
pub(super) struct Requests(BTreeMap<String, Pending>);

impl Requests {
    fn enqueue(&mut self, project: String) -> Result<oneshot::Receiver<Option<Catalog>>, ApiError> {
        self.0.retain(|_, (_, reply, _)| !reply.is_closed());
        if self.0.len() >= 8 {
            return Err(unavailable());
        }
        let id = unique_id();
        let (send, receive) = oneshot::channel();
        self.0.insert(id.clone(), (CatalogRequest { id, project, session: None }, send, false));
        Ok(receive)
    }

    pub(super) fn take_batch(&mut self) -> Vec<CatalogRequest> {
        self.0.retain(|_, (_, reply, _)| !reply.is_closed());
        self.0.values_mut().filter(|(_, _, sent)| !*sent).take(2).map(|(request, _, sent)| {
            *sent = true;
            request.clone()
        }).collect()
    }
}

fn unavailable() -> ApiError {
    error(StatusCode::SERVICE_UNAVAILABLE, UNAVAILABLE)
}

pub(crate) async fn list(State(app): State<Arc<App>>, Json(body): Json<Project>) -> ApiResult {
    let remote = {
        let mut workspace = app.codex_workspace.lock().expect("codex workspace");
        if !workspace.accepts_effort(&app) {
            return Err(unavailable());
        }
        if !known_project(&app, &workspace, &body.project) {
            return Err(not_found());
        }
        if app.config.docker { Some(workspace.effort_requests.enqueue(body.project.clone())?) } else { None }
    };
    let levels = match remote {
        Some(reply) => tokio::time::timeout(TIMEOUT + Duration::from_secs(3), reply)
            .await.ok().and_then(Result::ok).flatten(),
        None => catalog(app.config.codex_bin.as_deref(), &body.project).await,
    }.ok_or_else(unavailable)?;
    Ok(Json(json!(levels)))
}

pub(crate) async fn complete(State(app): State<Arc<App>>, headers: HeaderMap, Json(body): Json<CatalogReply>) -> ApiResult {
    let host = bridge_id(&app, &headers)?;
    let mut workspace = app.codex_workspace.lock().expect("codex workspace");
    if workspace.host_id != host {
        return Err(bridge_conflict());
    }
    if let Some((_, reply, true)) = workspace.effort_requests.0.remove(&body.id) {
        let _ = reply.send(body.catalog);
    }
    Ok(Json(json!({"ok": true})))
}

pub(crate) async fn catalog(bin: Option<&FsPath>, project: &str) -> Option<Catalog> {
    let (bin, folder) = bin.zip(project_association::local_root()
        .and_then(|root| project_association::project_folder(&root, project)))?;
    tokio::time::timeout(TIMEOUT, async {
        let mut engine = Engine::connect(bin, &folder).await?;
        read(&mut engine, &folder).await
    }).await.ok()?.ok()
}

fn parse_level(value: &Value) -> Option<Effort> {
    serde_json::from_value(value.clone()).ok()
}

fn parse_model(config: &Value, entry: &Value) -> Option<Catalog> {
    let model = entry["displayName"].as_str().or_else(|| entry["model"].as_str())?;
    let mut levels = Vec::new();
    for level in entry["supportedReasoningEfforts"].as_array()? {
        if let Some(level) = parse_level(&level["reasoningEffort"])
            && !levels.contains(&level)
        {
            levels.push(level);
        }
    }
    let recommended = parse_level(&config["model_reasoning_effort"])
        .or_else(|| parse_level(&entry["defaultReasoningEffort"]))
        .filter(|level| levels.contains(level));
    Some(Catalog { model: bounded(model.to_owned(), 96), levels, default: recommended })
}

async fn read(engine: &mut Engine, folder: &FsPath) -> EngineResult<Catalog> {
    let config = engine.call("config/read", json!({"includeLayers":false,"cwd":display_path(folder)})).await?;
    let config = &config["config"];
    if !config.is_object() {
        return Err(UNAVAILABLE);
    }
    let model = config["model"].as_str();
    let mut params = json!({"limit":100,"includeHidden":true});
    if let Some(provider) = config["model_provider"].as_str() {
        params["modelProvider"] = json!(provider);
    }
    for _ in 0..5 {
        let catalog = engine.call("model/list", params.clone()).await?;
        if let Some(entry) = catalog["data"].as_array().and_then(|entries| entries.iter().find(|entry| {
            model.map_or(entry["isDefault"] == true, |model| {
                entry["model"].as_str() == Some(model) || entry["id"].as_str() == Some(model)
            })
        })) {
            return parse_model(config, entry).ok_or(UNAVAILABLE);
        }
        let cursor = catalog["nextCursor"].as_str().filter(|cursor| !cursor.is_empty()).ok_or(UNAVAILABLE)?;
        params["cursor"] = json!(cursor);
    }
    Err(UNAVAILABLE)
}

pub(super) async fn check(engine: &mut Engine, folder: &FsPath, effort: Effort) -> EngineResult<()> {
    if read(engine, folder).await?.levels.contains(&effort) { Ok(()) } else { Err(UNSUPPORTED) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exposes_only_advertised_levels_without_equating_max_and_ultra() {
        let levels = ["low", "high", "xhigh", "max", "ultra", "future", "max"];
        let model = json!({"model":"test", "defaultReasoningEffort":"low",
            "supportedReasoningEfforts":levels.map(|level| json!({"reasoningEffort":level}))});
        let catalog = parse_model(&json!({"model_reasoning_effort":"high"}), &model).unwrap();
        assert_eq!(json!(catalog), json!({"model":"test","levels":["low","high","xhigh","max","ultra"],"default":"high"}));
    }
}
