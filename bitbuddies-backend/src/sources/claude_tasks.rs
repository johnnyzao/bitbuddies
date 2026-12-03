use super::{clean, tool_text};
use serde_json::{Value, json};

const MAX_TASKS: usize = 32;

#[derive(Default)]
pub(super) struct TaskLedger {
    items: Vec<Task>,
}

struct Task {
    id: String,
    title: String,
    status: &'static str,
    awaits_receipt: bool,
}

fn task_id(value: &Value) -> Option<String> {
    value
        .as_str()
        .map(str::to_owned)
        .or_else(|| value.as_u64().map(|n| n.to_string()))
}

fn status(value: &Value) -> Option<&'static str> {
    match value.as_str()? {
        "pending" => Some("pending"),
        "in_progress" => Some("in_progress"),
        "completed" => Some("completed"),
        _ => None,
    }
}

impl TaskLedger {
    pub(super) fn plan(&mut self, input: &Value) {
        let Some(list) = input["todos"]
            .as_array()
            .or_else(|| input["plan"].as_array())
        else {
            return;
        };
        self.items = list
            .iter()
            .take(MAX_TASKS)
            .enumerate()
            .filter_map(|(index, task)| {
                let title = task["content"].as_str().or_else(|| task["step"].as_str())?;
                Some(Task {
                    id: index.to_string(),
                    title: clean(title, 240),
                    status: status(&task["status"])?,
                    awaits_receipt: false,
                })
            })
            .collect();
    }

    pub(super) fn call(&mut self, tool: &str, input: &Value, id: &str) {
        match tool {
            "TodoWrite" => self.plan(input),
            "TaskCreate" => {
                let Some(title) = input["subject"]
                    .as_str()
                    .filter(|title| !title.trim().is_empty())
                else {
                    return;
                };
                if self.items.len() < MAX_TASKS && self.items.iter().all(|task| task.id != id) {
                    self.items.push(Task {
                        id: id.into(),
                        title: clean(title, 240),
                        status: "pending",
                        awaits_receipt: true,
                    });
                }
            }
            "TaskUpdate" => {
                let Some(id) = task_id(&input["taskId"]) else {
                    return;
                };
                let Some(index) = self.items.iter().position(|task| task.id == id) else {
                    return;
                };
                if input["status"] == "deleted" {
                    self.items.remove(index);
                } else {
                    let task = &mut self.items[index];
                    if let Some(status) = status(&input["status"]) {
                        task.status = status;
                    }
                    if let Some(title) = input["subject"].as_str() {
                        task.title = clean(title, 240);
                    }
                }
            }
            _ => {}
        }
    }

    pub(super) fn receipt(&mut self, call: &str, fields: &Value, output: &Value, failed: bool) {
        let Some(index) = self
            .items
            .iter()
            .position(|item| item.awaits_receipt && item.id == call)
        else {
            return;
        };
        if failed {
            self.items.remove(index);
            return;
        }
        self.items[index].awaits_receipt = false;
        let id = [&fields["task"]["id"], &fields["taskId"], &fields["id"]]
            .into_iter()
            .find_map(task_id)
            .or_else(|| {
                let output = tool_text(output);
                output.match_indices('#').find_map(|(index, _)| {
                    let token = &output[index + 1..];
                    let end = token
                        .find(|c: char| !(c.is_alphanumeric() || matches!(c, '_' | '-')))
                        .unwrap_or(token.len());
                    (end > 0).then(|| token[..end].to_owned())
                })
            });
        if let Some(id) = id {
            if self
                .items
                .iter()
                .enumerate()
                .any(|(i, previous)| i != index && previous.id == id)
            {
                // A repeated receipt does not create another slot for the same provider task.
                self.items.remove(index);
            } else {
                self.items[index].id = id;
            }
        }
    }

    pub(super) fn publish(self) -> Vec<Value> {
        self.items
            .into_iter()
            .map(|task| json!({"id":task.id,"title":task.title,"status":task.status}))
            .collect()
    }
}
