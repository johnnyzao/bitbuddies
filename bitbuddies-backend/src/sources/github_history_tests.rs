use super::*;
use crate::tests::Fixture;

fn fixture(rows: &[Value], provider: Provider) -> Transcript {
    let fixture = Fixture::new();
    let file = fixture.root.join("github-transcript.jsonl");
    let bytes = rows
        .iter()
        .map(|row| format!("{row}\n"))
        .collect::<String>();
    fs::write(&file, bytes).unwrap();
    parse(&file, provider, 100, "session").unwrap()
}

fn githubed(data: &Transcript) -> Vec<(&str, u64)> {
    data.activities
        .iter()
        .filter(|item| item["tool"] == "GitHub")
        .map(|item| (item["id"].as_str().unwrap(), item["at"].as_u64().unwrap()))
        .collect()
}

#[test]
fn legacy_codex_and_paginated_duplicates_keep_the_original_github_id_and_order() {
    let rows = [
        json!({"type":"response_item","timestamp":"2026-04-04T00:00:00Z","payload":{"type":"function_call","name":"exec_command","call_id":"read","arguments":{"cmd":"gh pr checks 56"}}}),
        json!({"type":"response_item","timestamp":"2026-04-04T00:00:01Z","payload":{"type":"function_call_output","call_id":"read","output":"Chunk ID: z\nWall time: 0 seconds\nProcess exited with code 1\nOutput:\n"}}),
        json!({"type":"event_msg","timestamp":"2026-04-04T00:00:02Z","payload":{"type":"item_completed","item":{"id":"read","type":"CommandExecution","command":"gh pr checks 56","exit_code":1,"status":"failed","aggregated_output":""}}}),
        json!({"type":"event_msg","timestamp":"2026-04-04T00:00:03Z","payload":{"type":"item_completed","item":{"id":"waiting","type":"CommandExecution","command":"gh pr checks 56","exit_code":8,"status":"failed","aggregated_output":""}}}),
        json!({"type":"event_msg","timestamp":"2026-04-04T00:00:04Z","payload":{"type":"item_completed","item":{"id":"ship","type":"McpToolCall","server":"github","tool":"create_pull_request","arguments":{"owner":"demo","repo":"project"},"result":{"content":[{"type":"text","text":"{\"number\":42}"}]}}}}),
    ];
    let data = fixture(&rows, Provider::Codex);
    assert_eq!(
        githubed(&data),
        [
            ("github:read:ci_failed", time(&rows[1], 0)),
            ("github:ship:pr_opened", time(&rows[4], 0)),
        ]
    );
    assert!(
        data.entries
            .iter()
            .any(|entry| entry["toolUseId"] == "read")
    );
    assert!(
        data.entries
            .iter()
            .any(|entry| entry["toolUseId"] == "waiting")
    );
}

#[test]
fn claude_background_receipt_waits_for_a_matching_terminal_notification() {
    let rows = [
        json!({"type":"assistant","timestamp":"2026-04-04T00:00:10Z","message":{"content":[{"type":"tool_use","id":"watcher","name":"Bash","input":{"command":"gh run watch --exit-status","run_in_background":true}}]}}),
        json!({"type":"user","timestamp":"2026-04-04T00:00:11Z","toolUseResult":{"backgroundTaskId":"job-5"},"message":{"content":[{"type":"tool_result","tool_use_id":"watcher","content":"Command running in background"}]}}),
    ];
    let mut data = fixture(&rows, Provider::Claude);
    assert!(githubed(&data).is_empty());
    assert_eq!(data.shells.len(), 1);
    let notification = |task: &str, at: u64, status: &str| ShellNotification {
        task: Some(task.to_owned()),
        call: None,
        at,
        status: status.to_owned(),
        summary: String::new(),
    };
    let launch = time(&rows[0], 0);
    data.resolve_shells(&[
        notification("job-5", launch - 1, "failed"),
        notification("job-6", launch + 2000, "failed"),
    ]);
    assert!(githubed(&data).is_empty());
    assert_eq!(data.shells.len(), 1);
    let result = notification("job-5", launch + 3000, "completed");
    data.resolve_shells(&[result.clone(), result]);
    assert_eq!(
        githubed(&data),
        [("github:watcher:ci_passed", launch + 3000)]
    );
    assert!(data.shells.is_empty());
}

fn codex_call(id: &str, name: &str, args: Value, second: u32) -> Value {
    json!({"type":"response_item","timestamp":format!("2026-04-04T00:00:{second:02}Z"),"payload":{
        "type":"function_call","name":name,"call_id":id,"arguments":args
    }})
}

fn codex_receipt(id: &str, process: &str, text: &str, second: u32) -> Value {
    json!({"type":"response_item","timestamp":format!("2026-04-04T00:00:{second:02}Z"),"payload":{
        "type":"function_call_output","call_id":id,"output":format!(
            "Chunk ID: sample\r\nWall time: 0.1 seconds\r\nProcess {process}\r\nOutput:\r\n{text}"
        )
    }})
}

#[test]
fn delayed_codex_poll_routes_only_the_terminal_receipt_to_the_original_call() {
    let rows = vec![
        codex_call(
            "origin",
            "exec_command",
            json!({"cmd":"gh pr checks 56"}),
            0,
        ),
        codex_receipt("origin", "running with session ID 123", "* main Build", 1),
        codex_call("unknown", "write_stdin", json!({"session_id":456}), 2),
        codex_receipt("unknown", "exited with code 0", "success", 3),
        codex_call(
            "running",
            "write_stdin",
            json!({"session_id":"123","chars":""}).to_string().into(),
            4,
        ),
        codex_receipt("running", "still running with session ID 123", "pending", 5),
        codex_call("finish", "write_stdin", json!({"session_id":123}), 6),
        codex_receipt("finish", "exited with code 1", "", 7),
        codex_receipt("finish", "exited with code 1", "", 8),
        codex_call("after", "write_stdin", json!({"session_id":123}), 9),
        codex_receipt("after", "exited with code 0", "", 10),
    ];
    for mode in ["legacy", "paginated"] {
        let header = json!({"type":"session_meta","payload":{"history_mode":mode}});
        let input = [vec![header], rows.clone()].concat();
        let data = fixture(&input, Provider::Codex);
        assert!(githubed(&fixture(&input[..7], Provider::Codex)).is_empty());
        assert_eq!(
            githubed(&data),
            [("github:origin:ci_failed", time(&rows[7], 0))]
        );
        let event = data
            .activities
            .iter()
            .find(|item| item["tool"] == "GitHub")
            .unwrap();
        assert_eq!(event["github"]["subject"], "PR #56");
        assert_eq!(
            data.entries
                .iter()
                .any(|entry| entry["toolUseId"] == "finish"),
            mode == "legacy"
        );
    }
}

#[test]
fn recycled_process_ids_and_missing_launches_never_complete_an_old_call() {
    let rows = [
        codex_call("old", "exec_command", json!({"cmd":"gh pr checks 56"}), 0),
        codex_receipt("old", "running with session ID 123", "", 1),
        codex_call("old-poll", "write_stdin", json!({"session_id":123}), 2),
        codex_call("new", "exec_command", json!({"cmd":"printf harmless"}), 3),
        codex_receipt("new", "running with session ID 123", "", 4),
        codex_receipt("old-poll", "exited with code 0", "", 5),
        codex_call("new-poll", "write_stdin", json!({"session_id":123}), 6),
        codex_receipt("new-poll", "exited with code 0", "", 7),
    ];
    assert!(githubed(&fixture(&rows, Provider::Codex)).is_empty());
    assert!(githubed(&fixture(&rows[6..], Provider::Codex)).is_empty());
    let mut overdue = rows[..3].to_vec();
    let mut result = codex_receipt("old-poll", "exited with code 0", "", 8);
    result["timestamp"] = json!("2026-04-05T00:00:02Z");
    overdue.push(result);
    assert!(githubed(&fixture(&overdue, Provider::Codex)).is_empty());
}

#[test]
fn a_projectless_codex_powershell_push_uses_the_command_project() {
    let rows = [
        json!({"type":"session_meta","payload":{"cwd":r"C:\Users\Example\Documents\Codex\chat","history_mode":"paginated"}}),
        json!({"type":"event_msg","timestamp":"2026-04-04T00:00:10Z","payload":{"type":"item_completed","item":{
            "id":"publish","type":"CommandExecution","source":"unified_exec_startup","exit_code":0,
            "cwd":"file:///C:/Users/Example/Projects/Bit%20Buddies/client",
            "command":[r"C:\Program Files\PowerShell\7\pwsh.exe","-NoProfile","-Command",
                "$commit = git rev-parse HEAD\ngit push origin \"${commit}:refs/heads/main\"\ngit status --short"],
            "aggregated_output":"To https://github.com/example/project.git\r\n   005bb7c..12896bf  abcdef0123 -> main\r\n",
        }}}),
    ];
    let mut data = fixture(&rows, Provider::Codex);
    data.assign_push_rooms(r"C:\Users\Example\Projects", &["Bit Buddies".into()]);
    assert_eq!(data.cwd, r"C:\Users\Example\Documents\Codex\chat");
    let push = &data.activities.iter().find(|item| item["tool"] == "GitHub").unwrap()["github"];
    assert_eq!(push["kind"], "push");
    assert_eq!(push["repo"], "example/project");
    assert_eq!(push["commit"], "12896bf");
    assert_eq!(push["branch"], "main");
    assert_eq!(push["roomId"], r"C:\Users\Example\Projects\Bit Buddies");
}

#[test]
fn a_polled_codex_push_keeps_the_launch_directory() {
    let rows = [
        codex_call(
            "publish", "exec_command",
            json!({"cmd":"git push origin main","workdir":"/work/projects/example/subdir"}), 0,
        ),
        codex_receipt("publish", "running with session ID 123", "", 1),
        codex_call("poll", "write_stdin", json!({"session_id":123}), 2),
        codex_receipt(
            "poll", "exited with code 0",
            "To https://github.com/demo/example.git\n   005bb7c..12896bf  HEAD -> main", 3,
        ),
    ];
    let mut data = fixture(&rows, Provider::Codex);
    data.assign_push_rooms("/work/projects", &["example".into()]);
    let push = &data.activities.iter().find(|item| item["tool"] == "GitHub").unwrap()["github"];
    assert_eq!(push["roomId"], "/work/projects/example");
}

#[test]
fn claude_request_copies_do_not_replay_tool_calls_over_a_push() {
    let push = "To https://github.com/example/project.git\n   005bb7c..12896bf  main -> main";
    let mut rows = vec![
        json!({"type":"assistant","timestamp":"2026-04-04T00:00:10Z","message":{"content":[{"type":"tool_use","id":"ship","name":"Bash","input":{"command":"git push origin main"}}]}}),
        json!({"type":"user","timestamp":"2026-04-04T00:00:11Z","toolUseResult":{"stdout":push,"gitOperation":{"push":{"branch":"main"}}},"message":{"content":[{"type":"tool_result","tool_use_id":"ship","content":push}]}}),
    ];
    let copies = (0..40).map(|n| {
        json!({"type":"api-request-blob","hash":format!("{n}"),"message":{"role":"assistant","content":[{"type":"tool_use","id":format!("copy-{n}"),"name":"Bash","input":{"command":"ls"}}]}})
    });
    rows.extend(copies);
    let data = fixture(&rows, Provider::Claude);
    let recent = data.recent_activities();
    let pushed = recent
        .iter()
        .find(|item| item["github"]["kind"] == "push")
        .expect("the push stays among the recent activities");
    assert_eq!(pushed["github"]["repo"], "example/project");
    assert_eq!(pushed["github"]["commit"], "12896bf");
    assert!(
        recent
            .iter()
            .all(|item| !item["id"].as_str().unwrap_or_default().starts_with("copy-"))
    );
    assert!(data.shells.is_empty());
}
