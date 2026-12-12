//! A receipt survives an office restart. Never persist inputs, answers or replayable work.
use super::*;

const INTERRUPTED: &str = "The office restarted. Check the original conversation before sending again.";

#[derive(Clone, PartialEq, Deserialize, Serialize)]
pub(super) struct Receipt {
    id: String,
    project: String,
    thread: Option<String>,
    pilot: bool,
    state: String,
    running: Option<(String, u64)>,
    queued: Vec<String>,
}

impl Workspace {
    pub(crate) fn load(path: PathBuf) -> Self {
        let saved: Vec<Receipt> = fs::read(&path).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok()).unwrap_or_default();
        let mut workspace = Self { journal: Some(path), saved, ..Self::default() };
        for receipt in &workspace.saved {
            if !project_association::valid_project(&receipt.project) && receipt.project != "." { continue; }
            if receipt.thread.as_deref().is_some_and(|thread| !valid_thread(thread)) { continue; }
            workspace.tabs.insert(receipt.id.clone(), Tab {
                id: receipt.id.clone(), project: receipt.project.clone(), thread: receipt.thread.clone(),
                claude_pilot: receipt.pilot, team: None, effort: None, messages: Vec::new(), messages_revision: 0,
                status: "idle", error: Some(INTERRUPTED.into()), queued: VecDeque::new(), running: None,
                intervention: None, decision: None, origin: None,
            });
        }
        workspace
    }

    pub(super) fn previous(&self, tab: &Tab) -> Option<&Receipt> {
        (tab.error.as_deref() == Some(INTERRUPTED)).then(|| self.saved.iter().find(|r| r.id == tab.id)).flatten()
    }

    pub(super) fn checkpoint(&mut self) {
        let Some(path) = self.journal.as_ref() else { return };
        let next: Vec<_> = self.tabs.values().filter_map(|tab| {
            if let Some(previous) = self.previous(tab) { return Some(previous.clone()); }
            if tab.origin.is_some() || tab.status == "closing" || (tab.running.is_none() && tab.queued.is_empty()) {
                return None;
            }
            Some(Receipt {
                id: tab.id.clone(), project: tab.project.clone(), thread: tab.thread.clone(),
                pilot: tab.claude_pilot, state: tab.status.to_owned(), running: tab.running.clone(),
                queued: tab.queued.iter().map(|work| work.id.clone()).collect(),
            })
        }).collect();
        if self.saved == next { return; }
        if crate::office::atomic_json(path, &json!(next)).is_ok() {
            self.saved = next;
        } else {
            eprintln!("Could not save managed chat receipts.");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::Fixture;

    #[tokio::test]
    async fn restart_keeps_only_the_last_receipt_and_never_queues_the_prompt() {
        let mut fixture = Fixture::new();
        fixture.config.docker = true;
        let (app, _) = fixture.app();
        {
            let mut workspace = app.codex_workspace.lock().unwrap();
            workspace.host_seen = now();
            workspace.host_projects = vec!["Project".into()];
        }
        let body = serde_json::from_value(json!({"project":"Project","text":"private prompt"})).unwrap();
        let tab = open_tab(app.clone(), body, None).unwrap();
        let mut workspace = app.codex_workspace.lock().unwrap();
        let work = Workspace::take(workspace.tabs.get_mut(&tab).unwrap()).unwrap();
        let thread = "b159489a-9c2c-4c4a-af67-371dc8fe3dff";
        workspace.started(Started { work: work.id.clone(), tab: tab.clone(), thread: thread.into() });
        let path = workspace.journal.clone().unwrap();
        assert!(!fs::read_to_string(&path).unwrap().contains("private prompt"));
        let mut recovered = Workspace::load(path);
        assert!(!recovered.has_pending());
        assert_eq!(recovered.saved[0].running.as_ref().unwrap().0, work.id);
        assert_eq!(recovered.saved[0].state, "working");
        let item = recovered.tabs.get_mut(&tab).unwrap();
        assert_eq!(item.thread.as_deref(), Some(thread));
        assert_eq!(item.error.as_deref(), Some(INTERRUPTED));
        assert!(Workspace::take(item).is_none());
    }
}
