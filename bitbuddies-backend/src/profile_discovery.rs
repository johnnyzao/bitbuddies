use crate::config::{Profile, Provider};
use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
};

struct ToolDirectories {
    tool: Provider,
    stem: &'static str,
    markers: [&'static str; 3],
    list_setting: &'static str,
    override_setting: &'static str,
}

const CLAUDE: ToolDirectories = ToolDirectories {
    tool: Provider::Claude,
    stem: ".claude",
    markers: ["sessions", "projects", "session-env"],
    list_setting: "BITBUDDIES_CLAUDE_DIRS",
    override_setting: "CLAUDE_CONFIG_DIR",
};
const CODEX: ToolDirectories = ToolDirectories {
    tool: Provider::Codex,
    stem: ".codex",
    markers: ["sessions", "archived_sessions", "thread-writer-locks"],
    list_setting: "BITBUDDIES_CODEX_DIRS",
    override_setting: "CODEX_HOME",
};

struct DirectoryRequest {
    location: PathBuf,
    explicitly_listed: bool,
}

impl ToolDirectories {
    fn requests(
        &self,
        home: &Path,
        siblings: &[(String, PathBuf)],
        listed: Option<&str>,
        runtime: &impl Fn(&str) -> Option<String>,
    ) -> Vec<DirectoryRequest> {
        if let Some(paths) = listed {
            return paths
                .split(',')
                .map(str::trim)
                .filter(|path| !path.is_empty())
                .map(|path| DirectoryRequest {
                    location: resolve_location(home, path),
                    explicitly_listed: true,
                })
                .collect();
        }
        let override_path =
            runtime(self.override_setting).map(|path| resolve_location(home, &path));
        override_path
            .into_iter()
            .chain(std::iter::once(home.join(self.stem)))
            .chain(
                siblings
                    .iter()
                    .filter(|(name, _)| name.starts_with(self.stem))
                    .map(|(_, path)| path.clone()),
            )
            .map(|location| DirectoryRequest {
                location,
                explicitly_listed: false,
            })
            .collect()
    }

    fn open(&self, request: DirectoryRequest) -> Option<(String, PathBuf)> {
        let name = request.location.file_name()?.to_str()?.to_owned();
        let location = request.location.canonicalize().ok()?;
        if !location.is_dir() {
            return None;
        }
        let provider_layout = || {
            self.markers
                .iter()
                .any(|marker| location.join(marker).is_dir())
        };
        (request.explicitly_listed || provider_layout()).then_some((name, location))
    }
}

#[derive(Default)]
struct ProfileIndex {
    locations: HashSet<PathBuf>,
    identifiers: HashSet<String>,
    next_alias: HashMap<String, u64>,
    ordered: Vec<Profile>,
}

impl ProfileIndex {
    fn record(&mut self, provider: Provider, name: String, path: PathBuf) {
        if !self.locations.insert(path.clone()) {
            return;
        }
        let id = if self.identifiers.insert(name.clone()) {
            name
        } else {
            let next = self.next_alias.entry(name.clone()).or_insert(2);
            loop {
                let label = format!("{name}~{next}");
                *next += 1;
                if self.identifiers.insert(label.clone()) {
                    break label;
                }
            }
        };
        self.ordered.push(Profile { id, provider, path });
    }
}

fn resolve_location(home: &Path, location: &str) -> PathBuf {
    match location.strip_prefix('~') {
        Some("") => home.to_path_buf(),
        Some(remainder) if remainder.starts_with(['/', '\\']) => home.join(&remainder[1..]),
        _ => PathBuf::from(location),
    }
}

pub(crate) fn discover(
    home: &Path,
    runtime: impl Fn(&str) -> Option<String>,
    codex_enabled: bool,
) -> Vec<Profile> {
    let mut siblings = None;
    let mut profiles = ProfileIndex::default();
    for tool in std::iter::once(CLAUDE).chain(codex_enabled.then_some(CODEX)) {
        let listed = runtime(tool.list_setting);
        // Share implicit discovery without enumerating the home for explicit lists.
        let available: &[(String, PathBuf)] = if listed.is_some() {
            &[]
        } else {
            siblings.get_or_insert_with(|| list_siblings(home))
        };
        for request in tool.requests(home, available, listed.as_deref(), &runtime) {
            if let Some((id, path)) = tool.open(request) {
                profiles.record(tool.tool, id, path);
            }
        }
    }
    profiles.ordered
}

fn list_siblings(home: &Path) -> Vec<(String, PathBuf)> {
    let mut paths: Vec<_> = fs::read_dir(home)
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .map(|entry| {
            (
                entry.file_name().to_string_lossy().into_owned(),
                entry.path(),
            )
        })
        .collect();
    paths.sort_unstable_by(|(_, a), (_, b)| a.cmp(b));
    paths
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set(home: &Path, location: &str) {
        fs::create_dir_all(home.join(location)).unwrap();
    }

    fn ids(profiles: &[Profile]) -> Vec<(Provider, &str)> {
        profiles
            .iter()
            .map(|profile| (profile.provider, profile.id.as_str()))
            .collect()
    }

    #[test]
    fn an_explicit_list_admits_new_directories_but_replaces_implicit_discovery() {
        let fixture = crate::tests::Fixture::new();
        let home = &fixture.root.join("discovery-root");
        for path in [
            ".claude/projects",
            ".claude-extra/projects",
            "sandbox",
            "teams/review",
            ".codex/sessions",
        ] {
            set(home, path);
        }
        let profiles = discover(
            home,
            |key| match key {
                "BITBUDDIES_CLAUDE_DIRS" => {
                    Some(" ~/teams/review, ~\\sandbox, ~/missing, ~/sandbox/ ".into())
                }
                "CLAUDE_CONFIG_DIR" => Some("~/.claude-extra".into()),
                _ => None,
            },
            false,
        );
        assert_eq!(
            ids(&profiles),
            vec![(Provider::Claude, "review"), (Provider::Claude, "sandbox")]
        );
    }

    #[test]
    fn implicitly_opened_profiles_require_markers_and_keep_the_precedence_of_overrides() {
        let fixture = crate::tests::Fixture::new();
        let home = &fixture.root.join("discovery-root");
        for path in [
            ".claude-z/session-env",
            ".claude/projects",
            "alternate/sessions",
            ".claude-empty",
            ".claude-a/sessions",
            ".codex/archived_sessions",
            ".codex-other/thread-writer-locks",
        ] {
            set(home, path);
        }
        let profiles = discover(
            home,
            |key| (key == "CLAUDE_CONFIG_DIR").then(|| "~/alternate".into()),
            true,
        );
        assert_eq!(
            ids(&profiles),
            vec![
                (Provider::Claude, "alternate"),
                (Provider::Claude, ".claude"),
                (Provider::Claude, ".claude-a"),
                (Provider::Claude, ".claude-z"),
                (Provider::Codex, ".codex"),
                (Provider::Codex, ".codex-other"),
            ]
        );
    }

    #[test]
    fn aliases_skip_occupied_names_and_duplicate_locations_across_tools() {
        let fixture = crate::tests::Fixture::new();
        let home = &fixture.root.join("discovery-root");
        for path in ["a/team~2", "b/team", "c/team", "d/team", "e/team~2"] {
            set(home, path);
        }
        let profiles = discover(
            home,
            |key| match key {
                "BITBUDDIES_CLAUDE_DIRS" => Some("~/a/team~2,~/b/team,~/c/team".into()),
                "BITBUDDIES_CODEX_DIRS" => Some("~/b/team,~/d/team,~/e/team~2".into()),
                _ => None,
            },
            true,
        );
        assert_eq!(
            ids(&profiles),
            vec![
                (Provider::Claude, "team~2"),
                (Provider::Claude, "team"),
                (Provider::Claude, "team~3"),
                (Provider::Codex, "team~4"),
                (Provider::Codex, "team~2~2"),
            ]
        );
    }
}
