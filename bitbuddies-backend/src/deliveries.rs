mod citations;
mod file_resolution;
mod preview_tree;
mod text;
mod turns;

use file_resolution::{FileRoute, ListingScope, LocalFile};
pub(crate) use file_resolution::protected_path;
pub(crate) use file_resolution::read_host_file;
pub(crate) use preview_tree::sass_links;

use crate::{
    api::{ApiError, ApiResult, App, ensure_terminal, error, not_found},
    codex_workspace::files::{
        authorized_preview, is_preview_asset_request, preview_response, redirect_to_preview_at,
    },
    jobs::escape,
    office::{display_path, str_at},
    project_association,
    sources::{Session, capture_images, delivery_transcript},
};
use axum::body::Bytes;
use axum::{
    Json,
    extract::{OriginalUri, Path, Query, Request, State},
    http::{HeaderMap, HeaderValue, Method, StatusCode, header},
    response::{IntoResponse, Response},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Component, Path as FsPath, PathBuf},
    sync::{Arc, Mutex},
    time::Duration,
};
use tower::ServiceExt;
use tower_http::services::ServeFile;

const MAX_FILE: u64 = 25 * 1024 * 1024;
const MAX_SESSIONS: usize = 30;
const MAX_DELIVERIES: usize = 60;
const MAX_CAPTURE_BYTES: usize = 24 * 1024 * 1024;

pub type Files = HashMap<String, Attachment>;

#[derive(Clone)]
pub struct Attachment {
    content: AttachmentContent,
    mime: &'static str,
    name: String,
    preview: Option<ProjectPreview>,
}

#[derive(Clone)]
struct ProjectPreview {
    project: String,
    page: PathBuf,
    dependencies: preview_tree::Dependencies,
}

#[derive(Clone)]
enum AttachmentContent {
    Local(LocalFile),
    Host(PathBuf),
    Capture(Bytes),
}

pub async fn list(State(state): State<Arc<App>>) -> ApiResult {
    ensure_terminal(&state)?;
    let sessions = {
        let office = state.office.lock().expect("office lock");
        let mut seen = HashSet::new();
        office
            .sessions
            .iter()
            .filter(|s| {
                s.data.parent.is_none() && s.file.is_some() && seen.insert((&s.account, &s.id))
            })
            .take(MAX_SESSIONS)
            .map(|s| {
                (
                    s.clone(),
                    s.agent
                        .as_deref()
                        .and_then(|id| office.agent(id))
                        .map(|a| str_at(a, "name").to_owned()),
                )
            })
            .collect::<Vec<_>>()
    };
    let root = crate::config::setting_os("BITBUDDIES_ATTACHMENTS_DIR")
        .map(PathBuf::from)
        .unwrap_or_else(|| state.config.data.join("attachments"));
    let docker = state.config.docker;
    let (project_root, projects) = state
        .codex_workspace
        .lock()
        .expect("codex workspace")
        .catalog(&state.config);
    let (deliveries, mut files) = tokio::task::spawn_blocking(move || {
        build(sessions, &root, docker, project_root.as_deref(), &projects)
    })
        .await
        .map_err(|_| {
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "could not list deliveries",
            )
        })?;
    let mut previous = state.deliveries.lock().expect("delivery files");
    for (id, file) in &mut files {
        if let (Some(next), Some(old)) = (
            file.preview.as_mut(),
            previous.get(id).and_then(|attachment| attachment.preview.as_ref()),
        ) && next.project == old.project && next.page == old.page
        {
            next.dependencies = old.dependencies.clone();
        }
    }
    *previous = files;
    Ok(Json(json!({"deliveries":deliveries})))
}

fn build(
    sessions: Vec<(Session, Option<String>)>,
    attachment_root: &FsPath,
    docker: bool,
    project_root: Option<&str>,
    projects: &[String],
) -> (Vec<Value>, Files) {
    let temp = std::env::temp_dir();
    let allowed = [temp.clone(), attachment_root.to_owned()]
        .into_iter()
        .filter_map(|root| root.canonicalize().ok())
        .collect::<Vec<_>>();
    let mut files = Files::new();
    let mut deliveries = Vec::new();
    let mut capture_budget = MAX_CAPTURE_BYTES;
    for (session, name) in sessions {
        let mut roots = allowed.clone();
        let windows_project = docker && !cfg!(windows) && windows_drive_path(&session.data.cwd);
        let normalized_cwd = windows_project.then(|| session.data.cwd.replace('\\', "/"));
        let cwd = FsPath::new(normalized_cwd.as_deref().unwrap_or(&session.data.cwd));
        let has_project_folder =
            cwd.parent().is_some() && (!windows_project || cwd.components().count() > 1);
        if cwd.is_absolute()
            && let Ok(canonical) = cwd.canonicalize()
            && canonical.is_dir()
            && canonical.parent().is_some()
        {
            roots.push(canonical);
        }
        let scope = ListingScope {
            roots: roots.into(),
            cwd,
            project_folder: has_project_folder,
            docker,
            temp: &temp,
        };
        let full_delivery = delivery_transcript(&session);
        let data = full_delivery.as_ref().unwrap_or(&session.data);
        let include_last = session.agent.is_none()
            || !matches!(session.data.status, "working" | "waiting" | "shell");
        let turns = turns::project(data, include_last);
        let result_ids = turns
            .iter()
            .flat_map(|turn| turn.results.iter().map(String::as_str))
            .collect();
        let mut captures = capture_images(&session, &result_ids);
        for turn in turns.into_iter() {
            let id = format!("{}:{}:{}", session.account, session.id, turn.id);
            let mut attachments = Vec::new();
            let mut seen = HashSet::new();
            let links = citations::mentions(&turn.text).map(|path| (path.to_owned(), None));
            for (raw, caption) in turn.links.into_iter().chain(links).take(24) {
                let Some(path) = citation_path(&raw, cwd, windows_project) else {
                    continue;
                };
                let Some(route) = scope.resolve(path) else {
                    continue;
                };
                let identity = route.identity();
                if !seen.insert(identity.to_owned()) {
                    continue;
                }
                let Some((kind, mime)) = media(identity) else {
                    continue;
                };
                let name = identity
                    .file_name()
                    .and_then(|file| file.to_str())
                    .unwrap_or("file")
                    .to_owned();
                let digest = format!(
                    "{:x}",
                    Sha256::digest(format!("{id}|{}", identity.display()).as_bytes())
                );
                let aid = digest[..24].to_owned();
                let preview = if kind == "page" {
                    project_root.and_then(|root| project_preview(root, projects, identity))
                } else {
                    None
                };
                let content = match route {
                    FileRoute::Local(file) => AttachmentContent::Local(file),
                    FileRoute::Host(path) => AttachmentContent::Host(path),
                };
                files.insert(
                    aid.clone(),
                    Attachment {
                        content,
                        mime,
                        name: name.clone(),
                        preview,
                    },
                );
                let mut attachment = json!({"id":aid,"name":name,"kind":kind});
                if let Some(caption) = caption {
                    attachment["caption"] = json!(caption);
                }
                attachments.push(attachment);
            }
            let mut images = turn
                .results
                .iter()
                .rev()
                .filter_map(|id| captures.remove(id))
                .flat_map(|images| images.into_iter().rev())
                .take(2)
                .collect::<Vec<_>>();
            images.reverse();
            for (index, (mime, data)) in images.into_iter().enumerate() {
                let Some(remaining) = capture_budget.checked_sub(data.len()) else {
                    continue;
                };
                capture_budget = remaining;
                let ext = match mime {
                    "image/jpeg" => "jpg",
                    _ => mime.trim_start_matches("image/"),
                };
                let name = format!("tela-{}.{ext}", index + 1);
                let digest = format!("{:x}", Sha256::digest(format!("{id}|capture|{index}")));
                let aid = digest[..24].to_owned();
                files.insert(
                    aid.clone(),
                    Attachment {
                        content: AttachmentContent::Capture(Bytes::from(data)),
                        mime,
                        name: name.clone(),
                        preview: None,
                    },
                );
                attachments.push(json!({"id":aid,"name":name,"kind":"image","caption":"Screenshot taken by the agent","capture":true}));
            }
            let (headline, summary) = text::describe(&turn.text);
            let mut item = json!({"id":id,"account":session.account,"provider":session.provider.name(),"sessionId":session.id,
                "project":session.data.cwd,"request":text::request(&turn.request),
                "headline":headline,"text":turn.text,
                "startedAt":turn.start,"finishedAt":turn.end,"tools":turn.tools,"edited":turn.edited.len(),"attachments":attachments});
            if let Some(summary) = summary {
                item["summary"] = json!(summary);
            }
            if let Some(agent) = &session.agent {
                item["agentId"] = json!(agent);
            }
            if let Some(name) = name.as_ref().or(session.title()) {
                item["agentName"] = json!(name);
            }
            deliveries.push(item);
        }
    }
    deliveries.sort_by_key(|d| std::cmp::Reverse(d["finishedAt"].as_u64()));
    deliveries.truncate(MAX_DELIVERIES);
    let exposed: HashSet<_> = deliveries
        .iter()
        .flat_map(|item| item["attachments"].as_array().into_iter().flatten())
        .map(|a| str_at(a, "id"))
        .collect();
    files.retain(|id, _| exposed.contains(id.as_str()));
    (deliveries, files)
}

fn project_preview(root: &str, projects: &[String], file: &FsPath) -> Option<ProjectPreview> {
    let path = display_path(file);
    let project = project_association::known_for(root, &path, projects)?;
    let folder = project_association::absolute(root, project);
    let page = project_association::project_relative_path(&folder, &path)?;
    if !project_file_allowed(&page) || !media(&page).is_some_and(|(kind, _)| kind == "page") {
        return None;
    }
    Some(ProjectPreview {
        project: project.to_owned(),
        page,
        dependencies: preview_tree::Dependencies::default(),
    })
}

fn windows_drive_path(path: &str) -> bool {
    matches!(path.as_bytes(), [drive, b':', b'/' | b'\\', ..] if drive.is_ascii_alphabetic())
}

pub(crate) fn citation_path(raw: &str, cwd: &FsPath, windows_project: bool) -> Option<PathBuf> {
    static LOCATION: std::sync::LazyLock<regex::Regex> = std::sync::LazyLock::new(|| {
        regex::Regex::new(r"(?i)(?::[0-9]+(?::[0-9]+)?|#L[0-9]+(?:-L?[0-9]+)?)$")
            .expect("quotation location")
    });
    let raw = LOCATION.replace(raw.trim(), "");
    let decoded = decode_uri(&raw).unwrap_or_else(|| raw.into_owned());
    let raw = strip_citation_prefix(strip_citation_prefix(&decoded, "sandbox:"), "file://");
    if raw.len() > 4096 || raw.contains('\0') || raw.contains("://") {
        return None;
    }
    if windows_project && raw.starts_with('\\') {
        return None;
    }
    let raw = if windows_project {
        raw.strip_prefix('/')
            .filter(|path| windows_drive_path(path))
            .unwrap_or(raw)
    } else {
        raw
    };
    let normalized = (windows_project && !raw.starts_with('/')).then(|| raw.replace('\\', "/"));
    let raw = normalized.as_deref().unwrap_or(raw);
    let path = FsPath::new(raw);
    if path
        .components()
        .any(|part| matches!(part, Component::ParentDir))
    {
        return None;
    }
    if path.is_absolute() || (windows_project && windows_drive_path(raw)) {
        Some(path.to_owned())
    } else {
        (cwd.is_absolute() || windows_project).then(|| cwd.join(path))
    }
}

fn strip_citation_prefix<'a>(path: &'a str, prefix: &str) -> &'a str {
    if path.get(..prefix.len()).is_some_and(|start| start.eq_ignore_ascii_case(prefix)) {
        &path[prefix.len()..]
    } else {
        path
    }
}

fn decode_uri(raw: &str) -> Option<String> {
    let hex = |b: u8| (b as char).to_digit(16).map(|n| n as u8);
    let mut bytes = raw.bytes();
    let mut out = Vec::with_capacity(raw.len());
    while let Some(next) = bytes.next() {
        out.push(if next == b'%' {
            (hex(bytes.next()?)? << 4) | hex(bytes.next()?)?
        } else {
            next
        });
    }
    String::from_utf8(out).ok()
}

pub(crate) fn read_project_file(root: &FsPath, relative: &FsPath) -> Result<Vec<u8>, &'static str> {
    let path = root.join(relative);
    if relative.is_absolute()
        || !relative.components().all(|c| matches!(c, Component::Normal(_)))
        || !project_file_allowed(relative)
    {
        return Err("invalid path or file type");
    }
    let path = path.canonicalize().map_err(|_| "file unavailable")?;
    let canonical = path.strip_prefix(root).map_err(|_| "outside the project folder")?;
    if canonical != relative || !project_file_allowed(canonical) {
        return Err("protected file");
    }
    read_bounded_file(&path)
}

fn project_file_allowed(path: &FsPath) -> bool {
    project_path_allowed(path)
        && (project_file_type(path).is_some() || preview_tree::web_asset_type(path).is_some())
}

fn project_path_allowed(path: &FsPath) -> bool {
    !protected_path(path)
        && !path.components().enumerate().any(|(index, part)| {
            let name = part.as_os_str().to_string_lossy();
            name.starts_with('.')
                && !(index == 0 && (name == ".artifacts" || name == ".runtime" && preview_folder(path).is_some()))
        })
}

fn read_bounded_file(path: &FsPath) -> Result<Vec<u8>, &'static str> {
    use std::io::Read;
    if !fs::metadata(&path).is_ok_and(|meta| meta.is_file() && meta.len() <= MAX_FILE) {
        return Err("invalid or oversized file");
    }
    let mut options = fs::OpenOptions::new();
    options.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
    }
    let file = options.open(&path).map_err(|_| "unreadable file")?;
    if !file.metadata().is_ok_and(|meta| meta.is_file()) {
        return Err("invalid file");
    }
    let mut bytes = Vec::new();
    file.take(MAX_FILE + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| "unreadable file")?;
    if bytes.len() as u64 > MAX_FILE {
        return Err("file too large");
    }
    Ok(bytes)
}

fn media(path: &FsPath) -> Option<(&'static str, &'static str)> {
    Some(
        match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
            "png" => ("image", "image/png"),
            "jpg" | "jpeg" => ("image", "image/jpeg"),
            "gif" => ("image", "image/gif"),
            "webp" => ("image", "image/webp"),
            "svg" => ("image", "image/svg+xml"),
            "pdf" => ("pdf", "application/pdf"),
            "mp4" => ("video", "video/mp4"),
            "mov" => ("video", "video/quicktime"),
            "webm" => ("video", "video/webm"),
            "htm" | "html" => ("page", "text/html; charset=utf-8"),
            "md" | "txt" | "csv" | "log" => ("text", "text/plain; charset=utf-8"),
            "zip" => ("file", "application/zip"),
            "docx" => (
                "file",
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            ),
            "xlsx" => (
                "file",
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            ),
            "pptx" => (
                "file",
                "application/vnd.openxmlformats-officedocument.presentationml.presentation",
            ),
            _ => return None,
        },
    )
}

pub(crate) fn preview_folder(path: &FsPath) -> Option<&FsPath> {
    let mut parts = path.components();
    (parts.next()?.as_os_str() == ".runtime" && parts.next()?.as_os_str() == "previews").then_some(())?;
    parts.next()?;
    let resources = parts.as_path();
    (!resources.as_os_str().is_empty()).then_some(())?;
    path.ancestors().nth(resources.components().count())
}

pub(crate) fn project_file_type(path: &FsPath) -> Option<&'static str> {
    if let Some((_, mime)) = media(path) {
        return Some(mime);
    }
    let extension = path.extension().and_then(|ext| ext.to_str()).unwrap_or_default();
    let extension = extension.to_ascii_lowercase();
    if preview_folder(path).is_some() {
        match extension.as_str() {
            "js" | "mjs" => return Some("text/javascript; charset=utf-8"),
            "css" => return Some("text/css; charset=utf-8"),
            "woff" => return Some("font/woff"),
            "woff2" => return Some("font/woff2"),
            "ttf" => return Some("font/ttf"),
            "otf" => return Some("font/otf"),
            _ => {}
        }
    }
    let source = matches!(
        extension.as_str(),
        "c" | "cpp" | "cs" | "css" | "go" | "h" | "hpp" | "java" | "js" | "json" | "jsx"
        | "kt" | "lua" | "mjs" | "php" | "ps1" | "py" | "rb" | "rs" | "sh" | "sql"
        | "swift" | "toml" | "ts" | "tsx" | "vue" | "xml" | "yaml" | "yml"
    ) || path.file_name().and_then(|name| name.to_str()).is_some_and(|name| {
        ["Dockerfile", "Makefile", "LICENSE"].iter().any(|file| name.eq_ignore_ascii_case(file))
    });
    source.then_some("text/plain; charset=utf-8")
}

pub async fn file(
    State(state): State<Arc<App>>,
    Path(id): Path<String>,
    OriginalUri(uri): OriginalUri,
    method: Method,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    ensure_terminal(&state)?;
    let file = listed_file(&state, &id)?;
    if let Some(preview) = &file.preview {
        let path = preview_tree::path_url(&preview.page).ok_or_else(not_found)?;
        return redirect_to_preview_at(uri.path(), &format!("tree/{path}"));
    }
    let canonical = match &file.content {
        AttachmentContent::Local(local) => local.for_open(file.mime).ok_or_else(not_found)?,
        AttachmentContent::Capture(bytes) => {
            return Ok(attachment_bytes(bytes.clone(), &file, method));
        }
        AttachmentContent::Host(path) => {
            let bytes = state.bridge_files.request(path).await?;
            return Ok(attachment_bytes(Bytes::from(bytes), &file, method));
        }
    };
    let mime = file.mime.parse().expect("static content type");
    let mut request = Request::builder()
        .method(method)
        .uri("/")
        .body(axum::body::Body::empty())
        .expect("valid request");
    for name in [header::RANGE, header::IF_RANGE] {
        if let Some(value) = headers.get(&name) {
            request.headers_mut().insert(name, value.clone());
        }
    }
    let mut response = ServeFile::new_with_mime(canonical, &mime)
        .oneshot(request)
        .await
        .map_err(|_| {
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "could not read file",
            )
        })?
        .into_response();
    decorate(response.headers_mut(), &file);
    Ok(response)
}

fn listed_file(state: &App, id: &str) -> Result<Attachment, ApiError> {
    state
        .deliveries
        .lock()
        .expect("delivery files")
        .get(id)
        .cloned()
        .ok_or_else(not_found)
}

pub(crate) async fn preview_file(
    State(state): State<Arc<App>>,
    Path((id, _, resource)): Path<(String, String, String)>,
    request: Request,
) -> Result<Response, ApiError> {
    ensure_terminal(&state)?;
    authorized_preview(request.uri().path()).ok_or_else(not_found)?;
    let file = listed_file(&state, &id)?;
    let preview = file.preview.ok_or_else(not_found)?;
    let path = resource.strip_prefix("tree/").and_then(preview_tree::tree_path).ok_or_else(not_found)?;
    let asset = path != preview.page;
    let sass = asset && crate::review_sass::is_sass(&path);
    let mime = if asset {
        if !is_preview_asset_request(&request) {
            return Err(not_found());
        }
        let allowed = if sass {
            request.headers().get("sec-fetch-dest").is_some_and(|dest| dest == "style")
                && preview.dependencies.declared(&path)
        } else {
            preview.dependencies.allows(&preview.page, &path)
        };
        if !allowed {
            return Err(not_found());
        }
        preview_tree::asset_type(&path).ok_or_else(not_found)?
    } else {
        file.mime
    };
    let bytes = if state.config.docker {
        state
            .bridge_files
            .request_project_resource(&path, Some(&preview.project), sass)
            .await?
    } else if sass {
        let root = project_association::local_root()
            .and_then(|root| project_association::project_folder(&root, &preview.project))
            .ok_or_else(not_found)?;
        crate::review_sass::compile(&root, &path).await
            .map_err(|_| error(StatusCode::UNPROCESSABLE_ENTITY, "could not compile preview stylesheet"))?
    } else {
        let project = preview.project;
        let file = path.clone();
        tokio::task::spawn_blocking(move || {
            let root = project_association::local_root()
                .and_then(|root| project_association::project_folder(&root, &project))
                .ok_or_else(not_found)?;
            read_project_file(&root, &file).map_err(|_| not_found())
        })
        .await
        .map_err(|_| error(StatusCode::INTERNAL_SERVER_ERROR, "could not open preview"))??
    };
    preview.dependencies.record(&path, mime, &bytes);
    let mut response = preview_response(bytes, mime, !asset, asset);
    if !asset {
        response.headers_mut().insert(
            "x-frame-options",
            HeaderValue::from_static("SAMEORIGIN"),
        );
    }
    Ok(response)
}

fn attachment_bytes(bytes: Bytes, file: &Attachment, method: Method) -> Response {
    let length = bytes.len();
    let mut response = if method == Method::HEAD {
        Response::new(axum::body::Body::empty())
    } else {
        bytes.into_response()
    };
    response
        .headers_mut()
        .insert(header::CONTENT_TYPE, HeaderValue::from_static(file.mime));
    response.headers_mut().insert(
        header::CONTENT_LENGTH,
        HeaderValue::from_str(&length.to_string()).expect("length"),
    );
    decorate(response.headers_mut(), file);
    response
}

fn decorate(output: &mut HeaderMap, file: &Attachment) {
    output.insert("x-frame-options", HeaderValue::from_static("SAMEORIGIN"));
    if file.mime.starts_with("text/html") || file.mime.starts_with("image/svg") {
        output.insert("content-security-policy",HeaderValue::from_static(
            "sandbox; default-src 'none'; img-src data: blob: 'self'; style-src 'unsafe-inline'; media-src 'self'"));
    }
    output.insert(
        header::CONTENT_DISPOSITION,
        HeaderValue::from_str(&format!("inline; filename*=UTF-8''{}", escape(&file.name)))
            .expect("encoded file name"),
    );
}

#[derive(Default)]
pub struct BridgeFiles {
    jobs: Mutex<HashMap<String, Fetch>>,
    pending: tokio::sync::Notify,
    git_pending: tokio::sync::Notify,
    github_pending: tokio::sync::Notify,
}

#[derive(Clone, Copy, PartialEq)]
enum FileLane {
    File,
    Git,
    Github,
}

enum FetchKind {
    File,
    Git(crate::project_changes::Inspection),
    Github(crate::github::project_hub::Read),
}

impl FetchKind {
    fn lane(&self) -> FileLane {
        match self {
            Self::File => FileLane::File,
            Self::Git(_) => FileLane::Git,
            Self::Github(_) => FileLane::Github,
        }
    }
}

struct Fetch {
    path: PathBuf,
    project: Option<String>,
    compile_sass: bool,
    kind: FetchKind,
    sent: bool,
    response: tokio::sync::oneshot::Sender<Option<Vec<u8>>>,
}

impl BridgeFiles {
    async fn request(&self, path: &FsPath) -> Result<Vec<u8>, ApiError> {
        self.request_file(path, None).await
    }

    pub(crate) async fn request_file(&self, path: &FsPath, project: Option<&str>) -> Result<Vec<u8>, ApiError> {
        self.request_project_resource(path, project, false).await
    }

    async fn request_project_resource(&self, path: &FsPath, project: Option<&str>, compile_sass: bool) -> Result<Vec<u8>, ApiError> {
        self.enqueue(path, project, compile_sass, FetchKind::File).await
    }

    pub(crate) async fn request_git(&self, project: &str, git: crate::project_changes::Inspection) -> Result<Vec<u8>, ApiError> {
        self.enqueue(FsPath::new(""), Some(project), false, FetchKind::Git(git)).await
    }

    pub(crate) async fn request_github(&self, read: crate::github::project_hub::Read) -> Result<Vec<u8>, ApiError> {
        self.enqueue(FsPath::new(""), None, false, FetchKind::Github(read)).await
    }

    async fn enqueue(&self, path: &FsPath, project: Option<&str>, compile_sass: bool,
        kind: FetchKind) -> Result<Vec<u8>, ApiError> {
        let lane = kind.lane();
        let id = crate::office::unique_id();
        let (reply, receive) = tokio::sync::oneshot::channel();
        {
            let mut guard = self.jobs.lock().expect("file bridge");
            guard.retain(|_, job| !job.response.is_closed());
            if guard.values().filter(|job| job.kind.lane() == lane).count() >= 6 {
                return Err(error(
                    StatusCode::TOO_MANY_REQUESTS,
                    "too many requested files",
                ));
            }
            guard.insert(
                id.clone(),
                Fetch {
                    path: path.to_owned(),
                    project: project.map(str::to_owned),
                    compile_sass,
                    kind,
                    sent: false,
                    response: reply,
                },
            );
        }
        self.notify(lane).notify_one();
        let deadline = if lane == FileLane::Github { 30 } else { 15 };
        let outcome = tokio::time::timeout(Duration::from_secs(deadline), receive).await;
        self.jobs.lock().expect("file bridge").remove(&id);
        match outcome {
            Ok(Ok(Some(data))) => Ok(data),
            Ok(_) if compile_sass => Err(error(StatusCode::UNPROCESSABLE_ENTITY, "could not compile preview stylesheet")),
            Ok(_) if lane != FileLane::File => Err(error(StatusCode::SERVICE_UNAVAILABLE, "Could not read the Git repository")),
            Ok(_) => Err(not_found()),
            Err(_) => Err(error(
                StatusCode::GATEWAY_TIMEOUT,
                "host helper unavailable",
            )),
        }
    }

    fn notify(&self, lane: FileLane) -> &tokio::sync::Notify {
        match lane {
            FileLane::File => &self.pending,
            FileLane::Git => &self.git_pending,
            FileLane::Github => &self.github_pending,
        }
    }

    fn take(&self, lane: FileLane) -> Option<Value> {
        let mut jobs = self.jobs.lock().expect("file bridge");
        jobs.retain(|_, job| !job.response.is_closed());
        let (id, item) = jobs.iter_mut().find(|(_, job)| !job.sent && job.kind.lane() == lane)?;
        item.sent = true;
        let mut job = json!({"id":id,"path":item.path,"project":item.project});
        if item.compile_sass { job["compileSass"] = json!(true); }
        match &item.kind {
            FetchKind::File => {}
            FetchKind::Git(inspection) => job["git"] = json!(inspection),
            FetchKind::Github(read) => job["github"] = json!(read),
        }
        Some(job)
    }
}

#[derive(Deserialize)]
pub struct FileQuery {
    wait: Option<String>,
    git: Option<String>,
    github: Option<String>,
}

impl FileQuery {
    fn authorize(&self, state: &App, remote: bool, headers: &HeaderMap,
        peer: Option<&axum::extract::ConnectInfo<std::net::SocketAddr>>) -> Result<FileLane, ApiError> {
        if self.github.as_deref() == Some("1") {
            crate::api::host_helper_only(state, remote, headers, "project-hub")?;
            if !peer.is_some_and(|peer| peer.0.ip().is_loopback()
                || crate::bitbuddies_office::from_docker_host(&state.config, peer.0, headers))
            {
                return Err(error(StatusCode::FORBIDDEN, "Access is restricted to the host helper."));
            }
            Ok(FileLane::Github)
        } else if self.git.as_deref() == Some("1") {
            crate::api::host_helper_only(state, remote, headers, "project-git")?;
            Ok(FileLane::Git)
        } else {
            ensure_terminal(state)?;
            Ok(FileLane::File)
        }
    }
}

pub async fn poll(State(state): State<Arc<App>>, remote: Option<axum::Extension<crate::remote::Access>>,
    peer: Option<axum::Extension<axum::extract::ConnectInfo<std::net::SocketAddr>>>,
    headers: HeaderMap, Query(query): Query<FileQuery>) -> ApiResult {
    let lane = query.authorize(&state, remote.is_some(), &headers, peer.as_deref())?;
    if !state.config.docker {
        return Err(not_found());
    }
    let notified = state.bridge_files.notify(lane).notified();
    tokio::pin!(notified);
    notified.as_mut().enable();
    let mut item = state.bridge_files.take(lane);
    if item.is_none() && query.wait.as_deref() == Some("1") {
        let _ = tokio::time::timeout(Duration::from_secs(7), notified).await;
        item = state.bridge_files.take(lane);
    }
    Ok(Json(json!({"files":item.into_iter().collect::<Vec<_>>()})))
}

pub async fn ack(State(state): State<Arc<App>>, remote: Option<axum::Extension<crate::remote::Access>>,
    peer: Option<axum::Extension<axum::extract::ConnectInfo<std::net::SocketAddr>>>,
    headers: HeaderMap, Query(query): Query<FileQuery>, Json(body): Json<Value>) -> ApiResult {
    let lane = query.authorize(&state, remote.is_some(), &headers, peer.as_deref())?;
    if !state.config.docker {
        return Err(not_found());
    }
    let mut jobs = state.bridge_files.jobs.lock().expect("file bridge");
    for result in body["results"].as_array().into_iter().flatten().take(6) {
        let id = str_at(result, "id");
        if !jobs.get(id).is_some_and(|job| job.sent && job.kind.lane() == lane) {
            continue;
        }
        let Some(job) = jobs.remove(id) else { continue };
        let data = if result["ok"] == true {
            result["data"]
                .as_str()
                .and_then(|data| STANDARD.decode(data).ok())
                .filter(|data| data.len() as u64 <= if lane == FileLane::Github {
                    crate::github::project_hub::BRIDGE_LIMIT as u64
                } else { MAX_FILE })
        } else {
            None
        };
        let _ = job.response.send(data);
    }
    Ok(Json(json!({"ok":true})))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::{Fixture, PORT, json_body, request};
    use axum::{Router, body::{Body, to_bytes}};

    #[test]
    fn delivery_preview_requires_a_known_project_and_allows_static_deliveries() {
        let root = "C:/Users/example/Projects";
        let projects = ["bitbuddies".to_owned()];
        let file = FsPath::new("C:/Users/example/Projects/bitbuddies/.runtime/previews/crt/index.html");
        let preview = project_preview(root, &projects, file).unwrap();
        assert_eq!(preview.project, "bitbuddies");
        assert_eq!(preview.page, FsPath::new(".runtime/previews/crt/index.html"));
        assert!(preview.dependencies.allows(&preview.page, FsPath::new(".runtime/previews/crt/asset.css")));
        assert!(!preview.dependencies.allows(&preview.page, FsPath::new(".runtime/previews/other/asset.css")));
        assert!(project_preview(root, &[], file).is_none());
        let artifacts = FsPath::new("C:/Users/example/Projects/bitbuddies/.artifacts/deck/index.html");
        assert!(project_preview(root, &projects, artifacts).is_some());
        let hidden = FsPath::new("C:/Users/example/Projects/bitbuddies/.private/deck/index.html");
        assert!(project_preview(root, &projects, hidden).is_none());
    }

    #[tokio::test]
    async fn delivery_preview_serves_referenced_assets_through_the_host_bridge() {
        let mut fixture = Fixture::new();
        fixture.config.docker = true;
        let (state, app) = fixture.app();
        let project = fixture.root.join("deck");
        fs::create_dir_all(project.join(".artifacts/sample")).unwrap();
        fs::create_dir_all(project.join("identity/fonts")).unwrap();
        let page = ".artifacts/sample/my deck.html";
        let html = br#"<link rel="stylesheet" href="../../identity/main.css"><link rel="stylesheet" href="../../identity/theme.scss"><img src="../../identity/cover.svg">"#;
        let css = b"@font-face { font-family: Demo; src: url(fonts/demo.woff2) }";
        let sass = b"$tone: #123456; a { color: $tone; }";
        let compiled = b"a{color:#123456}";
        let image = b"<svg xmlns='http://www.w3.org/2000/svg' width='1' height='1'/>";
        let font = b"asset fixture";
        for (path, body) in [
            (page, html.as_slice()),
            ("identity/main.css", css.as_slice()),
            ("identity/theme.scss", sass.as_slice()),
            ("identity/cover.svg", image.as_slice()),
            ("identity/fonts/demo.woff2", font.as_slice()),
            ("identity/unlisted.svg", image.as_slice()),
        ] {
            fs::write(project.join(path), body).unwrap();
        }
        let id = "0123456789abcdef01234567";
        state.deliveries.lock().unwrap().insert(id.to_owned(), Attachment {
            content: AttachmentContent::Host(project.join(page)),
            mime: "text/html; charset=utf-8",
            name: "my deck.html".to_owned(),
            preview: Some(ProjectPreview {
                project: "deck".to_owned(),
                page: PathBuf::from(page),
                dependencies: preview_tree::Dependencies::default(),
            }),
        });
        let entry = format!("/api/deliveries/file/{id}");
        let redirect = request(&app, Method::GET, &entry, None).await;
        assert_eq!(redirect.status(), StatusCode::TEMPORARY_REDIRECT);
        let page_url = redirect.headers()[header::LOCATION].to_str().unwrap();
        assert!(page_url.ends_with("/tree/.artifacts/sample/my%20deck.html"));
        let (prefix, _) = page_url.split_once("/tree/").unwrap();

        async fn asset(app: &Router, path: &str, destination: &str) -> Response {
            let mut request = Request::builder().uri(path)
                .header(header::HOST, format!("127.0.0.1:{PORT}"))
                .header("sec-fetch-dest", destination);
            if destination == "font" {
                request = request.header(header::ORIGIN, "null");
            }
            app.clone().oneshot(request.body(Body::empty()).unwrap()).await.unwrap()
        }
        for (url, path, dest, kind, expected) in [
            (page_url.to_owned(), page, "iframe", "text/html; charset=utf-8", html.as_slice()),
            (format!("{prefix}/tree/identity/main.css"), "identity/main.css", "style", "text/css; charset=utf-8", css.as_slice()),
            (format!("{prefix}/tree/identity/theme.scss"), "identity/theme.scss", "style", "text/css; charset=utf-8", compiled.as_slice()),
            (format!("{prefix}/tree/identity/cover.svg"), "identity/cover.svg", "image", "image/svg+xml", image.as_slice()),
            (format!("{prefix}/tree/identity/fonts/demo.woff2"), "identity/fonts/demo.woff2", "font", "font/woff2", font.as_slice()),
        ] {
            let host = async {
                let ready = json_body(request(&app, Method::POST, "/api/host/files/poll?wait=1", Some(json!({}))).await).await;
                let file = &ready["files"][0];
                assert_eq!(file["path"], path);
                assert_eq!(file["project"], "deck");
                let root = project.canonicalize().unwrap();
                let bytes = if path.ends_with(".scss") {
                    assert_eq!(file["compileSass"], true);
                    assert!(read_project_file(&root, FsPath::new(path)).is_err());
                    crate::review_sass::compile_css(&root, FsPath::new(path)).unwrap().into_bytes()
                } else {
                    assert!(file["compileSass"].is_null());
                    read_project_file(&root, FsPath::new(path)).unwrap()
                };
                let data = STANDARD.encode(bytes);
                let ack = request(&app, Method::POST, "/api/host/files/ack", Some(json!({
                    "results": [{"id": file["id"], "ok": true, "data": data}]
                }))).await;
                assert_eq!(ack.status(), StatusCode::OK);
            };
            let (response, ()) = tokio::join!(asset(&app, &url, dest), host);
            assert_eq!(response.status(), StatusCode::OK, "{path}");
            assert_eq!(response.headers()[header::CONTENT_TYPE], kind);
            if dest != "iframe" {
                assert_eq!(response.headers()[header::ACCESS_CONTROL_ALLOW_ORIGIN], "null");
            }
            assert_eq!(to_bytes(response.into_body(), 65_536).await.unwrap().as_ref(), expected);
        }
        for (url, dest) in [
            (format!("{prefix}/tree/identity/unlisted.svg"), "image"),
            (format!("{prefix}/tree/identity/main.css"), "document"),
            (format!("{prefix}/tree/identity/theme.scss"), "image"),
            (format!("{entry}/preview-assets/invalid/tree/identity/main.css"), "style"),
        ] {
            assert_eq!(asset(&app, &url, dest).await.status(), StatusCode::NOT_FOUND);
        }
    }
}
