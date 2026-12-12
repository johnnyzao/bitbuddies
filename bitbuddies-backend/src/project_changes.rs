//! Read-only Git inspection of a room's own repository, on the host that owns it.
use crate::{
    api::{ApiResult, App, bad_input, error, not_found},
    project_association as projects,
    remote::Access,
};
use axum::{Extension, Json, extract::{Query, State}, http::StatusCode};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{collections::HashMap, io::Read, path::{Component, Path}, process::Stdio, sync::Arc, time::Duration};
use tokio::{io::AsyncReadExt, process::Command, sync::Semaphore, time::timeout};

const STATUS_BYTES: usize = 512 * 1024;
const PATCH_BYTES: usize = 96 * 1024;
const MAX_FILES: usize = 600;
const MAX_COMMITS: usize = 100;
static READS: Semaphore = Semaphore::const_new(3);

#[derive(Clone, Copy, Default, PartialEq, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
enum Scope {
    #[default]
    Status,
    Details,
    Working,
    Staged,
    Outgoing,
}

#[derive(Deserialize)]
pub(crate) struct Request {
    room: String,
    #[serde(flatten)]
    inspection: Inspection,
}

#[derive(Clone, Deserialize, Serialize)]
pub(crate) struct Inspection {
    #[serde(default)]
    scope: Scope,
    file: Option<String>,
}

impl Inspection {
    fn valid(&self) -> bool {
        match self.scope {
            Scope::Status | Scope::Details | Scope::Outgoing => self.file.is_none(),
            Scope::Working | Scope::Staged => self.file.as_deref().is_some_and(valid_file),
        }
    }
}

fn valid_file(path: &str) -> bool {
    !path.is_empty() && path.len() <= 4096 && !path.contains(['\\', ':', '\0'])
        && path.split('/').all(|part| !matches!(part, "" | "." | ".."))
        && Path::new(path).components().all(|part| matches!(part, Component::Normal(_)))
}

pub(crate) async fn get(
    State(app): State<Arc<App>>,
    remote: Option<Extension<Access>>,
    Query(request): Query<Request>,
) -> ApiResult {
    if !Access::owner(remote.as_deref()) || (remote.is_none() && !app.config.local) {
        return Err(error(StatusCode::FORBIDDEN, "Project changes are private to the office owner"));
    }
    if request.room.is_empty() || request.room.len() > 4096 || !request.inspection.valid() {
        return Err(bad_input());
    }
    let path = app.office.lock().expect("office lock").room(&request.room)
        .and_then(|room| room["path"].as_str()).filter(|path| !path.is_empty())
        .map(str::to_owned).ok_or_else(not_found)?;
    let (root, names) = app.codex_workspace.lock().expect("workspace").catalog(&app.config);
    let project = root.as_deref().and_then(|root| {
        if projects::path_eq(&path, root) { return Some(projects::ROOT_PROJECT); }
        names.iter().find(|name| projects::path_eq(&path, &projects::absolute(root, name)))
            .map(String::as_str)
    }).ok_or_else(not_found)?;
    let _slot = READS.try_acquire().map_err(|_| error(StatusCode::TOO_MANY_REQUESTS, "Too many Git reads"))?;
    if app.config.docker {
        let bytes = app.bridge_files.request_git(project, request.inspection).await?;
        return serde_json::from_slice::<Value>(&bytes).map(Json)
            .map_err(|_| error(StatusCode::BAD_GATEWAY, "Invalid project status"));
    }
    inspect_project(project, request.inspection).await.map(Json)
        .map_err(|message| error(StatusCode::SERVICE_UNAVAILABLE, message))
}

pub(crate) async fn inspect_project(project: &str, request: Inspection) -> Result<Value, &'static str> {
    if !request.valid() { return Err("Invalid Git inspection"); }
    let root = projects::local_root().and_then(|root| projects::project_folder(&root, project))
        .ok_or("Project folder unavailable")?;
    inspect(&root, request).await
}

pub(crate) async fn github_origin(root: &Path) -> Option<String> {
    std::fs::symlink_metadata(root.join(".git")).ok()
        .filter(|metadata| metadata.is_dir() || metadata.is_file())?;
    let output = git(root, &[], &["config", "--local", "--no-includes", "--get", "remote.origin.url"], 4096, false)
        .await.ok()?;
    if output.truncated { return None; }
    crate::github::project_hub::parse_origin(std::str::from_utf8(&output.bytes).ok()?.trim())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Status {
    branch: String,
    upstream: Option<String>,
    ahead: Option<usize>,
    behind: Option<usize>,
    changed: usize,
    files: Vec<File>,
    truncated: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct File {
    path: String,
    staged: Option<char>,
    working: Option<char>,
    protected: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    working_lines: Option<Lines>,
    #[serde(skip_serializing_if = "Option::is_none")]
    staged_lines: Option<Lines>,
}

#[derive(Clone, Copy, Serialize)]
struct Lines { added: usize, removed: usize }

fn parse_status(bytes: &[u8], truncated: bool) -> Status {
    let mut status = Status {
        branch: String::new(), upstream: None, ahead: None, behind: None,
        changed: 0, files: Vec::new(), truncated,
    };
    // Drop an incomplete last record, including when a byte cap cuts a multibyte filename.
    let complete = bytes.iter().rposition(|&b| b == 0).map_or(&[][..], |at| &bytes[..at]);
    for record in complete.split(|&b| b == 0) {
        let Ok(line) = std::str::from_utf8(record) else { status.truncated = true; continue; };
        if let Some(head) = line.strip_prefix("# branch.head ") {
            status.branch = head.into();
        } else if let Some(upstream) = line.strip_prefix("# branch.upstream ") {
            status.upstream = Some(upstream.into());
        } else if let Some(counts) = line.strip_prefix("# branch.ab ") {
            let (ahead, behind) = counts.split_once(' ').unwrap_or_default();
            status.ahead = ahead.strip_prefix('+').and_then(|n| n.parse().ok());
            status.behind = behind.strip_prefix('-').and_then(|n| n.parse().ok());
        } else {
            let (path, staged, working) = if let Some(path) = line.strip_prefix("? ") {
                (path, None, Some('?'))
            } else if line.starts_with("1 ") || line.starts_with("u ") {
                let mut fields = line.splitn(if line.starts_with("u ") { 11 } else { 9 }, ' ');
                let conflict = fields.next() == Some("u");
                let Some(xy) = fields.next() else { continue; };
                let mut codes = xy.chars();
                let Some(path) = fields.last() else { continue; };
                if conflict { (path, Some('U'), Some('U')) }
                else { (path, codes.next().filter(|&c| c != '.'), codes.next().filter(|&c| c != '.')) }
            } else { continue; };
            if staged.is_none() && working.is_none() { continue; }
            status.changed += 1;
            if status.files.len() >= MAX_FILES || !valid_file(path) {
                status.truncated = true;
                continue;
            }
            status.files.push(File {
                path: path.into(), staged, working, protected: crate::deliveries::protected_path(Path::new(path)),
                working_lines: None, staged_lines: None,
            });
        }
    }
    status.files.sort_unstable_by(|a, b| a.path.cmp(&b.path));
    status
}

async fn inspect(root: &Path, request: Inspection) -> Result<Value, &'static str> {
    // A folder inside another repository must not inherit that repository's changes.
    if !root.join(".git").exists() { return Ok(json!({"repository":false})); }
    let filters = git(root, &[], &["config", "--name-only", "--null", "--get-regexp",
        r"^filter\..*\.(clean|process|required)$"], 16 * 1024, true).await?;
    if filters.truncated { return Err("Git filter configuration is too large"); }
    let filters = String::from_utf8(filters.bytes).map_err(|_| "Invalid Git filter configuration")?;
    let overrides: Vec<_> = filters.split_terminator('\0').map(|key| {
        format!("{key}={}", if key.ends_with(".required") { "false" } else { "" })
    }).collect();
    let result = git(root, &overrides, &["status", "--porcelain=v2", "-z", "--branch",
        "--ahead-behind", "--untracked-files=all", "--ignore-submodules=dirty", "--no-renames"],
        STATUS_BYTES, false).await?;
    let mut status = parse_status(&result.bytes, result.truncated);
    if matches!(request.scope, Scope::Details | Scope::Outgoing) {
        add_line_counts(root, &overrides, &mut status.files).await;
    }
    match request.scope {
        Scope::Status | Scope::Details => Ok(json!({"repository":true,"status":status})),
        Scope::Outgoing => {
            let mut commits = Vec::new();
            let mut truncated = false;
            if status.ahead.is_some_and(|count| count > 0) {
                let log = git(root, &overrides, &["log", "--no-notes", "-z", "--format=%h%x00%s",
                    "--max-count=100", "@{upstream}..HEAD", "--"], PATCH_BYTES, false).await?;
                let complete = log.bytes.iter().rposition(|&b| b == 0).map_or(&[][..], |at| &log.bytes[..at]);
                let records: Vec<_> = complete.split(|&byte| byte == 0).collect();
                for pair in records.chunks_exact(2) {
                    commits.push(json!({"id":String::from_utf8_lossy(pair[0]),"subject":String::from_utf8_lossy(pair[1])}));
                }
                truncated = log.truncated || status.ahead.is_some_and(|count| count > MAX_COMMITS);
            }
            Ok(json!({"repository":true,"status":status,"commits":commits,"truncated":truncated}))
        }
        Scope::Working | Scope::Staged => {
            let path = request.file.as_deref().ok_or("Missing path")?;
            let staged = request.scope == Scope::Staged;
            let code = status.files.iter().find(|file| file.path == path && !file.protected)
                .and_then(|file| if staged { file.staged } else { file.working });
            let Some(code) = code else { return Ok(json!({"repository":true,"available":false})); };
            if !staged && !safe_working_path(root, path) {
                return Ok(json!({"repository":true,"available":false}));
            }
            let mut args = Vec::from(DIFF_ARGS);
            if staged { args.push("--cached"); }
            if code == '?' { args.extend(["--no-index", "--", "/dev/null", path]); }
            else { args.extend(["--", path]); }
            let diff = git(root, &overrides, &args, PATCH_BYTES, code == '?').await?;
            Ok(json!({"repository":true,"available":true,
                "patch":String::from_utf8_lossy(&diff.bytes),"truncated":diff.truncated}))
        }
    }
}

const DIFF_ARGS: [&str; 6] = ["diff", "--no-ext-diff", "--no-textconv", "--no-color",
    "--no-renames", "--ignore-submodules=dirty"];

fn parse_numstat(bytes: &[u8]) -> HashMap<&str, Lines> {
    let complete = bytes.iter().rposition(|&b| b == 0).map_or(&[][..], |at| &bytes[..at]);
    complete.split(|&b| b == 0).filter_map(|record| {
        let mut fields = std::str::from_utf8(record).ok()?.splitn(3, '\t');
        let added = fields.next()?.parse().ok()?;
        let removed = fields.next()?.parse().ok()?;
        Some((fields.next()?, Lines { added, removed }))
    }).collect()
}

async fn numstat(root: &Path, overrides: &[String], needed: bool, staged: bool) -> Vec<u8> {
    if !needed { return Vec::new(); }
    let mut args = Vec::from(DIFF_ARGS);
    args.extend(["--numstat", "-z"]);
    if staged { args.push("--cached"); }
    args.push("--");
    git(root, overrides, &args, STATUS_BYTES, false).await.map_or_else(|_| Vec::new(), |result| result.bytes)
}

async fn add_line_counts(root: &Path, overrides: &[String], files: &mut [File]) {
    let working = files.iter().any(|file| !file.protected && file.working.is_some_and(|code| code != '?'));
    let staged = files.iter().any(|file| !file.protected && file.staged.is_some());
    let (working, staged) = tokio::join!(numstat(root, overrides, working, false), numstat(root, overrides, staged, true));
    let working = parse_numstat(&working);
    let staged = parse_numstat(&staged);
    for file in files.iter_mut().filter(|file| !file.protected) {
        if file.working.is_some_and(|code| !matches!(code, '?' | 'U')) {
            file.working_lines = working.get(file.path.as_str()).copied();
        }
        if file.staged.is_some_and(|code| code != 'U') {
            file.staged_lines = staged.get(file.path.as_str()).copied();
        }
    }
    // Untracked files are not included in Git's numstat. Count only small text files at this stage.
    let new_files: Vec<_> = files.iter().enumerate()
        .filter(|(_, file)| file.working == Some('?') && !file.protected)
        .take(32).map(|(index, file)| (index, file.path.clone())).collect();
    if new_files.is_empty() { return; }
    let root = root.to_owned();
    if let Ok(counts) = tokio::task::spawn_blocking(move || {
        new_files.into_iter().filter_map(|(index, path)| {
            if !safe_working_path(&root, &path) { return None; }
            let mut bytes = Vec::new();
            const MAX_NEW_BYTES: usize = 96 * 1024;
            std::fs::File::open(root.join(path)).ok()?.take(MAX_NEW_BYTES as u64 + 1).read_to_end(&mut bytes).ok()?;
            if bytes.len() > MAX_NEW_BYTES || bytes.contains(&0) || std::str::from_utf8(&bytes).is_err() { return None; }
            let added = bytes.iter().filter(|&&b| b == b'\n').count()
                + usize::from(bytes.last().is_some_and(|&last| last != b'\n'));
            Some((index, Lines { added, removed: 0 }))
        }).collect::<Vec<_>>()
    }).await {
        for (index, lines) in counts { files[index].working_lines = Some(lines); }
    }
}

fn safe_working_path(root: &Path, path: &str) -> bool {
    let target = root.join(path);
    let parent = target.parent().and_then(|parent| {
        parent.ancestors().take_while(|path| *path != root)
            .find_map(|path| path.canonicalize().ok())
            .or_else(|| root.canonicalize().ok())
    });
    if !parent.is_some_and(|parent| parent.starts_with(root)) { return false; }
    match target.symlink_metadata() {
        Ok(meta) => meta.is_file() && meta.len() <= 4 * 1024 * 1024,
        Err(err) => err.kind() == std::io::ErrorKind::NotFound,
    }
}

struct Output { bytes: Vec<u8>, truncated: bool }

async fn git(root: &Path, overrides: &[String], args: &[&str], cap: usize, allow_one: bool) -> Result<Output, &'static str> {
    let mut command = Command::new("git");
    command.current_dir(root).stdin(Stdio::null()).stderr(Stdio::null()).stdout(Stdio::piped())
        .kill_on_drop(true).args(["--no-pager", "--literal-pathspecs", "-c", "core.fsmonitor=false",
            "-c", "core.hooksPath="])
        .env("GIT_OPTIONAL_LOCKS", "0").env("GIT_NO_LAZY_FETCH", "1")
        .env("GIT_TERMINAL_PROMPT", "0").env("GIT_ALLOW_PROTOCOL", "");
    for key in ["GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE",
        "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_PREFIX",
        "GIT_NAMESPACE", "GIT_GLOB_PATHSPECS", "GIT_NOGLOB_PATHSPECS", "GIT_ICASE_PATHSPECS"] {
        command.env_remove(key);
    }
    #[cfg(windows)]
    command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    for key in overrides { command.args(["-c", key]); }
    command.args(args);
    timeout(Duration::from_secs(3), async {
        let mut child = command.spawn().map_err(|_| "Git is unavailable on the project host")?;
        let mut stdout = child.stdout.take().ok_or("Git output unavailable")?.take(cap as u64 + 1);
        let mut bytes = Vec::new();
        stdout.read_to_end(&mut bytes).await.map_err(|_| "Could not read Git output")?;
        if bytes.len() > cap {
            bytes.truncate(cap);
            let _ = child.kill().await;
            return Ok(Output { bytes, truncated: true });
        }
        let exit = child.wait().await.map_err(|_| "Git did not finish")?;
        if !exit.success() && !(allow_one && exit.code() == Some(1)) {
            return Err("Could not inspect this Git repository");
        }
        Ok(Output { bytes, truncated: false })
    }).await.map_err(|_| "Git inspection timed out")?
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::{Fixture, PORT, request};
    use axum::{body::Body, http::{Method, Request as HttpRequest}};
    use std::{fs, path::PathBuf};
    use tower::ServiceExt;

    struct Repo(PathBuf);
    impl Drop for Repo {
        fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); }
    }

    impl Repo {
        fn new() -> Self {
            let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../.runtime")
                .join(format!("project-changes-test-{}", crate::office::unique_id()));
            fs::create_dir_all(&root).unwrap();
            let repo = Self(root.canonicalize().unwrap());
            repo.git(&["init", "-b", "main"]);
            repo.git(&["config", "user.email", "fixture@example.test"]);
            repo.git(&["config", "user.name", "Fixture"]);
            repo.git(&["config", "core.autocrlf", "false"]);
            repo.git(&["config", "commit.gpgsign", "false"]);
            repo
        }

        fn git(&self, args: &[&str]) {
            let result = std::process::Command::new("git").current_dir(&self.0).args(args).output().unwrap();
            assert!(result.status.success(), "{args:?}: {}", String::from_utf8_lossy(&result.stderr));
        }

        fn write(&self, path: &str, body: &str) { fs::write(self.0.join(path), body).unwrap(); }
        async fn read(&self, scope: Scope, file: Option<&str>) -> Value {
            inspect(&self.0, Inspection { scope, file: file.map(str::to_owned) }).await.unwrap()
        }
    }

    #[tokio::test]
    async fn separates_index_worktree_and_outgoing_without_modifying_index() {
        let repo = Repo::new();
        repo.write("with spaces.txt", "original\n");
        repo.git(&["add", "--", "with spaces.txt"]);
        repo.git(&["commit", "-m", "Base"]);
        repo.git(&["remote", "add", "origin", "https://example.invalid/repo"]);
        repo.git(&["update-ref", "refs/remotes/origin/main", "HEAD"]);
        repo.git(&["branch", "--set-upstream-to", "origin/main"]);
        repo.git(&["commit", "--allow-empty", "-m", "Fixture outgoing"]);
        repo.write("with spaces.txt", "in the index\n");
        repo.git(&["add", "--", "with spaces.txt"]);
        repo.write("with spaces.txt", "in the working tree\n");
        repo.write("new.txt", "new line\n");
        repo.write(".env", "PRIVATE_FIXTURE\n");
        let index = fs::read(repo.0.join(".git/index")).unwrap();
        let state = repo.read(Scope::Status, None).await;
        assert_eq!(state["status"]["changed"], 3);
        assert_eq!(state["status"]["upstream"], "origin/main");
        assert_eq!(state["status"]["ahead"], 1);
        assert_eq!(state["status"]["files"][0]["protected"], true);
        assert!(state["status"]["files"].as_array().unwrap().iter().any(|file|
            file["path"] == "with spaces.txt" && file["working"] == "M" && file["staged"] == "M"));
        assert!(state["status"]["files"].as_array().unwrap().iter().all(|file| file.get("workingLines").is_none()));
        let detailed = repo.read(Scope::Details, None).await;
        let files = detailed["status"]["files"].as_array().unwrap();
        let both = files.iter().find(|file| file["path"] == "with spaces.txt").unwrap();
        assert_eq!(both["workingLines"], json!({"added":1,"removed":1}));
        assert_eq!(both["stagedLines"], json!({"added":1,"removed":1}));
        assert_eq!(files.iter().find(|file| file["path"] == "new.txt").unwrap()["workingLines"],
            json!({"added":1,"removed":0}));
        assert!(files.iter().find(|file| file["path"] == ".env").unwrap().get("workingLines").is_none());
        let working = repo.read(Scope::Working, Some("with spaces.txt")).await;
        let staged = repo.read(Scope::Staged, Some("with spaces.txt")).await;
        assert!(working["patch"].as_str().unwrap().contains("-in the index\n+in the working tree"));
        assert!(staged["patch"].as_str().unwrap().contains("-original\n+in the index"));
        assert!(repo.read(Scope::Working, Some("new.txt")).await["patch"].as_str().unwrap().contains("+new line"));
        assert_eq!(repo.read(Scope::Working, Some(".env")).await["available"], false);
        assert_eq!(repo.read(Scope::Working, Some("not-in-status")).await["available"], false);
        assert_eq!(repo.read(Scope::Outgoing, None).await["commits"][0]["subject"], "Fixture outgoing");
        assert_eq!(fs::read(repo.0.join(".git/index")).unwrap(), index);
    }

    #[tokio::test]
    async fn does_not_inherit_the_parent_git_repository_or_run_git_filters() {
        let repo = Repo::new();
        fs::create_dir(repo.0.join("nested")).unwrap();
        let request = Inspection { scope: Scope::Status, file: None };
        assert_eq!(inspect(&repo.0.join("nested"), request).await.unwrap(), json!({"repository":false}));
        repo.write("sample.txt", "first\n");
        repo.git(&["add", "sample.txt"]);
        repo.git(&["commit", "-m", "Base"]);
        repo.write(".gitattributes", "*.txt filter=fixture\n");
        repo.git(&["config", "filter.fixture.clean", "touch FILTER_RAN; cat"]);
        repo.git(&["config", "filter.fixture.required", "true"]);
        repo.write("sample.txt", "second\n");
        let status = repo.read(Scope::Status, None).await;
        assert_eq!(status["status"]["ahead"], Value::Null);
        assert_eq!(status["status"]["changed"], 2);
        assert!(repo.read(Scope::Working, Some("sample.txt")).await["patch"].as_str().unwrap().contains("+second"));
        assert!(!repo.0.join("FILTER_RAN").exists());
    }

    #[tokio::test]
    async fn denies_unknown_rooms_and_does_not_expose_host_git_claims_to_a_browser() {
        let mut fixture = Fixture::new();
        fixture.config.docker = true;
        let app = crate::api::router(App::new(Arc::new(fixture.config.clone()), PORT));
        assert_eq!(request(&app, Method::GET, "/api/project-changes?room=unregistered", None).await.status(),
            StatusCode::NOT_FOUND);
        assert_eq!(request(&app, Method::GET, "/api/project-changes?room=anything&scope=working&file=..%2Fsecret", None).await.status(),
            StatusCode::BAD_REQUEST);
        let browser = HttpRequest::builder().method(Method::POST).uri("/api/host/files/poll?git=1")
            .header("host", format!("127.0.0.1:{PORT}")).header("content-type", "application/json")
            .header("sec-fetch-site", "same-origin").header(crate::codex_workspace::BRIDGE_HEADER, "project-git")
            .body(Body::from("{}")).unwrap();
        assert_eq!(app.clone().oneshot(browser).await.unwrap().status(), StatusCode::FORBIDDEN);
        assert!(!Access { terminal: true, messages: true, permissions: true, spawn: true, full: false }
            .allows("/api/project-changes", &Method::GET));
    }
}
