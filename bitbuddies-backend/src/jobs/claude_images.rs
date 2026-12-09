//! Paste staged images into Claude Code's own prompt, in the chosen background session.
use crate::{messages::images::Image, office::{display_path, unique_id}};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use portable_pty::{CommandBuilder, PtySize, native_pty_system};
use serde_json::Value;
use std::{
    fs, io::{BufRead, BufReader, Read, Seek, SeekFrom, Write}, path::{Path, PathBuf}, process::Stdio,
    sync::{Arc, Mutex, mpsc}, time::{Duration, Instant},
};

const ROWS: u16 = 40;
const COLS: u16 = 120;
const TIMEOUT: Duration = Duration::from_secs(22);
pub(super) const BUSY: &str = "Wait for an empty Claude Code prompt before sending images.";
const UNAVAILABLE: &str = "Could not attach the images to this Claude Code session.";
const UNCONFIRMED: &str = "Claude Code did not confirm the image message. Check the conversation before resending.";

pub(crate) fn valid_text(text: &str) -> bool {
    !text.chars().any(|ch| ch.is_control() && !matches!(ch, '\n' | '\r' | '\t'))
}

pub(super) fn supported() -> bool {
    cfg!(any(windows, target_os = "linux", target_os = "macos"))
}

pub(crate) fn native_job_id(id: &str) -> bool {
    id.len() == 8 && id.bytes().all(|byte| byte.is_ascii_hexdigit())
}

#[derive(Clone, Debug)]
pub(super) struct Target {
    pub job: String,
    pub session: Option<String>,
}

fn session<'a>(rows: &'a Value, target: &Target) -> Option<&'a Value> {
    let mut matching = rows.as_array()?.iter().filter(|row| row["kind"] == "background" && row["id"] == target.job
            && row["sessionId"].as_str().is_some_and(|id| {
                crate::codex_workspace::valid_thread(id) && target.session.as_deref().is_none_or(|session| session == id)
            }));
    let first = matching.next()?;
    matching.next().is_none().then_some(first)
}

async fn confirm(bin: &Path, target: &Target) -> Option<Transcript> {
    if !native_job_id(&target.job) { return None; }
    let deadline = Instant::now() + Duration::from_secs(7);
    loop {
        let output = tokio::time::timeout(Duration::from_secs(3), super::process::child(bin)
            .args(["agents", "--json"]).stdin(Stdio::null()).stderr(Stdio::null()).output()).await;
        if let Ok(Ok(output)) = output && output.status.success()
            && let Ok(rows) = serde_json::from_slice::<Value>(&output.stdout)
            && let Some(row) = session(&rows, target) {
            return Transcript::for_session(row["cwd"].as_str()?, row["sessionId"].as_str()?);
        }
        if Instant::now() >= deadline { return None; }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
}

struct Transcript {
    projects: PathBuf,
    folder: String,
    id: String,
}

impl Transcript {
    fn for_session(cwd: &str, id: &str) -> Option<Self> {
        let home = crate::host_hooks::home()?;
        let profile = std::env::var("CLAUDE_CONFIG_DIR").ok()
            .and_then(|value| crate::host_hooks::absolute_path(value.split(',').next()?.trim(), &home))
            .unwrap_or_else(|| home.join(".claude"));
        let folder = cwd.chars().map(|ch| if ch.is_ascii_alphanumeric() { ch } else { '-' }).collect();
        Some(Self { projects: profile.join("projects"), folder, id: id.into() })
    }

    fn path(&self) -> Option<PathBuf> {
        let root = self.projects.canonicalize().ok()?;
        let name = format!("{}.jsonl", self.id);
        let checked = |dir: &Path| {
            let file = dir.join(&name);
            let canonical = file.canonicalize().ok()?;
            (canonical.starts_with(&root) && canonical == file && canonical.is_file()).then_some(canonical)
        };
        if let Some(file) = checked(&root.join(&self.folder)) { return Some(file); }
        // Claude can sanitize long and non-ASCII project paths differently. Match only the exact
        // session basename, at one level in the same profile, without walking linked directories.
        let mut matches = fs::read_dir(&root).ok()?.take(4096).flatten()
            .filter(|dir| dir.file_type().is_ok_and(|kind| kind.is_dir()))
            .filter_map(|dir| checked(&dir.path()));
        let file = matches.next()?;
        matches.next().is_none().then_some(file)
    }

    fn receipt(&self, path: &Path, offset: u64, count: usize, text: &str) -> bool {
        let Ok(mut file) = fs::File::open(path) else { return false };
        if file.seek(SeekFrom::Start(offset)).is_err() { return false; }
        let mut lines = BufReader::new(file.take((crate::messages::BODY_LIMIT + 1_048_576) as u64));
        let mut line = Vec::new();
        while lines.read_until(b'\n', &mut line).is_ok_and(|n| n > 0) {
            let matched = line.windows(7).any(|word| word == b"\"image\"")
                && serde_json::from_slice::<Value>(&line).is_ok_and(|row| native_user(&row, &self.id, count, text));
            if matched { return true; }
            line.clear();
        }
        false
    }
}

fn native_user(row: &Value, session: &str, count: usize, text: &str) -> bool {
    row["type"] == "user" && row["sessionId"] == session && row["isMeta"] != true && row["isSidechain"] != true
        && row["message"]["content"].as_array().is_some_and(|blocks| {
            blocks.iter().filter(|block| block["type"] == "image" && block["source"]["type"] == "base64").count() == count
                && (text.is_empty() || blocks.iter().any(|block| block["text"].as_str().is_some_and(|body| body.contains(text))))
        })
}

struct Staged {
    dir: PathBuf,
    paths: Vec<String>,
}

impl Staged {
    fn new(root: &Path, images: Vec<Image>) -> Result<Self, &'static str> {
        let dir = root.join(format!("claude-paste-{}", unique_id()));
        crate::host_files::private_dir(&dir).map_err(|_| UNAVAILABLE)?;
        let mut files = Self { dir, paths: Vec::new() };
        for (index, image) in images.into_iter().enumerate() {
            let path = files.dir.join(format!("image-{index}.{}", image.extension));
            let bytes = STANDARD.decode(image.data).map_err(|_| UNAVAILABLE)?;
            fs::write(&path, bytes).map_err(|_| UNAVAILABLE)?;
            let path = display_path(&path).replace('\\', "/");
            if !valid_text(&path) || path.contains(['\n', '\r', '\t']) { return Err(UNAVAILABLE); }
            files.paths.push(path);
        }
        Ok(files)
    }
}

impl Drop for Staged {
    fn drop(&mut self) {
        // Never remove anything beyond the files and directory created by this send.
        for name in fs::read_dir(&self.dir).into_iter().flatten().flatten() {
            if name.file_name().to_string_lossy().starts_with("image-") { let _ = fs::remove_file(name.path()); }
        }
        let _ = fs::remove_dir(&self.dir);
    }
}

type Screen = Arc<Mutex<vt100::Parser>>;

fn separator(line: &str) -> bool {
    line.starts_with("────────────────────")
}

fn prompt(screen: &vt100::Screen) -> Option<String> {
    let lines: Vec<_> = screen.rows(0, screen.size().1).collect();
    let below = (0..lines.len()).rev().find(|index| separator(&lines[*index]))?;
    let above = (0..below).rev().find(|index| separator(&lines[*index]))?;
    // A real prompt is at the bottom of the terminal, bounded by the Claude Code frame.
    // No action when a modal/dialog is rendering instead.
    if below + 5 < lines.len() { return None; }
    let first = lines.get(above + 1)?.trim_start().strip_prefix('❯')?;
    // The official terminal paints an empty prompt's suggestion with SGR dim.
    // An actual draft beginning with the same words must still block the send.
    if first.trim_start().starts_with("Try ") && below == above + 2
        && (0..screen.size().1).filter_map(|col| screen.cell((above + 1) as u16, col))
            .filter(|cell| !cell.contents().trim().is_empty() && cell.contents() != "❯")
            .all(vt100::Cell::dim) {
        return Some(String::new());
    }
    Some(std::iter::once(first.trim()).chain(lines[above + 2..below].iter().map(|line| line.trim()))
        .filter(|line| !line.is_empty()).collect::<Vec<_>>().join("\n"))
}

fn chips(draft: &str) -> usize {
    draft.split("[Image #").skip(1).take_while(|suffix| {
        suffix.split_once(']').is_some_and(|(index, _)| !index.is_empty() && index.bytes().all(|c| c.is_ascii_digit()))
    }).count()
}

fn pasting(screen: &vt100::Screen) -> bool {
    let rows = screen.size().0;
    screen.rows(0, screen.size().1).skip(usize::from(rows.saturating_sub(2)))
        .any(|line| line.trim_start().starts_with("Pasting…"))
}

fn screen_matches(screen: &Screen, updates: &mpsc::Receiver<()>, deadline: Instant, test: impl Fn(&vt100::Screen) -> bool) -> bool {
    loop {
        if test(screen.lock().expect("Claude paste screen").screen()) { return true; }
        let Some(remaining) = deadline.checked_duration_since(Instant::now()) else { return false };
        if updates.recv_timeout(remaining).is_err() { return false; }
    }
}

fn paste(writer: &mut impl Write, value: &str) -> std::io::Result<()> {
    let paste = format!("\x1b[200~{value}\x1b[201~");
    writer.write_all(paste.as_bytes())?;
    writer.flush()
}

fn submit(bin: &Path, root: &Path, target: &Target, history: Transcript, text: String, images: Vec<Image>) -> Result<(), &'static str> {
    let files = Staged::new(root, images)?;
    let size = PtySize { rows: ROWS, cols: COLS, pixel_width: 0, pixel_height: 0 };
    let pair = native_pty_system().openpty(size).map_err(|_| UNAVAILABLE)?;
    let mut command = CommandBuilder::new(bin);
    command.args(["attach", &target.job]);
    command.cwd(root);
    command.env("TERM", "xterm-256color");
    for key in crate::pty::INHERITED_SESSION_VARS { command.env_remove(key); }
    let mut terminal = pair.slave.spawn_command(command).map_err(|_| UNAVAILABLE)?;
    drop(pair.slave);
    let result = (|| {
        let mut reader = pair.master.try_clone_reader().map_err(|_| UNAVAILABLE)?;
        let writer = Arc::new(Mutex::new(pair.master.take_writer().map_err(|_| UNAVAILABLE)?));
        let screen = Arc::new(Mutex::new(vt100::Parser::new(ROWS, COLS, 0)));
        let (changed, updates) = mpsc::sync_channel(1);
        let read_screen = screen.clone();
        let terminal_writer = writer.clone();
        std::thread::Builder::new().name("claude-paste-screen".into()).spawn(move || {
            let mut chunk = [0; 8192];
            let mut query = 0;
            let cursor_request = b"\x1b[6n";
            while let Ok(n) = reader.read(&mut chunk) {
                if n == 0 { break; }
                let mut parser = read_screen.lock().expect("Claude paste screen");
                for byte in &chunk[..n] {
                    parser.process(std::slice::from_ref(byte));
                    query = if *byte == cursor_request[query] { query + 1 } else { usize::from(*byte == 0x1b) };
                    if query == cursor_request.len() {
                        query = 0;
                        // ConPTY waits for the terminal's cursor report before drawing.
                        let (row, col) = parser.screen().cursor_position();
                        let mut writer = terminal_writer.lock().expect("Claude paste writer");
                        let response = format!("\x1b[{};{}R", row + 1, col + 1);
                        let _ = writer.write_all(response.as_bytes()).and_then(|_| writer.flush());
                    }
                }
                if matches!(changed.try_send(()), Err(mpsc::TrySendError::Disconnected(_))) { break; }
            }
        }).map_err(|_| UNAVAILABLE)?;
        let deadline = Instant::now() + TIMEOUT;
        if !screen_matches(&screen, &updates, deadline, |s| prompt(s).is_some_and(|text| text.is_empty())) { return Err(BUSY); }
        // The first forwarded frame can precede the attach client's raw-input setup.
        // Let startup settle and confirm the draft is still untouched before writing.
        std::thread::sleep(Duration::from_millis(650));
        if !prompt(screen.lock().expect("Claude paste screen").screen()).is_some_and(|text| text.is_empty()) { return Err(BUSY); }
        for (index, path) in files.paths.iter().enumerate() {
            // Pasting each local path individually makes the official terminal create an image chip.
            // A plain path in the draft does not qualify and is never submitted.
            paste(&mut *writer.lock().expect("Claude paste writer"), path).map_err(|_| UNAVAILABLE)?;
            if !screen_matches(&screen, &updates, deadline, |s| !pasting(s) && prompt(s).is_some_and(|text| chips(&text) == index + 1)) { return Err(UNAVAILABLE); }
        }
        let text = text.trim().replace("\r\n", "\n").replace('\r', "\n").replace('\t', "    ");
        if !text.is_empty() {
            paste(&mut *writer.lock().expect("Claude paste writer"), &format!(" {text}")).map_err(|_| UNAVAILABLE)?;
            if !screen_matches(&screen, &updates, deadline, |s| !pasting(s) && prompt(s).is_some_and(|draft| {
                chips(&draft) >= files.paths.len() && (draft.rsplit(']').next().is_some_and(|body| !body.trim().is_empty())
                    || draft.contains("[Pasted text #"))
            })) { return Err(UNAVAILABLE); }
        }
        let mut path = history.path();
        let offset = path.as_ref().and_then(|p| p.metadata().ok()).map_or(0, |m| m.len());
        {
            let mut writer = writer.lock().expect("Claude paste writer");
            writer.write_all(b"\r").and_then(|_| writer.flush()).map_err(|_| UNCONFIRMED)?;
        }
        let mut checked_len = offset;
        while Instant::now() < deadline {
            if path.is_none() { path = history.path(); }
            if let Some(p) = &path && let Ok(meta) = p.metadata() && meta.len() > checked_len {
                checked_len = meta.len();
                if history.receipt(p, offset, files.paths.len(), &text) { return Ok(()); }
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        Err(UNCONFIRMED)
    })();
    // Only the `claude attach` client belongs to us. Never stop or restart its background job.
    let _ = terminal.kill();
    let _ = terminal.wait();
    result
}

pub(super) fn stage_for_external(root: &Path, images: Vec<Image>) -> Result<Vec<String>, &'static str> {
    if images.is_empty() {
        return Err(UNAVAILABLE);
    }
    crate::host_files::private_dir(root).map_err(|_| UNAVAILABLE)?;
    prune_external_stages(root);
    let dir = root.join(format!("claude-chat-{}", unique_id()));
    crate::host_files::private_dir(&dir).map_err(|_| UNAVAILABLE)?;
    let mut paths = Vec::with_capacity(images.len());
    for (index, image) in images.into_iter().enumerate() {
        let path = dir.join(format!("image-{}.{}", index + 1, image.extension));
        let Ok(bytes) = STANDARD.decode(image.data) else {
            let _ = fs::remove_dir_all(&dir);
            return Err(UNAVAILABLE);
        };
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        if options.open(&path).and_then(|mut file| file.write_all(&bytes)).is_err() {
            let _ = fs::remove_dir_all(&dir);
            return Err(UNAVAILABLE);
        }
        let path = display_path(&path).replace('\\', "/");
        if !valid_text(&path) || path.contains(['\n', '\r', '\t']) {
            let _ = fs::remove_dir_all(&dir);
            return Err(UNAVAILABLE);
        }
        paths.push(path);
    }
    Ok(paths)
}

fn prune_external_stages(root: &Path) {
    let cutoff = Duration::from_secs(24 * 60 * 60);
    for entry in fs::read_dir(root).into_iter().flatten().flatten() {
        let name = entry.file_name();
        if !name.to_string_lossy().starts_with("claude-chat-") {
            continue;
        }
        let path = entry.path();
        let expired = entry
            .metadata()
            .ok()
            .filter(|meta| meta.is_dir())
            .and_then(|meta| meta.modified().ok())
            .and_then(|modified| modified.elapsed().ok())
            .is_some_and(|age| age >= cutoff);
        if expired {
            let _ = fs::remove_dir_all(path);
        }
    }
}

pub(super) async fn deliver(bin: &Path, root: &Path, target: Target, text: String, images: Vec<Image>) -> Result<(), &'static str> {
    static PASTE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _send = PASTE.try_lock().map_err(|_| BUSY)?;
    if !supported() || !valid_text(&text) || images.is_empty() { return Err(UNAVAILABLE); }
    let history = confirm(bin, &target).await.ok_or(UNAVAILABLE)?;
    crate::host_files::private_dir(root).map_err(|_| UNAVAILABLE)?;
    let (bin, root) = (bin.to_owned(), root.to_owned());
    tokio::task::spawn_blocking(move || submit(&bin, &root, &target, history, text, images)).await.map_err(|_| UNAVAILABLE)?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn requires_a_background_job_and_the_exact_session_and_excludes_terminal_keys() {
        let rows = serde_json::json!([{"kind":"background","id":"job","sessionId":"b159489a-9c2c-4c4a-af67-371dc8fe3dff"}]);
        assert!(session(&rows, &Target { job: "job".into(), session: None }).is_some());
        assert!(session(&rows, &Target { job: "job".into(), session: Some("wrong".into()) }).is_none());
        assert!(!valid_text("photo\x1b[201~\r"));
        assert!(valid_text("a line\nwith another"));
        assert!(native_job_id("22fa139c"));
        assert!(!native_job_id("--help"));
    }

    #[test]
    fn confirmation_requires_native_images_in_the_session_user_row() {
        let row = serde_json::json!({"type":"user","sessionId":"thread","message":{"content":[
            {"type":"text","text":"[Image #1] A description"},
            {"type":"image","source":{"type":"base64","data":"fixture"}}
        ]}});
        assert!(native_user(&row, "thread", 1, "A description"));
        assert!(!native_user(&row, "other", 1, "A description"));
        assert!(!native_user(&row, "thread", 2, "A description"));
        assert!(!native_user(&row, "thread", 1, "different draft"));
    }

    #[test]
    fn a_draft_or_dialog_is_not_an_empty_claude_prompt() {
        let line = "─".repeat(32);
        let mut parser = vt100::Parser::new(8, 60, 0);
        parser.process(format!("\x1b[5;1H{line}\r\n❯ \r\n{line}\x1b[6;3H").as_bytes());
        assert_eq!(prompt(parser.screen()).as_deref(), Some(""));
        parser.process(b"\x1b[2mTry something\x1b[22m");
        assert_eq!(prompt(parser.screen()).as_deref(), Some(""));
        parser.process(b"\x1b[6;3H\x1b[KTry my draft");
        assert_eq!(prompt(parser.screen()).as_deref(), Some("Try my draft"));
        parser.process(b"\x1b[6;3H\x1b[K");
        parser.process(b"[Image #1] [Image #2]");
        assert_eq!(chips(&prompt(parser.screen()).unwrap()), 2);
        parser.process("\x1b[6;1H\x1b[2KAllow Write?".as_bytes());
        assert!(prompt(parser.screen()).is_none());
    }

    #[test]
    fn stages_external_images_into_private_folder() {
        let dir = std::env::temp_dir().join(format!("bitbuddies-claude-stage-{}", unique_id()));
        let png = serde_json::json!([{"mime":"image/png","data":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR4nGNgAAIAAAUAAen63NgAAAAASUVORK5CYII="}]);
        let images = crate::messages::images::parse(Some(&png)).unwrap();
        let paths = stage_for_external(&dir, images).unwrap();
        assert_eq!(paths.len(), 1);
        assert!(paths[0].ends_with("/image-1.png"));
        assert!(Path::new(&paths[0]).is_file());
        let _ = fs::remove_dir_all(&dir);
    }
}
