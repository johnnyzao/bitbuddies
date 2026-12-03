use std::{path::Path, process::Stdio, time::Duration};
use tokio::process::Command;

pub(super) fn child(binary: &Path) -> Command {
    let mut command = Command::new(binary);
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    command
}

pub(super) async fn run(mut command: Command, deadline: Duration) -> bool {
    matches!(tokio::time::timeout(deadline, command.status()).await, Ok(Ok(status)) if status.success())
}
