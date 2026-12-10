use super::*;
use crate::tests::Fixture;

const CONTEXT_REPORT: &str = "<local-command-stdout> Context usage\n\
⛀ ⛀ ⛁   Model fixture\n\
⛶ ⛶ ⛶   Estimated tokens by category\n\
⛶ ⛶ ⛶   ⛁ System prompt: 2.6k (0.6%)\n\
⛶ ⛶ ⛶   ⛁ Memory files: 83 (<0.1%)\n\
⛶ ⛶ ⛶   ⛁ Messages: 304 (0.1%)\n\
⛶ ⛶ ⛶   ⛶ Free space: 364.1k (91%)\n\
⛶ ⛝ ⛝   ⛝ Autocompact buffer: 33k (8%)\n\n\
Auto-compact window:  auto (400k tokens)\n\n\
Memory files · /memory\n/private/do-not-publish.md: 83 tokens</local-command-stdout>";

fn context_report(timestamp: &str, content: &str) -> Value {
    json!({"type":"system", "subtype":"local_command", "isDisplayOnly":true,
        "timestamp":timestamp, "commandRun":{"command":"context", "args":"all"}, "content":content})
}

#[test]
fn claude_context_projects_only_safe_estimates_even_from_a_replayed_prefix() {
    let fixture = Fixture::new();
    let path = fixture.root.join("context.jsonl");
    let report = context_report("2026-12-10T10:00:00Z", CONTEXT_REPORT);
    let assistant = json!({"type":"assistant", "timestamp":"2026-12-10T10:00:01Z",
        "message":{"usage":{"input_tokens":16, "cache_read_input_tokens":8_000}}});
    let prefix = format!("{report}\n{}\n", json!({"type":"other", "payload":"x".repeat(2000)}));
    let tail = format!("{assistant}\n");
    fs::write(&path, format!("{prefix}{tail}")).unwrap();
    let data = parse_window(&path, Provider::Claude, 1, "test", tail.len() as u64, 500).unwrap();
    let context = data.context.view(Some(1_000_000));
    assert_eq!(context["used"], 8_016);
    assert_eq!(context["limit"], 1_000_000);
    assert_eq!(context["breakdown"], json!({
        "readAt": time(&report, 1), "compactionWindow":400_000, "categories":[
            {"kind":"systemPrompt", "tokens":2600}, {"kind":"memoryFiles", "tokens":83},
            {"kind":"messages", "tokens":304}, {"kind":"freeSpace", "tokens":364_100},
            {"kind":"compactionReserve", "tokens":33_000}
        ]
    }));
    assert!(!context.to_string().contains("do-not-publish"));
    assert!(!json!(data.entries).to_string().contains("do-not-publish"));
}

#[test]
fn claude_context_ignores_impostors_and_discards_detail_after_an_unknown_report_or_compaction() {
    let mut usage = ContextUsage::default();
    let mut row = context_report("2026-12-10T10:00:00Z", CONTEXT_REPORT);
    row["type"] = json!("user");
    usage.claude_detail_event(&row, 5);
    assert!(usage.is_empty());

    row["type"] = json!("system");
    usage.claude_detail_event(&row, 10);
    assert_eq!(usage.view(None)["breakdown"]["readAt"], 10);
    assert!(usage.view(None)["limit"].is_null());

    let invalid = context_report("2026-12-10T10:00:00Z", "<local-command-stdout>changed</local-command-stdout>");
    usage.claude_detail_event(&invalid, 9);
    assert_eq!(usage.view(None)["breakdown"]["readAt"], 10);
    usage.claude_detail_event(&invalid, 11);
    assert!(usage.view(None)["breakdown"].is_null());

    usage.claude_detail_event(&row, 12);
    usage.claude_detail_event(&json!({"type":"system", "subtype":"compact_boundary"}), 13);
    assert!(usage.view(None)["breakdown"].is_null());
}

#[test]
fn fork_preface_is_not_a_delegation_and_the_instruction_keeps_its_part_id() {
    let rows = [
        json!({"type":"fork-context-ref","parentSessionId":"parent"}),
        json!({"type":"assistant","uuid":"copy","message":{"usage":{"input_tokens":60},"content":[
            {"type":"tool_use","id":"delegation","name":"Agent","input":{"subagent_type":"fork"}}
        ]}}),
        json!({"type":"user","uuid":"directive","message":{"content":[
            {"type":"tool_result","tool_use_id":"delegation","content":"Fork started"},
            {"type":"text","text":"<fork-boilerplate>\nRules\n</fork-boilerplate>\nYour directive: Review panel"}
        ]}}),
        json!({"type":"assistant","uuid":"own","message":{"usage":{"input_tokens":12},"content":[
            {"type":"tool_use","id":"read","name":"Read","input":{"file_path":"/project/a.rs"}}
        ]}}),
    ];
    let fixture = Fixture::new();
    let file = fixture.root.join("fork.jsonl");
    let encoded = rows.map(|row| format!("{row}\n"));
    let directive_offset = encoded[0].len() + encoded[1].len();
    fs::write(&file, encoded.concat()).unwrap();
    let data = parse(&file, Provider::Claude, 1, "fork").unwrap();
    assert_eq!(data.last_prompt.as_deref(), Some("Review panel"));
    assert_eq!(data.tool_calls, 1);
    assert_eq!(data.subagents, 0);
    assert_eq!(data.tokens_in, 12);
    assert_eq!(data.entries[0]["id"], format!("fork:{directive_offset}:1"));
    assert_eq!(data.entries[0]["text"], "Review panel");
    assert_eq!(data.entries[1]["id"], "read");
}

#[test]
fn checkpoint_recovers_task_receipt_and_prompt_but_not_hidden_history_entries() {
    let fixture = Fixture::new();
    let file = fixture.root.join("claude.jsonl");
    let prefix = [
        json!({"type":"user","uuid":"before","message":{"content":"Review the queue"}}),
        json!({"type":"assistant","uuid":"old","message":{"content":[
            {"type":"tool_use","id":"task-call","name":"TaskCreate","input":{"subject":"First task"}},
            {"type":"tool_use","id":"failed-call","name":"TaskCreate","input":{"subject":"Abandoned"}}
        ]}}),
        json!({"type":"irrelevant-large-row","payload":"x".repeat(2000)}),
    ].map(|row| format!("{row}\n")).concat();
    let tail = [
        json!({"type":"user","uuid":"receipts","toolUseResult":{"task":{"id":17}},"message":{"content":[
            {"type":"tool_result","tool_use_id":"task-call","content":"Created"}
        ]}}),
        json!({"type":"user","uuid":"failed","message":{"content":[
            {"type":"tool_result","tool_use_id":"failed-call","is_error":true,"content":"Failed"}
        ]}}),
        json!({"type":"assistant","message":{"content":[
            {"type":"tool_use","id":"update","name":"TaskUpdate","input":{"taskId":"17","status":"completed"}},
            {"type":"tool_use","id":"retry","name":"TaskCreate","input":{"subject":"Repeated request"}}
        ]}}),
        json!({"type":"user","uuid":"duplicate","toolUseResult":{"task":{"id":17}},"message":{"content":[
            {"type":"tool_result","tool_use_id":"retry","content":"Already completed"}
        ]}}),
    ].map(|row| format!("{row}\n")).concat();
    fs::write(&file, format!("{prefix}{tail}")).unwrap();
    let data = parse_window(
        &file,
        Provider::Claude,
        1,
        "session",
        tail.len() as u64,
        500,
    )
    .unwrap();
    let full = parse(&file, Provider::Claude, 1, "session").unwrap();
    assert_eq!(data.tasks, full.tasks);
    assert_eq!(
        data.tasks,
        vec![json!({"id":"17","title":"First task","status":"completed"})]
    );
    assert_eq!(data.last_prompt.as_deref(), Some("Review the queue"));
    assert_eq!(data.last_prompt, full.last_prompt);
    assert_eq!(data.entries[0]["id"], format!("session:{}:0", prefix.len()));
    assert_eq!(data.entries[0]["toolUseId"], "task-call");
    assert!(
        data.entries
            .iter()
            .all(|entry| entry["id"] != "session:0" && entry["id"] != "task-call")
    );
    let offsets = |data: &Transcript| {
        data.entries
            .iter()
            .map(|row| row["id"].clone())
            .collect::<Vec<_>>()
    };
    assert!(offsets(&full).ends_with(&offsets(&data)));
}
