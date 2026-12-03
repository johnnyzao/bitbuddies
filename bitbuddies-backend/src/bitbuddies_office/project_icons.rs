use axum::{
    Json, Router,
    extract::{DefaultBodyLimit, State},
    http::StatusCode,
    routing::get,
};
use base64::{Engine, engine::general_purpose::STANDARD};
use serde::Deserialize;
use serde_json::json;
use std::{
    collections::BTreeMap,
    fs, io,
    path::PathBuf,
    sync::{Arc, Mutex},
};

use crate::{api::App, office::atomic_json, project_association};

const ICON_BYTES: usize = 48 * 48 * 4;
const MAX_REQUEST_BYTES: usize = 20 * 1024;

type Icons = BTreeMap<String, String>;

pub(super) struct ProjectIcons {
    file: PathBuf,
    icons: Mutex<Icons>,
}

impl ProjectIcons {
    pub(super) fn new(file: PathBuf) -> Self {
        let icons = fs::read(&file)
            .ok()
            .and_then(|bytes| serde_json::from_slice::<Icons>(&bytes).ok())
            .unwrap_or_default();
        Self {
            file,
            icons: Mutex::new(icons),
        }
    }

    fn save(&self, path: String, pixels: Option<String>) -> io::Result<()> {
        let mut icons = self.icons.lock().expect("project icons");
        if icons.get(&path) == pixels.as_ref() {
            return Ok(());
        }
        let mut updated = icons.clone();
        if let Some(pixels) = pixels {
            updated.insert(path, pixels);
        } else {
            updated.remove(&path);
        }
        atomic_json(&self.file, &json!(updated))?;
        *icons = updated;
        Ok(())
    }
}

pub(super) fn routes() -> Router<Arc<App>> {
    Router::new().route(
        "/api/bitbuddies/office/project-icons",
        get(list)
            .put(change)
            .layer(DefaultBodyLimit::max(MAX_REQUEST_BYTES)),
    )
}

async fn list(State(app): State<Arc<App>>) -> Json<Icons> {
    Json(
        app.bitbuddies_office()
            .project_icons
            .icons
            .lock()
            .expect("project icons")
            .clone(),
    )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Change {
    project: String,
    // An explicit null restores the default icon.
    pixels: serde_json::Value,
}

async fn change(
    State(app): State<Arc<App>>,
    Json(change): Json<Change>,
) -> Result<Json<String>, StatusCode> {
    let pixels = match change.pixels {
        serde_json::Value::Null => None,
        serde_json::Value::String(pixels) if valid_icon(&pixels) => Some(pixels),
        _ => return Err(StatusCode::UNPROCESSABLE_ENTITY),
    };
    if !project_association::valid_project(&change.project) {
        return Err(StatusCode::NOT_FOUND);
    }
    tokio::task::spawn_blocking(move || {
        let (root, projects) = app
            .codex_workspace
            .lock()
            .expect("codex workspace")
            .catalog(&app.config);
        let root = root
            .filter(|_| projects.contains(&change.project))
            .ok_or(StatusCode::NOT_FOUND)?;
        let path = project_association::absolute(&root, &change.project);
        app.bitbuddies_office()
            .project_icons
            .save(path.clone(), pixels)
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
        Ok(Json(path))
    })
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
}

fn valid_icon(pixels: &str) -> bool {
    STANDARD
        .decode(pixels)
        .is_ok_and(|bytes| bytes.len() == ICON_BYTES)
}
