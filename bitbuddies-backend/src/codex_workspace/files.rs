use super::{App, project_association};
use crate::{
    api::{ApiError, error, not_found},
    deliveries::{citation_path, preview_folder, project_file_type, read_project_file},
};
use axum::{
    extract::{OriginalUri, Path, Request, State},
    http::{HeaderValue, Method, StatusCode, header},
    response::{IntoResponse, Redirect, Response},
};
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use hmac::{Hmac, Mac};
use regex::Regex;
use sha2::Sha256;
use std::{
    path::{Component, Path as FsPath, PathBuf},
    sync::{Arc, LazyLock},
};

static CITATION: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"\]\(\s*(?:<([^<>\r\n]+)>|((?:[^\s()]|\([^\s()]*\))+))(?:\s+"[^"\r\n]*")?\s*\)"#)
        .expect("Markdown citation")
});

static PREVIEW: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"^(/api/(?:bitbuddies/codex/[^/]+/files/[^/]+/[^/]+|deliveries/file/[a-f0-9]{24}))/preview-assets/([A-Za-z0-9_-]{43})/(.+)$",
    )
    .expect("preview asset route")
});

fn preview_signature(path: &str) -> Option<Hmac<Sha256>> {
    static KEY: LazyLock<Option<[u8; 32]>> = LazyLock::new(|| {
        let mut bytes = [0; 32];
        getrandom::fill(&mut bytes).ok()?;
        Some(bytes)
    });
    let mut signature = Hmac::<Sha256>::new_from_slice(KEY.as_ref()?).ok()?;
    signature.update(path.as_bytes());
    Some(signature)
}

pub(crate) fn authorized_preview(path: &str) -> Option<&str> {
    let captures = PREVIEW.captures(path)?;
    let signature = URL_SAFE_NO_PAD.decode(captures.get(2)?.as_str()).ok()?;
    preview_signature(captures.get(1)?.as_str())?
        .verify_slice(&signature)
        .ok()?;
    Some(captures.get(3)?.as_str())
}

pub(crate) fn redirect_to_preview(prefix: &str) -> Result<Response, ApiError> {
    redirect_to_preview_at(prefix, "view")
}

pub(crate) fn redirect_to_preview_at(prefix: &str, resource: &str) -> Result<Response, ApiError> {
    let signature = preview_signature(prefix).ok_or_else(not_found)?;
    let token = URL_SAFE_NO_PAD.encode(signature.finalize().into_bytes());
    Ok(Redirect::temporary(&format!("{prefix}/preview-assets/{token}/{resource}")).into_response())
}

// The sandbox uses an opaque origin. Each preview gets a signed URL for its assets.
pub(crate) fn is_preview_asset_request(request: &Request) -> bool {
    let headers = request.headers();
    request.method() == Method::GET
        && headers.get("sec-fetch-dest").is_some_and(|dest| {
            matches!(
                dest.as_bytes(),
                b"script" | b"style" | b"font" | b"image" | b"audio" | b"video"
            )
        })
        && headers
            .get(header::ORIGIN)
            .is_none_or(|origin| origin == "null")
        && authorized_preview(request.uri().path()).is_some_and(|resource| {
            resource
                .rsplit('/')
                .next()
                .is_some_and(|name| name.contains('.'))
        })
}

#[derive(serde::Deserialize)]
pub(crate) struct FileLink {
    tab: String,
    message: String,
    citation: String,
    resource: String,
}

pub(crate) async fn view(
    State(app): State<Arc<App>>,
    OriginalUri(uri): OriginalUri,
    Path(link): Path<FileLink>,
) -> Result<Response, ApiError> {
    let signed = authorized_preview(uri.path()).is_some();
    let resource = if signed {
        link.resource.splitn(3, '/').nth(2).ok_or_else(not_found)?
    } else if link.resource == "view" {
        "view"
    } else {
        return Err(not_found());
    };
    let (project, relative) = {
        let workspace = app.codex_workspace.lock().expect("codex workspace");
        let tab = workspace.tabs.get(&link.tab).ok_or_else(not_found)?;
        let (root, _) = workspace.catalog(&app.config);
        let root = root.ok_or_else(not_found)?;
        let message = tab
            .messages
            .iter()
            .find(|msg| msg.id == link.message && msg.role == "assistant")
            .ok_or_else(not_found)?;
        let folder = format!(
            "{}/{}",
            root.replace('\\', "/").trim_end_matches('/'),
            tab.project
        );
        let relative =
            linked_file(&folder, &message.text, &link.citation, resource).ok_or_else(not_found)?;
        (tab.project.clone(), relative)
    };

    let mime = project_file_type(&relative).ok_or_else(not_found)?;
    let preview = preview_folder(&relative).is_some() && mime.starts_with("text/html");
    let asset = resource != "view";
    if preview && !signed {
        let prefix = uri.path().strip_suffix("/view").ok_or_else(not_found)?;
        return redirect_to_preview(prefix);
    }
    let bytes = if app.config.docker {
        app.bridge_files
            .request_file(&relative, Some(&project))
            .await?
    } else {
        tokio::task::spawn_blocking(move || {
            let root = project_association::local_root()
                .and_then(|root| project_association::project_folder(&root, &project))
                .ok_or_else(not_found)?;
            read_project_file(&root, &relative).map_err(|_| not_found())
        })
        .await
        .map_err(|_| {
            error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "could not open file",
            )
        })??
    };

    Ok(preview_response(bytes, mime, preview, asset))
}

pub(crate) fn preview_response(
    bytes: Vec<u8>,
    mime: &'static str,
    interactive: bool,
    asset: bool,
) -> Response {
    let mut response = ([(header::CONTENT_TYPE, mime)], bytes).into_response();
    let policy = if interactive {
        "sandbox allow-scripts; default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; media-src 'self'; base-uri 'none'; form-action 'none'"
    } else {
        "sandbox; default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"
    };
    response.headers_mut().insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(policy),
    );
    response.headers_mut().insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    if asset {
        response.headers_mut().insert(
            "cross-origin-resource-policy",
            HeaderValue::from_static("cross-origin"),
        );
        response.headers_mut().insert(
            header::ACCESS_CONTROL_ALLOW_ORIGIN,
            HeaderValue::from_static("null"),
        );
    }
    response
}

fn linked_file(folder: &str, text: &str, citation: &str, resource: &str) -> Option<PathBuf> {
    if citation.len() > 4096
        || !CITATION.captures_iter(text).any(|link| {
            link.get(1)
                .or_else(|| link.get(2))
                .is_some_and(|target| target.as_str() == citation)
        })
    {
        return None;
    }
    let windows = folder.as_bytes().get(1) == Some(&b':');
    let path = citation_path(citation, FsPath::new(folder), windows)?;
    let path = project_association::project_relative_path(folder, path.to_str()?)?;
    if windows && path.to_str()?.contains(':') {
        return None;
    }
    let mime = project_file_type(&path)?;
    if resource == "view" {
        return Some(path);
    }
    mime.starts_with("text/html").then_some(())?;
    preview_asset_path(&path, resource)
}

pub(crate) fn preview_asset_path(page: &FsPath, resource: &str) -> Option<PathBuf> {
    let scope = preview_folder(page)?;
    if resource.contains([':', '\\', '\0'])
        || resource
            .split('/')
            .any(|part| part.is_empty() || part.starts_with('.'))
    {
        return None;
    }
    let resource = FsPath::new(resource);
    if !resource
        .components()
        .all(|part| matches!(part, Component::Normal(_)))
    {
        return None;
    }
    let target = page.parent()?.join(resource);
    (target.starts_with(scope) && project_file_type(&target).is_some()).then_some(target)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preview_requests_require_a_signature_for_the_same_citation() {
        let allowed = |path: &str, origin, destination| {
            is_preview_asset_request(
                &Request::builder()
                    .uri(path)
                    .header(header::ORIGIN, origin)
                    .header("sec-fetch-dest", destination)
                    .body(axum::body::Body::empty())
                    .unwrap(),
            )
        };
        let scope = "/api/bitbuddies/codex/tab/files/msg/cite";
        let token =
            URL_SAFE_NO_PAD.encode(preview_signature(scope).unwrap().finalize().into_bytes());
        let css = format!("{scope}/preview-assets/{token}/theme.css");
        assert!(allowed(&css, "null", "style"));
        assert!(!allowed(&css, "null", "empty"));
        assert!(!allowed(&css, "https://example.test", "style"));
        assert!(!allowed(&css.replace("/cite/", "/other/"), "null", "style"));
        assert!(!allowed(
            &css.replace("theme.css", "%76iew"),
            "null",
            "style"
        ));
        assert!(!allowed(&format!("{scope}/theme.css"), "null", "style"));
    }

    #[test]
    fn resolves_project_citations_with_locations_and_escaped_paths() {
        let project = "C:/Projects/demo";
        for (citation, relative) in [
            ("/C:/Projects/demo/src/main.ts:12:2", "src/main.ts"),
            (r"C:\Projects\demo\src\main.ts#L12-L14", "src/main.ts"),
            (
                "FILE:///C:/Projects/demo/final%20r%C3%A9sum%C3%A9.pdf",
                "final résumé.pdf",
            ),
            ("src/function(v2).rs", "src/function(v2).rs"),
            ("Dockerfile", "Dockerfile"),
        ] {
            assert_eq!(
                linked_file(
                    project,
                    &format!("[File]({citation})"),
                    citation,
                    "view"
                ),
                Some(PathBuf::from(relative)),
            );
        }
        assert_eq!(
            project_file_type(FsPath::new("src/main.ts")),
            Some("text/plain; charset=utf-8"),
        );
    }

    #[test]
    fn keeps_files_and_preview_assets_scoped_to_the_citation() {
        let project = "C:/Projects/demo";
        let preview = ".runtime/previews/sample/index.html";
        let text = format!("[Preview]({preview})");
        assert_eq!(
            linked_file(project, &text, preview, "assets/theme.css"),
            Some(PathBuf::from(".runtime/previews/sample/assets/theme.css")),
        );
        assert!(linked_file(project, &text, "src/main.ts", "view").is_none());
        assert!(linked_file(project, &text, preview, "../outside.css").is_none());
        let outside = "/C:/Projects/outside/notes.md";
        assert!(linked_file(project, &format!("[File]({outside})"), outside, "view").is_none());
    }
}
