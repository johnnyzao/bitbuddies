use serde_json::Value;
use std::{
    collections::BTreeMap,
    fs::{self, File},
    io::{BufRead, BufReader, Read},
    path::{Path, PathBuf},
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};

const SCAN_LIMIT: u64 = 64 * 1024 * 1024;
const MAX_PROJECTS: usize = 2048;

pub(crate) fn local_root() -> Option<PathBuf> {
    crate::config::setting_os("BITBUDDIES_PROJECTS_DIR")
        .map(PathBuf::from)
        .or_else(|| crate::host_hooks::home().map(|home| home.join("Projects")))
        .and_then(|path| path.canonicalize().ok())
        .filter(|path| path.is_dir())
}

pub(crate) fn observed_root() -> Option<String> {
    crate::config::setting("BITBUDDIES_HOST_PROJECTS_DIR")
        .ok()
        .or_else(|| local_root().as_deref().map(crate::office::display_path))
}

fn normalized(path: &str) -> Option<String> {
    let slash = path.trim().replace('\\', "/");
    let slash = match slash.strip_prefix("//?/UNC/") {
        Some(path) => format!("//{path}"),
        None => slash,
    };
    let path = slash.strip_prefix("//?/").unwrap_or(&slash);
    let trimmed = path.trim_end_matches('/');
    (path.starts_with('/') || path.as_bytes().get(1..3) == Some(b":/")).then_some(())?;
    (!path.split('/').any(|part| matches!(part, "." | ".."))).then(|| trimmed.to_owned())
}

/// Codex records host working directories as paths or file URLs, including Windows
/// drive URLs when the reader runs inside a Linux container.
pub(crate) fn command_path(raw: &str) -> Option<String> {
    if !raw.starts_with("file:") {
        return normalized(raw);
    }
    let url = reqwest::Url::parse(raw).ok()?;
    let path = url.to_file_path().ok()?;
    let path = path.to_str()?;
    let path = path
        .strip_prefix('/')
        .filter(|tail| matches!(tail.as_bytes(), [drive, b':', b'/', ..] if drive.is_ascii_alphabetic()))
        .unwrap_or(path);
    normalized(path)
}

pub(crate) fn path_eq(a: &str, b: &str) -> bool {
    match (normalized(a), normalized(b)) {
        (Some(a), Some(b)) => key(&a) == key(&b),
        _ => false,
    }
}

fn key(path: &str) -> String {
    if windows_path(path) {
        path.to_lowercase()
    } else {
        path.to_owned()
    }
}

fn windows_path(path: &str) -> bool {
    path.starts_with("//") || path.as_bytes().get(1) == Some(&b':')
}

pub(crate) fn project_for(root: &str, path: &str) -> Option<String> {
    let root = normalized(root)?;
    let path = normalized(path)?;
    let name = relative_to(&root, &path)?.split('/').next()?;
    valid_project(name).then(|| format!("{root}/{name}"))
}

fn relative_to<'a>(root: &str, path: &'a str) -> Option<&'a str> {
    let mut components = path.split('/');
    let mut offset = 0;
    for root_component in root.split('/') {
        let component = components.next()?;
        if if windows_path(&root) {
            component.to_lowercase() != root_component.to_lowercase()
        } else {
            component != root_component
        } {
            return None;
        }
        offset += component.len() + 1;
    }
    path.get(offset..)
}

pub(crate) fn project_relative_path(root: &str, path: &str) -> Option<PathBuf> {
    let root = normalized(root)?;
    let path = normalized(path)?;
    Some(PathBuf::from(relative_to(&root, &path)?))
}

pub(crate) fn known_for<'a>(root: &str, path: &str, projects: &'a [String]) -> Option<&'a str> {
    let root = normalized(root)?;
    let path = normalized(path)?;
    let relative = relative_to(&root, &path)?;
    let windows = windows_path(&root);
    let fold = |s: &str| {
        if windows {
            s.to_lowercase()
        } else {
            s.to_owned()
        }
    };
    let relative = fold(relative);
    projects
        .iter()
        .filter(|name| {
            let name = fold(name);
            relative == name
                || relative
                    .strip_prefix(&name)
                    .is_some_and(|tail| tail.starts_with('/'))
        })
        .max_by_key(|name| name.len())
        .map(String::as_str)
}

pub(crate) fn absolute(root: &str, project: &str) -> String {
    if root.contains('\\') {
        format!(
            "{}\\{}",
            root.trim_end_matches(['/', '\\']),
            project.replace('/', "\\")
        )
    } else {
        format!("{}/{}", root.trim_end_matches('/'), project)
    }
}

pub(crate) fn prompt_evidence(text: &str, root: &str, projects: &[String]) -> Evidence {
    let Some(root_key) = normalized(root) else {
        return Evidence::default();
    };
    let text = text.replace('\\', "/").to_lowercase();
    let root_key = root_key.to_lowercase();
    let word = |ch: char| ch.is_alphanumeric() || matches!(ch, '_' | '-');
    let mut mentions = Vec::new();
    for name in projects {
        let bare = name.rsplit('/').next().unwrap_or(name);
        let relative = name.to_lowercase();
        let aliases = [
            (format!("{root_key}/{relative}"), true),
            (format!("./{relative}"), true),
            (relative, name.contains('/')),
            (bare.to_lowercase(), false),
        ];
        for (alias, qualified) in aliases {
            for (start, occurrence) in text.match_indices(&alias) {
                let end = start + occurrence.len();
                let before = text[..start].chars().next_back();
                let after = text[end..].chars().next();
                if before.is_some_and(|ch| word(ch) || matches!(ch, '/' | '.' | '@'))
                    || after.is_some_and(word)
                    || (after == Some('.') && text[end + 1..].chars().next().is_some_and(word))
                    || (!qualified && after == Some('/') && name.contains('/'))
                {
                    continue;
                }
                mentions.push((start, end, name.as_str()));
            }
        }
    }
    mentions.sort_unstable_by_key(|(start, end, _)| (*start, std::cmp::Reverse(*end)));
    let mut end_of_qualifier = 0;
    let mut start_of_qualifier = 0;
    let mut paths = BTreeMap::new();
    for (start, end, name) in mentions {
        if end <= end_of_qualifier && (start != start_of_qualifier || end < end_of_qualifier) {
            continue;
        }
        (start_of_qualifier, end_of_qualifier) = (start, end);
        paths.entry(name).or_insert_with(|| absolute(root, name));
    }
    Evidence {
        inferred: paths.len() == 1,
        scanned: !paths.is_empty(),
        paths: paths.into_values().collect(),
    }
}

#[derive(Clone, Debug, Default)]
pub(crate) struct Evidence {
    pub paths: Vec<String>,
    inferred: bool,
    pub scanned: bool,
}

impl Evidence {
    pub(crate) fn inferred(&self) -> Option<&str> {
        match self.paths.as_slice() {
            [path] if self.inferred => Some(path),
            _ => None,
        }
    }
}

pub(crate) fn edits(file: &Path, opening: &str, root: &str) -> Evidence {
    edits_in(file, opening, root, &[])
}

pub(crate) fn edits_in(file: &Path, opening: &str, root: &str, catalog: &[String]) -> Evidence {
    if !path_eq(opening, root) {
        return Evidence::default();
    }
    let Ok(file) = File::open(file) else {
        return Evidence::default();
    };
    let complete = file.metadata().is_ok_and(|meta| meta.len() <= SCAN_LIMIT);
    let mut projects = BTreeMap::new();
    let mut command_projects = BTreeMap::new();
    let mut reader = BufReader::new(file.take(SCAN_LIMIT));
    let mut line = Vec::new();
    loop {
        line.clear();
        match reader.read_until(b'\n', &mut line) {
            Ok(0) => break,
            Ok(_) => {}
            Err(_) => return Evidence::default(),
        }
        let Ok(text) = std::str::from_utf8(&line) else {
            continue;
        };
        if ![
            "FileChange",
            "CommandExecution",
            "exec_command_end",
            "patch_apply_end",
        ]
        .into_iter()
        .any(|kind| text.contains(kind))
        {
            continue;
        }
        let Ok(row) = serde_json::from_str::<Value>(text) else {
            continue;
        };
        if row["type"] != "event_msg" {
            continue;
        }
        let payload = &row["payload"];
        let item = &payload["item"];
        let resolve = |path: &str| {
            known_for(root, path, catalog)
                .and_then(|name| normalized(&absolute(root, name)))
                .or_else(|| {
                    catalog
                        .is_empty()
                        .then(|| project_for(root, path))
                        .flatten()
                })
        };
        let mut add = |file: &str| {
            if let Some(project) = resolve(file)
                && normalized(file).is_some_and(|path| key(&path) != key(&project))
            {
                projects.entry(key(&project)).or_insert(project);
            }
        };
        let changes = match (payload["type"].as_str(), item["type"].as_str()) {
            (Some("item_completed"), Some("FileChange"))
                if !matches!(
                    item["status"].as_str(),
                    Some("failed" | "declined" | "inProgress")
                ) =>
            {
                &item["changes"]
            }
            (Some("patch_apply_end"), _) if payload["success"] == true => &payload["changes"],
            (Some("item_completed"), Some("CommandExecution")) | (Some("exec_command_end"), _) => {
                if let Some(project) = item["cwd"]
                    .as_str()
                    .or_else(|| payload["cwd"].as_str())
                    .and_then(resolve)
                {
                    command_projects.entry(key(&project)).or_insert(project);
                }
                continue;
            }
            _ => continue,
        };
        if let Some(changes) = changes.as_object() {
            changes.keys().for_each(|path| add(path));
        } else if let Some(changes) = changes.as_array() {
            changes
                .iter()
                .filter_map(|change| change["path"].as_str())
                .for_each(add);
        }
    }
    let inferred = complete && projects.len() == 1;
    if !inferred {
        command_projects.append(&mut projects);
        projects = command_projects;
    }
    let paths = projects
        .into_values()
        .map(|path| {
            if opening.contains('\\') {
                path.replace('/', "\\")
            } else {
                path
            }
        })
        .collect();
    Evidence {
        paths,
        inferred,
        scanned: true,
    }
}

pub(crate) fn valid_project(project: &str) -> bool {
    project.len() <= 1024
        && project.split('/').all(|part| {
            !part.is_empty()
                && part.len() <= 255
                && !part.starts_with('.')
                && !part.contains(['\\', ':', '\0'])
        })
}

/// Project id for the projects root itself, used to start work before a project folder exists.
/// It can never name a real project, because `valid_project` rejects names that start with a dot.
pub(crate) const ROOT_PROJECT: &str = ".";

pub(crate) fn project_folder(root: &Path, project: &str) -> Option<PathBuf> {
    if project == ROOT_PROJECT {
        return root.canonicalize().ok().filter(|folder| folder.is_dir());
    }
    if !valid_project(project) {
        return None;
    }
    let folder = root.join(project).canonicalize().ok()?;
    let path = folder.strip_prefix(root).ok()?.to_str()?.replace('\\', "/");
    (folder.is_dir() && path == project).then_some(folder)
}

pub(crate) fn configured_folders() -> Vec<String> {
    crate::config::setting("BITBUDDIES_HOST_PROJECTS")
        .ok()
        .and_then(|value| serde_json::from_str::<Vec<String>>(&value).ok())
        .unwrap_or_default()
        .into_iter()
        .filter(|name| valid_project(name))
        .take(MAX_PROJECTS)
        .collect()
}

pub(crate) fn folders(root: &Path) -> Vec<String> {
    static CATALOG: LazyLock<Mutex<Option<(PathBuf, Instant, Vec<String>)>>> =
        LazyLock::new(|| Mutex::new(None));
    let mut cache = CATALOG.lock().expect("project catalog");
    if let Some((path, updated, names)) = &*cache
        && path == root
        && updated.elapsed() < Duration::from_secs(10)
    {
        return names.clone();
    }
    let names = discover(root);
    *cache = Some((root.to_owned(), Instant::now(), names.clone()));
    names
}

fn discover(root: &Path) -> Vec<String> {
    const MARKERS: &[&str] = &[
        ".git",
        "AGENTS.md",
        "package.json",
        "Cargo.toml",
        "pyproject.toml",
        "pubspec.yaml",
        "go.mod",
        "composer.json",
        "pom.xml",
        "project.godot",
        "index.html",
    ];
    let mut pending = vec![(root.to_owned(), String::new(), 0)];
    let mut names = Vec::new();
    while let Some((folder, relative, depth)) = pending.pop() {
        for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
            let Ok(name) = entry.file_name().into_string() else {
                continue;
            };
            if name.starts_with('.')
                || matches!(
                    name.as_str(),
                    "node_modules" | "target" | "vendor" | "dist" | "build" | "__pycache__"
                )
                || !entry.file_type().is_ok_and(|kind| kind.is_dir())
            {
                continue;
            }
            #[cfg(windows)]
            {
                use std::os::windows::fs::MetadataExt;
                if entry
                    .metadata()
                    .is_ok_and(|meta| meta.file_attributes() & 0x400 != 0)
                {
                    continue;
                }
            }
            let path = entry.path();
            let project = if relative.is_empty() {
                name
            } else {
                format!("{relative}/{name}")
            };
            if !valid_project(&project) {
                continue;
            }
            if depth == 0 || MARKERS.iter().any(|marker| path.join(marker).exists()) {
                names.push(project.clone());
                if names.len() == MAX_PROJECTS {
                    names.sort_unstable();
                    return names;
                }
            }
            if depth < 10 {
                pending.push((path, project, depth + 1));
            }
        }
    }
    names.sort_unstable();
    names
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn edits_choose_one_project_and_avoid_reassigning_multi_project_sessions() {
        let root = r"C:\Dev\Projects";
        let log = std::env::temp_dir().join(format!(
            "bitbuddies-projects-{}.jsonl",
            crate::office::unique_id()
        ));
        let event =
            |item| json!({"type":"event_msg", "payload":{"type":"item_completed", "item":item}});
        let command = event(json!({"type":"CommandExecution", "cwd":"C:/Dev/Projects/Second"}));
        let first = event(
            json!({"type":"FileChange", "changes":{"c:/dev/projects/First/src/module.rs": {}}}),
        );
        let second = event(
            json!({"type":"FileChange", "changes":[{"path":"C:/Dev/Projects/Second/README.md"}]}),
        );
        fs::write(&log, format!("{command}\n")).unwrap();
        let observed = edits(&log, root, root);
        assert_eq!(observed.paths, [r"C:\Dev\Projects\Second"]);
        assert!(observed.inferred().is_none());
        fs::write(&log, format!("{command}\n{first}\n")).unwrap();
        assert_eq!(
            edits(&log, root, root).inferred(),
            Some(r"C:\Dev\Projects\First")
        );
        assert!(
            edits(&log, r"C:\Dev\Projects\Explicit", root)
                .paths
                .is_empty()
        );
        fs::write(&log, format!("{command}\n{first}\n{second}\n")).unwrap();
        let observed = edits(&log, root, root);
        assert_eq!(
            observed.paths,
            [r"C:\Dev\Projects\First", r"C:\Dev\Projects\Second"]
        );
        assert!(observed.inferred().is_none());
        fs::remove_file(log).unwrap();
    }

    #[test]
    fn qualified_prompt_identifies_nested_projects_without_guessing_homonyms() {
        let root = r"C:\Dev\Projects";
        let projects = [
            "Team A",
            "Team A/API",
            "Team B",
            "Team B/API",
            "BitBuddies",
        ]
        .map(str::to_owned);
        let evidence = |text| prompt_evidence(text, root, &projects);
        assert_eq!(evidence("Review the API.").paths.len(), 2);
        assert!(evidence("Review the API.").inferred().is_none());
        assert_eq!(
            evidence(r"Review `c:\dev\projects\Team A\API\README.md`.").inferred(),
            Some(r"C:\Dev\Projects\Team A\API"),
        );
        assert_eq!(
            evidence("Open ./Team B/API.").inferred(),
            Some(r"C:\Dev\Projects\Team B\API")
        );
        assert_eq!(
            evidence("Review BitBuddies.").inferred(),
            Some(r"C:\Dev\Projects\BitBuddies")
        );
        assert!(
            evidence("Use ../BitBuddies, BitBuddies-legacy or https://example.test/BitBuddies.")
                .paths
                .is_empty()
        );
        assert!(
            evidence("Compare BitBuddies with Team A/API.")
                .inferred()
                .is_none()
        );
        assert_eq!(
            known_for(root, r"c:\dev\Projects\TEAM A\API\src", &projects),
            Some("Team A/API")
        );
        assert!(known_for(root, r"C:\Dev\ProjectsBackup\BitBuddies", &projects).is_none());
    }

    #[test]
    fn discovery_keeps_empty_top_level_and_nested_project_roots() {
        let dir = std::env::temp_dir().join(format!("bitbuddies-catalog-{}", crate::office::unique_id()));
        for folder in [
            "Vazio",
            "Team/API/src",
            "Team/node_modules/dep",
            ".oculto/Repo",
        ] {
            fs::create_dir_all(dir.join(folder)).unwrap();
        }
        for marker in [
            "Team/API/AGENTS.md",
            "Team/node_modules/dep/package.json",
            ".oculto/Repo/Cargo.toml",
        ] {
            fs::write(dir.join(marker), "").unwrap();
        }
        let root = dir.canonicalize().unwrap();
        assert_eq!(discover(&root), ["Team", "Team/API", "Vazio"]);
        assert!(project_folder(&root, "Team/API").is_some());
        assert_eq!(project_folder(&root, ROOT_PROJECT), Some(root.clone()));
        assert!(!valid_project(ROOT_PROJECT));
        for path in [
            "",
            "Team/../Void",
            "Team//API",
            ".oculto/Repo",
            "/outside",
            "C:/outside",
        ] {
            assert!(project_folder(&root, path).is_none());
        }
        fs::remove_dir_all(dir).unwrap();
    }
}
