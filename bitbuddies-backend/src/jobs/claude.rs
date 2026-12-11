use super::{
    escape,
    files::{Upload, bridge_uploads, prepare},
    process::{child, run},
};
use crate::office::display_path;
use crate::{codex_workspace::{self, ModelSelection}, team::{self, SessionTeam}};
use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::io::AsyncReadExt;
use tokio::process::Command;

pub(super) fn absolute(path: &str, bridge: bool) -> bool {
    Path::new(path).is_absolute()
        || (bridge
            && (path.starts_with('/')
                || matches!(path.as_bytes(), [drive, b':', b'/' | b'\\', ..] if drive.is_ascii_alphabetic())))
}

fn folder(value: &Value) -> Option<&str> {
    value["folder"]
        .as_str()
        .filter(|path| path.len() <= 4096 && !path.contains('\0'))
}

fn prompt(value: &Value) -> Option<String> {
    let text = value["prompt"].as_str().unwrap_or_default().trim_end();
    (text.len() <= 8000 && !text.contains('\0')).then(|| text.to_owned())
}

pub(super) struct Target {
    pub folder: PathBuf,
    pub(super) prompt: String,
}

impl Target {
    pub fn from_request(value: &Value, bridge: bool) -> Option<Self> {
        let folder = folder(value)
            .filter(|path| absolute(path, bridge))
            .map(PathBuf::from)?;
        let folder = if bridge {
            folder
        } else {
            checked_folder(&folder)?
        };
        Some(Self {
            folder,
            prompt: prompt(value)?,
        })
    }

    pub fn display_folder(&self) -> String {
        display_path(&self.folder)
    }
}

fn checked_folder(path: &Path) -> Option<PathBuf> {
    path.canonicalize().ok().filter(|path| path.is_dir())
}

pub(super) struct Launch {
    pub target: Target,
    pub attachments: Vec<Upload>,
    pub in_office: bool,
    pub settings: Option<ModelSelection>,
    pub team: Option<SessionTeam>,
}

pub(super) struct Opened {
    pub how: &'static str,
    pub note: Option<String>,
    pub job_id: Option<String>,
}

impl Opened {
    pub fn fields(&self) -> Value {
        let mut value = json!({"how":self.how});
        if let Some(note) = &self.note {
            value["note"] = json!(note);
        }
        if let Some(id) = &self.job_id {
            value["jobId"] = json!(id);
        }
        value
    }
}

#[derive(Clone, Copy)]
pub(super) enum BackgroundCheck {
    ExitStatus,
    Receipt,
}

enum Background {
    Started(Option<String>),
    Untrusted,
    Failed,
}

pub(crate) fn valid_job_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 128
        && id.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
}

impl Launch {
    pub fn handoff(&self, id: String) -> Value {
        let files: Vec<_> = self.attachments.iter().map(Upload::handoff).collect();
        let mut job = json!({"id":id,"folder":self.target.display_folder(),"prompt":self.target.prompt,"files":files,"inOffice":self.in_office});
        if let Some(settings) = &self.settings { job["settings"] = json!(settings); }
        if let Some(team) = &self.team { job["team"] = json!(team); }
        job
    }

    pub async fn run(
        self,
        bin: Option<&Path>,
        root: &Path,
        check: BackgroundCheck,
    ) -> Result<Opened, &'static str> {
        self.dispatch(bin, root, check, background, open_app).await
    }

    async fn dispatch<F: Future<Output = Background>, G: Future<Output = bool>>(
        self,
        bin: Option<&Path>,
        root: &Path,
        check: BackgroundCheck,
        run_cli: impl FnOnce(Command, BackgroundCheck) -> F,
        open: impl FnOnce(String) -> G,
    ) -> Result<Opened, &'static str> {
        let Self {
            target,
            attachments,
            in_office,
            settings,
            team,
        } = self;
        if !in_office && (settings.is_some() || team.is_some()) { return Err(team::UNAVAILABLE); }
        if in_office && bin.is_none() {
            return Err("Claude Code CLI unavailable");
        }
        let check = if in_office { BackgroundCheck::Receipt } else { check };
        let Target { folder, prompt } = target;
        let prompt =
            prepare(root, prompt, attachments).map_err(|_| "could not save attachments")?;
        if let Some(bin) = bin {
            match run_cli(background_command_with(bin, &folder, &prompt, settings.as_ref(), team.as_ref())?, check).await {
                Background::Started(job_id) => return Ok(Opened { how: "cli", note: None, job_id }),
                Background::Untrusted if in_office => return Err("claude workspace not trusted"),
                Background::Failed if in_office => return Err("claude background launch not confirmed"),
                _ => {}
            }
        }
        // Build the registered app URI on the machine that owns the folder and files.
        let uri = format!(
            "claude://code/new?folder={}&q={}&source=bitbuddies",
            escape(&display_path(&folder)),
            escape(&prompt)
        );
        if !open(uri).await {
            return Err("could not open the Claude app");
        }
        let note = (bin.is_some() && matches!(check, BackgroundCheck::Receipt))
            .then(|| "Claude Code did not start the session in the background.".into());
        Ok(Opened { how: "app", note, job_id: None })
    }
}

pub(crate) async fn launch_host(
    bin: Option<&Path>,
    root: &Path,
    job: &Value,
) -> Result<Value, &'static str> {
    let folder = folder(job)
        .map(Path::new)
        .filter(|path| path.is_absolute())
        .and_then(checked_folder)
        .ok_or("folder not found on this computer")?;
    let target = Target {
        folder,
        prompt: prompt(job).ok_or("invalid request")?,
    };
    let attachments = bridge_uploads(job.get("files"))?;
    let settings = ModelSelection::parse(job.get("settings")).map_err(|_| "invalid model or effort")?;
    let team = team::job(job, team::Engine::Claude)?;
    Ok(Launch {
        target,
        attachments,
        in_office: job["inOffice"] == true,
        settings,
        team,
    }
    .run(bin, root, BackgroundCheck::Receipt)
    .await?
    .fields())
}

pub(super) async fn start_for_images(bin: &Path, folder: &Path, prompt: &str,
    settings: Option<&ModelSelection>, team: Option<&SessionTeam>) -> Result<String, &'static str> {
    let folder = checked_folder(folder).ok_or("folder not found on this computer")?;
    let mut command = named_background(bin, &folder, prompt);
    configure_background(&mut command, settings, team)?;
    match background(command, BackgroundCheck::Receipt).await {
        Background::Started(Some(id)) => Ok(id),
        Background::Untrusted => Err("claude workspace not trusted"),
        _ => Err("claude background launch not confirmed"),
    }
}

fn named_background(bin: &Path, folder: &Path, title: &str) -> Command {
    let label = title
        .lines()
        .find(|line| !line.trim().is_empty())
        .unwrap_or("New agent");
    let name = format!("BitBuddies: {}", label.chars().take(48).collect::<String>());
    let mut command = child(bin);
    command
        .current_dir(display_path(folder))
        .args(["--bg", "-n", &name]);
    command
}

fn configure_background(command: &mut Command, settings: Option<&ModelSelection>, team: Option<&SessionTeam>) -> Result<(), &'static str> {
    if let Some(settings) = settings {
        command.args(codex_workspace::claude_pilot::selection_args(settings).ok_or("invalid model or effort")?);
    }
    if let Some(team) = team {
        if !team.valid(team::Engine::Claude) { return Err(team::UNAVAILABLE); }
        command.args(["--agents", &team.claude_agents().to_string(), "--append-system-prompt", &team.instructions()]);
    }
    Ok(())
}

fn background_command_with(bin: &Path, folder: &Path, prompt: &str,
    settings: Option<&ModelSelection>, team: Option<&SessionTeam>) -> Result<Command, &'static str> {
    let mut command = named_background(bin, folder, prompt);
    configure_background(&mut command, settings, team)?;
    if !prompt.trim().is_empty() {
        command.args(["--", prompt]);
    }
    Ok(command)
}

async fn background(mut command: Command, check: BackgroundCheck) -> Background {
    let deadline = Duration::from_secs(30);
    if matches!(check, BackgroundCheck::ExitStatus) {
        return if run(command, deadline).await { Background::Started(None) } else { Background::Failed };
    }
    let Ok(mut process) = command.stdout(Stdio::piped()).stderr(Stdio::piped()).spawn() else {
        return Background::Failed;
    };
    let (Some(stdout), Some(stderr)) = (process.stdout.take(), process.stderr.take()) else {
        return Background::Failed;
    };
    match tokio::time::timeout(deadline, async {
        let (out, err) = tokio::try_join!(read_launch_output(stdout), read_launch_output(stderr))?;
        let exited = process.wait().await?.success();
        Ok::<_, std::io::Error>(launch_result(exited, &out, &err))
    }).await {
        Ok(Ok(result)) => result,
        _ => Background::Failed,
    }
}

async fn read_launch_output(source: impl tokio::io::AsyncRead + Unpin) -> std::io::Result<Vec<u8>> {
    const LIMIT: u64 = 1024 * 1024;
    let mut output = Vec::new();
    source.take(LIMIT + 1).read_to_end(&mut output).await?;
    if output.len() as u64 > LIMIT {
        return Err(std::io::Error::other("Claude launcher output exceeded its limit"));
    }
    Ok(output)
}

fn launch_result(success: bool, stdout: &[u8], stderr: &[u8]) -> Background {
    for output in [stdout, stderr] {
        let text = String::from_utf8_lossy(output);
        if !success && text.lines().any(|line| line.trim_start().starts_with("Workspace not trusted.")) {
            return Background::Untrusted;
        }
        if success
            && let Some(id) = text.lines().find_map(|line| {
                line.trim_start().strip_prefix("backgrounded")?
                    .trim_start().strip_prefix('·')?
                    .split_whitespace().next().filter(|id| valid_job_id(id))
            })
        {
            return Background::Started(Some(id.to_owned()));
        }
    }
    Background::Failed
}

#[cfg(windows)]
async fn open_app(uri: String) -> bool {
    use std::{ffi::OsStr, os::windows::ffi::OsStrExt, ptr::null_mut};
    use windows_sys::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};
    tokio::task::spawn_blocking(move || {
        let uri: Vec<_> = OsStr::new(&uri).encode_wide().chain([0]).collect();
        // A fixed protocol and encoded arguments, never a shell command.
        unsafe {
            ShellExecuteW(
                null_mut(),
                null_mut(),
                uri.as_ptr(),
                null_mut(),
                null_mut(),
                SW_SHOWNORMAL,
            ) as usize
                > 32
        }
    })
    .await
    .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::Fixture;

    #[tokio::test]
    async fn fallback_opens_the_chosen_folder_with_the_same_prepared_files() {
        let fixture = Fixture::new();
        let folder = fixture.root.join("Chosen project & notes");
        std::fs::create_dir(&folder).unwrap();
        let root = fixture.root.join("attachments");
        let missing_cli = fixture.root.join("missing-claude.exe");
        let request = json!({"folder":folder,"prompt":"--draft & notes"});
        let target = Target::from_request(&request, false).unwrap();
        let expected = target.display_folder();
        let attachments = bridge_uploads(Some(&json!([
            {"name":"../Sample.txt","data":"Zmlyc3Q="},
            {"name":"sample.txt","data":"c2Vjb25k"}
        ])))
        .unwrap();
        let result = Launch {
            target,
            attachments,
            in_office: false, settings: None, team: None,
        }
        .dispatch(
            Some(&missing_cli),
            &root,
            BackgroundCheck::Receipt,
            background,
            |uri| {
                // The prepared prompt uses the canonical path, even when TEMP is an alias.
                let batch = std::fs::read_dir(root.canonicalize().unwrap())
                    .unwrap()
                    .next()
                    .unwrap()
                    .unwrap()
                    .path();
                let first = batch.join("Sample.txt");
                let second = batch.join("2-sample.txt");
                assert_eq!(std::fs::read(&first).unwrap(), b"first");
                assert_eq!(std::fs::read(&second).unwrap(), b"second");
                assert!(uri.starts_with(&format!(
                    "claude://code/new?folder={}&q=--draft%20%26%20notes",
                    escape(&expected)
                )));
                assert!(
                    uri.find(&escape(&display_path(&first))).unwrap()
                        < uri.find(&escape(&display_path(&second))).unwrap()
                );
                assert!(uri.ends_with("&source=bitbuddies"));
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    assert_eq!(
                        batch.metadata().unwrap().permissions().mode() & 0o777,
                        0o700
                    );
                    assert_eq!(
                        first.metadata().unwrap().permissions().mode() & 0o777,
                        0o600
                    );
                }
                std::future::ready(true)
            },
        )
        .await
        .unwrap();
        assert_eq!(result.how, "app");
        assert!(result.note.is_some());
        assert!(matches!(launch_result(true, "backgrounded · fake-id · test".as_bytes(), b""), Background::Started(Some(id)) if id == "fake-id"));
        assert!(matches!(launch_result(true, b"backgrounded without a receipt", b""), Background::Failed));
    }

    #[tokio::test]
    async fn a_failed_attachment_batch_never_reaches_a_provider() {
        let fixture = Fixture::new();
        let root = fixture.root.join("not-a-directory");
        std::fs::write(&root, b"synthetic test").unwrap();
        let request = json!({"folder":fixture.root});
        let target = Target::from_request(&request, false).unwrap();
        let attachments =
            bridge_uploads(Some(&json!([{"name":"report.txt","data":"dGVzdA=="}]))).unwrap();
        let outcome = Launch {
            target,
            attachments,
            in_office: false, settings: None, team: None,
        }
        .dispatch(
            None,
            &root,
            BackgroundCheck::ExitStatus,
            background,
            |_| async {
                panic!("must not open the app if preparation fails");
            },
        )
        .await;
        assert_eq!(outcome.err(), Some("could not save attachments"));
    }

    #[tokio::test]
    async fn local_launch_passes_a_single_prompt_and_the_selected_folder_to_claude() {
        let fixture = Fixture::new();
        let chosen = fixture.root.join("Chosen project");
        std::fs::create_dir(&chosen).unwrap();
        let target =
            Target::from_request(&json!({"folder":chosen,"prompt":"--draft"}), false).unwrap();
        let expected = target.display_folder();
        let attachments =
            bridge_uploads(Some(&json!([{"name":"note.txt","data":"dGVzdA=="}]))).unwrap();
        let bin = fixture.root.join("fake-claude.exe");
        let result = Launch {
            target,
            attachments,
            in_office: false, settings: None, team: None,
        }
        .dispatch(
            Some(&bin),
            &fixture.root.join("attachments"),
            BackgroundCheck::ExitStatus,
            |command, check| {
                assert!(matches!(check, BackgroundCheck::ExitStatus));
                let command = command.as_std();
                assert_eq!(command.get_program(), bin.as_os_str());
                assert_eq!(command.get_current_dir(), Some(Path::new(&expected)));
                let args: Vec<_> = command
                    .get_args()
                    .map(|arg| arg.to_str().unwrap())
                    .collect();
                assert_eq!(&args[..4], ["--bg", "-n", "BitBuddies: --draft", "--"]);
                assert_eq!(args.len(), 5);
                let (text, prepared) = args[4].split_once("\n- ").unwrap();
                assert!(text.starts_with("--draft\n\nAttachments from BitBuddies"));
                assert_eq!(std::fs::read(prepared).unwrap(), b"test");
                std::future::ready(Background::Started(None))
            },
            |_| async { panic!("a successful CLI launch must not fall back to the app") },
        )
        .await
        .unwrap();
        assert_eq!(result.how, "cli");
    }

    #[tokio::test]
    async fn an_untrusted_office_launch_never_opens_the_desktop_app() {
        let fixture = Fixture::new();
        let launch = Launch {
            target: Target::from_request(&json!({"folder":fixture.root,"prompt":"Keep this draft"}), false).unwrap(),
            attachments: vec![],
            in_office: true, settings: None, team: None,
        };
        assert_eq!(launch.handoff("job".into())["inOffice"], true);
        let outcome = launch.dispatch(
            Some(Path::new("claude")), &fixture.root, BackgroundCheck::ExitStatus,
            |_, check| {
                assert!(matches!(check, BackgroundCheck::Receipt));
                std::future::ready(launch_result(false, b"", b"Workspace not trusted. Run Claude in this directory."))
            },
            |_| async { panic!("do not forward an office prompt to the desktop app") },
        ).await;
        assert_eq!(outcome.err(), Some("claude workspace not trusted"));
    }
}

#[cfg(not(windows))]
async fn open_app(uri: String) -> bool {
    let program = if cfg!(target_os = "macos") {
        "/usr/bin/open"
    } else {
        "/usr/bin/xdg-open"
    };
    let mut command = child(Path::new(program));
    command.arg(uri);
    run(command, Duration::from_secs(10)).await
}
