use super::{MAX_FILE, media, read_bounded_file};
use crate::office::display_path;
use std::{
    path::{Component, Path, PathBuf},
    sync::Arc,
};

const HOST_TEMP_FOLDERS: &[&str] = &[
    "/tmp",
    "/private/tmp",
    "/var/folders",
    "/private/var/folders",
];
const PRIVATE_FOLDERS: &[&str] = &[
    ".ssh",
    ".gnupg",
    ".aws",
    ".azure",
    ".kube",
    ".docker",
    ".password-store",
    ".git",
    "keychains",
    "remote-tls",
    "gcloud",
];
const PRIVATE_WORDS: &[&str] = &["secret", "credential", "password", "senha", "token"];

pub(crate) fn protected_path(path: &Path) -> bool {
    let mut previous_is_config = false;
    path.components().any(|part| {
        let Component::Normal(component) = part else {
            previous_is_config = false;
            return false;
        };
        let github_config = previous_is_config && component.eq_ignore_ascii_case("gh");
        previous_is_config = component.eq_ignore_ascii_case(".config");
        github_config
            || component.to_str().is_some_and(|name| {
                let name = name.to_ascii_lowercase();
                PRIVATE_FOLDERS.contains(&name.as_str())
                    || [".env", "id_"]
                        .iter()
                        .any(|prefix| name.starts_with(prefix))
                    || PRIVATE_WORDS.iter().any(|word| name.contains(word))
            })
    })
}

fn visible_type(path: &Path) -> bool {
    media(path).is_some() && !protected_path(path)
}

fn under(path: &Path, roots: &[PathBuf]) -> bool {
    roots.iter().any(|root| path.starts_with(root))
}

#[derive(Clone)]
pub(super) enum FileRoute {
    Local(LocalFile),
    Host(PathBuf),
}

#[derive(Clone)]
pub(super) struct LocalFile {
    named: PathBuf,
    roots: Arc<[PathBuf]>,
    pinned: bool,
}

impl FileRoute {
    pub fn identity(&self) -> &Path {
        match self {
            Self::Host(path) => path,
            Self::Local(file) => &file.named,
        }
    }
}

impl LocalFile {
    pub fn for_open(&self, mime: &str) -> Option<PathBuf> {
        let real = self.named.canonicalize().ok()?;
        if (self.pinned && real != self.named)
            || !under(&real, &self.roots)
            || protected_path(&real)
            || media(&real).is_none_or(|(_, resolved)| resolved != mime)
        {
            return None;
        }
        let meta = real.metadata().ok()?;
        (meta.is_file() && meta.len() <= MAX_FILE).then_some(real)
    }
}

pub(super) struct ListingScope<'a> {
    pub roots: Arc<[PathBuf]>,
    pub cwd: &'a Path,
    pub project_folder: bool,
    pub docker: bool,
    pub temp: &'a Path,
}

impl ListingScope<'_> {
    pub fn resolve(&self, named: PathBuf) -> Option<FileRoute> {
        if !visible_type(&named) {
            return None;
        }
        let local = |named, pinned| {
            FileRoute::Local(LocalFile {
                named,
                pinned,
                roots: self.roots.clone(),
            })
        };
        if let Some(real) = named
            .is_absolute()
            .then(|| named.canonicalize().ok())
            .flatten()
        {
            // A resolved but refused local path must never be retried through the host.
            return (under(&real, &self.roots) && visible_type(&real)).then(|| local(real, true));
        }
        let in_project = self.project_folder && named.starts_with(self.cwd);
        if self.docker && (in_project || HOST_TEMP_FOLDERS.iter().any(|dir| named.starts_with(dir)))
        {
            return Some(FileRoute::Host(named));
        }
        if in_project && self.cwd.is_absolute() || named.starts_with(self.temp) {
            return Some(local(named, false));
        }
        None
    }
}

pub(crate) fn read_host_file(
    raw: &str,
    roots: &[PathBuf],
    profiles: &[PathBuf],
) -> Result<Vec<u8>, &'static str> {
    let named = Path::new(raw);
    if !named.is_absolute()
        || named.components().any(|part| part == Component::ParentDir)
        || !visible_type(named)
    {
        return Err("invalid path or file type");
    }
    let real = named.canonicalize().map_err(|_| "file unavailable")?;
    if !visible_type(&real) {
        return Err("protected file");
    }
    let shared_root = roots
        .iter()
        .filter_map(|root| root.canonicalize().ok())
        .any(|root| root.parent().is_some() && real.starts_with(root));
    if shared_root || known_project(&real, profiles) {
        read_bounded_file(&real)
    } else {
        Err("outside the known project folders")
    }
}

fn known_project(file: &Path, profiles: &[PathBuf]) -> bool {
    let mut folder = file.parent();
    while let Some(project) = folder {
        if project
            .components()
            .filter(|part| matches!(part, Component::Prefix(_) | Component::Normal(_)))
            .take(2)
            .count()
            < 2
        {
            break;
        }
        let encoded: String = display_path(project)
            .encode_utf16()
            .map(|unit| match u8::try_from(unit) {
                Ok(byte) if byte.is_ascii_alphanumeric() => char::from(byte),
                _ => '-',
            })
            .collect();
        if profiles
            .iter()
            .any(|profile| profile.join("projects").join(&encoded).is_dir())
        {
            return true;
        }
        folder = project.parent();
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::Fixture;
    use std::fs;

    #[test]
    fn github_config_is_private_without_blocking_a_regular_gh_folder() {
        let fixture = Fixture::new();
        let project = fixture.root.join("project");
        let private = project.join(".Config/GH/notes.txt");
        let public = project.join("gh/notes.txt");
        for path in [&private, &public] {
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, b"synthetic notes").unwrap();
        }
        let roots: Arc<[PathBuf]> = vec![project.canonicalize().unwrap()].into();
        let scope = ListingScope {
            roots: roots.clone(),
            cwd: &project,
            project_folder: true,
            docker: false,
            temp: &fixture.root,
        };
        assert!(scope.resolve(private.clone()).is_none());
        assert!(read_host_file(private.to_str().unwrap(), &roots, &[]).is_err());
        assert!(read_host_file(public.to_str().unwrap(), &roots, &[]).is_ok());
        let Some(FileRoute::Local(local)) = scope.resolve(public.clone()) else {
            panic!("a regular gh folder must still be readable");
        };
        assert_eq!(
            local.for_open("text/plain; charset=utf-8"),
            Some(public.canonicalize().unwrap())
        );
    }

    #[test]
    fn listed_paths_recheck_type_size_location_and_file_kind() {
        let fixture = Fixture::new();
        let project = fixture.root.join("project");
        let outside = fixture.root.join("project-other");
        fs::create_dir(&project).unwrap();
        fs::create_dir(&outside).unwrap();
        let project = project.canonicalize().unwrap();
        let outside = outside.canonicalize().unwrap().join("outside.html");
        fs::write(&outside, "not part of project").unwrap();
        let scope = ListingScope {
            roots: vec![project.clone()].into(),
            cwd: &project,
            project_folder: true,
            docker: true,
            temp: &project,
        };
        assert!(scope.resolve(outside).is_none());
        assert!(scope.resolve(project.join(".env.html")).is_none());
        assert!(scope.resolve(project.join("unsupported.exe")).is_none());
        let path = project.join("page.html");
        fs::write(&path, "draft").unwrap();
        let Some(FileRoute::Local(file)) = scope.resolve(path.clone()) else {
            panic!("existing project attachment must be local");
        };
        assert_eq!(
            file.for_open("text/html; charset=utf-8"),
            Some(path.clone())
        );
        assert!(file.for_open("image/svg+xml").is_none());
        fs::File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_len(MAX_FILE + 1)
            .unwrap();
        assert!(file.for_open("text/html; charset=utf-8").is_none());
        fs::remove_file(&path).unwrap();
        fs::create_dir(&path).unwrap();
        assert!(file.for_open("text/html; charset=utf-8").is_none());
    }

    #[cfg(unix)]
    #[test]
    fn neither_local_nor_host_resolution_follows_a_retargeted_listed_file() {
        let fixture = Fixture::new();
        let root = fixture.root.join("project");
        fs::create_dir(&root).unwrap();
        let root = root.canonicalize().unwrap();
        let path = root.join("listed.html");
        let outside = fixture.root.join("outside.html");
        fs::write(&path, "listed").unwrap();
        fs::write(&outside, "outside").unwrap();
        let roots: Arc<[PathBuf]> = vec![root.clone()].into();
        let scope = ListingScope {
            roots: roots.clone(),
            cwd: &root,
            project_folder: true,
            docker: true,
            temp: &root,
        };
        let Some(FileRoute::Local(file)) = scope.resolve(path.clone()) else {
            panic!("existing project attachment must be local");
        };
        fs::remove_file(&path).unwrap();
        std::os::unix::fs::symlink(&outside, &path).unwrap();
        assert!(file.for_open("text/html; charset=utf-8").is_none());
        assert!(scope.resolve(path.clone()).is_none());
        assert!(read_host_file(path.to_str().unwrap(), &roots, &[]).is_err());
    }
}
