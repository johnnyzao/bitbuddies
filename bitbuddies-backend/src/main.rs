mod account_palette;
mod acp;
mod antigravity;
mod api;
mod character_appearance;
mod circuit;
mod codex_workspace;
mod config;
mod connectors;
mod deliveries;
mod demo;
mod dot;
mod github;
mod host_bridge;
mod host_docker;
mod host_files;
mod host_hooks;
mod host_install;
mod host_mdns;
mod host_remote;
mod host_tls;
mod jobs;
mod intelligence;
mod messages;
mod reception;
mod office;
mod office_gateway;
mod permissions;
mod personal_executor;
mod profile_discovery;
mod project_association;
mod project_changes;
mod pty;
mod previews;
mod quota;
mod remote;
mod review_sass;
mod replay;
mod sources;
mod stats;
mod statusline;
mod team;
#[cfg(test)]
mod tests;
mod updates;
mod bitbuddies_office;

use std::{
    error::Error,
    io::{self, Write},
    sync::Arc,
    time::Duration,
};
use tokio::net::TcpListener;

fn main() -> Result<(), Box<dyn Error>> {
    #[cfg(windows)]
    if let Some(result) = pty::run_console_helper() {
        return Ok(result?);
    }
    let mut args = std::env::args().skip(1);
    match args.next().as_deref() {
        Some("--license") => {
            io::stdout().lock().write_all(include_bytes!("../../LICENSE"))?;
            return Ok(());
        }
        Some("bitbuddies-codex-hook") => return host_hooks::main(config::Provider::Codex, args),
        Some("bitbuddies-claude-permission-hook") => {
            return host_hooks::main(config::Provider::Claude, args);
        }
        Some("bitbuddies-antigravity-hook") => {
            return host_hooks::main(config::Provider::Antigravity, args);
        }
        Some("bitbuddies-statusline") => std::process::exit(statusline::run(args)),
        Some("bitbuddies-host-bridge") => return host_bridge::run(args),
        Some("bitbuddies-remote-mdns") => return Ok(host_mdns::run(args)?),
        Some("codex") => return Ok(host_install::run(host_install::Kind::Codex, args)?),
        Some("hooks") => return Ok(host_install::run(host_install::Kind::Hooks, args)?),
        Some("usage") => return Ok(host_install::run(host_install::Kind::Statusline, args)?),
        Some("antigravity") => return antigravity::run(args),
        Some("mod") => return Ok(host_install::run(host_install::Kind::Mods, args)?),
        Some("remote") => return Ok(host_remote::run(args)?),
        Some("docker") => return host_docker::run(args),
        Some("preview") => return previews::run(args),
        Some("review-sass-worker") => return review_sass::worker(args),
        None => {}
        Some(command) => return Err(format!("Unknown BitBuddies command: {command}").into()),
    }
    serve()
}

#[tokio::main]
async fn serve() -> Result<(), Box<dyn Error>> {
    let mut config = config::Config::load()?;
    personal_executor::configure(&mut config)?;
    if let Some(binary) = config.codex_bin.as_deref()
        && !personal_executor::codex_available(binary).await
    {
        config.codex_bin = None;
    }
    let config = Arc::new(config);
    if !personal_executor::isolated_codex() && !config.docker && !config.demo && std::env::var_os("BITBUDDIES_DATA_DIR").is_none() {
        antigravity::ensure_installed(config.port);
    }
    let listener = TcpListener::bind((config.host, config.port)).await?;
    let state = api::App::new(config.clone(), listener.local_addr()?.port());
    if let Some(gateway) = office_gateway::Gateway::load()? {
        if !personal_executor::enabled() {
            return Err("Personal office gateway ingress requires a personal executor.".into());
        }
        state.previews.serve_gateway(gateway.clone());
        gateway.serve(api::router(state.clone())).await?;
    }
    if config.local {
        tokio::spawn(circuit::publish(state.clone()));
    }
    if state.updates.enabled() {
        tokio::spawn(updates::run(state.clone()));
    }
    tokio::spawn(github::watch_ci(state.clone()));
    tokio::spawn(dot::relay::run(state.clone()));
    let refresh = state.clone();
    let (stop, stopped) = std::sync::mpsc::channel();
    let scanner = std::thread::Builder::new()
        .name("bitbuddies-sessions".into())
        .spawn(move || {
            let mut scanner = sources::Scanner::default();
            let mut bitbuddies_scan = std::time::Instant::now();
            loop {
                refresh.refresh(&mut scanner);
                if bitbuddies_scan.elapsed() >= Duration::from_secs(2) {
                    refresh.refresh_bitbuddies_office();
                    bitbuddies_scan = std::time::Instant::now();
                }
                if !matches!(
                    stopped.recv_timeout(Duration::from_millis(850)),
                    Err(std::sync::mpsc::RecvTimeoutError::Timeout)
                ) {
                    break;
                }
            }
        })?;
    let address = listener.local_addr()?;
    let address = if config.docker
        && let Ok(port) = config::setting("BITBUDDIES_DOCKER_PORT")
        && let Ok(port) = port.parse::<std::num::NonZeroU16>()
    {
        std::net::SocketAddr::from(([127, 0, 0, 1], port.get()))
    } else {
        address
    };
    println!("BitBuddies {} available at http://{address}/", config::VERSION);
    match remote::Remote::load(&state) {
        Ok(Some(server)) => {
            if let Err(error) = remote::start(server.clone(), api::router(state.clone())).await {
                eprintln!("Remote access unavailable ({error}).");
            } else {
                let _ = state.remote_control.set(server.clone());
                state.previews.serve_remote(server);
            }
        }
        Ok(None) => {}
        Err(error) => eprintln!("Remote access unavailable ({error})."),
    }
    tokio::spawn(remote::control::resume_managed(state.clone()));
    let result = tokio::select! {
        result = axum::serve(listener, api::router(state.clone()).into_make_service_with_connect_info::<std::net::SocketAddr>()) => result,
        result = shutdown_signal() => result,
    };
    let _ = stop.send(());
    let _ = scanner.join();
    state.finish_recordings();
    result?;
    Ok(())
}

async fn shutdown_signal() -> std::io::Result<()> {
    #[cfg(unix)]
    {
        let mut terminate =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())?;
        tokio::select! {
            result = tokio::signal::ctrl_c() => result,
            _ = terminate.recv() => Ok(()),
        }
    }
    #[cfg(not(unix))]
    tokio::signal::ctrl_c().await
}
