use crate::{
    api::App,
    config::VERSION,
    office::atomic_json,
    sources::{now, read_json},
};
use axum::{Json, extract::State};
use regex::Regex;
use reqwest::{Client, StatusCode, Url, header};
use semver::Version;
use serde::Serialize;
use serde_json::{Value, json};
use std::{
    fs::File,
    io::Read,
    path::{Path, PathBuf},
    sync::{Arc, LazyLock, Mutex},
    time::Duration,
};
use time::{OffsetDateTime, format_description::well_known::Rfc3339};
use tokio::sync::watch;

const CHECK_EVERY_MS: u64 = 6 * 3_600_000;
const RETRY_MS: u64 = 3_600_000;
const FIRST_DELAY_MS: u64 = 5_000;
const MANUAL_GAP_MS: u64 = 30_000;

pub struct Updates {
    repository: Option<String>,
    token_file: Option<PathBuf>,
    enabled: bool,
    file: PathBuf,
    state: Mutex<UpdateState>,
    attempt: tokio::sync::Mutex<Option<u64>>,
    due: watch::Sender<u64>,
}

struct UpdateState {
    cache: Option<ReleaseCheckpoint>,
    error: Option<&'static str>,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct ReleaseReading {
    #[serde(skip_serializing_if = "Option::is_none")]
    etag: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    latest: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    published_at: Option<u64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ReleaseCheckpoint {
    repo: String,
    authenticated: bool,
    checked_at: u64,
    #[serde(flatten)]
    reading: ReleaseReading,
}

impl ReleaseCheckpoint {
    fn restore(file: &Path, repo: &str, authenticated: bool) -> Option<Self> {
        let saved = read_json(file, 65_536)?;
        let checked_at = saved.get("checkedAt")?.as_u64()?;
        if saved["repo"].as_str() != Some(repo)
            || saved["authenticated"].as_bool().unwrap_or_default() != authenticated
        {
            return None;
        }
        let latest = saved["latest"].as_str().and_then(version);
        let mut reading = ReleaseReading {
            etag: saved["etag"].as_str().and_then(etag_text),
            ..ReleaseReading::default()
        };
        if let Some(latest) = latest {
            reading.record_release(
                latest,
                saved["url"].as_str(),
                saved["publishedAt"].as_u64(),
                repo,
            );
        }
        Some(Self {
            repo: repo.into(),
            authenticated,
            checked_at,
            reading,
        })
    }

    fn status(&self) -> Value {
        let mut view =
            json!({"state":"ok","repo":self.repo,"available":false,"checkedAt":self.checked_at});
        if let Some(release) = self.reading.latest.as_deref() {
            view["latest"] = json!(release);
            view["available"] = json!(
                version(release)
                    .zip(version(VERSION))
                    .is_some_and(|(latest, installed)| latest > installed)
            );
        }
        if let Some(link) = self.reading.url.as_deref() {
            view["url"] = json!(link);
        }
        if let Some(at) = self.reading.published_at {
            view["publishedAt"] = json!(at);
        }
        view
    }
}

impl ReleaseReading {
    fn record_release(
        &mut self,
        latest: Version,
        page: Option<&str>,
        published_at: Option<u64>,
        repo: &str,
    ) {
        self.latest = Some(latest.to_string());
        self.url = page
            .filter(|url| allowed_release_url(url, repo))
            .map(str::to_owned);
        self.published_at = published_at;
    }

    fn validator(&self) -> Option<header::HeaderValue> {
        header::HeaderValue::from_str(self.etag.as_deref()?).ok()
    }
}

impl Updates {
    pub fn new(file: PathBuf) -> Self {
        let enabled = crate::config::setting("BITBUDDIES_UPDATE_CHECK")
            .ok()
            .is_none_or(|flag| {
                !matches!(
                    flag.to_ascii_lowercase().as_str(),
                    "0" | "false" | "off" | "no"
                )
            });
        let repo = match crate::config::setting("BITBUDDIES_UPDATE_REPO")
            .ok()
            .filter(|raw| !raw.trim().is_empty())
        {
            Some(raw) => github_repo(&raw),
            None => package_repo(include_str!("../../package.json")),
        };
        let token_file = crate::config::setting_os("BITBUDDIES_UPDATE_TOKEN_FILE")
            .filter(|path| !path.is_empty())
            .map(PathBuf::from);
        Self::load(file, repo, token_file, enabled, now())
    }

    fn load(
        file: PathBuf,
        repository: Option<String>,
        token_file: Option<PathBuf>,
        enabled: bool,
        at: u64,
    ) -> Self {
        let enabled = enabled && repository.is_some();
        let cache = repository
            .as_deref()
            .filter(|_| enabled)
            .and_then(|repo| ReleaseCheckpoint::restore(&file, repo, token_file.is_some()));
        let oldest_due = at.saturating_add(FIRST_DELAY_MS);
        let first_due = cache.as_ref().map_or(oldest_due, |checkpoint| {
            checkpoint
                .checked_at
                .saturating_add(CHECK_EVERY_MS)
                .max(oldest_due)
        });
        let (due, _) = watch::channel(first_due);
        Self {
            repository,
            token_file,
            enabled,
            file,
            state: Mutex::new(UpdateState { cache, error: None }),
            attempt: tokio::sync::Mutex::new(None),
            due,
        }
    }

    pub fn enabled(&self) -> bool {
        self.enabled
    }

    pub fn status(&self) -> Value {
        let state = self.state.lock().expect("update state");
        let mut view = match &state.cache {
            Some(checkpoint) => checkpoint.status(),
            None => json!({"state":if self.enabled {"pending"} else {"off"},"available":false}),
        };
        if let Some(repo) = &self.repository {
            view["repo"] = json!(repo);
        }
        if let Some(reason) = state.error {
            view["state"] = json!("error");
            view["error"] = json!(reason);
        }
        view
    }

    async fn check(&self, manual: bool) -> bool {
        let Some(repo) = self.repository.as_deref().filter(|_| self.enabled) else {
            return false;
        };
        let mut attempt = self.attempt.lock().await;
        let at = now();
        if (!manual && at < *self.due.borrow())
            || (manual && attempt.is_some_and(|last| at.saturating_sub(last) < MANUAL_GAP_MS))
        {
            return false;
        }
        *attempt = Some(at);
        let validator = self
            .state
            .lock()
            .expect("update state")
            .cache
            .as_ref()
            .and_then(|checkpoint| checkpoint.reading.validator());
        let url = format!("https://api.github.com/repos/{repo}/releases/latest");
        let update = match self
            .token_file
            .as_deref()
            .map(read_authorization)
            .transpose()
        {
            Ok(authorization) => fetch(&url, repo, validator, authorization).await,
            Err(reason) => Err(reason),
        };
        self.apply_result(repo, now(), update);
        true
    }

    fn apply_result(&self, repo: &str, at: u64, update: Result<FetchResult, &'static str>) {
        let mut state = self.state.lock().expect("update state");
        let evidence = update.and_then(|outcome| match outcome {
            FetchResult::Fresh(reading) => Ok(reading),
            FetchResult::NotModified => state
                .cache
                .as_ref()
                .map(|checkpoint| checkpoint.reading.clone())
                .ok_or("GitHub returned an uncached response"),
        });
        let interval = if let Ok(reading) = evidence {
            let checkpoint = ReleaseCheckpoint {
                repo: repo.into(),
                authenticated: self.token_file.is_some(),
                checked_at: at,
                reading,
            };
            if let Ok(document) = serde_json::to_value(&checkpoint) {
                let _ = atomic_json(&self.file, &document);
            }
            *state = UpdateState {
                cache: Some(checkpoint),
                error: None,
            };
            CHECK_EVERY_MS
        } else {
            state.error = evidence.err();
            RETRY_MS
        };
        self.due.send_replace(at.saturating_add(interval));
    }
}

fn package_repo(raw: &str) -> Option<String> {
    let package: Value = serde_json::from_str(raw).ok()?;
    let repository = &package["repository"];
    github_repo(repository.as_str().or_else(|| repository["url"].as_str())?)
}

fn github_repo(raw: &str) -> Option<String> {
    static GITHUB: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r"^(?:github:|git@github\.com:|(?:git\+)?(?:https?|ssh|git)://(?:git@)?github\.com/)?([A-Za-z0-9-]{1,39})/([A-Za-z0-9._-]{1,104})/?$").unwrap()
    });
    let parts = GITHUB.captures(raw.trim())?;
    let owner = parts.get(1)?.as_str();
    let repo = parts.get(2)?.as_str();
    let repo = repo.strip_suffix(".git").unwrap_or(repo);
    segment(repo).then(|| format!("{owner}/{repo}"))
}

fn segment(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 100
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
        && value != "."
        && value != ".."
}

fn version(raw: &str) -> Option<Version> {
    Version::parse(raw.trim().trim_start_matches(['v', 'V'])).ok()
}

fn allowed_release_url(raw: &str, repo: &str) -> bool {
    Url::parse(raw).is_ok_and(|url| {
        url.scheme() == "https"
            && url.host_str() == Some("github.com")
            && url.path().starts_with(&format!("/{repo}/releases/"))
    })
}

enum FetchResult {
    Fresh(ReleaseReading),
    NotModified,
}

fn etag_text(tag: &str) -> Option<String> {
    (!tag.is_empty() && tag.len() <= 200).then(|| tag.to_owned())
}

pub(crate) fn read_authorization(path: &Path) -> Result<header::HeaderValue, &'static str> {
    const INVALID_TOKEN: &str = "invalid update credential file";
    let file = File::open(path).map_err(|_| "could not read update credentials")?;
    let mut raw = String::new();
    file.take(4097)
        .read_to_string(&mut raw)
        .map_err(|_| INVALID_TOKEN)?;
    let token = raw.trim();
    if raw.len() > 4096 || token.is_empty() || token.bytes().any(|byte| byte.is_ascii_whitespace())
    {
        return Err(INVALID_TOKEN);
    }
    let mut value = header::HeaderValue::from_maybe_shared(format!("Bearer {token}"))
        .map_err(|_| INVALID_TOKEN)?;
    value.set_sensitive(true);
    Ok(value)
}

async fn fetch(
    url: &str,
    repo: &str,
    validator: Option<header::HeaderValue>,
    authorization: Option<header::HeaderValue>,
) -> Result<FetchResult, &'static str> {
    let client = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(10))
        .user_agent("BitBuddies")
        .build()
        .map_err(|_| "HTTP client unavailable")?;
    let mut request = client
        .get(url)
        .header("accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28");
    if let Some(validator) = validator {
        request = request.header(header::IF_NONE_MATCH, validator);
    }
    if let Some(authorization) = authorization {
        request = request.header(header::AUTHORIZATION, authorization);
    }
    let mut response = request.send().await.map_err(|_| "could not query GitHub")?;
    match response.status() {
        StatusCode::NOT_MODIFIED => return Ok(FetchResult::NotModified),
        StatusCode::NOT_FOUND => return Ok(FetchResult::Fresh(ReleaseReading::default())),
        StatusCode::UNAUTHORIZED => return Err("GitHub rejected the update credentials"),
        StatusCode::FORBIDDEN | StatusCode::TOO_MANY_REQUESTS => {
            return Err("GitHub request limit reached");
        }
        success if success.is_success() => {}
        _ => return Err("GitHub rejected the request"),
    }
    let validator = response
        .headers()
        .get(header::ETAG)
        .and_then(|tag| tag.to_str().ok())
        .and_then(etag_text);
    let mut data = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "incomplete response from GitHub")?
    {
        if data.len().saturating_add(chunk.len()) > 1024 * 1024 {
            return Err("GitHub response too large");
        }
        data.extend_from_slice(&chunk);
    }
    let release: Value = serde_json::from_slice(&data).map_err(|_| "invalid GitHub response")?;
    let mut reading = ReleaseReading {
        etag: validator,
        ..ReleaseReading::default()
    };
    let public = ["draft", "prerelease"]
        .iter()
        .all(|key| release[key].as_bool() != Some(true));
    if let Some(latest) = release["tag_name"]
        .as_str()
        .and_then(version)
        .filter(|tag| public && tag.pre.is_empty())
    {
        let published_at = release["published_at"]
            .as_str()
            .and_then(|stamp| OffsetDateTime::parse(stamp, &Rfc3339).ok())
            .and_then(|stamp| u64::try_from(stamp.unix_timestamp_nanos() / 1_000_000).ok());
        reading.record_release(latest, release["html_url"].as_str(), published_at, repo);
    }
    Ok(FetchResult::Fresh(reading))
}

pub async fn run(app: Arc<App>) {
    let mut due = app.updates.due.subscribe();
    loop {
        let at = *due.borrow_and_update();
        tokio::select! {
            changed = due.changed() => if changed.is_err() { break; },
            () = tokio::time::sleep(Duration::from_millis(at.saturating_sub(now()))) => {
                if app.updates.check(false).await {
                    app.publish_snapshot();
                }
            }
        }
    }
}

pub async fn status(State(app): State<Arc<App>>) -> Json<Value> {
    let mut status = app.updates.status();
    status["version"] = json!(VERSION);
    Json(status)
}

pub async fn check(State(app): State<Arc<App>>) -> Json<Value> {
    if app.updates.check(true).await {
        app.publish_snapshot();
    }
    status(State(app)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{Router, http::HeaderMap, routing::get};

    #[tokio::test]
    async fn private_channel_authenticates_and_ignores_prereleases() {
        let fixture = crate::tests::Fixture::new();
        let secret = fixture.root.join("update-token");
        std::fs::write(&secret, "example-test-token\n").unwrap();
        let authorization = read_authorization(&secret).unwrap();
        assert!(authorization.is_sensitive());
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let origin = format!("http://{}", listener.local_addr().unwrap());
        let server = Router::new().route(
            "/{tag}",
            get(|axum::extract::Path(tag): axum::extract::Path<String>, headers: HeaderMap| async move {
                assert_eq!(headers[header::AUTHORIZATION], "Bearer example-test-token");
                Json(json!({
                    "tag_name": tag,
                    "html_url": format!("https://github.com/example/office/releases/tag/{tag}"),
                }))
            }),
        );
        let server = tokio::spawn(async move { axum::serve(listener, server).await });
        for (tag, expected) in [("v2.0.0", Some("2.0.0")), ("v2.1.0-rc.1", None)] {
            let result = fetch(
                &format!("{origin}/{tag}"),
                "example/office",
                None,
                Some(authorization.clone()),
            )
            .await
            .unwrap();
            let FetchResult::Fresh(cache) = result else {
                panic!("a new response was expected");
            };
            assert_eq!(cache.latest.as_deref(), expected);
            assert!(
                !serde_json::to_string(&cache)
                    .unwrap()
                    .contains("example-test-token")
            );
        }
        server.abort();
    }

    #[tokio::test]
    async fn restart_uses_cached_deadline_and_a_304_preserves_the_release() {
        let fixture = crate::tests::Fixture::new();
        let path = fixture.root.join("updates.json");
        let repo = "example/office";
        let validator = r#"W/"release-2""#;
        let at = CHECK_EVERY_MS * 2;
        atomic_json(
            &path,
            &json!({
                "repo":repo,"checkedAt":at - 1_000,"etag":validator,"latest":"2.0.0",
                "url":"https://github.com/example/office/releases/tag/v2.0.0"
            }),
        )
        .unwrap();
        let cache = Updates::load(path.clone(), Some(repo.into()), None, true, at);
        assert_eq!(*cache.due.borrow(), at + CHECK_EVERY_MS - 1_000);
        assert_eq!(cache.status()["latest"], "2.0.0");
        assert!(cache.status().get("etag").is_none());

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/releases", listener.local_addr().unwrap());
        let app = Router::new().route(
            "/releases",
            get(move |headers: HeaderMap| async move {
                assert_eq!(headers[header::IF_NONE_MATCH], validator);
                StatusCode::NOT_MODIFIED
            }),
        );
        let server = tokio::spawn(async move { axum::serve(listener, app).await });
        let response = fetch(
            &url,
            repo,
            header::HeaderValue::from_str(validator).ok(),
            None,
        )
        .await;
        assert!(matches!(response, Ok(FetchResult::NotModified)));
        let checked = at + CHECK_EVERY_MS;
        cache.apply_result(repo, checked, response);
        assert_eq!(cache.status()["checkedAt"], checked);
        assert_eq!(cache.status()["latest"], "2.0.0");
        assert_eq!(read_json(&path, 65_536).unwrap()["etag"], validator);
        assert_eq!(*cache.due.borrow(), checked + CHECK_EVERY_MS);
        cache.apply_result(repo, checked + 100, Err("test failure"));
        assert_eq!(cache.status()["state"], "error");
        assert_eq!(cache.status()["latest"], "2.0.0");
        assert_eq!(*cache.due.borrow(), checked + 100 + RETRY_MS);
        server.abort();
    }

    #[test]
    fn stored_reading_is_restored_only_for_its_channel_and_exposes_no_private_fields() {
        let fixture = crate::tests::Fixture::new();
        let path = fixture.root.join("updates.json");
        let repo = "example/private";
        atomic_json(
            &path,
            &json!({
                "repo": repo,
                "authenticated": true,
                "checkedAt": 17,
                "etag": "injected\nheader",
                "latest": "v2.0.0",
                "url": "https://example.invalid/release",
                "publishedAt": -5,
                "unexpected": "ignore this",
            }),
        )
        .unwrap();
        assert!(ReleaseCheckpoint::restore(&path, repo, false).is_none());
        assert!(ReleaseCheckpoint::restore(&path, "example/other", true).is_none());
        let checkpoint = ReleaseCheckpoint::restore(&path, repo, true).unwrap();
        assert!(checkpoint.reading.validator().is_none());
        let status = checkpoint.status();
        assert_eq!(status["latest"], "2.0.0");
        assert_eq!(status["checkedAt"], 17);
        for key in ["authenticated", "etag", "unexpected", "url", "publishedAt"] {
            assert!(status.get(key).is_none(), "{key}");
        }
    }

    #[test]
    fn not_modified_without_previous_reading_does_not_create_a_checkpoint() {
        let fixture = crate::tests::Fixture::new();
        let path = fixture.root.join("updates.json");
        let repo = "example/office";
        let updates = Updates::load(path.clone(), Some(repo.into()), None, true, 0);
        updates.apply_result(repo, 500, Ok(FetchResult::NotModified));
        assert_eq!(updates.status()["state"], "error");
        assert_eq!(
            updates.status()["error"],
            "GitHub returned an uncached response"
        );
        assert_eq!(*updates.due.borrow(), 500 + RETRY_MS);
        assert!(!path.exists());
    }
}
