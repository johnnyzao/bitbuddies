//! Bounded, display-only paths of files whose edits were confirmed by the provider.
use super::clean;
use crate::project_association::project_relative_path;

const LIMIT: usize = 12;
const PATH_LIMIT: usize = 500;

#[derive(Clone, Debug, Default)]
pub(crate) struct FileChanges(Vec<String>);

impl FileChanges {
    pub(crate) fn paths(&self) -> &[String] {
        &self.0
    }

    pub(crate) fn record(&mut self, cwd: &str, path: &str) {
        let Some(path) = session_path(cwd, path) else { return };
        let root = host_path(cwd);
        let windows = root.starts_with("//") || root.as_bytes().get(1) == Some(&b':');
        self.0.retain(|seen| !(seen == &path || windows && seen.eq_ignore_ascii_case(&path)));
        self.0.insert(0, path);
        self.0.truncate(LIMIT);
    }
}

fn host_path(path: &str) -> String {
    let path = path.replace('\\', "/");
    // ACP on Windows can use /C:/project/file even though the workspace uses C:/project.
    if matches!(path.as_bytes(), [b'/', drive, b':', b'/', ..] if drive.is_ascii_alphabetic()) {
        path[1..].to_owned()
    } else {
        path
    }
}

fn session_path(cwd: &str, raw: &str) -> Option<String> {
    if raw.is_empty() || raw.len() > PATH_LIMIT * 4 || raw.chars().any(char::is_control) {
        return None;
    }
    let path = host_path(raw);
    let relative = if path.starts_with('/') || path.as_bytes().get(1) == Some(&b':') {
        project_relative_path(&host_path(cwd), &path)?.to_str()?.to_owned()
    } else {
        path
    };
    let parts: Vec<_> = relative.split('/').filter(|part| !matches!(*part, "" | ".")).collect();
    if parts.is_empty() || parts.iter().any(|part| *part == ".." || part.contains(':')) {
        return None;
    }
    let path = parts.join("/");
    (path.chars().count() <= PATH_LIMIT).then(|| clean(&path, PATH_LIMIT))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{config::Provider, sources::parse, tests::Fixture};
    use serde_json::{Value, json};
    use std::fs;

    fn read_changes(provider: Provider, rows: &[Value]) -> FileChanges {
        let fixture = Fixture::new();
        let path = fixture.root.join("edits.jsonl");
        fs::write(&path, rows.iter().map(|row| format!("{row}\n")).collect::<String>()).unwrap();
        parse(&path, provider, 1, "edits").unwrap().file_changes
    }

    #[test]
    fn keeps_only_recent_distinct_paths_under_the_session_folder() {
        let mut files = FileChanges::default();
        let cwd = r"C:\Work\Project";
        for path in [r"C:\Work\Projects\outside.txt", "../escaped.txt", "D:elsewhere.txt", "C:/Work/Project/../escaped.txt", "x\ny"] {
            files.record(cwd, path);
        }
        assert!(files.paths().is_empty());
        files.record(cwd, "/c:/work/project/src/item.txt");
        files.record(cwd, "./fixtures/item.txt");
        files.record(cwd, r"SRC\item.txt");
        assert_eq!(files.paths(), ["SRC/item.txt", "fixtures/item.txt"]);
        for i in 0..15 {
            files.record("/work", &format!("/work/{i}.txt"));
        }
        assert_eq!(files.paths().len(), 12);
        assert_eq!(files.paths()[0], "14.txt");
        assert_eq!(files.paths()[11], "3.txt");
    }

    #[test]
    fn codex_publishes_only_confirmed_patches_and_keeps_multiple_files() {
        let event = |item: Value| json!({"type":"event_msg","payload":{"type":"item_completed","item":item}});
        let patch = |success, path: &str| json!({"type":"event_msg","payload":{
            "type":"patch_apply_end","success":success,"changes":{(path):{"type":"add"}}}});
        let rows = [
            json!({"type":"session_meta","payload":{"cwd":"/workspace","history_mode":"paginated"}}),
            event(json!({"type":"FileChange","status":"declined","changes":{"rejected.txt":{}}})),
            event(json!({"type":"FileChange","status":"failed","changes":{"failed.txt":{}}})),
            event(json!({"type":"FileChange","changes":{"unconfirmed.txt":{}}})),
            patch(false, "legacy-failed.txt"),
            patch(true, "/workspace/legacy.txt"),
            event(json!({"type":"FileChange","status":"completed","changes":{
                "/workspace/src/live.txt":{"type":"update"},"/workspace/tests/live.txt":{"type":"add"},"/outside/blocked.txt":{}}})),
            event(json!({"type":"file_change","status":"completed","changes":[{"path":"src/live.txt"}]})),
        ];
        let changes = read_changes(Provider::Codex, &rows);
        assert_eq!(changes.paths(), ["src/live.txt", "tests/live.txt", "legacy.txt"]);
    }

    #[test]
    fn claude_pairs_native_edits_with_their_own_successful_results() {
        let call = |name, id, fields: Value| json!({"type":"assistant","cwd":"/workspace","message":{
            "content":[{"type":"tool_use","name":name,"id":id,"input":fields}]}});
        let result = |id, error| json!({"type":"user","message":{"content":[{
            "type":"tool_result","tool_use_id":id,"is_error":error,"content":"Synthetic result"}]}});
        let rows = [
            call("Read", "read", json!({"file_path":"read.txt"})),
            call("Edit", "pending", json!({"file_path":"pending.txt"})),
            call("Edit", "denied", json!({"file_path":"denied.txt"})),
            call("Write", "write", json!({"file_path":"/workspace/real.txt"})),
            call("NotebookEdit", "notebook", json!({"notebook_path":"data.ipynb"})),
            result("notebook", false), result("unknown", false), result("denied", true),
            result("read", false), result("write", false),
            json!({"type":"assistant","message":{"content":[{
                "type":"tool_result","tool_use_id":"pending","is_error":false}]}}),
        ];
        assert_eq!(read_changes(Provider::Claude, &rows).paths(), ["real.txt", "data.ipynb"]);
    }
}
