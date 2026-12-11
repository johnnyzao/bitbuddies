//! Hosted runtimes must start without any routes to a shared host helper or default account.
use crate::config::{self, Config, Provider};
use std::{io, path::Path, process::Stdio, time::Duration};

pub(crate) fn enabled() -> bool {
    config::setting("BITBUDDIES_PERSONAL_EXECUTOR").as_deref() == Ok("1")
}

pub(crate) fn isolated_codex() -> bool {
    enabled() || (crate::remote::web_configured() && !crate::remote::docker_web_configured())
}

pub(crate) fn configure(config: &mut Config) -> io::Result<()> {
    if !isolated_codex() {
        return Ok(());
    }
    if !config.host.is_loopback() || config.docker
        || (enabled() && crate::remote::configured())
    {
        return Err(io::Error::new(io::ErrorKind::InvalidInput,
            "A personal executor needs a loopback-only local listener and cannot use a shared host bridge or owner login."));
    }
    let home = crate::host_hooks::home().and_then(|path| path.canonicalize().ok());
    let codex_home = std::env::var_os("CODEX_HOME").map(std::path::PathBuf::from);
    let selected = codex_home.as_ref().and_then(|path| path.canonicalize().ok())
        .filter(|path| home.as_ref().is_some_and(|home| path.starts_with(home) && path != home))
        .filter(|path| path.is_dir());
    config.profiles.retain(|profile| profile.provider == Provider::Codex
        && profile.path.canonicalize().ok().is_some_and(|path| Some(&path) == selected.as_ref()));
    if config.profiles.len() != 1 {
        config.profiles.clear();
        config.codex_bin = None;
    }
    // These routes still launch through the desktop or can use implicit engine credentials.
    config.spawn = false;
    config.claude_bin = None;
    config.agy_bin = None;
    config.whisper = None;
    Ok(())
}

pub(crate) async fn codex_available(binary: &Path) -> bool {
    if !isolated_codex() {
        return true;
    }
    let mut command = tokio::process::Command::new(binary);
    scope_codex(&mut command);
    let child = command.args(["login", "status"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .status();
    matches!(tokio::time::timeout(Duration::from_secs(5), child).await,
        Ok(Ok(status)) if status.success())
}

pub(crate) fn scope_codex(command: &mut tokio::process::Command) {
    if isolated_codex() {
        // The profile is explicit. Never let a key or identity inherited by the office
        // process silently override it (including on Windows with case-insensitive env).
        for (name, _) in std::env::vars_os() {
            let key = name.to_string_lossy().to_ascii_uppercase();
            if key.starts_with("OPENAI_") || matches!(key.as_str(), "CODEX_API_KEY" | "CODEX_ACCESS_TOKEN") {
                command.env_remove(name);
            }
        }
    }
}
