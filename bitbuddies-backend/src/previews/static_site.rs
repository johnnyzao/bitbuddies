use axum::{
    body::{Body, Bytes},
    http::{HeaderValue, Method, StatusCode, Uri, header},
};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use hyper::Response;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::BTreeMap, fs, io::{self, Read}, path::{Component, Path}};

const MAX_FILES: usize = 512;
const MAX_PATH: usize = 512;
pub(super) const MAX_BYTES: usize = 16 * 1024 * 1024;
pub(super) const TOTAL_BYTES: usize = 64 * 1024 * 1024;
pub(crate) const BODY_LIMIT: usize = 24 * 1024 * 1024;

#[derive(Deserialize)]
pub(super) struct Upload {
    name: String,
    files: BTreeMap<String, String>,
}

pub(super) struct Site {
    pub name: String,
    pub bytes: usize,
    files: BTreeMap<String, Bytes>,
}

fn component(name: &str) -> bool {
    !name.is_empty() && !name.starts_with('.') && !name.ends_with(['.', ' '])
        && !name.chars().any(|c| c.is_control() || matches!(c, '\\' | ':' | '?' | '#' | '/' | '*' | '"' | '<' | '>' | '|'))
}

fn site_path(path: &str) -> bool {
    path.len() <= MAX_PATH && path.split('/').all(component)
}

impl Site {
    pub fn from_upload(upload: Upload) -> Option<Self> {
        if !site_path(&upload.name) || upload.files.len() > MAX_FILES || !upload.files.contains_key("index.html") {
            return None;
        }
        let mut bytes = 0;
        let mut files = BTreeMap::new();
        for (path, encoded) in upload.files {
            if !site_path(&path) || encoded.len() > (MAX_BYTES - bytes).div_ceil(3) * 4 {
                return None;
            }
            let data = STANDARD.decode(encoded).ok()?;
            bytes += data.len();
            if bytes > MAX_BYTES {
                return None;
            }
            files.insert(path, Bytes::from(data));
        }
        Some(Self { name: upload.name, bytes, files })
    }

    pub fn serve(&self, method: &Method, uri: &Uri) -> Response<Body> {
        if !matches!(*method, Method::GET | Method::HEAD) {
            let mut response = super::plain(StatusCode::METHOD_NOT_ALLOWED, "This is a static preview.");
            response.headers_mut().insert(header::ALLOW, HeaderValue::from_static("GET, HEAD"));
            return response;
        }
        let Ok(path) = percent_encoding::percent_decode_str(uri.path()).decode_utf8() else {
            return super::plain(StatusCode::NOT_FOUND, "Preview file not found.");
        };
        let path = path.strip_prefix('/').unwrap_or(&path);
        let index;
        let path = if path.is_empty() || path.ends_with('/') {
            index = format!("{path}index.html");
            &index
        } else {
            path
        };
        let Some(data) = self.files.get(path) else {
            return super::plain(StatusCode::NOT_FOUND, "Preview file not found.");
        };
        let kind = mime_guess::from_path(path).first_or_octet_stream().to_string();
        let body = if method == Method::HEAD { Body::empty() } else { Body::from(data.clone()) };
        let mut response = super::plain(StatusCode::OK, "");
        *response.body_mut() = body;
        response.headers_mut().insert(header::CONTENT_TYPE, HeaderValue::from_str(&kind).expect("valid MIME type"));
        response.headers_mut().insert(header::CONTENT_LENGTH, HeaderValue::from_str(&data.len().to_string()).expect("valid length"));
        response
    }
}

fn invalid(message: &'static str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, message)
}

/// Publish an explicit directory snapshot, not an ongoing filesystem capability.
pub(super) fn collect(dir: &Path) -> io::Result<(Value, String)> {
    let dir = dir.canonicalize()?;
    let previews = dir.ancestors().skip(1).find(|path| {
        path.file_name().is_some_and(|name| name == "previews")
            && path.parent().and_then(Path::file_name).is_some_and(|name| name == ".runtime")
    }).ok_or_else(|| invalid("Choose a directory inside the project's .runtime/previews/."))?;
    let project = previews.parent().and_then(Path::parent)
        .ok_or_else(|| invalid("Could not identify the preview project."))?;
    let name = relative_name(&dir, previews)?;
    collect_from(&dir, project, name)
}

fn collect_from(dir: &Path, project: &Path, name: String) -> io::Result<(Value, String)> {
    let mut files = BTreeMap::new();
    let mut bytes = 0;
    visit(dir, dir, &mut files, &mut bytes)?;
    if !files.contains_key("index.html") {
        return Err(invalid("The preview directory needs an index.html."));
    }
    Ok((json!({"name": name, "files": files}), crate::office::display_path(project)))
}

fn relative_name(path: &Path, root: &Path) -> io::Result<String> {
    let path = path.strip_prefix(root).map_err(|_| invalid("Preview path is outside its directory."))?;
    let parts: Option<Vec<_>> = path.iter().map(|part| part.to_str().filter(|name| component(name))).collect();
    parts.map(|parts| parts.join("/")).filter(|path| site_path(path))
        .ok_or_else(|| invalid("Preview file names must be ordinary relative paths."))
}

fn visit(root: &Path, dir: &Path, files: &mut BTreeMap<String, String>, bytes: &mut usize) -> io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        if entry.file_name().to_str().is_some_and(|name| name.starts_with('.')) {
            continue;
        }
        let path = entry.path();
        let relative = relative_name(&path, root)?;
        let kind = entry.file_type()?;
        if kind.is_symlink() || path.canonicalize()?.as_path() != path {
            return Err(invalid("A preview cannot contain links to other files or directories."));
        }
        if kind.is_dir() {
            visit(root, &path, files, bytes)?;
        } else if kind.is_file() {
            if files.len() == MAX_FILES {
                return Err(invalid("Too many files in the static preview."));
            }
            let remaining = MAX_BYTES - *bytes;
            let mut data = Vec::new();
            fs::File::open(&path)?.take((remaining + 1) as u64).read_to_end(&mut data)?;
            if data.len() > remaining {
                return Err(invalid("The static preview is larger than 16 MiB."));
            }
            *bytes += data.len();
            files.insert(relative, STANDARD.encode(data));
        }
    }
    Ok(())
}
