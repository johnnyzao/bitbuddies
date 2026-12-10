use super::{decode_uri, media, preview_folder, project_file_allowed, project_path_allowed};
use crate::jobs::escape;
use regex::Regex;
use reqwest::Url;
use std::{
    collections::HashSet,
    path::{Component, Path, PathBuf},
    sync::{Arc, LazyLock, Mutex},
};

const MAX_REFERENCES: usize = 1024;
const MAX_SCAN_BYTES: usize = 2 * 1024 * 1024;

#[derive(Clone, Default)]
pub(super) struct Dependencies(Arc<Mutex<HashSet<PathBuf>>>);

impl Dependencies {
    pub fn allows(&self, page: &Path, file: &Path) -> bool {
        // Packaged previews have always been allowed to load their own assets at runtime.
        preview_folder(page).is_some_and(|scope| file.starts_with(scope))
            || self.declared(file)
    }

    pub fn declared(&self, file: &Path) -> bool {
        self.0.lock().expect("preview references").contains(file)
    }

    pub fn record(&self, source: &Path, mime: &str, body: &[u8]) {
        if !["text/html", "text/css", "text/javascript"].iter().any(|kind| mime.starts_with(kind)) {
            return;
        }
        let body = String::from_utf8_lossy(&body[..body.len().min(MAX_SCAN_BYTES)]);
        let mut references = self.0.lock().expect("preview references");
        inspect_references(mime, &body, |value| {
            if references.len() < MAX_REFERENCES
                && let Some(path) = resolve_reference(source, value)
                && asset_type(&path).is_some()
            {
                references.insert(path);
            }
        });
    }
}

pub(super) fn path_url(path: &Path) -> Option<String> {
    path.components()
        .map(|part| match part {
            Component::Normal(value) => value.to_str().map(escape),
            _ => None,
        })
        .collect::<Option<Vec<_>>>()
        .map(|parts| parts.join("/"))
}

pub(super) fn tree_path(path: &str) -> Option<PathBuf> {
    if path.is_empty()
        || path.len() > 4096
        || path.contains([':', '\\', '\0'])
        || path.split('/').any(|part| matches!(part, "" | "." | ".."))
    {
        return None;
    }
    let path = PathBuf::from(path);
    path.components()
        .all(|part| matches!(part, Component::Normal(_)))
        .then_some(path)
}

fn resolve_reference(source: &Path, value: &str) -> Option<PathBuf> {
    let value = value.trim();
    if value.is_empty() || value.starts_with(['/', '#', '?']) || value.contains('\\') {
        return None;
    }
    let base = Url::parse(&format!("https://preview.invalid/tree/{}", path_url(source)?)).ok()?;
    let url = base.join(value).ok()?;
    if url.origin() != base.origin() {
        return None;
    }
    tree_path(&decode_uri(url.path().strip_prefix("/tree/")?)?)
}

pub(crate) fn sass_links(source: &Path, mime: &str, body: &[u8]) -> Vec<PathBuf> {
    let body = String::from_utf8_lossy(&body[..body.len().min(MAX_SCAN_BYTES)]);
    let mut links = Vec::new();
    inspect_references(mime, &body, |value| {
        let value = value.trim();
        let path = if value.starts_with('/') && !value.starts_with("//") {
            resolve_reference(Path::new("index.html"), &value[1..])
        } else {
            resolve_reference(source, value)
        };
        if links.len() < MAX_REFERENCES
            && let Some(path) = path
            && crate::review_sass::is_sass(&path)
        {
            links.push(path);
        }
    });
    links
}

pub(super) fn asset_type(path: &Path) -> Option<&'static str> {
    if crate::review_sass::is_sass(path) {
        return project_path_allowed(path).then_some("text/css; charset=utf-8");
    }
    project_file_allowed(path).then(|| web_asset_type(path)).flatten()
}

pub(super) fn web_asset_type(path: &Path) -> Option<&'static str> {
    Some(match path.extension()?.to_str()?.to_ascii_lowercase().as_str() {
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "otf" => "font/otf",
        "avif" => "image/avif",
        "ico" => "image/x-icon",
        "apng" => "image/apng",
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "wav" => "audio/wav",
        _ => match media(path)? {
            ("image" | "video", mime) => mime,
            _ => return None,
        },
    })
}

fn inspect_references(mime: &str, body: &str, mut emit: impl FnMut(&str)) {
    static TAGS: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r#"(?is)<(?:link|script|img|source|image|video|audio|track|input)\b((?:"[^"]*"|'[^']*'|[^'"<>])*)>"#)
            .expect("asset-bearing HTML tags")
    });
    static ATTRS: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r#"(?i)([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?"#)
            .expect("HTML attributes")
    });
    static CSS: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r#"(?is)url\(\s*(?:"([^"]*)"|'([^']*)'|([^()\s]+))\s*\)|@import\s+(?:"([^"]*)"|'([^']*)')"#)
            .expect("CSS asset references")
    });
    static MODULES: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(r#"(?m)\b(?:from\s+|import\s*(?:\(\s*)?)["'](\.{1,2}/[^"'\r\n]+)["']"#)
            .expect("relative module imports")
    });
    static HTML_COMMENTS: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?s)<!--.*?(?:-->|$)").expect("HTML comments"));
    static CSS_COMMENTS: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?s)/\*.*?(?:\*/|$)").expect("CSS comments"));

    if mime.starts_with("text/html") {
        let body = HTML_COMMENTS.replace_all(body, "");
        for tag in TAGS.captures_iter(&body) {
            for attr in ATTRS.captures_iter(&tag[1]) {
                let name = attr[1].to_ascii_lowercase();
                let Some(value) = (2..=4).find_map(|index| attr.get(index)) else {
                    continue;
                };
                let value = value.as_str().replace("&amp;", "&");
                match name.as_str() {
                    "src" | "href" | "xlink:href" | "poster" => emit(&value),
                    "srcset" | "imagesrcset" if !value.starts_with("data:") => {
                        for item in value.split(',').filter_map(|row| row.split_whitespace().next()) {
                            emit(item);
                        }
                    }
                    _ => {}
                }
            }
        }
        for reference in CSS.captures_iter(&body) {
            if let Some(value) = (1..=5).find_map(|index| reference.get(index)) {
                emit(value.as_str());
            }
        }
        for reference in MODULES.captures_iter(&body) {
            emit(&reference[1]);
        }
    } else if mime.starts_with("text/css") {
        for reference in CSS.captures_iter(&CSS_COMMENTS.replace_all(body, "")) {
            if let Some(value) = (1..=5).find_map(|index| reference.get(index)) {
                emit(value.as_str());
            }
        }
    } else if mime.starts_with("text/javascript") {
        for reference in MODULES.captures_iter(body) {
            emit(&reference[1]);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_only_referenced_project_assets_from_html_css_and_modules() {
        let page = Path::new(".artifacts/deck/index.html");
        let css = Path::new("identity/theme/style.css");
        let references = Dependencies::default();
        references.record(page, "text/html", br#"
            <link rel=stylesheet href="../../identity/theme/style.css?rev=1">
            <img srcset="../../identity/a.png 1x, ../../identity/b.png 2x">
            <script type=module src="./app.mjs"></script>
            <img src="../../identity/secret.png">
            <img src="../../../other-project/image.png">
            <img src="../../.git/config.png">
            <img src="../../identity/%2e%2e%2fother-project/image.png">
            <!-- <link rel=stylesheet href="../../identity/deleted.css"> -->
        "#);
        references.record(css, "text/css", br#"
            @import "parts/shared.css";
            @font-face { src: url("../fonts/demo%20font.woff2") }
            body { background: url(../a.png#preview) }
        "#);
        references.record(Path::new(".artifacts/deck/app.mjs"), "text/javascript", br#"import '../util.mjs';"#);
        for path in [
            "identity/theme/style.css", "identity/theme/parts/shared.css", "identity/fonts/demo font.woff2",
            "identity/a.png", "identity/b.png", ".artifacts/deck/app.mjs", ".artifacts/util.mjs",
        ] {
            assert!(references.allows(page, Path::new(path)), "{path}");
        }
        for path in ["identity/private.png", "identity/deleted.css", "identity/secret.png", ".git/config.png", "other-project/image.png"] {
            assert!(!references.allows(page, Path::new(path)), "{path}");
        }
        assert!(tree_path("identity/../escape.png").is_none());
        assert!(tree_path("identity/C:/drive.png").is_none());
        assert_eq!(asset_type(Path::new("identity/main.scss")), Some("text/css; charset=utf-8"));
        assert!(asset_type(Path::new("identity/secret.scss")).is_none());
        assert_eq!(path_url(Path::new("test/my preview.html")).as_deref(), Some("test/my%20preview.html"));
    }
}
