use crate::sources::{CommandOutput, Process, clean, exit_status_text};
use regex::Regex;
use serde_json::Value;
use std::sync::LazyLock;

mod checks;
mod ci_watch;
mod command_windows;
pub(crate) mod project_hub;
mod room_effects;

pub(crate) use ci_watch::{CiWatch, enabled as ci_watch_enabled, run as watch_ci};
use command_windows::segments;
pub(crate) use room_effects::RoomEffects;

static PR_URL: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"https://github\.com/[\w.-]+/[\w.-]+/pull/(\d{1,7})\b").unwrap());
static RELEASE_URL: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"https://github\.com/[\w.-]+/[\w.-]+/releases/tag/([^\s'"<>]+)"#).unwrap()
});

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Op {
    Open,
    Merge,
    Push,
    Release,
    Watch,
    View,
    Checks,
}

#[derive(Clone, Debug)]
pub struct Call {
    channel: Channel,
    workdir: Option<String>,
}

#[derive(Clone, Debug)]
enum Channel {
    Shell(Script),
    Mcp(RemoteCall),
}

#[derive(Clone, Debug)]
struct RemoteCall {
    operation: Op,
    number: Option<u64>,
    repo: Option<String>,
    branch: Option<String>,
}

#[derive(Clone, Debug)]
struct Invocation {
    operation: Op,
    target: Option<u64>,
    repo: Option<String>,
    mutates: bool,
    reports_exit: bool,
}

#[derive(Clone, Debug)]
struct Script {
    invocations: Vec<Invocation>,
    exit_owner: Option<usize>,
}

impl Script {
    fn mutation(&self, operation: Op) -> Option<&Invocation> {
        self.invocations
            .iter()
            .rev()
            .find(|call| call.operation == operation && call.mutates)
    }

    fn check(&self) -> Option<(usize, &Invocation)> {
        self.invocations
            .iter()
            .enumerate()
            .rev()
            .find(|(_, call)| matches!(call.operation, Op::Watch | Op::View | Op::Checks))
    }

    fn exit_code(&self, code: i64, branch: &str) -> Option<Event> {
        let call = &self.invocations[self.exit_owner?];
        if !(0..128).contains(&code) || (call.operation == Op::Checks && code == 8) {
            return None;
        }
        let subject = call
            .target
            .filter(|_| call.operation == Op::Checks)
            .map(|id| format!("PR #{id}"));
        Some(ci(code == 0, subject.as_deref().unwrap_or(branch)))
    }
}

impl Call {
    pub fn of(tool: &str, input: &Value) -> Option<Self> {
        if matches!(
            tool,
            "Bash" | "PowerShell" | "exec_command" | "shell_command" | "shell"
        ) {
            let mut call = Self::bash(
                input["command"]
                    .as_str()
                    .or_else(|| input["cmd"].as_str())?,
            )?;
            call.workdir = input["workdir"].as_str().map(str::to_owned);
            return Some(call);
        }
        let (server, method) = tool.strip_prefix("mcp__")?.split_once("__")?;
        if !server.to_ascii_lowercase().contains("github") {
            return None;
        }
        let suffixes = [
            ("create_pull_request", Op::Open),
            ("merge_pull_request", Op::Merge),
            ("push_files", Op::Push),
        ];
        let operation = suffixes
            .into_iter()
            .find(|(suffix, _)| method.ends_with(suffix))
            .map(|(_, operation)| operation)
            .or_else(|| {
                [
                    "workflow_run",
                    "check_run",
                    "status",
                    "actions_get",
                    "pull_request_read",
                ]
                .iter()
                .any(|kind| method.contains(kind))
                .then_some(Op::View)
            })?;
        let number = ["pullNumber", "pull_number", "number"]
            .iter()
            .find_map(|key| number(&input[key]));
        let repo = input["owner"]
            .as_str()
            .zip(input["repo"].as_str())
            .map(|(owner, repo)| format!("{owner}/{repo}"));
        let branch = input["branch"].as_str().map(str::to_owned);
        Some(Self {
            channel: Channel::Mcp(RemoteCall { operation, number, repo, branch }),
            workdir: None,
        })
    }

    pub(crate) fn workdir(&self) -> Option<&str> {
        self.workdir.as_deref()
    }

    pub(crate) fn observes_checks(&self) -> bool {
        matches!(&self.channel, Channel::Shell(script) if script.check().is_some())
    }

    fn bash(command: &str) -> Option<Self> {
        let commands = segments(command);
        let mut invocations = Vec::new();
        let mut exit_owner = None;
        for (index, words) in commands.iter().enumerate() {
            if let Some(call) = invocation(strip_wrappers(words)) {
                if call.reports_exit && index + 1 == commands.len() {
                    exit_owner = Some(invocations.len());
                }
                invocations.push(call);
            }
        }
        (!invocations.is_empty()).then_some(Self {
            channel: Channel::Shell(Script { invocations, exit_owner }),
            workdir: None,
        })
    }
}

pub(crate) fn target_room(activity: &Value) -> Option<&str> {
    activity["github"]["roomId"].as_str().filter(|room| !room.is_empty())
}

fn invocation(words: &[String]) -> Option<Invocation> {
    let (binary, args) = words.split_first()?;
    let name = binary.rsplit(['/', '\\']).next()?;
    let name = name
        .len()
        .checked_sub(4)
        .filter(|&end| {
            name.get(end..)
                .is_some_and(|ext| ext.eq_ignore_ascii_case(".exe"))
        })
        .map_or(name, |end| &name[..end]);
    match name {
        "git" => {
            let mut args = args.iter();
            let operation = loop {
                let arg = args.next()?.as_str();
                if !arg.starts_with('-') {
                    break arg;
                }
                if matches!(
                    arg,
                    "-C" | "-c" | "--git-dir" | "--work-tree" | "--namespace" | "--exec-path"
                ) {
                    args.next();
                }
            };
            (operation == "push").then(|| Invocation {
                operation: Op::Push,
                target: None,
                repo: None,
                reports_exit: false,
                mutates: !args
                    .any(|arg| matches!(arg.as_str(), "--dry-run" | "-n" | "--delete" | "-d")),
            })
        }
        "gh" => gh_invocation(args.iter().map(String::as_str)),
        _ => None,
    }
}

fn gh_invocation<'a>(mut args: impl Iterator<Item = &'a str>) -> Option<Invocation> {
    let mut repo = None;
    let mut topic = None;
    let mut verb = None;
    let mut tail = Vec::new();
    while let Some(arg) = args.next() {
        match arg {
            "-R" | "--repo" => repo = args.next(),
            "--hostname" => {
                args.next();
            }
            _ if arg.starts_with("--repo=") => repo = Some(&arg[7..]),
            _ if topic.is_none() && !arg.starts_with('-') => topic = Some(arg),
            _ if verb.is_none() && !arg.starts_with('-') => verb = Some(arg),
            _ if verb.is_some() => tail.push(arg),
            _ => {}
        }
    }
    let has_any = |flags: &[&str]| flags.iter().any(|f| tail.contains(f));
    let (operation, mutates, reports_exit) = match (topic?, verb?) {
        ("pr", "create") => (Op::Open, true, false),
        ("pr", "merge") if !has_any(&["--disable-auto"]) => {
            (Op::Merge, !has_any(&["--auto"]), false)
        }
        ("pr", "checks") => (Op::Checks, false, true),
        ("run", "watch") => (Op::Watch, false, has_any(&["--exit-status"])),
        ("run", "view") if !has_any(&["--log", "--log-failed", "--web", "-w"]) => {
            (Op::View, false, false)
        }
        ("release", "create") => (Op::Release, !has_any(&["--draft", "-d"]), false),
        _ => return None,
    };
    let target = matches!(operation, Op::Merge | Op::Checks)
        .then(|| {
            tail.into_iter().find_map(|word| {
                word.trim_start_matches('#')
                    .parse()
                    .ok()
                    .or_else(|| PR_URL.captures(word)?[1].parse().ok())
            })
        })
        .flatten();
    Some(Invocation {
        operation,
        target,
        repo: repo.map(str::to_owned),
        mutates,
        reports_exit,
    })
}

fn number(value: &Value) -> Option<u64> {
    value
        .as_u64()
        .or_else(|| value.as_str()?.parse().ok())
        .filter(|n| *n > 0 && *n <= 9_999_999)
}

fn strip_wrappers(words: &[String]) -> &[String] {
    let mut words = words;
    for _ in 0..12 {
        let Some(word) = words.first().map(String::as_str) else {
            break;
        };
        if word.split_once('=').is_some_and(|(key, _)| {
            !key.is_empty()
                && !key.as_bytes()[0].is_ascii_digit()
                && key.bytes().all(|c| c == b'_' || c.is_ascii_alphanumeric())
        }) || matches!(
            word,
            "sudo"
                | "nohup"
                | "time"
                | "command"
                | "builtin"
                | "exec"
                | "env"
                | "caffeinate"
                | "then"
                | "do"
                | "else"
                | "elif"
                | "if"
                | "while"
                | "until"
                | "!"
        ) {
            words = &words[1..];
        } else if matches!(word, "timeout" | "gtimeout") {
            let count = words[1..]
                .iter()
                .take_while(|word| word.starts_with('-'))
                .count();
            words = &words[(count + 2).min(words.len())..];
        } else {
            break;
        }
    }
    words
}

pub struct Event {
    pub kind: &'static str,
    pub icon: &'static str,
    pub subject: String,
    pub title: String,
    pub url: Option<String>,
    /// Where a push landed, so the CI watcher can follow the workflow runs it starts.
    pub target: Option<PushTarget>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct PushTarget {
    pub repo: Option<String>,
    pub commit: Option<String>,
    pub branch: String,
}

fn pr(action: &str, number: Option<u64>, url: Option<&str>) -> Event {
    let (kind, verb) = if action == "created" {
        ("pr_opened", "Opened")
    } else {
        ("pr_merged", "Merged")
    };
    let subject = number
        .map(|n| format!("PR #{n}"))
        .unwrap_or_else(|| "PR".into());
    Event {
        kind,
        icon: "🎉",
        title: if number.is_some() {
            format!("{verb} {subject}")
        } else {
            format!("{verb} a PR")
        },
        subject,
        url: url
            .and_then(|url| PR_URL.find(url))
            .map(|url| url.as_str().to_owned()),
        target: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn detect(
        command: &str,
        operation: &Value,
        text: &str,
        error: bool,
        branch: &str,
    ) -> Option<Event> {
        let call = Call::bash(command)?;
        super::detect(&call, operation, text, error, ExitSource::Envelope, branch)
    }

    #[test]
    fn terminal_output_distinguishes_completed_checks_and_successful_releases() {
        assert!(
            detect(
                "gh pr checks",
                &Value::Null,
                "lint\tpass\t1m\ntest\tpending\t",
                false,
                ""
            )
            .is_none()
        );
        let failure = detect(
            "gh run view 34 --json conclusion,status,headBranch",
            &Value::Null,
            r#"{"conclusion":"failure","status":"completed","headBranch":"main"}"#,
            false,
            "",
        )
        .unwrap();
        assert_eq!(
            (failure.kind, failure.subject.as_str()),
            ("ci_failed", "main")
        );
        let release = "https://github.com/example/project/releases/tag/v1.0.3";
        assert_eq!(
            detect("gh release create v1.0.3", &Value::Null, release, false, "")
                .unwrap()
                .kind,
            "release"
        );
        assert!(
            detect(
                "gh release create v1.0.3 --draft",
                &Value::Null,
                release,
                false,
                ""
            )
            .is_none()
        );
        let push = "To https://github.com/example/project\n  abc123..def123  main -> main";
        assert_eq!(
            detect("git push origin main", &Value::Null, push, false, "")
                .unwrap()
                .subject,
            "main"
        );
        assert!(
            detect(
                "git push --dry-run origin main",
                &Value::Null,
                push,
                false,
                ""
            )
            .is_none()
        );
    }
    #[test]
    fn pushes_from_powershell_record_the_repository_and_commit_for_the_ci_watcher() {
        let input = serde_json::json!({"command":"if ($true) { & \"C:/Program Files/Git/cmd/git.exe\" push origin main 2>&1 }"});
        let call = Call::of("PowerShell", &input).unwrap();
        let output = "To https://github.com/example/project.git\n   005bb7c..12896bf  main -> main";
        let event =
            super::detect(&call, &Value::Null, output, false, ExitSource::Envelope, "").unwrap();
        assert_eq!(event.kind, "push");
        assert_eq!(
            event.target,
            Some(PushTarget {
                repo: Some("example/project".into()),
                commit: Some("12896bf".into()),
                branch: "main".into(),
            })
        );

        let receipt = serde_json::json!({"push":{"branch":"main"}});
        let ssh = "To github.com:example/project.git\n * [new branch]      main -> main";
        let event = detect("git push -u origin main", &receipt, ssh, false, "").unwrap();
        let target = event.target.unwrap();
        assert_eq!(target.repo.as_deref(), Some("example/project"));
        assert_eq!(target.commit, None);
        let tail = detect(
            "git push origin HEAD:main 2>&1 | tail -1",
            &receipt,
            "   83b5bb7..4b3ab9e  HEAD -> main",
            false,
            "",
        )
        .unwrap()
        .target
        .unwrap();
        assert_eq!((tail.repo, tail.commit.as_deref()), (None, Some("4b3ab9e")));
    }

    #[test]
    fn completion_uses_provider_metadata_not_a_line_inside_stdout() {
        let open = Call::bash("gh pr create").unwrap();
        let link = "https://github.com/example/project/pull/42";
        let meaningful = format!("note from the subprocess\nExit code 1\n{link}");
        assert_eq!(
            super::detect(
                &open,
                &Value::Null,
                &meaningful,
                false,
                ExitSource::Field(Some(0)),
                ""
            )
            .unwrap()
            .subject,
            "PR #42"
        );
        assert!(
            super::detect(
                &open,
                &Value::Null,
                &format!("Exit code 1\n{link}"),
                false,
                ExitSource::Envelope,
                ""
            )
            .is_none()
        );

        let checks = Call::bash("gh pr checks 56").unwrap();
        let running = "Chunk ID: 123abc\r\nWall time: 0.3 seconds\r\nProcess still running with session ID 56\r\nOutput:\r\n";
        assert!(
            super::detect(
                &checks,
                &Value::Null,
                running,
                false,
                ExitSource::Envelope,
                "main"
            )
            .is_none()
        );
        let waiting = "Chunk ID: 123abc\r\nWall time: 0.3 seconds\r\nProcess exited with code 8\r\nFinal output:\r\n";
        assert!(
            super::detect(
                &checks,
                &Value::Null,
                waiting,
                false,
                ExitSource::Envelope,
                "main"
            )
            .is_none()
        );
        let legacy = "Chunk ID: 123abc\nWall time: 0.3 seconds\nProcess exited with code 8\nOriginal token count: 4\nOutput:\n";
        // An empty output marker is still part of the outer envelope.
        assert!(
            super::detect(
                &checks,
                &Value::Null,
                legacy,
                false,
                ExitSource::Envelope,
                "main"
            )
            .is_none()
        );
        let report =
            "Chunk ID: 123abc\nWall time: 0.3 seconds\nProcess exited with code 1\nOutput:\n";
        assert_eq!(
            super::detect(
                &checks,
                &Value::Null,
                report,
                false,
                ExitSource::Envelope,
                "main"
            )
            .unwrap()
            .kind,
            "ci_failed"
        );
        assert!(
            super::detect(
                &checks,
                &Value::Null,
                "Exit code 130",
                false,
                ExitSource::Envelope,
                "main"
            )
            .is_none()
        );
    }

    #[test]
    fn known_wait_and_failure_are_not_replaced_by_a_green_exit() {
        let watch = Call::bash("gh run watch --exit-status").unwrap();
        let pending = "* main Build \u{b7} 34";
        let mixed = format!("\u{2713} main Build \u{b7} 33\n{pending}");
        assert!(
            super::detect(
                &watch,
                &Value::Null,
                &mixed,
                false,
                ExitSource::Field(Some(0)),
                ""
            )
            .is_none()
        );
        let checks = Call::bash("gh pr checks 13").unwrap();
        let output = r#"[{"bucket":"pending"},{"bucket":"fail"},{"bucket":"pass"}]"#;
        let failure = super::detect(
            &checks,
            &Value::Null,
            output,
            false,
            ExitSource::Field(Some(0)),
            "main",
        )
        .unwrap();
        assert_eq!(
            (failure.kind, failure.subject.as_str()),
            ("ci_failed", "PR #13")
        );
        let piped = Call::bash("gh run watch --exit-status | cat").unwrap();
        assert!(
            super::detect(
                &piped,
                &Value::Null,
                "",
                false,
                ExitSource::Field(Some(0)),
                "main"
            )
            .is_none()
        );
    }
    #[test]
    fn flags_and_targets_belong_to_individual_invocations() {
        let text =
            "To github.com:example/project\n + abc123...def456  old -> trunk (forced update)";
        let dry_and_real = "git push --dry-run origin trial; git push origin trunk";
        assert_eq!(
            detect(dry_and_real, &Value::Null, text, false, "")
                .unwrap()
                .subject,
            "trunk"
        );
        assert!(
            detect(
                "git push --delete origin trial",
                &Value::Null,
                text,
                false,
                ""
            )
            .is_none()
        );

        let result = serde_json::json!({"pr":{"number":19,"action":"merged"}});
        let created = "https://github.com/example/project/pull/42";
        let event = detect(
            "gh pr create; gh pr merge 19 --auto",
            &result,
            created,
            false,
            "",
        )
        .unwrap();
        assert_eq!(
            (event.kind, event.subject.as_str()),
            ("pr_opened", "PR #42")
        );

        let report = "Process exited with code 1\n";
        let check = detect(
            "gh pr checks 56; gh -R example/other pr checks 58",
            &Value::Null,
            report,
            true,
            "main",
        )
        .unwrap();
        assert_eq!(check.subject, "PR #58");
    }
}

fn push(branch: &str) -> Event {
    let branch = branch
        .trim_start_matches("refs/heads/")
        .trim_start_matches("origin/");
    let subject = clean(branch, 28);
    let title = if subject.is_empty() {
        "Pushed commits to GitHub".to_owned()
    } else {
        format!("Pushed commits to {subject}")
    };
    Event {
        kind: "push",
        icon: "🚀",
        subject,
        title,
        url: None,
        target: (!branch.is_empty()).then(|| PushTarget {
            branch: clean(branch, 200),
            ..PushTarget::default()
        }),
    }
}

fn ci(passed: bool, subject: &str) -> Event {
    let (kind, icon, title) = if passed {
        ("ci_passed", "✅", "CI passed")
    } else {
        ("ci_failed", "🚨", "CI failed")
    };
    let subject = clean(subject, 28);
    let title = if subject.is_empty() {
        title.to_owned()
    } else {
        format!("{title}: {subject}")
    };
    Event {
        kind,
        icon,
        subject,
        title,
        url: None,
        target: None,
    }
}

/// A paginated Codex item has a dedicated field even when the code is missing.
#[derive(Clone, Copy)]
pub(crate) enum ExitSource {
    Envelope,
    Field(Option<i64>),
}

/// Result metadata belongs to the provider's envelope, not to the command's stdout.
struct Completion<'a> {
    text: &'a str,
    exit: Option<i64>,
    failed: bool,
    running: bool,
    implicit_exit: bool,
}

impl<'a> Completion<'a> {
    fn from_transcript(text: &'a str, failed: bool, source: ExitSource) -> Self {
        let text = text.trim_start();
        if let ExitSource::Field(exit) = source {
            return Self {
                text: text.trim_end(),
                exit,
                failed: failed || exit.is_some_and(|code| code != 0),
                running: false,
                implicit_exit: false,
            };
        }
        let (first, rest) = text.split_once('\n').unwrap_or((text, ""));
        let direct = reported_exit(first);
        let (text, exit, running, implicit_exit) = if let Some(result) = CommandOutput::read(text) {
            match result.process {
                Process::Exited(code) => (result.body, Some(code), false, false),
                Process::Running(_) => (result.body, None, true, false),
                Process::Unknown => (result.body, None, false, false),
            }
        } else if let Some(code) = direct {
            let output = rest
                .lines()
                .find(|line| matches!(*line, "Output:" | "Final output:"))
                .and_then(|header| rest.split_once(header))
                .map_or(rest, |(_, output)| output.trim_start());
            (output, Some(code), false, false)
        } else {
            (text, None, false, true)
        };
        Self {
            text: text.trim_end(),
            exit,
            failed: failed || exit.is_some_and(|code| code != 0),
            running,
            implicit_exit,
        }
    }
}

fn reported_exit(line: &str) -> Option<i64> {
    let line = line.trim();
    let value = line
        .strip_prefix("Exit code ")
        .or_else(|| line.strip_prefix("Process exited with code "))?;
    value.trim().parse().ok()
}

struct ShellReceipt<'a> {
    script: &'a Script,
    result: Completion<'a>,
    receipt: &'a Value,
    branch: &'a str,
}

impl ShellReceipt<'_> {
    fn pull_request(
        call: &Invocation,
        action: &str,
        number: Option<u64>,
        link: Option<&str>,
    ) -> Event {
        let mut event = pr(action, number.or(call.target), link);
        event.url = event
            .url
            .or_else(|| call.repo.as_deref().map(|repo| clean(repo, 300)));
        event
    }

    fn from_metadata(&self) -> Option<Event> {
        let mutation = match self.receipt.pointer("/pr/action").and_then(Value::as_str) {
            Some("created") => self.script.mutation(Op::Open).map(|call| (call, "created")),
            Some("merged") => self.script.mutation(Op::Merge).map(|call| (call, "merged")),
            _ => None,
        };
        if let Some((call, action)) = mutation {
            let number = self.receipt.pointer("/pr/number").and_then(number);
            let link = self.receipt.pointer("/pr/url").and_then(Value::as_str);
            return Some(Self::pull_request(call, action, number, link));
        }
        self.script.mutation(Op::Push)?;
        let receipt = self.receipt.get("push")?.as_object()?;
        Some(push(
            receipt
                .get("branch")
                .and_then(Value::as_str)
                .unwrap_or_default(),
        ))
    }

    fn from_output(&self) -> Option<Event> {
        let text = self.result.text;
        if let Some(call) = self.script.mutation(Op::Merge)
            && !merge_rejected(text)
        {
            return Some(Self::pull_request(call, "merged", None, None));
        }
        if self.script.mutation(Op::Open).is_some()
            && !text.to_ascii_lowercase().contains("already exists")
            && let Some(link) = PR_URL.captures_iter(text).last()
        {
            return Some(pr(
                "created",
                link[1].parse().ok(),
                Some(link.get(0)?.as_str()),
            ));
        }
        if self.script.mutation(Op::Release).is_some()
            && let Some(link) = RELEASE_URL.captures(text)
            && !link[1].starts_with("untagged-")
        {
            let tag = clean(&link[1], 28);
            return Some(Event {
                kind: "release",
                icon: "\u{1f389}",
                title: format!("Published release {tag}"),
                subject: tag,
                url: Some(link.get(0)?.as_str().to_owned()),
                target: None,
            });
        }
        None
    }

    fn check(&self) -> Option<Event> {
        let (index, call) = self.script.check()?;
        let checks = call.operation == Op::Checks;
        let pr = call.target.filter(|_| checks).map(|id| format!("PR #{id}"));
        let subject = pr.as_deref().unwrap_or(self.branch);
        match checks::read(self.result.text, checks, subject) {
            checks::Reading::Known(event) => Some(event),
            checks::Reading::Unfinished => None,
            checks::Reading::Missing if self.script.exit_owner == Some(index) => {
                let code = self
                    .result
                    .exit
                    .or_else(|| (!self.result.failed && self.result.implicit_exit).then_some(0))?;
                if code == 0 && self.result.failed {
                    return None;
                }
                self.script.exit_code(code, self.branch)
            }
            checks::Reading::Missing => None,
        }
    }

    fn confirmed_push(&self) -> Option<Event> {
        self.script.mutation(Op::Push)?;
        let text = self.result.text;
        if ["[rejected]", "[remote rejected]", "failed to push", "! ["]
            .into_iter()
            .any(|marker| text.contains(marker))
        {
            return None;
        }
        // A later command can fail after git has already reported a ref update.
        let mut lines = text.lines();
        lines.find(|line| line.starts_with("To ") && !line[3..].trim().is_empty())?;
        lines.find_map(pushed_ref).map(|(_, branch)| push(branch))
    }

    fn interpret(&self) -> Option<Event> {
        if self.result.running {
            return None;
        }
        if !self.result.failed
            && let Some(event) = self.from_metadata().or_else(|| self.from_output())
        {
            return Some(locate_push(event, self.result.text));
        }
        self.check()
            .or_else(|| self.confirmed_push())
            .map(|event| locate_push(event, self.result.text))
    }
}

static PUSH_REMOTE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^To\s+(?:https://|ssh://)?(?:[\w.-]+@)?github\.com[:/]([\w.-]+)/([\w.-]+?)(?:\.git)?/?\s*$")
        .unwrap()
});

/// Read the GitHub repository and the pushed commit from git's own report.
fn locate_push(mut event: Event, text: &str) -> Event {
    let Some(target) = event.target.as_mut().filter(|_| event.kind == "push") else {
        return event;
    };
    let mut remote = None;
    for line in text.lines() {
        if let Some(found) = PUSH_REMOTE.captures(line.trim()) {
            remote = Some(format!("{}/{}", &found[1], &found[2]));
        } else if let Some((commit, branch)) = pushed_ref(line)
            && branch.trim_start_matches("refs/heads/") == target.branch
        {
            target.commit = commit.map(str::to_owned);
            target.repo = remote.clone();
        }
    }
    if target.repo.is_none() {
        target.repo = remote;
    }
    event
}

/// Returns the new commit, when git printed one, and the destination ref.
fn pushed_ref(line: &str) -> Option<(Option<&str>, &str)> {
    let line = line.trim();
    let line = line.strip_prefix(['+', '*']).unwrap_or(line).trim_start();
    let mut commit = None;
    let refs = if let Some(refs) = line.strip_prefix("[new branch]") {
        refs
    } else {
        let (change, refs) = line.split_once(char::is_whitespace)?;
        let (old, new) = change.split_once("..")?;
        let is_commit = |part: &str| {
            (4..=40).contains(&part.len())
                && part
                    .bytes()
                    .all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
        };
        let new = new.strip_prefix('.').unwrap_or(new);
        if !is_commit(old) || !is_commit(new) {
            return None;
        }
        commit = Some(new);
        refs
    };
    let mut fields = refs.split_whitespace();
    fields.next()?;
    if fields.next()? != "->" {
        return None;
    }
    Some((commit, fields.next()?))
}

fn merge_rejected(text: &str) -> bool {
    let status_line = text.lines().any(|line| {
        let line = line.trim_start();
        let http = line
            .split_once("HTTP ")
            .and_then(|(_, tail)| tail.split_whitespace().next());
        line.starts_with("X ")
            || line.contains("GraphQL:")
            || http.is_some_and(|code| {
                code.len() == 3
                    && code
                        .parse::<u16>()
                        .is_ok_and(|code| (400..600).contains(&code))
            })
    });
    let text = text.to_ascii_lowercase();
    status_line
        || [
            "not mergeable",
            "merge conflict",
            "failed to",
            "could not",
            "cannot be merged",
            "permission denied",
            "required status check",
            "already merged",
            "will be automatically merged",
            "auto-merge",
        ]
        .iter()
        .any(|phrase| text.contains(phrase))
}

fn mcp_receipt(call: &RemoteCall, text: &str, branch: &str) -> Option<Event> {
    let body: Value = serde_json::from_str(text).unwrap_or_default();
    let pr_name = call.number.map(|id| format!("PR #{id}"));
    let mut event = match call.operation {
        Op::Open => {
            let link = PR_URL.captures(text);
            let number = link
                .as_ref()
                .and_then(|url| url[1].parse().ok())
                .or_else(|| number(&body["number"]))?;
            pr(
                "created",
                Some(number),
                link.and_then(|m| m.get(0)).map(|m| m.as_str()),
            )
        }
        Op::Merge
            if body["merged"] == true
                || body.is_null()
                    && text.to_ascii_lowercase().contains("merged")
                    && !merge_rejected(text) =>
        {
            pr("merged", call.number, None)
        }
        Op::Push => {
            let mut event = push(call.branch.as_deref().unwrap_or_default());
            if let Some(target) = &mut event.target {
                target.repo = call.repo.clone();
                target.commit = body["commit"]["sha"]
                    .as_str()
                    .or_else(|| body["sha"].as_str())
                    .map(str::to_owned);
            }
            event
        }
        Op::View => checks::structured(&body, pr_name.as_deref().unwrap_or(branch)).event()?,
        _ => return None,
    };
    event.url = event
        .url
        .or_else(|| call.repo.as_deref().map(|repo| clean(repo, 300)));
    Some(event)
}

pub(crate) fn detect(
    call: &Call,
    operation: &Value,
    text: &str,
    error: bool,
    exit: ExitSource,
    branch: &str,
) -> Option<Event> {
    match &call.channel {
        Channel::Mcp(remote) => (!error)
            .then(|| mcp_receipt(remote, text, branch))
            .flatten(),
        Channel::Shell(script) => ShellReceipt {
            script,
            result: Completion::from_transcript(text, error, exit),
            receipt: operation,
            branch,
        }
        .interpret(),
    }
}

pub fn notification(call: &Call, status: &str, summary: &str, branch: &str) -> Option<Event> {
    let Channel::Shell(script) = &call.channel else {
        return None;
    };
    let outcome = crate::sources::shell_outcome(false, status, summary)?;
    let code = match outcome {
        "ok" => 0,
        "failed" => 1,
        _ => return None,
    };
    let exit = exit_status_text(summary)
        .and_then(|code| code.parse().ok())
        .unwrap_or(code);
    script.exit_code(exit, branch)
}
