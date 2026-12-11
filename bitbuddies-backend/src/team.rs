//! Personal defaults for explicitly managed office chats.
use crate::{
    api::{ApiError, ApiResult, App, bad_input, error},
    office::atomic_json,
    remote::Access,
};
use axum::{Extension, Json, extract::State, http::{StatusCode, header}};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{collections::BTreeMap, fs, io::{self, Read, Write}, path::{Path, PathBuf}, sync::Arc};

pub(crate) const UNAVAILABLE: &str = "The selected team is unavailable for this session.";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Policy {
    #[default]
    Auto,
    Manual,
}

#[derive(Clone, Copy, Debug, Ord, PartialOrd, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Role {
    Explorer,
    Researcher,
    Worker,
    Architect,
}

impl Role {
    pub(crate) const ALL: [Self; 4] = [Self::Explorer, Self::Researcher, Self::Worker, Self::Architect];
    pub(crate) fn id(self) -> &'static str {
        match self {
            Self::Explorer => "explorer",
            Self::Researcher => "researcher",
            Self::Worker => "worker",
            Self::Architect => "architect",
        }
    }

    fn purpose(self) -> &'static str {
        match self {
            Self::Explorer => "Inspect a bounded area of the codebase and report relevant files and evidence.",
            Self::Researcher => "Verify a concrete documentation or research question and report the sources.",
            Self::Worker => "Implement one independent, explicitly scoped task and report the checks run.",
            Self::Architect => "Review one consequential decision and report evidence, tradeoffs, and a recommendation.",
        }
    }

    pub(crate) fn native_id(self) -> String { format!("bitbuddies-{}", self.id()) }

    pub(crate) fn instructions(self) -> String {
        format!("{} Stay within the assigned scope and permissions. Do not start further subagents. Return concise findings to the parent.", self.purpose())
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Choice {
    pub(crate) model: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) effort: Option<String>,
}

#[derive(Clone, Copy, Debug, Ord, PartialOrd, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Engine { Codex, Claude, Antigravity }

pub(crate) type Roster = BTreeMap<Role, Choice>;

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub(crate) struct Settings {
    pub(crate) policy: Policy,
    pub(crate) mappings: BTreeMap<Engine, Roster>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct SessionTeam {
    pub(crate) policy: Policy,
    pub(crate) roster: Roster,
}

impl SessionTeam {
    pub(crate) fn valid(&self, engine: Engine) -> bool {
        !self.roster.is_empty() && self.roster.values().all(|choice| choice.valid(engine))
    }

    pub(crate) fn instructions(&self) -> String {
        let roles = self.roster.keys().map(|role| format!("- {}: {}", role.native_id(), role.purpose()))
            .collect::<Vec<_>>().join("\n");
        let policy = match self.policy {
            Policy::Auto => "When there is a bounded, independent piece of work, delegate it to a relevant role below. Handle small or sequential tasks directly. Run at most one team subagent at a time.",
            Policy::Manual => "Do not proactively delegate. When the user explicitly requests a subagent on this team, use the relevant role below.",
        };
        format!("BitBuddies personal team for this session. {policy}\nUse only the configured team role for that delegation. If its selected model or role is unavailable, state that explicitly rather than substituting a model, provider or account.\n{roles}")
    }

    pub(crate) fn claude_agents(&self) -> Value {
        let mut agents = serde_json::Map::new();
        for (&role, choice) in &self.roster {
            let mut agent = json!({"description": role.purpose(), "prompt": role.instructions(), "model": choice.model});
            if let Some(effort) = &choice.effort { agent["effort"] = json!(effort); }
            agents.insert(role.native_id(), agent);
        }
        Value::Object(agents)
    }

    pub(crate) fn codex_files(&self) -> io::Result<(TeamFiles, Value)> {
        if !self.valid(Engine::Codex) { return Err(io::Error::other(UNAVAILABLE)); }
        let mut files = TeamFiles::new()?;
        let mut agents = json!({"enabled":true, "max_concurrent_threads_per_session":1});
        for (&role, choice) in &self.roster {
            let id = role.native_id();
            let mut body = format!("name = {}\ndescription = {}\nmodel = {}\ndeveloper_instructions = {}\n",
                json!(id), json!(role.purpose()), json!(choice.model), json!(role.instructions()));
            if let Some(effort) = &choice.effort { body.push_str(&format!("model_reasoning_effort = {}\n", json!(effort))); }
            let path = files.write(&format!("{id}.toml"), &body)?;
            agents[&id] = json!({"config_file":crate::office::display_path(&path),"description":role.purpose()});
        }
        Ok((files, json!({"agents":agents})))
    }

    pub(crate) fn antigravity_files(&self) -> io::Result<TeamFiles> {
        if !self.valid(Engine::Antigravity) { return Err(io::Error::other(UNAVAILABLE)); }
        let mut files = TeamFiles::new()?;
        files.mkdir(".agents")?;
        files.mkdir(".agents/agents")?;
        for (&role, choice) in &self.roster {
            let id = role.native_id();
            let tools = match role {
                Role::Worker => "[read_file, edit_file, run_command]",
                Role::Explorer => "[read_file]",
                Role::Researcher | Role::Architect => "[read_file, search_web]",
            };
            let body = format!("---\nname: {}\ndescription: {}\nmainAgent: false\nsubagent: true\nmodel: {}\ntools: {}\n---\n{}\n",
                id, json!(role.purpose()), choice.model, tools, role.instructions());
            files.write(&format!(".agents/agents/{id}.md"), &body)?;
        }
        files.write("AGENTS.md", &self.instructions())?;
        Ok(files)
    }
}

pub(crate) struct TeamFiles {
    pub(crate) root: PathBuf,
    entries: Vec<(PathBuf, bool)>,
}

impl TeamFiles {
    fn new() -> io::Result<Self> {
        let root = std::env::temp_dir().join(format!("bitbuddies-team-{}", crate::office::unique_id()));
        #[cfg(unix)] {
            use std::os::unix::fs::DirBuilderExt;
            fs::DirBuilder::new().mode(0o700).create(&root)?;
        }
        #[cfg(not(unix))]
        fs::create_dir(&root)?;
        Ok(Self { root, entries: Vec::new() })
    }
    fn mkdir(&mut self, relative: &str) -> io::Result<()> {
        let path = self.root.join(relative);
        fs::create_dir(&path)?;
        self.entries.push((path, true));
        Ok(())
    }
    fn write(&mut self, relative: &str, body: &str) -> io::Result<PathBuf> {
        let path = self.root.join(relative);
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)] { use std::os::unix::fs::OpenOptionsExt; options.mode(0o600); }
        let mut file = options.open(&path)?;
        self.entries.push((path.clone(), false));
        file.write_all(body.as_bytes())?;
        Ok(path)
    }
}

impl Drop for TeamFiles {
    fn drop(&mut self) {
        for (path, dir) in self.entries.iter().rev() {
            let _ = if *dir { fs::remove_dir(path) } else { fs::remove_file(path) };
        }
        let _ = fs::remove_dir(&self.root);
    }
}

#[derive(Deserialize)]
struct CodexAgent {
    name: String,
    model: String,
    model_reasoning_effort: Option<String>,
}

pub(crate) fn read_codex_profile(path: &Path) -> Roster {
    let agents = path.join("agents");
    if !agents.symlink_metadata().is_ok_and(|meta| meta.file_type().is_dir()) { return Roster::new(); }
    Role::ALL.into_iter().filter_map(|role| {
        let path = agents.join(format!("{}.toml", role.id()));
        if !path.symlink_metadata().is_ok_and(|meta| meta.file_type().is_file() && meta.len() <= 32 * 1024) { return None; }
        let mut text = String::new();
        fs::File::open(path).ok()?.take(32 * 1024 + 1).read_to_string(&mut text).ok()?;
        if text.len() > 32 * 1024 { return None; }
        let agent: CodexAgent = toml::from_str(&text).ok()?;
        if agent.name != role.id() { return None; }
        let choice = Choice { model: agent.model, effort: agent.model_reasoning_effort };
        choice.valid(Engine::Codex).then_some((role, choice))
    }).collect()
}

pub(crate) fn host_codex_roster() -> Roster {
    let home = std::env::var_os("CODEX_HOME").map(PathBuf::from)
        .or_else(|| crate::host_hooks::home().map(|path| path.join(".codex")));
    home.as_deref().map(read_codex_profile).unwrap_or_default()
}

impl Choice {
    pub(crate) fn valid(&self, engine: Engine) -> bool {
        let effort = self.effort.as_deref();
        match engine {
            Engine::Codex => {
                (1..=96).contains(&self.model.len())
                    && self.model.as_bytes()[0].is_ascii_alphanumeric()
                    && self.model.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_'))
                    && effort.is_none_or(|value| matches!(value, "low" | "medium" | "high" | "xhigh" | "max" | "ultra"))
            }
            Engine::Claude => match self.model.as_str() {
                "haiku" => effort.is_none_or(|value| matches!(value, "low" | "medium" | "high")),
                "sonnet" | "opus" => effort.is_none_or(|value| matches!(value, "low" | "medium" | "high" | "xhigh" | "max")),
                _ => false,
            },
            Engine::Antigravity => matches!(self.model.as_str(), "flash" | "pro") && effort.is_none(),
        }
    }
}

impl Settings {
    fn valid(&self) -> bool {
        self.mappings.iter().all(|(&engine, roles)| roles.values().all(|choice| choice.valid(engine)))
    }
}

pub(crate) struct Store {
    path: PathBuf,
    settings: Option<Settings>,
}

impl Store {
    pub(crate) fn load(path: PathBuf) -> Self {
        let settings = match fs::read(&path) {
            Ok(data) => serde_json::from_slice::<Settings>(&data).ok().filter(Settings::valid),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Some(Settings::default()),
            Err(_) => None,
        };
        Self { path, settings }
    }

    fn save(&mut self, settings: Settings) -> io::Result<()> {
        atomic_json(&self.path, &json!(settings))?;
        self.settings = Some(settings);
        Ok(())
    }
}

pub(crate) fn session(app: &App, engine: Engine, owner: bool) -> Result<Option<SessionTeam>, ApiError> {
    if !owner { return Ok(None); }
    let store = app.team.lock().expect("team");
    let settings = store.settings.as_ref().ok_or_else(unavailable)?;
    Ok(settings.mappings.get(&engine).filter(|roster| !roster.is_empty())
        .map(|roster| SessionTeam { policy: settings.policy, roster: roster.clone() }))
}

pub(crate) fn job(value: &Value, engine: Engine) -> Result<Option<SessionTeam>, &'static str> {
    value.get("team").map(|raw| {
        serde_json::from_value::<SessionTeam>(raw.clone()).ok().filter(|team| team.valid(engine)).ok_or(UNAVAILABLE)
    }).transpose()
}

pub(crate) fn require_helper(app: &App) -> Result<(), ApiError> {
    if app.codex_workspace.lock().expect("codex workspace").accepts_team(app) { Ok(()) } else { Err(unavailable()) }
}

fn unavailable() -> ApiError { error(StatusCode::SERVICE_UNAVAILABLE, UNAVAILABLE) }

fn owner(remote: Option<&Access>) -> Result<(), ApiError> {
    if Access::owner(remote) { Ok(()) } else { Err(error(StatusCode::FORBIDDEN, "Only the office owner can manage the team.")) }
}

pub(crate) async fn get(
    State(app): State<Arc<App>>, remote: Option<Extension<Access>>,
) -> Result<([(header::HeaderName, &'static str); 1], Json<Value>), ApiError> {
    owner(remote.as_deref())?;
    let store = app.team.lock().expect("team");
    let settings = store.settings.as_ref().ok_or_else(unavailable)?;
    Ok(([(header::CACHE_CONTROL, "no-store")], Json(json!(settings))))
}

pub(crate) async fn put(
    State(app): State<Arc<App>>, remote: Option<Extension<Access>>, Json(mut settings): Json<Settings>,
) -> ApiResult {
    owner(remote.as_deref())?;
    if !settings.valid() { return Err(bad_input()); }
    settings.mappings.retain(|_, roster| !roster.is_empty());
    app.team.lock().expect("team").save(settings.clone()).map_err(|_| unavailable())?;
    Ok(Json(json!(settings)))
}

pub(crate) async fn import_codex(
    State(app): State<Arc<App>>, remote: Option<Extension<Access>>,
) -> Result<([(header::HeaderName, &'static str); 1], Json<Value>), ApiError> {
    owner(remote.as_deref())?;
    let roster = if app.config.docker {
        app.codex_workspace.lock().expect("codex workspace").host_team_roster(&app)
    } else { host_codex_roster() };
    if roster.is_empty() { return Err(error(StatusCode::NOT_FOUND, "No compatible Codex team was found.")); }
    Ok(([(header::CACHE_CONTROL, "no-store")], Json(json!(roster))))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, extract::ConnectInfo, http::{Method, Request}};
    use crate::tests::{Fixture, PORT, json_body, request};
    use tower::ServiceExt;

    #[test]
    fn validates_each_engine_without_accepting_arbitrary_arguments() {
        assert!(Choice { model: "gpt-6-luna".into(), effort: Some("high".into()) }.valid(Engine::Codex));
        assert!(!Choice { model: "../another/profile".into(), effort: None }.valid(Engine::Codex));
        assert!(!Choice { model: "sonnet".into(), effort: Some("ultra".into()) }.valid(Engine::Claude));
        assert!(!Choice { model: "gemini-pro".into(), effort: None }.valid(Engine::Antigravity));
        assert!(serde_json::from_value::<Settings>(json!({"policy":"required"})).is_err());
        assert!(serde_json::from_value::<Settings>(json!({"mappings":{"codex":{"other":{"model":"a"}}}})).is_err());
        assert!(serde_json::from_value::<Settings>(json!({"mappings":{"codex":{"worker":{"model":"a","provider":"claude"}}}})).is_err());
    }

    #[test]
    fn native_claude_payload_stays_within_the_selected_roster_and_policy() {
        let team = SessionTeam {
            policy: Policy::Manual,
            roster: [(Role::Explorer, Choice { model: "haiku".into(), effort: Some("low".into()) })].into(),
        };
        assert!(team.valid(Engine::Claude));
        let config = team.claude_agents();
        assert_eq!(config.as_object().unwrap().len(), 1);
        assert_eq!(config["bitbuddies-explorer"]["model"], "haiku");
        assert_eq!(config["bitbuddies-explorer"]["effort"], "low");
        assert!(team.instructions().contains("Do not proactively delegate"));
    }

    #[test]
    fn prepares_native_role_files_and_removes_them_with_the_session() {
        let selection = |model: &str, effort: Option<&str>| SessionTeam { policy: Policy::Auto,
            roster: [(Role::Explorer, Choice { model: model.into(), effort: effort.map(str::to_owned) })].into() };
        let (codex, config) = selection("gpt-6-luna", Some("medium")).codex_files().unwrap();
        let path = PathBuf::from(config["agents"]["bitbuddies-explorer"]["config_file"].as_str().unwrap());
        let source = fs::read_to_string(path).unwrap();
        let parsed: CodexAgent = toml::from_str(&source).unwrap();
        assert_eq!(parsed.model, "gpt-6-luna");
        assert_eq!(parsed.model_reasoning_effort.as_deref(), Some("medium"));
        let root = codex.root.clone();
        drop(codex);
        assert!(!root.exists());

        let agy = selection("flash", None).antigravity_files().unwrap();
        let source = fs::read_to_string(agy.root.join(".agents/agents/bitbuddies-explorer.md")).unwrap();
        assert!(source.contains("model: flash\n") && source.contains("mainAgent: false\n"));
        assert!(fs::read_to_string(agy.root.join("AGENTS.md")).unwrap().contains("bitbuddies-explorer"));
        let root = agy.root.clone();
        drop(agy);
        assert!(!root.exists());
    }

    #[test]
    fn imports_only_known_roles_and_safe_selection_fields() {
        let mut files = TeamFiles::new().unwrap();
        files.mkdir("agents").unwrap();
        files.write("agents/explorer.toml", "name = 'explorer'\nmodel = 'gpt-6-luna'\nmodel_reasoning_effort = 'medium'\ndeveloper_instructions = \"\"\"\nprivate instructions\n\"\"\"").unwrap();
        files.write("agents/worker.toml", "name = 'worker'\nmodel = '../bad-path'").unwrap();
        files.write("agents/architect.toml", "name = 'unrelated'\nmodel = 'gpt-6.2-astra'").unwrap();
        let roster = read_codex_profile(&files.root);
        assert_eq!(json!(roster), json!({"explorer":{"model":"gpt-6-luna","effort":"medium"}}));
    }

    #[tokio::test]
    async fn office_team_api_persists_owner_choices_without_changing_other_engines() {
        let fixture = Fixture::new();
        let (app, router) = fixture.app();
        let router = router.layer(Extension(ConnectInfo("127.0.0.1:5000".parse::<std::net::SocketAddr>().unwrap())));
        let endpoint = "/api/bitbuddies/office/team";
        let put_request = |value: &Value| Request::put(endpoint)
            .header(header::HOST, format!("127.0.0.1:{PORT}"))
            .header(header::ORIGIN, format!("http://127.0.0.1:{PORT}"))
            .header(header::CONTENT_TYPE, "application/json")
            .body(Body::from(value.to_string())).unwrap();
        assert_eq!(json_body(request(&router, Method::GET, endpoint, None).await).await, json!({"policy":"auto","mappings":{}}));
        let valid = json!({"policy":"manual","mappings":{"codex":{"explorer":{"model":"gpt-6-luna","effort":"medium"}}}});
        let reply = router.clone().oneshot(put_request(&valid)).await.unwrap();
        assert_eq!(reply.status(), StatusCode::OK);
        assert_eq!(json_body(reply).await, valid);
        let invalid = json!({"policy":"auto","mappings":{"claude":{"explorer":{"model":"gpt-6-luna"}}}});
        assert_eq!(router.clone().oneshot(put_request(&invalid)).await.unwrap().status(), StatusCode::BAD_REQUEST);
        assert_eq!(json_body(request(&router, Method::GET, endpoint, None).await).await, valid);
        assert_eq!(session(&app, Engine::Codex, true).unwrap().unwrap().policy, Policy::Manual);
        assert!(session(&app, Engine::Claude, true).unwrap().is_none());
        assert!(session(&app, Engine::Codex, false).unwrap().is_none());
        assert_eq!(Store::load(app.config.data.join("team.json")).settings, Some(serde_json::from_value(valid).unwrap()));
        let limited = Access { permissions: true, terminal: true, messages: true, spawn: true, full: false };
        assert!(!limited.allows(endpoint, &Method::GET));
        assert!(!limited.allows(endpoint, &Method::PUT));
        assert!(owner(Some(&limited)).is_err());
    }
}
