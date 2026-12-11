//! A local, opt-in vision pilot. Claude Code owns login, transcripts and model execution.
use super::{Attachment, ModelSelection, Reporter, ResultData, Work, bounded, effort::{Effort, Model}, failure, valid_thread};
use crate::{messages::images, office::display_path};
use serde_json::{Value, json};
use std::{path::Path, process::Stdio, time::Duration};
use tokio::{io::{AsyncBufReadExt, AsyncWriteExt, BufReader}, process::Command};

const TURN: Duration = Duration::from_secs(90);
const MAX_REPLY: usize = 48_000;
const CLAUDE_MODELS: &[(&str, &str, &[Effort])] = &[
    ("opus", "Opus", &[Effort::Low, Effort::Medium, Effort::High, Effort::XHigh, Effort::Max]),
    ("sonnet", "Sonnet", &[Effort::Low, Effort::Medium, Effort::High, Effort::XHigh, Effort::Max]),
    ("haiku", "Haiku", &[Effort::Low, Effort::Medium, Effort::High]),
];
const BILLING_OVERRIDES: &[&str] = &[
    "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_BASE_URL",
    "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX", "CLAUDE_CODE_USE_FOUNDRY",
];

pub(crate) fn available(bin: Option<&Path>) -> bool {
    bin.is_some() && BILLING_OVERRIDES.iter().all(|key| std::env::var_os(key).is_none_or(|value| value.is_empty()))
}

pub(super) fn models() -> Vec<Model> {
    CLAUDE_MODELS.iter().map(|(id, label, levels)| Model {
        id: (*id).into(), label: (*label).into(), levels: levels.to_vec(),
    }).collect()
}

pub(super) fn valid_selection(settings: &ModelSelection) -> bool {
    CLAUDE_MODELS.iter().any(|(id, _, levels)| settings.model.as_deref() == Some(id)
        && settings.effort.is_none_or(|effort| levels.contains(&effort)))
}

pub(crate) fn selection_args(settings: &ModelSelection) -> Option<Vec<&str>> {
    if !valid_selection(settings) { return None; }
    let mut args = vec!["--model", settings.model.as_deref()?];
    if let Some(effort) = settings.effort { args.extend(["--effort", effort.arg()]); }
    Some(args)
}

fn command(bin: &Path, folder: &Path) -> Command {
    let mut command = Command::new(bin);
    command.current_dir(display_path(folder)).kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    command
}

fn subscription_login(auth: &Value) -> bool {
    auth["loggedIn"] == true && auth["authMethod"] == "claude.ai"
        && auth["apiProvider"] == "firstParty"
        && auth["subscriptionType"].as_str().is_some_and(|plan| !plan.is_empty())
}

async fn signed_in(bin: &Path, folder: &Path) -> bool {
    let output = tokio::time::timeout(Duration::from_secs(8),
        command(bin, folder).args(["auth", "status"]).stdin(Stdio::null()).stderr(Stdio::null()).output()).await;
    let Ok(Ok(output)) = output else { return false };
    output.status.success() && serde_json::from_slice::<Value>(&output.stdout).is_ok_and(|auth| subscription_login(&auth))
}

fn blocks(text: &str, attachments: &[Attachment]) -> Option<Vec<Value>> {
    let mut blocks = Vec::new();
    if !text.trim().is_empty() {
        blocks.push(json!({"type":"text","text":text}));
    }
    for file in attachments {
        let mime = match file.label.name.rsplit_once('.')?.1 {
            "png" => "image/png", "jpg" => "image/jpeg", "gif" => "image/gif", "webp" => "image/webp",
            _ => return None,
        };
        if file.data.is_empty() { return None; }
        blocks.push(json!({"type":"image","source":{"type":"base64","media_type":mime,"data":file.data}}));
    }
    (!blocks.is_empty()).then_some(blocks)
}

pub(super) fn attachments(images: Vec<images::Image>) -> Vec<Attachment> {
    images.into_iter().enumerate().map(|(index, image)| Attachment {
        label: super::AttachmentLabel { id: crate::office::unique_id(), name: format!("image-{}.{}", index + 1, image.extension) },
        data: image.data,
    }).collect()
}

pub(super) async fn execute(bin: Option<&Path>, folder: &Path, work: &Work, reporter: &Reporter) -> ResultData {
    let thread = work.thread.as_deref();
    let Some(text) = work.prompt.as_deref() else {
        return ResultData { thread: work.thread.clone(), reply: None, error: None };
    };
    let Some(bin) = bin.filter(|_| available(bin)) else {
        return failure(work.thread.clone(), "Claude image pilot requires the official local Claude Code login.");
    };
    let Some(input) = blocks(text, &work.attachments) else {
        return failure(work.thread.clone(), "Invalid chat images.");
    };
    if !signed_in(bin, folder).await {
        return failure(work.thread.clone(), "Claude image pilot requires the official local Claude Code login.");
    }
    let mut cli = command(bin, folder);
    cli.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).args([
        "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
        "--replay-user-messages", "--max-turns", "1", "--tools", "", "--strict-mcp-config",
        "--disable-slash-commands", "--setting-sources", "", "--settings", r#"{"disableAllHooks":true}"#,
    ]);
    if let Some(settings) = &work.settings {
        let Some(args) = selection_args(settings) else {
            return failure(work.thread.clone(), "Model selection is unavailable for this session.");
        };
        cli.args(args);
    }
    // Every follow-up names the exact session this pilot created in the same project.
    if let Some(thread) = thread.filter(|id| valid_thread(id)) {
        cli.args(["--resume", thread]);
    } else if thread.is_some() {
        return failure(work.thread.clone(), "Could not verify the Claude pilot session.");
    } else {
        cli.args(["--name", "BitBuddies: Claude image pilot"]);
    }
    let mut active = work.thread.clone();
    let result = tokio::time::timeout(TURN, async {
        let mut child = cli.spawn().map_err(|_| "Could not start the Claude image pilot.")?;
        let mut stdin = child.stdin.take().ok_or("Could not send to Claude Code.")?;
        let stdout = child.stdout.take().ok_or("Could not read the Claude Code reply.")?;
        let mut lines = BufReader::new(stdout).lines();
        let message = json!({"type":"user","parent_tool_use_id":null,
            "message":{"role":"user","content":input}});
        stdin.write_all(message.to_string().as_bytes()).await.map_err(|_| "Could not send to Claude Code.")?;
        stdin.write_all(b"\n").await.map_err(|_| "Could not send to Claude Code.")?;
        stdin.shutdown().await.map_err(|_| "Could not send to Claude Code.")?;
        // Shutdown flushes the pipe; releasing the last writer is what delivers EOF on Windows.
        drop(stdin);
        let mut reply = None;
        while let Some(line) = lines.next_line().await.map_err(|_| "Could not read the Claude Code reply.")? {
            let Ok(event) = serde_json::from_str::<Value>(&line) else { continue };
            if event["type"] == "system" && event["subtype"] == "init" {
                let id = event["session_id"].as_str().filter(|id| valid_thread(id))
                    .ok_or("Could not verify the Claude pilot session.")?;
                if thread.is_some_and(|thread| thread != id) {
                    return Err("Could not verify the Claude pilot session.");
                }
                if active.is_none() {
                    active = Some(id.to_owned());
                    reporter.started(work, id).await;
                }
            }
            if event["type"] == "result" {
                if event["is_error"] == true || event["subtype"] != "success" {
                    return Err("Claude Code could not complete the image pilot turn.");
                }
                reply = event["result"].as_str().map(|text| bounded(text.to_owned(), MAX_REPLY));
            }
        }
        if !child.wait().await.is_ok_and(|status| status.success()) || active.is_none() {
            return Err("Claude Code could not complete the image pilot turn.");
        }
        reply.ok_or("Claude Code did not return a reply.")
    }).await;
    match result {
        Ok(Ok(reply)) => ResultData { thread: active, reply: Some(reply), error: None },
        Ok(Err(error)) => failure(active, error),
        Err(_) => failure(active, "Claude Code did not respond in time."),
    }
}

#[cfg(test)]
#[test]
fn selected_model_and_effort_are_passed_as_claude_options() {
    let settings = ModelSelection { model: Some("opus".into()), effort: Some(Effort::High) };
    assert_eq!(selection_args(&settings), Some(vec!["--model", "opus", "--effort", "high"]));
    let unsupported = ModelSelection { model: Some("opus".into()), effort: Some(Effort::Ultra) };
    assert_eq!(selection_args(&unsupported), None);
}

#[cfg(test)]
#[test]
fn pilot_keeps_image_blocks_and_requires_a_first_party_subscription() {
    let auth = json!({"loggedIn":true,"authMethod":"claude.ai","apiProvider":"firstParty","subscriptionType":"pro"});
    assert!(subscription_login(&auth));
    assert!(!subscription_login(&json!({"loggedIn":true,"authMethod":"apiKey","apiProvider":"firstParty"})));
    let png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAen63NgAAAAASUVORK5CYII=";
    let files = images::parse(Some(&json!([{"mime":"image/png","data":png}]))).unwrap();
    assert_eq!(blocks("", &attachments(files)).unwrap(), vec![json!({
        "type":"image","source":{"type":"base64","media_type":"image/png","data":png}
    })]);
}
