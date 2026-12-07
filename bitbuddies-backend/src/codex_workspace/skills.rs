use super::*;
use sha2::{Digest, Sha256};

pub(super) type SkillId = String;
pub(super) const TIMEOUT: Duration = Duration::from_secs(8);
pub(super) const UNAVAILABLE: &str = "Could not load Codex skills.";
const MAX_PENDING_REQUESTS: usize = 8;

#[derive(Deserialize)]
pub(crate) struct Project {
    project: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Skill {
    id: SkillId,
    name: String,
    description: String,
    scope: String,
    plugin_id: Option<String>,
}

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct SessionCatalog {
    pub(crate) cwd: String,
    pub(crate) home: String,
}

#[derive(Clone, Serialize, Deserialize)]
pub(crate) struct CatalogRequest {
    pub(crate) id: String,
    pub(crate) project: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) session: Option<SessionCatalog>,
}

#[derive(Serialize, Deserialize)]
pub(crate) struct CatalogReply {
    pub(crate) id: String,
    pub(crate) skills: Option<Vec<Skill>>,
}

type Pending = (CatalogRequest, oneshot::Sender<Option<Vec<Skill>>>, bool);

#[derive(Default)]
pub(super) struct Requests(BTreeMap<String, Pending>);

impl Requests {
    fn enqueue(
        &mut self,
        project: String,
        session: Option<SessionCatalog>,
    ) -> Result<oneshot::Receiver<Option<Vec<Skill>>>, ApiError> {
        self.0.retain(|_, (_, reply, _)| !reply.is_closed());
        if self.0.len() >= MAX_PENDING_REQUESTS {
            return Err(unavailable());
        }
        let id = unique_id();
        let request = CatalogRequest {
            id: id.clone(),
            project,
            session,
        };
        let (send, receive) = oneshot::channel();
        self.0.insert(id, (request, send, false));
        Ok(receive)
    }

    pub(super) fn take_batch(&mut self) -> Vec<CatalogRequest> {
        self.0.retain(|_, (_, reply, _)| !reply.is_closed());
        self.0
            .values_mut()
            .filter(|(_, _, sent)| !*sent)
            .take(2)
            .map(|(request, _, sent)| {
                *sent = true;
                request.clone()
            })
            .collect()
    }

    fn complete(&mut self, body: CatalogReply) {
        if let Some((_, reply, true)) = self.0.remove(&body.id) {
            let _ = reply.send(body.skills);
        }
    }
}

pub(super) fn valid_selection(ids: &[SkillId]) -> bool {
    ids.len() <= 32
        && ids.iter().all(|id| {
            id.len() == 64
                && id
                    .bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        })
}

pub(super) fn unavailable() -> ApiError {
    error(StatusCode::SERVICE_UNAVAILABLE, UNAVAILABLE)
}

pub(crate) async fn list(State(app): State<Arc<App>>, Json(body): Json<Project>) -> ApiResult {
    let remote = {
        let mut workspace = app.codex_workspace.lock().expect("codex workspace");
        if !workspace.accepts_skills(&app) {
            return Err(unavailable());
        }
        if !known_project(&app, &workspace, &body.project) {
            return Err(not_found());
        }
        if app.config.docker {
            Some(workspace.skill_requests.enqueue(body.project.clone(), None)?)
        } else {
            None
        }
    };
    let skills = match remote {
        Some(reply) => tokio::time::timeout(TIMEOUT + Duration::from_secs(3), reply)
            .await
            .ok()
            .and_then(Result::ok)
            .flatten(),
        None => catalog(app.config.codex_bin.as_deref(), &body.project).await,
    }
    .ok_or_else(unavailable)?;
    Ok(Json(json!({"skills": skills})))
}

pub(crate) async fn list_for_session(app: &App, target: SessionCatalog) -> Result<Vec<Skill>, ApiError> {
    let remote = if app.config.docker {
        let mut workspace = app.codex_workspace.lock().expect("codex workspace");
        if !workspace.accepts_skills(app) { return Err(unavailable()); }
        Some(workspace.skill_requests.enqueue(String::new(), Some(target.clone()))?)
    } else {
        None
    };
    let skills = match remote {
        Some(reply) => tokio::time::timeout(TIMEOUT + Duration::from_secs(3), reply)
            .await.ok().and_then(Result::ok).flatten(),
        None => session_catalog(app.config.codex_bin.as_deref(), &target).await,
    }.ok_or_else(unavailable)?;
    // Text mentions in the Codex queue can select only an unambiguous skill name.
    let mut counts = BTreeMap::new();
    for skill in &skills { *counts.entry(skill.name.clone()).or_insert(0) += 1; }
    Ok(skills.into_iter().filter(|skill| counts[&skill.name] == 1).collect())
}

pub(crate) async fn complete(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    Json(body): Json<CatalogReply>,
) -> ApiResult {
    let id = bridge_id(&app, &headers)?;
    let mut workspace = app.codex_workspace.lock().expect("codex workspace");
    if workspace.host_id != id {
        return Err(bridge_conflict());
    }
    workspace.skill_requests.complete(body);
    Ok(Json(json!({"ok": true})))
}

pub(crate) async fn catalog(bin: Option<&FsPath>, project: &str) -> Option<Vec<Skill>> {
    let (bin, folder) = bin.zip(
        project_association::local_root()
            .and_then(|root| project_association::project_folder(&root, project)),
    )?;
    catalog_at(bin, &folder, None).await
}

pub(crate) async fn session_catalog(bin: Option<&FsPath>, target: &SessionCatalog) -> Option<Vec<Skill>> {
    let path = FsPath::new(&target.cwd);
    let home = FsPath::new(&target.home);
    if !path.is_absolute() || !home.is_absolute() { return None; }
    let folder = tokio::fs::canonicalize(path).await.ok()?;
    if !folder.is_dir() { return None; }
    catalog_at(bin?, &folder, Some(home)).await
}

async fn catalog_at(bin: &FsPath, folder: &FsPath, home: Option<&FsPath>) -> Option<Vec<Skill>> {
    static SLOTS: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(4);
    let _slot = SLOTS.try_acquire().ok()?;
    tokio::time::timeout(TIMEOUT, async {
        let mut engine = Engine::connect_with_home(bin, folder, home).await?;
        let skills = list_installed(&mut engine, folder).await?;
        Ok::<_, &'static str>(skills.into_iter().map(|(skill, _)| skill).collect())
    })
    .await
    .ok()?
    .ok()
}

async fn list_installed(
    engine: &mut Engine,
    folder: &FsPath,
) -> EngineResult<Vec<(Skill, String)>> {
    let cwd = display_path(folder);
    let reply = engine
        .call("skills/list", json!({"cwds": [&cwd], "forceReload": true}))
        .await?;
    let entry = reply["data"]
        .as_array()
        .and_then(|entries| {
            entries.iter().find(|entry| {
                entry["cwd"]
                    .as_str()
                    .is_some_and(|dir| project_association::path_eq(dir, &cwd))
            })
        })
        .ok_or(UNAVAILABLE)?;
    let skills = entry["skills"].as_array().ok_or(UNAVAILABLE)?;
    Ok(skills
        .iter()
        .filter_map(|skill| {
            if skill["enabled"] != true {
                return None;
            }
            let name = skill["name"].as_str()?;
            let path = skill["path"].as_str()?;
            let mut hash = Sha256::new();
            hash.update(name);
            hash.update([0]);
            hash.update(path);
            let description = skill["interface"]["shortDescription"]
                .as_str()
                .or_else(|| skill["shortDescription"].as_str())
                .or_else(|| skill["description"].as_str())
                .unwrap_or_default();
            Some((
                Skill {
                    id: format!("{:x}", hash.finalize()),
                    name: name.to_owned(),
                    description: description.chars().take(320).collect(),
                    scope: skill["scope"].as_str().unwrap_or_default().to_owned(),
                    plugin_id: skill["pluginId"].as_str().map(str::to_owned),
                },
                path.to_owned(),
            ))
        })
        .collect())
}

pub(super) async fn resolve(
    engine: &mut Engine,
    folder: &FsPath,
    ids: &[SkillId],
) -> EngineResult<Vec<Value>> {
    let installed = list_installed(engine, folder).await?;
    let mut added = std::collections::BTreeSet::new();
    ids.iter()
        .filter(|id| added.insert(*id))
        .map(|id| {
            let (skill, path) = installed
                .iter()
                .find(|(skill, _)| skill.id == *id)
                .ok_or("One of the selected skills is no longer available. Select it again.")?;
            Ok(json!({"type": "skill", "name": skill.name, "path": path}))
        })
        .collect()
}
