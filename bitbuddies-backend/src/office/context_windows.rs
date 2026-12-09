//! Context window sizes the Claude status line saw, one small file per session.

use crate::sources::read_json;
use std::{
    collections::HashMap,
    ffi::OsStr,
    fs,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};

const FILE_LIMIT: u64 = 4 * 1024;
const MAX_FILES: usize = 2_000;

#[derive(Default)]
pub(crate) struct ContextWindows {
    /// Path → (modified time, session id, window size).
    files: HashMap<PathBuf, (u64, String, u64)>,
    sizes: HashMap<String, u64>,
}

impl ContextWindows {
    pub(crate) fn refresh(&mut self, roots: impl IntoIterator<Item = PathBuf>) {
        let mut seen = HashMap::new();
        for folder in roots.into_iter().map(|root| root.join(super::CONTEXT_WINDOW_DIR)) {
            for entry in fs::read_dir(&folder).into_iter().flatten().flatten().take(MAX_FILES) {
                let path = entry.path();
                if path.extension() != Some(OsStr::new("json")) {
                    continue;
                }
                let Ok(info) = entry.metadata() else { continue };
                if !info.is_file() || info.len() > FILE_LIMIT {
                    continue;
                }
                let modified = info
                    .modified()
                    .ok()
                    .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
                    .map_or(0, |time| time.as_millis() as u64);
                seen.insert(path, modified);
            }
        }
        self.files.retain(|path, (modified, _, _)| seen.get(path) == Some(modified));
        for (path, modified) in seen {
            if self.files.contains_key(&path) {
                continue;
            }
            if let Some((session, size)) = read(&path) {
                self.files.insert(path, (modified, session, size));
            }
        }
        self.sizes = self
            .files
            .values()
            .map(|(_, session, size)| (session.clone(), *size))
            .collect();
    }

    pub(crate) fn size(&self, session: &str) -> Option<u64> {
        self.sizes.get(session).copied()
    }
}

fn read(path: &Path) -> Option<(String, u64)> {
    let file = read_json(path, FILE_LIMIT)?;
    let session = file["sessionId"].as_str().filter(|id| super::valid_context_session(id))?;
    // The name and the content must agree, so one session cannot claim another's window.
    if path.file_stem()?.to_str()? != session {
        return None;
    }
    let size = file["size"].as_u64().filter(|size| (1_000..=100_000_000).contains(size))?;
    Some((session.to_owned(), size))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_only_files_whose_name_matches_the_session() {
        let root = std::env::temp_dir().join(format!("bitbuddies-context-windows-{}", std::process::id()));
        let folder = root.join(crate::office::CONTEXT_WINDOW_DIR);
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("abc-1.json"), r#"{"sessionId":"abc-1","size":400000}"#).unwrap();
        fs::write(folder.join("abc-2.json"), r#"{"sessionId":"abc-1","size":1000000}"#).unwrap();
        fs::write(folder.join("abc-3.json"), r#"{"sessionId":"abc-3","size":"big"}"#).unwrap();
        let mut windows = ContextWindows::default();
        windows.refresh([root.clone()]);
        assert_eq!(windows.size("abc-1"), Some(400_000));
        assert_eq!(windows.size("abc-2"), None);
        assert_eq!(windows.size("abc-3"), None);
        fs::remove_file(folder.join("abc-1.json")).unwrap();
        windows.refresh([root.clone()]);
        assert_eq!(windows.size("abc-1"), None);
        let _ = fs::remove_dir_all(&root);
    }
}
