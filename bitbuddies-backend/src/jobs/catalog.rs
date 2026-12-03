use crate::office::path_key;
use serde::Serialize;
use std::collections::HashMap;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct RecentFolder<'a> {
    path: &'a str,
    name: &'a str,
    last_at: u64,
    sessions: usize,
}

/// Treat a worktree as activity in its project while keeping the original path spelling.
fn project_path(raw: &str, bridge: bool) -> Option<&str> {
    let path = raw.trim_end_matches(['/', '\\']);
    let normalized = path.replace('\\', "/");
    let locations = normalized
        .match_indices("/worktrees/")
        .filter_map(|(split, _)| {
            let parent = &normalized[..split];
            ["/.claude", "/.codex"]
                .into_iter()
                .enumerate()
                .find_map(|(priority, tool)| parent.strip_suffix(tool).map(|p| (priority, p.len())))
        });
    let project = locations.min().map_or(path, |(_, end)| &path[..end]);
    (super::claude::absolute(project, bridge)
        && !path_key(project).starts_with("/tmp/")
        && !normalized.contains("/scratch-workspaces/"))
    .then_some(project)
}

pub(super) fn recent<'a>(
    sessions: impl Iterator<Item = (&'a str, u64)>,
    bridge: bool,
) -> Vec<RecentFolder<'a>> {
    let mut hits = HashMap::<_, RecentFolder<'_>>::new();
    for (cwd, last_at) in sessions {
        let Some(path) = project_path(cwd, bridge) else {
            continue;
        };
        let folder = hits.entry(path).or_insert_with(|| RecentFolder {
            path,
            name: path.rsplit(['/', '\\']).next().unwrap_or(path),
            last_at,
            sessions: 0,
        });
        folder.last_at = folder.last_at.max(last_at);
        folder.sessions += 1;
    }
    let mut recent: Vec<_> = hits.into_values().collect();
    recent.sort_unstable_by(|a, b| b.last_at.cmp(&a.last_at).then_with(|| a.path.cmp(b.path)));
    recent.truncate(15);
    recent
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn suggestions_group_worktrees_without_rewriting_host_paths() {
        let sessions = [
            (r"C:\Test\Client", 25),
            (r"C:\Test\Client\.codex\worktrees\second", 70),
            ("/repo/.claude/worktrees/test/src", 60),
            ("/repo/.codex/worktrees/agent", 39),
            ("/tmp/not-a-project/.claude/worktrees/test", 99),
            ("/home/work/scratch-workspaces/scratch", 120),
            ("relative/folder", 111),
        ];
        let folders = serde_json::to_value(recent(sessions.into_iter(), true)).unwrap();
        assert_eq!(
            folders,
            json!([
                {"path":r"C:\Test\Client","name":"Client","lastAt":70,"sessions":2},
                {"path":"/repo","name":"repo","lastAt":60,"sessions":2},
            ])
        );
    }
}
