//! Owner-only GitHub data for the project hub.
use crate::{
    api::{ApiResult, App, bad_input},
    project_association as projects,
    remote::Access,
};
use axum::{
    Extension, Json,
    extract::{ConnectInfo, Path, State},
    http::{HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use futures_util::{StreamExt, stream};
use reqwest::{Client, Method, Url, header};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    net::SocketAddr,
    path::{Path as FsPath, PathBuf},
    process::Stdio,
    sync::{Arc, LazyLock},
    time::{Duration, Instant},
};
use tokio::{
    io::AsyncReadExt,
    process::Command,
    sync::{Mutex, OnceCell, Semaphore},
    time::timeout,
};

const API: &str = "https://api.github.com";
const PAGE_SIZE: usize = 100;
const MAX_PAGES: usize = 5;
const MAX_BODY: usize = 4 * 1024 * 1024;
const MAX_DETAILS: usize = 24;
pub(crate) const GH_FLAG: &str = "BITBUDDIES_PROJECT_HUB_GH";
pub(crate) const BRIDGE_LIMIT: usize = 2 * 1024 * 1024;
static HOST_HUB: LazyLock<Hub> = LazyLock::new(Hub::default);
static GH_NO_REFRESH: OnceCell<bool> = OnceCell::const_new();
pub(crate) const MAX_ORIGINS: usize = 512;
const CI_QUERY: &str = "query ProjectHubChecks($ids: [ID!]!) {
  nodes(ids: $ids) {
    ... on Repository {
      nameWithOwner
      defaultBranchRef { target { ... on Commit { statusCheckRollup { state } } } }
    }
  }
}";

static CLIENT: LazyLock<Option<Client>> = LazyLock::new(|| {
    Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(Duration::from_secs(3))
        .timeout(Duration::from_secs(8))
        .user_agent("BitBuddies")
        .build()
        .ok()
});

#[derive(Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Status {
    Ok,
    Partial,
    Unavailable,
    Unauthorized,
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub(crate) enum Read {
    Repos {},
    Detail { repo: String },
}

impl Read {
    fn empty(&self, status: Status) -> Value {
        match self {
            Self::Repos {} => json!({"status":status,"repos":[]}),
            Self::Detail { .. } => empty_detail(status),
        }
    }

    fn valid(&self) -> bool {
        match self {
            Self::Repos {} => true,
            Self::Detail { repo } => valid_repo(repo),
        }
    }

    async fn run(&self, hub: &Hub, token: Result<Option<HeaderValue>, Status>) -> Value {
        match token {
            Err(status) => self.empty(status),
            Ok(token) => match self {
                Self::Repos {} => hub.repos(token).await,
                Self::Detail { repo } => hub.repository(repo, token).await,
            },
        }
    }
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LocalProject {
    pub(crate) project: String,
    pub(crate) full_name: String,
}

#[derive(Clone, Deserialize, Serialize)]
struct Repo {
    #[serde(rename(deserialize = "full_name", serialize = "fullName"))]
    full_name: String,
    description: Option<String>,
    language: Option<String>,
    private: bool,
    #[serde(rename(deserialize = "default_branch", serialize = "branch"))]
    branch: String,
    #[serde(rename(deserialize = "updated_at", serialize = "updatedAt"))]
    updated_at: String,
    #[serde(rename(deserialize = "html_url", serialize = "url"))]
    url: String,
    #[serde(skip_serializing)]
    node_id: String,
    #[serde(skip_serializing_if = "Option::is_none", skip_deserializing)]
    ci: Option<&'static str>,
}

struct Cached {
    at: Instant,
    status: Status,
    data: Value,
}

impl Cached {
    fn new(status: Status, data: Value) -> Self {
        Self {
            at: Instant::now(),
            status,
            data,
        }
    }

    fn fresh(&self) -> bool {
        self.at.elapsed() < Duration::from_secs(if self.status == Status::Ok { 60 } else { 20 })
    }
}

type CredentialKey = Option<[u8; 32]>;

pub(crate) struct Hub {
    listing: Mutex<Option<(CredentialKey, Cached)>>,
    details: Mutex<HashMap<(CredentialKey, String), Cached>>,
    origins: Mutex<Option<(Instant, Vec<LocalProject>)>>,
    detail_slots: Semaphore,
}

impl Default for Hub {
    fn default() -> Self {
        Self {
            listing: Mutex::default(),
            details: Mutex::default(),
            origins: Mutex::default(),
            detail_slots: Semaphore::new(3),
        }
    }
}

fn owner(
    app: &App,
    access: Option<&Access>,
    executor: bool,
    peer: Option<&ConnectInfo<SocketAddr>>,
    headers: &HeaderMap,
) -> bool {
    if executor || crate::personal_executor::enabled() {
        return false;
    }
    match access {
        Some(access) => access.full,
        None => peer.is_some_and(|peer| {
            peer.0.ip().is_loopback()
                || crate::bitbuddies_office::from_docker_host(&app.config, peer.0, headers)
        }),
    }
}

fn credential() -> Result<Option<HeaderValue>, Status> {
    super::ci_watch::token_file()
        .map(|path| crate::updates::read_authorization(&path).map_err(|_| Status::Unavailable))
        .transpose()
}

pub(crate) fn gh_enabled() -> bool {
    crate::config::setting(GH_FLAG).is_ok_and(|value| value.trim() == "1")
}

fn trusted_cli_path(bin: &FsPath) -> Option<PathBuf> {
    let path = bin.canonicalize().ok()?;
    let cwd = std::env::current_dir().ok()?.canonicalize().ok()?;
    if path.parent() == Some(&cwd)
        || projects::local_root().is_some_and(|root| path.starts_with(root))
    {
        return None;
    }
    Some(path)
}

async fn cli_output(bin: &FsPath, args: &[&str]) -> Result<Vec<u8>, Status> {
    let mut command = Command::new(bin);
    command
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .env("GH_PROMPT_DISABLED", "1")
        .env("GH_NO_UPDATE_NOTIFIER", "1")
        .env("GH_NO_EXTENSION_UPDATE_NOTIFIER", "1");
    if let Some(directory) = bin.parent() {
        command.current_dir(directory);
    }
    for key in [
        "GH_DEBUG",
        "GH_TOKEN",
        "GITHUB_TOKEN",
        "GH_ENTERPRISE_TOKEN",
        "GITHUB_ENTERPRISE_TOKEN",
    ] {
        command.env_remove(key);
    }
    #[cfg(windows)]
    command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    let mut child = command.spawn().map_err(|_| Status::Unavailable)?;
    let mut bytes = Vec::new();
    child
        .stdout
        .take()
        .ok_or(Status::Unavailable)?
        .take(4097)
        .read_to_end(&mut bytes)
        .await
        .map_err(|_| Status::Unavailable)?;
    if bytes.len() > 4096 {
        return Err(Status::Unavailable);
    }
    if !child
        .wait()
        .await
        .map_err(|_| Status::Unavailable)?
        .success()
    {
        return Err(Status::Unauthorized);
    }
    Ok(bytes)
}

fn cli_header(bytes: &[u8]) -> Result<HeaderValue, Status> {
    let token = std::str::from_utf8(bytes)
        .map_err(|_| Status::Unavailable)?
        .trim();
    if token.is_empty()
        || !token
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
    {
        return Err(Status::Unauthorized);
    }
    let mut header = HeaderValue::from_maybe_shared(format!("Bearer {token}"))
        .map_err(|_| Status::Unavailable)?;
    header.set_sensitive(true);
    Ok(header)
}

async fn cli_credential() -> Result<Option<HeaderValue>, Status> {
    let bin = crate::config::executable("BITBUDDIES_GH_BIN", "gh")
        .and_then(|path| trusted_cli_path(&path))
        .ok_or(Status::Unavailable)?;
    timeout(Duration::from_secs(3), async {
        let no_refresh = GH_NO_REFRESH
            .get_or_try_init(|| async {
                let help = cli_output(&bin, &["auth", "token", "--help"]).await?;
                Ok::<bool, Status>(String::from_utf8_lossy(&help).contains("--no-refresh"))
            })
            .await?;
        let mut args = vec!["auth", "token", "--hostname", "github.com"];
        if *no_refresh {
            args.push("--no-refresh");
        }
        cli_header(&cli_output(&bin, &args).await?).map(Some)
    })
    .await
    .map_err(|_| Status::Unavailable)?
}

pub(crate) async fn host_read(read: Read) -> Result<Value, &'static str> {
    if !gh_enabled() || !read.valid() {
        return Err("GitHub CLI reading is unavailable");
    }
    Ok(read.run(&HOST_HUB, cli_credential().await).await)
}

async fn load(app: &App, read: Read) -> Value {
    if app.config.docker {
        let host_selected = app.codex_workspace.lock().expect("workspace").github_cli();
        if gh_enabled() || host_selected {
            return app
                .bridge_files
                .request_github(read.clone())
                .await
                .ok()
                .and_then(|bytes| serde_json::from_slice(&bytes).ok())
                .unwrap_or_else(|| read.empty(Status::Unavailable));
        }
    } else if gh_enabled() {
        return read.run(&app.project_hub, cli_credential().await).await;
    }
    read.run(&app.project_hub, credential()).await
}

fn credential_key(token: Option<&HeaderValue>) -> CredentialKey {
    token.map(|token| Sha256::digest(token.as_bytes()).into())
}

pub(crate) async fn list(
    State(app): State<Arc<App>>,
    access: Option<Extension<Access>>,
    executor: Option<Extension<crate::office_gateway::ExecutorName>>,
    peer: Option<Extension<ConnectInfo<SocketAddr>>>,
    headers: HeaderMap,
) -> Response {
    if !owner(
        &app,
        access.as_deref(),
        executor.is_some(),
        peer.as_deref(),
        &headers,
    ) {
        return (
            StatusCode::FORBIDDEN,
            Json(json!({"status":Status::Unauthorized,"repos":[]})),
        )
            .into_response();
    }
    if app.config.demo {
        return Json(json!({"status":Status::Unavailable,"repos":[]})).into_response();
    }
    let (mut value, origins) = tokio::join!(load(&app, Read::Repos {}), local_projects(&app));
    if !origins.is_empty() {
        value["localProjects"] = json!(origins);
    }
    Json(value).into_response()
}

pub(crate) async fn detail(
    State(app): State<Arc<App>>,
    access: Option<Extension<Access>>,
    executor: Option<Extension<crate::office_gateway::ExecutorName>>,
    peer: Option<Extension<ConnectInfo<SocketAddr>>>,
    headers: HeaderMap,
    Path((owner_name, repo_name)): Path<(String, String)>,
) -> ApiResult {
    if !owner(
        &app,
        access.as_deref(),
        executor.is_some(),
        peer.as_deref(),
        &headers,
    ) {
        return Err(crate::api::error(
            StatusCode::FORBIDDEN,
            "Project GitHub data is private to the office owner",
        ));
    }
    let repo = format!("{owner_name}/{repo_name}");
    if !valid_repo(&repo) || owner_name.contains('/') || repo_name.contains('/') {
        return Err(bad_input());
    }
    if app.config.demo {
        return Ok(Json(empty_detail(Status::Unavailable)));
    }
    Ok(Json(load(&app, Read::Detail { repo }).await))
}

impl Hub {
    async fn repos(&self, token: Option<HeaderValue>) -> Value {
        let Some(token) = token else {
            return json!({"status":Status::Unavailable,"repos":[]});
        };
        let key = credential_key(Some(&token));
        let mut cache = self.listing.lock().await;
        if let Some((cached_key, entry)) = cache.as_ref()
            && *cached_key == key
            && entry.fresh()
        {
            return entry.data.clone();
        }
        let (status, repos) = fetch_repos(&token).await;
        let data = json!({"status":status,"repos":repos});
        *cache = Some((key, Cached::new(status, data.clone())));
        data
    }

    async fn repository(&self, repo: &str, token: Option<HeaderValue>) -> Value {
        let key = (credential_key(token.as_ref()), repo.to_ascii_lowercase());
        let Ok(_slot) = self.detail_slots.try_acquire() else {
            return empty_detail(Status::Unavailable);
        };
        {
            let mut cache = self.details.lock().await;
            cache.retain(|(credential, _), entry| *credential == key.0 && entry.fresh());
            if let Some(entry) = cache.get(&key) {
                return entry.data.clone();
            }
        }
        let (status, data) = fetch_detail(repo, token.as_ref()).await;
        let mut cache = self.details.lock().await;
        if cache.len() >= MAX_DETAILS
            && let Some(oldest) = cache
                .iter()
                .min_by_key(|(_, entry)| entry.at)
                .map(|(key, _)| key.clone())
        {
            cache.remove(&oldest);
        }
        cache.insert(key, Cached::new(status, data.clone()));
        data
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Failure {
    Unauthorized,
    Missing,
    Unavailable,
}

impl Failure {
    fn status(self) -> Status {
        match self {
            Self::Unauthorized => Status::Unauthorized,
            Self::Missing | Self::Unavailable => Status::Unavailable,
        }
    }
}

async fn request(
    method: Method,
    path: &str,
    params: &[(&str, &str)],
    token: Option<&HeaderValue>,
    body: Option<Value>,
) -> Result<(Value, bool), Failure> {
    let client = CLIENT.as_ref().ok_or(Failure::Unavailable)?;
    let url = Url::parse_with_params(&format!("{API}{path}"), params)
        .map_err(|_| Failure::Unavailable)?;
    let mut request = client
        .request(method, url)
        .header(header::ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28");
    if let Some(token) = token {
        request = request.header(header::AUTHORIZATION, token.clone());
    }
    if let Some(body) = body {
        request = request.json(&body);
    }
    let mut reply = request.send().await.map_err(|_| Failure::Unavailable)?;
    match reply.status() {
        StatusCode::NOT_FOUND | StatusCode::GONE => return Err(Failure::Missing),
        StatusCode::UNAUTHORIZED => return Err(Failure::Unauthorized),
        StatusCode::FORBIDDEN
            if !reply.headers().contains_key(header::RETRY_AFTER)
                && reply
                    .headers()
                    .get("x-ratelimit-remaining")
                    .is_none_or(|value| value != "0") =>
        {
            return Err(Failure::Unauthorized);
        }
        status if status.is_success() => {}
        _ => return Err(Failure::Unavailable),
    }
    let has_next = reply.headers().get_all(header::LINK).iter().any(|link| {
        link.to_str().is_ok_and(|link| {
            link.split(',')
                .any(|entry| entry.trim_end().ends_with("rel=\"next\""))
        })
    });
    let mut body = Vec::new();
    while let Some(chunk) = reply.chunk().await.map_err(|_| Failure::Unavailable)? {
        if body.len() + chunk.len() > MAX_BODY {
            return Err(Failure::Unavailable);
        }
        body.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&body)
        .map(|data| (data, has_next))
        .map_err(|_| Failure::Unavailable)
}

async fn fetch_repos(token: &HeaderValue) -> (Status, Vec<Repo>) {
    let mut repos = Vec::new();
    let mut status = Status::Ok;
    let pages = timeout(Duration::from_secs(12), async {
        for page in 1..=MAX_PAGES {
            let result = request(
                Method::GET,
                "/user/repos",
                &[
                    ("per_page", &PAGE_SIZE.to_string()),
                    ("page", &page.to_string()),
                    ("sort", "updated"),
                ],
                Some(token),
                None,
            )
            .await;
            let (body, has_next) = match result {
                Ok(result) => result,
                Err(error) => {
                    status = if repos.is_empty() {
                        error.status()
                    } else {
                        Status::Partial
                    };
                    return;
                }
            };
            let Ok(page_repos) = serde_json::from_value::<Vec<Repo>>(body) else {
                status = if repos.is_empty() {
                    Status::Unavailable
                } else {
                    Status::Partial
                };
                return;
            };
            repos.extend(page_repos.into_iter().filter_map(|mut repo| {
                if !valid_repo(&repo.full_name) {
                    return None;
                }
                repo.url = format!("https://github.com/{}", repo.full_name);
                repo.description.get_or_insert_default();
                repo.language.get_or_insert_default();
                Some(repo)
            }));
            if !has_next {
                return;
            }
            if page == MAX_PAGES {
                status = Status::Partial;
            }
        }
    })
    .await;
    if pages.is_err() {
        status = if repos.is_empty() {
            Status::Unavailable
        } else {
            Status::Partial
        };
    }
    if !repos.is_empty() {
        fill_checks(&mut repos, token).await;
    }
    (status, repos)
}

async fn fill_checks(repos: &mut [Repo], token: &HeaderValue) {
    let batches = repos
        .chunks(PAGE_SIZE)
        .map(|repos| {
            repos
                .iter()
                .map(|repo| repo.node_id.clone())
                .collect::<Vec<_>>()
        })
        .collect::<Vec<_>>();
    let mut responses = stream::iter(batches)
        .map(|ids| {
            request(
                Method::POST,
                "/graphql",
                &[],
                Some(token),
                Some(json!({"query":CI_QUERY,"variables":{"ids":ids}})),
            )
        })
        .buffer_unordered(3);
    let mut checks = HashMap::new();
    let _ = timeout(Duration::from_secs(3), async {
        while let Some(response) = responses.next().await {
            let Ok((body, _)) = response else {
                continue;
            };
            for node in body["data"]["nodes"].as_array().into_iter().flatten() {
                if let Some(name) = node["nameWithOwner"].as_str()
                    && let Some(state) =
                        ci_state(&node["defaultBranchRef"]["target"]["statusCheckRollup"]["state"])
                {
                    checks.insert(name.to_ascii_lowercase(), state);
                }
            }
        }
    })
    .await;
    drop(responses);
    // An Actions-only token can read workflow runs even when commit checks are restricted.
    let candidates: Vec<_> = repos
        .iter()
        .filter(|repo| {
            !repo.branch.is_empty() && !checks.contains_key(&repo.full_name.to_ascii_lowercase())
        })
        .take(12)
        .map(|repo| (repo.full_name.clone(), repo.branch.clone()))
        .collect();
    let mut runs = stream::iter(candidates)
        .map(|(full_name, branch)| async move {
            let path = format!("/repos/{full_name}/actions/runs");
            let params = [("branch", branch.as_str()), ("per_page", "1")];
            let (body, _) = request(Method::GET, &path, &params, Some(token), None)
                .await
                .ok()?;
            Some((
                full_name.to_ascii_lowercase(),
                run_state(&body["workflow_runs"][0])?,
            ))
        })
        .buffer_unordered(6);
    let mut fallback = HashMap::new();
    let _ = timeout(Duration::from_secs(4), async {
        while let Some(run) = runs.next().await {
            fallback.extend(run);
        }
    })
    .await;
    drop(runs);
    checks.extend(fallback);
    for repo in repos {
        repo.ci = checks.get(&repo.full_name.to_ascii_lowercase()).copied();
    }
}

fn ci_state(value: &Value) -> Option<&'static str> {
    match value.as_str()? {
        "SUCCESS" => Some("success"),
        "ERROR" | "FAILURE" => Some("failure"),
        "EXPECTED" | "PENDING" => Some("pending"),
        _ => None,
    }
}

fn run_state(run: &Value) -> Option<&'static str> {
    if run["status"].as_str()? != "completed" {
        return Some("pending");
    }
    match run["conclusion"].as_str()? {
        "success" => Some("success"),
        "action_required" | "failure" | "startup_failure" | "timed_out" => Some("failure"),
        _ => None,
    }
}

fn empty_detail(status: Status) -> Value {
    json!({"status":status,"issues":[],"pulls":[],"runs":[],"releases":[],"files":[]})
}

async fn fetch_detail(repo: &str, token: Option<&HeaderValue>) -> (Status, Value) {
    let base = format!("/repos/{repo}");
    let metadata = request(Method::GET, &base, &[], token, None).await;
    let (metadata, _) = match metadata {
        Ok(metadata) => metadata,
        Err(error) => return (error.status(), empty_detail(error.status())),
    };
    type Section = (
        &'static str,
        &'static str,
        &'static [(&'static str, &'static str)],
    );
    const SECTIONS: [Section; 6] = [
        ("issues", "issues", &[("state", "open"), ("per_page", "30")]),
        ("pulls", "pulls", &[("state", "open"), ("per_page", "20")]),
        ("runs", "actions/runs", &[("per_page", "12")]),
        ("releases", "releases", &[("per_page", "12")]),
        ("files", "contents", &[]),
        ("readme", "readme", &[]),
    ];
    let paths = SECTIONS.map(|(_, suffix, _)| format!("{base}/{suffix}"));
    let mut requests = Vec::with_capacity(SECTIONS.len());
    for ((_, _, params), path) in SECTIONS.into_iter().zip(&paths) {
        requests.push(request(Method::GET, path, params, token, None));
    }
    let mut status = Status::Ok;
    let mut output = empty_detail(status);
    let replies = futures_util::future::join_all(requests).await;
    for ((section, _, _), reply) in SECTIONS.into_iter().zip(replies) {
        let body = match reply {
            Ok((body, _)) => body,
            Err(Failure::Missing)
                if section == "readme"
                    || (section == "files" && metadata["size"].as_u64() == Some(0))
                    || (section == "issues" && metadata["has_issues"] == false) =>
            {
                continue;
            }
            Err(_) => {
                status = Status::Partial;
                continue;
            }
        };
        if section == "readme" {
            if let Some(readme) = readme_text(&body) {
                output["readme"] = json!(readme);
            } else {
                status = Status::Partial;
            }
        } else if let Some(items) = section_items(section, &body) {
            output[section] = json!(items);
        } else {
            status = Status::Partial;
        }
    }
    output["status"] = json!(status);
    (status, output)
}

fn github_link(url: &str) -> bool {
    Url::parse(url).is_ok_and(|url| {
        url.scheme() == "https"
            && url.host_str() == Some("github.com")
            && url.port().is_none()
            && url.username().is_empty()
            && url.password().is_none()
    })
}

fn section_items(section: &str, body: &Value) -> Option<Vec<Value>> {
    let items = if section == "runs" {
        &body["workflow_runs"]
    } else {
        body
    };
    Some(items.as_array()?.iter().take(200).filter_map(|item| {
        let url = item["html_url"].as_str().filter(|url| github_link(url))?;
        Some(match section {
            "issues" if !item["pull_request"].is_null() => return None,
            "issues" => json!({"number":item["number"].as_u64()?,"title":item["title"].as_str()?,
                "body":item["body"].as_str().unwrap_or("").chars().take(8192).collect::<String>(),"url":url}),
            "pulls" => json!({"number":item["number"].as_u64()?,"title":item["title"].as_str()?,"url":url}),
            "runs" => json!({"name":item["name"].as_str().unwrap_or(""),
                "status":item["status"].as_str()?,"conclusion":item["conclusion"].as_str().unwrap_or(""),"url":url}),
            "releases" => json!({"name":item["name"].as_str().filter(|name| !name.is_empty())
                .or_else(|| item["tag_name"].as_str())?,"url":url}),
            "files" => json!({"name":item["name"].as_str()?,"type":item["type"].as_str()?,"url":url}),
            _ => return None,
        })
    }).collect())
}

fn readme_text(body: &Value) -> Option<String> {
    if body["encoding"] != "base64" {
        return None;
    }
    let encoded = body["content"].as_str()?;
    let raw = STANDARD
        .decode(
            encoded
                .bytes()
                .filter(|byte| !byte.is_ascii_whitespace())
                .collect::<Vec<_>>(),
        )
        .ok()?;
    Some(String::from_utf8_lossy(&raw).chars().take(32_768).collect())
}

pub(crate) fn valid_repo(name: &str) -> bool {
    let Some((owner, repo)) = name.split_once('/') else {
        return false;
    };
    !owner.is_empty()
        && owner.len() <= 39
        && owner
            .bytes()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == b'-')
        && !repo.is_empty()
        && repo.len() <= 100
        && !matches!(repo, "." | "..")
        && repo
            .bytes()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, b'-' | b'_' | b'.'))
}

pub(crate) fn parse_origin(origin: &str) -> Option<String> {
    let path = if let Some(path) = origin.strip_prefix("git@github.com:") {
        path.to_owned()
    } else {
        let url = Url::parse(origin).ok()?;
        if url.host_str() != Some("github.com")
            || url.port().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
            || !matches!(url.scheme(), "https" | "ssh" | "git")
        {
            return None;
        }
        let raw_path = origin.split_once("://")?.1.split_once('/')?.1;
        if url.path().strip_prefix('/')? != raw_path {
            return None;
        }
        raw_path.to_owned()
    };
    let path = path.trim_end_matches('/');
    let name = path.strip_suffix(".git").unwrap_or(path);
    valid_repo(name).then(|| name.to_owned())
}

pub(crate) async fn discover_origins(root: PathBuf, names: Vec<String>) -> Vec<LocalProject> {
    let mut results = Vec::new();
    let mut origins = stream::iter(names)
        .map(|project| {
            let root = &root;
            async move {
                let folder = projects::project_folder(root, &project)?;
                let full_name = crate::project_changes::github_origin(&folder).await?;
                Some(LocalProject { project, full_name })
            }
        })
        .buffer_unordered(8);
    let _ = timeout(Duration::from_secs(4), async {
        while let Some(origin) = origins.next().await {
            results.extend(origin);
            if results.len() == MAX_ORIGINS {
                break;
            }
        }
    })
    .await;
    results.sort_unstable_by(|a, b| a.project.cmp(&b.project));
    results
}

async fn local_projects(app: &App) -> Vec<LocalProject> {
    if app.config.docker {
        return app
            .codex_workspace
            .lock()
            .expect("workspace")
            .github_origins();
    }
    let mut cache = app.project_hub.origins.lock().await;
    if let Some((at, origins)) = cache.as_ref()
        && at.elapsed() < Duration::from_secs(60)
    {
        return origins.clone();
    }
    let origins = tokio::task::spawn_blocking(|| {
        let root = projects::local_root()?;
        let names = projects::folders(&root);
        Some((root, names))
    })
    .await
    .ok()
    .flatten();
    let origins = match origins {
        Some((root, names)) => discover_origins(root, names).await,
        None => Vec::new(),
    };
    *cache = Some((Instant::now(), origins.clone()));
    origins
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::{Fixture, PORT, json_body, request as api_request};
    use axum::{body::Body, http::Request};
    use tower::ServiceExt;

    #[test]
    fn cli_tokens_are_sensitive_and_project_executables_are_rejected() {
        let value = cli_header(b"gho_synthetic\r\n");
        assert!(value.is_ok_and(|value| value.is_sensitive()));
        assert!(cli_header(b"gho_one\ngho_two").is_err());
        assert!(cli_header(b"").is_err());
        let project_file = std::env::current_dir().unwrap().join("Cargo.toml");
        assert!(project_file.is_file());
        assert!(trusted_cli_path(&project_file).is_none());
        assert!(serde_json::from_value::<Read>(json!({"kind":"repos","method":"POST"})).is_err());
        assert!(
            !Read::Detail {
                repo: "team/../other".into()
            }
            .valid()
        );
    }

    #[test]
    fn origins_send_only_github_repository_identifiers() {
        for origin in [
            "https://github.com/TestOrg/Repo.git",
            "https://user:example@github.com/TestOrg/Repo.git",
            "git@github.com:TestOrg/Repo.git",
            "ssh://git@github.com/TestOrg/Repo.git",
        ] {
            assert_eq!(parse_origin(origin).as_deref(), Some("TestOrg/Repo"));
        }
        for origin in [
            "https://github.com.example/TestOrg/Repo.git",
            "https://github.com@another.example/TestOrg/Repo.git",
            "ssh://git@github.com:444/TestOrg/Repo",
            "https://github.com/TestOrg/Repo?token=example",
            "https://github.com/TestOrg/Repo/../Other",
            "https://github.com/TestOrg/%2e%2e/Other",
            "https://github.com/TestOrg/Repo.git/info",
            "git@github.com:TestOrg/../Repo",
        ] {
            assert!(parse_origin(origin).is_none());
        }
    }

    #[test]
    fn detail_projection_keeps_only_the_requested_fields_and_safe_links() {
        let issues = json!([
            {"number":1,"title":"Bug","body":null,"html_url":"https://github.com/team/repo/issues/1","private_data":"hidden"},
            {"number":2,"title":"A pull request","html_url":"https://github.com/team/repo/pull/2","pull_request":{}},
            {"number":3,"title":"Unsafe","html_url":"https://github.com@invalid.example/team/repo/issues/3"},
        ]);
        assert_eq!(
            json!(section_items("issues", &issues).unwrap()),
            json!([{"number":1,"title":"Bug","body":"","url":"https://github.com/team/repo/issues/1"}]),
        );
        assert_eq!(
            readme_text(&json!({"encoding":"base64","content":"IyBo\nZWxsbw=="})).as_deref(),
            Some("# hello")
        );
        assert_eq!(
            run_state(&json!({"status":"in_progress","conclusion":null})),
            Some("pending")
        );
        assert_eq!(
            run_state(&json!({"status":"completed","conclusion":"timed_out"})),
            Some("failure")
        );
        assert_eq!(
            run_state(&json!({"status":"completed","conclusion":"cancelled"})),
            None
        );
    }

    #[tokio::test]
    async fn project_hub_routes_allow_the_office_owner_and_deny_guests_and_executors() {
        let mut fixture = Fixture::new();
        fixture.config.demo = true;
        let (_, app) = fixture.app();
        let local = app.clone().layer(Extension(ConnectInfo(
            "127.0.0.1:5000".parse::<SocketAddr>().unwrap(),
        )));
        let other_peer = app.clone().layer(Extension(ConnectInfo(
            "203.0.113.8:5000".parse::<SocketAddr>().unwrap(),
        )));
        let guest = Access {
            permissions: true,
            terminal: true,
            messages: true,
            spawn: true,
            full: false,
        };
        let remote_owner = app.clone().layer(Extension(Access::full()));
        let remote_guest = app.clone().layer(Extension(guest.clone()));
        let executor = remote_owner
            .clone()
            .layer(Extension(crate::office_gateway::ExecutorName(
                "Test".into(),
            )));
        for path in ["/api/project-hub", "/api/project-hub/owner/repo"] {
            for allowed in [&local, &remote_owner] {
                let response = api_request(allowed, Method::GET, path, None).await;
                assert_eq!(response.status(), StatusCode::OK);
                assert_eq!(response.headers()[header::CACHE_CONTROL], "no-store");
                assert_eq!(json_body(response).await["status"], "unavailable");
            }
            for denied in [&app, &other_peer, &remote_guest, &executor] {
                assert_eq!(
                    api_request(denied, Method::GET, path, None).await.status(),
                    StatusCode::FORBIDDEN
                );
            }
            assert!(!guest.allows(path, &Method::GET));
            assert!(Access::full().allows(path, &Method::GET));
        }
        assert_eq!(
            api_request(
                &local,
                Method::GET,
                "/api/project-hub/owner/repo%2Fbranch",
                None
            )
            .await
            .status(),
            StatusCode::BAD_REQUEST,
        );
    }

    #[tokio::test]
    async fn docker_origins_come_only_from_the_latest_host_project_catalog() {
        let mut fixture = Fixture::new();
        fixture.config.docker = true;
        let (state, app) = fixture.app();
        let app = app.layer(Extension(ConnectInfo(
            "127.0.0.1:5000".parse::<SocketAddr>().unwrap(),
        )));
        for (report, expected) in [
            (
                json!({"projects":["Local"],"githubOrigins":[
                    {"project":"Local","fullName":"Team/Repo"},
                    {"project":"Local","fullName":"Team/../Repo"},
                    {"project":"Unknown","fullName":"Team/Private"}
                ]}),
                vec![LocalProject {
                    project: "Local".into(),
                    full_name: "Team/Repo".into(),
                }],
            ),
            (json!({"projects":["Local"]}), vec![]),
        ] {
            let request = Request::post("/api/host/bitbuddies-codex/poll")
                .header(header::HOST, format!("127.0.0.1:{PORT}"))
                .header(header::CONTENT_TYPE, "application/json")
                .header(crate::codex_workspace::BRIDGE_HEADER, "project-hub-test")
                .body(Body::from(report.to_string()))
                .unwrap();
            assert_eq!(
                app.clone().oneshot(request).await.unwrap().status(),
                StatusCode::OK
            );
            assert_eq!(local_projects(&state).await, expected);
        }
    }

    #[tokio::test]
    async fn docker_reads_github_through_the_local_helper_when_gh_is_selected() {
        let mut fixture = Fixture::new();
        fixture.config.docker = true;
        let (_, app) = fixture.app();
        let local = app.clone().layer(Extension(ConnectInfo(
            "127.0.0.1:5000".parse::<SocketAddr>().unwrap(),
        )));
        let nonlocal = app.layer(Extension(ConnectInfo(
            "203.0.113.8:5000".parse::<SocketAddr>().unwrap(),
        )));
        let post = |path: &str, bridge: &str, body: Value| {
            Request::post(path)
                .header(header::HOST, format!("127.0.0.1:{PORT}"))
                .header(header::CONTENT_TYPE, "application/json")
                .header(crate::codex_workspace::BRIDGE_HEADER, bridge)
                .body(Body::from(body.to_string()))
                .unwrap()
        };
        let reply = local
            .clone()
            .oneshot(post(
                "/api/host/bitbuddies-codex/poll",
                "host",
                json!({
                    "projects":[], "githubCli":true
                }),
            ))
            .await
            .unwrap();
        assert_eq!(reply.status(), StatusCode::OK);
        let reader = local.clone();
        let pending = tokio::spawn(async move {
            api_request(&reader, Method::GET, "/api/project-hub", None).await
        });
        let poll = "/api/host/files/poll?wait=1&github=1";
        assert_eq!(
            nonlocal
                .oneshot(post(poll, "project-hub", json!({})))
                .await
                .unwrap()
                .status(),
            StatusCode::FORBIDDEN
        );
        let old_lane = local
            .clone()
            .oneshot(post("/api/host/files/poll?git=1", "project-git", json!({})))
            .await
            .unwrap();
        assert_eq!(json_body(old_lane).await["files"], json!([]));
        let claim = local
            .clone()
            .oneshot(post(poll, "project-hub", json!({})))
            .await
            .unwrap();
        let files = json_body(claim).await;
        let id = files["files"][0]["id"].as_str().unwrap();
        assert_eq!(files["files"][0]["github"], json!({"kind":"repos"}));
        let failure = json!({"status":"unauthorized","repos":[]});
        let receipt =
            json!({"results":[{"id":id,"ok":true,"data":STANDARD.encode(failure.to_string())}]});
        let ack = local
            .oneshot(post("/api/host/files/ack?github=1", "project-hub", receipt))
            .await
            .unwrap();
        assert_eq!(ack.status(), StatusCode::OK);
        assert_eq!(json_body(pending.await.unwrap()).await, failure);
    }
}
