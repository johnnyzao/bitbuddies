#![cfg_attr(windows, windows_subsystem = "windows")]

use std::{
    env, io,
    path::{Path, PathBuf},
    process::Stdio,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    process::Command,
    time::{sleep, timeout},
};

const RETRY_DELAY: Duration = Duration::from_secs(3);
const STREAM_LIFETIME: Duration = Duration::from_secs(45);

fn quiet(executable: &Path) -> Command {
    let mut command = Command::new(executable);
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    command
}

fn docker_executable() -> PathBuf {
    let setting = "BITBUDDIES_DOCKER_BIN";
    env::var_os(setting)
        .map(PathBuf::from)
        .or_else(|| {
            dotenvy::from_path_iter(".env")
                .ok()?
                .filter_map(Result::ok)
                .find(|(name, _)| name == setting)
                .map(|(_, value)| PathBuf::from(value))
        })
        .unwrap_or_else(|| {
            PathBuf::from(if cfg!(windows) {
                "docker.exe"
            } else {
                "docker"
            })
        })
}

async fn reconcile(backend: &Path) {
    let _ = timeout(
        Duration::from_secs(42),
        quiet(backend).args(["docker", "bridge"]).status(),
    )
    .await;
}

async fn observe(docker: &Path, backend: &Path) -> io::Result<()> {
    // Bound the lifetime of the CLI even if Task Scheduler forcibly ends this process.
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    let expiry = now + STREAM_LIFETIME.as_secs();
    let mut events = quiet(docker)
        .args([
            "events",
            "--filter",
            "type=container",
            "--filter",
            "container=bitbuddies",
            "--filter",
            "event=start",
            "--format",
            "{{.Action}}",
            "--since",
            &now.to_string(),
            "--until",
            &expiry.to_string(),
        ])
        .stdout(Stdio::piped())
        .spawn()?;
    let mut lines = BufReader::new(events.stdout.take().expect("piped Docker events")).lines();
    // Also attach if Docker already started before the subscription or reconnected.
    reconcile(backend).await;
    while timeout(STREAM_LIFETIME + RETRY_DELAY, lines.next_line())
        .await
        .is_ok_and(|line| matches!(line, Ok(Some(_))))
    {
        reconcile(backend).await;
    }
    Ok(())
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> io::Result<()> {
    let backend = env::current_exe()?.with_file_name(if cfg!(windows) {
        "bitbuddies-backend.exe"
    } else {
        "bitbuddies-backend"
    });
    if !backend.is_file() || !Path::new("docker-compose.rust.yml").is_file() {
        return Err(io::Error::other("BitBuddies is not installed here."));
    }
    let docker = docker_executable();
    loop {
        let _ = observe(&docker, &backend).await;
        sleep(RETRY_DELAY).await;
    }
}
