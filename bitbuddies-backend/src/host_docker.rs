use crate::{
    config::{self, Profile, Provider},
    host_files::{error, optional, private_dir, write_json},
    host_hooks::home,
    host_tls,
    office::display_path,
};
use reqwest::{Client, Url, redirect::Policy};
use serde_json::{Map, Value, json};
use std::{
    env, io,
    net::IpAddr,
    path::{Path, PathBuf},
    process::Stdio,
    time::{Duration, Instant},
};

mod dot_drain;

const OVERRIDE: &str = "docker-compose.rust.override.yml";
const SERVICE: &str = "bitbuddies";
const DEFAULT_CIRCUIT_RELAY: &str = "https://bitbuddies-circuit.tail7bcfd5.ts.net";
const BASE: &[&str] = &[
    "compose",
    "-f",
    "docker-compose.yml",
    "-f",
    "docker-compose.rust.yml",
];

fn circuit_relay_origin<'a>(configured: &'a str, local_host: &str) -> io::Result<Option<&'a str>> {
    let configured = configured.trim();
    let local_host = local_host.trim();
    // Older installations can already have an independently managed launcher on port 5921.
    if local_host == "0" || (local_host == "1" && configured.is_empty()) {
        return Ok(None);
    }
    let raw = if configured.is_empty() { DEFAULT_CIRCUIT_RELAY } else { configured };
    let url = Url::parse(raw)
        .map_err(|_| error("BITBUDDIES_CIRCUIT_RELAY_ORIGIN needs an HTTPS origin."))?;
    if url.scheme() != "https" || url.origin().ascii_serialization() != raw {
        return Err(error("BITBUDDIES_CIRCUIT_RELAY_ORIGIN needs an HTTPS origin without a path."));
    }
    Ok(Some(raw))
}

fn quote(value: &str) -> String {
    value.replace('$', "$$")
}

fn mount(source: &Path, target: &str) -> Value {
    json!({"type":"bind","source":quote(&display_path(source)),"target":quote(target),"read_only":true,
        "bind":{"create_host_path":false}})
}

fn mount_profiles(
    candidate: Vec<Profile>,
    mounts: &mut Vec<Value>,
) -> (Vec<Value>, Vec<String>, Vec<String>) {
    let mut accounts = Vec::new();
    let mut claude = Vec::new();
    let mut codex = Vec::new();
    for profile in candidate {
        if profile.id.contains(['/', '\\', ':', ',', '\0']) {
            continue;
        }
        let is_codex = profile.provider == Provider::Codex;
        let base = if is_codex { "/codex" } else { "/claude" };
        let target = format!("{base}/{}", profile.id);
        let dirs: &[&str] = if is_codex {
            &["sessions", "archived_sessions", "thread-writer-locks"]
        } else {
            &["projects", "sessions", "jobs"]
        };
        let mut count = 0;
        for subdir in dirs {
            if let Ok(source) = profile.path.join(subdir).canonicalize()
                && source.is_dir()
                && source.parent() == Some(&profile.path)
                && source.file_name().is_some_and(|name| name == *subdir)
            {
                mounts.push(mount(&source, &format!("{target}/{subdir}")));
                count += 1;
            }
        }
        if count == 0 {
            continue;
        }
        let mut meta = profile.metadata();
        if !meta.is_object() {
            meta = json!({});
        }
        // Copy presentation metadata only. Account credentials and unrelated settings stay on the host.
        let mut payload = Map::new();
        for field in ["short", "name", "color", "plan"] {
            if let Some(val) = meta[field].as_str() {
                payload.insert(field.to_owned(), json!(val));
            }
        }
        payload.extend([
            ("id".into(), json!(profile.id)),
            ("provider".into(), json!(profile.provider.name())),
            ("mountDir".into(), json!(target)),
            ("configDir".into(), json!(display_path(&profile.path))),
        ]);
        accounts.push(Value::Object(payload));
        if is_codex {
            codex.push(target);
        } else {
            claude.push(target);
        }
    }
    (accounts, claude, codex)
}

fn local_usage(home: &Path) -> io::Result<PathBuf> {
    let path = config::setting_os("BITBUDDIES_USAGE_DIR")
        .filter(|p| !p.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| home.join(".bitbuddies/usage"));
    private_dir(&path)?;
    let path = path.canonicalize()?;
    if path.parent().is_none() {
        return Err(error("The quota folder cannot be the root of a volume."));
    }
    // This directory is a read-only container mount and contains quota snapshots, not credentials.
    #[cfg(unix)]
    if path
        == home
            .join(".bitbuddies/usage")
            .canonicalize()
            .unwrap_or_default()
    {
        use std::{fs, os::unix::fs::PermissionsExt};
        fs::set_permissions(&path, fs::Permissions::from_mode(0o755))?;
    }
    Ok(path)
}

fn tls_dir(home: &Path) -> Option<PathBuf> {
    if !crate::remote::configured() {
        return None;
    }
    let valid = |dir: &Path| {
        let colocated = |name| {
            dir.join(name)
                .canonicalize()
                .is_ok_and(|path| path.is_file() && path.parent() == Some(dir))
        };
        ["server.crt", "server.key"].into_iter().all(colocated)
            && (!dir.join("ca.crt").exists() || colocated("ca.crt"))
            && !dir.join("ca.key").exists()
            && !dir.join("ca/ca.key").exists()
    };
    if let Some(path) = config::setting_os("BITBUDDIES_REMOTE_TLS_DIR").filter(|p| !p.is_empty()) {
        let path = PathBuf::from(path).canonicalize().ok();
        if let Some(dir) =
            path.filter(|dir| valid(dir) && !dir.join("ca.key").exists() && dir.parent().is_some())
        {
            return Some(dir);
        }
        eprintln!(
            "The configured TLS folder must contain the server files and be separated from the CA key."
        );
        return None;
    }
    let name = config::setting("BITBUDDIES_REMOTE_NAME").unwrap_or_else(|_| "bitbuddies".into());
    let domain = config::setting("BITBUDDIES_REMOTE_DOMAIN")
        .ok()
        .filter(|domain| !domain.trim().is_empty());
    let dir = match host_tls::ensure(home, &name, domain.as_deref(), false) {
        Ok(cert) => cert.server,
        Err(err) => {
            eprintln!("HTTPS: {err}");
            let dir = host_tls::default_dir(home)
                .join("server")
                .canonicalize()
                .ok()?;
            if !valid(&dir) {
                return None;
            }
            dir
        }
    };
    dir.canonicalize().ok().filter(|dir| valid(dir))
}

fn ports() -> io::Result<Vec<Value>> {
    let bind = config::setting("BITBUDDIES_REMOTE_BIND").unwrap_or_else(|_| "127.0.0.1".into());
    let bind: IpAddr = bind
        .trim_matches(['[', ']'])
        .parse()
        .map_err(|_| error("Invalid BITBUDDIES_REMOTE_BIND."))?;
    let select = |name: &str| -> io::Result<Option<u16>> {
        match config::setting(name)
            .ok()
            .filter(|port| !port.trim().is_empty())
        {
            Some(port) => port
                .trim()
                .parse::<u16>()
                .ok()
                .filter(|p| *p != 0)
                .map(Some)
                .ok_or_else(|| error(format!("Invalid {name}."))),
            None => Ok(None),
        }
    };
    let port = select("BITBUDDIES_REMOTE_PORT")?.unwrap_or(4748);
    let http = select("BITBUDDIES_REMOTE_HTTP_PORT")?.filter(|p| *p != port);
    Ok(std::iter::once(port).chain(http).map(|port| json!({"host_ip":bind.to_string(),"published":port.to_string(),"target":4748,"protocol":"tcp"})).collect())
}

/// Previews open on ports of their own. They follow the remote listener when it is set up, and
/// otherwise the local binding of the office.
fn preview_ports(range: Option<&str>, remote: bool, publish: Option<&str>) -> io::Result<Vec<Value>> {
    if publish.map(str::trim) == Some("0") {
        return Ok(Vec::new());
    }
    let range = range.unwrap_or("4800-4849").trim();
    let valid = range.split_once('-').is_some_and(|(first, last)| {
        matches!((first.parse::<u16>(), last.parse::<u16>()), (Ok(first), Ok(last)) if first >= 1024 && last >= first && last - first < 1000)
    });
    if !valid {
        return Err(error("Invalid BITBUDDIES_PREVIEW_PORTS."));
    }
    let read = |key| config::setting(key).unwrap_or_else(|_| "127.0.0.1".into())
        .trim_matches(['[', ']'])
        .parse::<IpAddr>()
        .map_err(|_| error("Invalid preview binding."));
    let local = read("BITBUDDIES_BIND")?;
    let remote = remote.then(|| read("BITBUDDIES_REMOTE_BIND")).transpose()?;
    Ok(crate::previews::bindings(local, remote).into_iter().map(|bind| {
        let host = match bind {
            IpAddr::V6(address) => format!("[{address}]"),
            IpAddr::V4(address) => address.to_string(),
        };
        json!(format!("{host}:{range}:{range}"))
    }).collect())
}

fn generate(root: &Path, home: &Path) -> io::Result<()> {
    let mut mounts = Vec::new();
    let (accounts, claude, codex) = mount_profiles(config::profiles(home), &mut mounts);
    if let Ok(usage) = local_usage(home) {
        mounts.push(mount(&usage, "/usage"));
    }
    if let Some(brain) = crate::antigravity::transcript_root(home) {
        mounts.push(mount(&brain, crate::antigravity::DOCKER_BRAIN));
    }
    let env = |list: &[String]| {
        if list.is_empty() {
            "/nonexistent".into()
        } else {
            quote(&list.join(","))
        }
    };
    let mut values = json!({
        "BITBUDDIES_CLAUDE_DIRS": env(&claude),
        "BITBUDDIES_CODEX_DIRS": env(&codex),
        "BITBUDDIES_ACCOUNTS": quote(&serde_json::to_string(&accounts)?),
        "BITBUDDIES_USAGE_DIR": "/usage",
    });
    if crate::github::project_hub::gh_enabled() {
        values[crate::github::project_hub::GH_FLAG] = json!("1");
    }
    if let Some(path) = config::setting_os("BITBUDDIES_UPDATE_TOKEN_FILE").filter(|p| !p.is_empty())
    {
        let target = "/run/secrets/bitbuddies-update-token";
        values["BITBUDDIES_UPDATE_TOKEN_FILE"] = json!(target);
        if let Ok(source) = PathBuf::from(path).canonicalize()
            && source.is_file()
        {
            mounts.push(mount(&source, target));
        }
    }
    if let Some(projects) = crate::project_association::local_root() {
        values["BITBUDDIES_HOST_PROJECTS_DIR"] = json!(quote(&display_path(&projects)));
        values["BITBUDDIES_HOST_PROJECTS"] = json!(quote(&serde_json::to_string(
            &crate::project_association::folders(&projects)
        )?));
    }
    if let Some(tz) = env::var("TZ")
        .ok()
        .map(|tz| tz.trim().trim_start_matches(':').to_owned())
        .filter(|tz| tz.parse::<chrono_tz::Tz>().is_ok())
        .or_else(|| iana_time_zone::get_timezone().ok())
    {
        values["TZ"] = json!(tz);
    }
    let previews = config::setting("BITBUDDIES_PREVIEW_PORTS").ok().filter(|range| !range.trim().is_empty());
    if let Some(range) = &previews {
        values["BITBUDDIES_PREVIEW_PORTS"] = json!(range.trim());
    }
    let mut service = json!({"environment":values, "volumes":mounts});
    let tls = tls_dir(home);
    let mut published = Vec::new();
    if let Some(tls) = &tls {
        service["volumes"]
            .as_array_mut()
            .unwrap()
            .push(mount(tls, "/remote-tls"));
        published = ports()?;
    }
    let publish = config::setting("BITBUDDIES_DOCKER_PUBLISH_PREVIEWS").ok();
    published.extend(preview_ports(previews.as_deref(), tls.is_some(), publish.as_deref())?);
    service["ports"] = json!(published);
    let path = root.join(OVERRIDE);
    let raw = optional(&path)?;
    let mut config = json!({"services":{(SERVICE):service}});
    if let Ok(volume) = config::setting("BITBUDDIES_DOCKER_DATA_VOLUME")
        && !volume.trim().is_empty()
    {
        config["volumes"] = json!({
            "bitbuddies-data": {"name": quote(volume.trim()), "external": true}
        });
    }
    if let Ok(volume) = config::setting("BITBUDDIES_DOCKER_CI_VOLUME")
        && !volume.trim().is_empty()
    {
        let name = "bitbuddies-github-actions-credential";
        let target = "/run/bitbuddies-ci";
        config["volumes"][name] = json!({"name": quote(volume.trim()), "external": true});
        let service = &mut config["services"][SERVICE];
        service["environment"]["BITBUDDIES_GITHUB_TOKEN_FILE"] =
            json!(format!("{target}/github-actions-token"));
        service["volumes"]
            .as_array_mut()
            .expect("service mounts")
            .push(json!({
                "type": "volume", "source": name, "target": target, "read_only": true,
            }));
    }
    write_json(&path, raw.as_deref(), &config, false)?;
    println!("{OVERRIDE} gerado.");
    Ok(())
}

fn docker() -> io::Result<PathBuf> {
    config::executable("BITBUDDIES_DOCKER_BIN", "docker")
        .ok_or_else(|| error("Docker's unavailable on PATH."))
}

async fn health(client: &Client, url: &str) -> Option<Value> {
    client
        .get(format!("{url}/api/health"))
        .timeout(Duration::from_secs(2))
        .send()
        .await
        .ok()?
        .error_for_status()
        .ok()?
        .json()
        .await
        .ok()
}

pub(crate) fn valid_container_id(id: &str) -> bool {
    id.len() == 64 && id.bytes().all(|byte| byte.is_ascii_hexdigit())
}

fn hide_window(command: &mut std::process::Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    #[cfg(not(windows))]
    let _ = command;
}

pub(crate) fn watch_container(id: &str) -> io::Result<tokio::process::Child> {
    let mut command = tokio::process::Command::new(docker()?);
    command
        .args(["container", "wait", id])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    hide_window(command.as_std_mut());
    command.spawn()
}

async fn workspace_target(docker: &Path, port: u16) -> io::Result<Option<String>> {
    let local_bind = config::setting("BITBUDDIES_BIND").unwrap_or_else(|_| "127.0.0.1".into());
    if !local_bind
        .trim_matches(['[', ']'])
        .parse::<IpAddr>()
        .is_ok_and(|ip| ip.is_loopback())
    {
        return Ok(None);
    }
    let mut command = tokio::process::Command::new(docker);
    command
        .args([
            "container",
            "inspect",
            "--format",
            "{{.Id}} {{.State.Running}} {{json .NetworkSettings.Ports}}",
            SERVICE,
        ])
        .kill_on_drop(true);
    hide_window(command.as_std_mut());
    let details = tokio::time::timeout(Duration::from_secs(5), command.output())
        .await
        .map_err(|_| error("The container inspection timed out."))??;
    let stdout = String::from_utf8_lossy(&details.stdout);
    if !details.status.success() {
        return Ok(None);
    }
    let mut fields = stdout.trim().splitn(3, ' ');
    let id = fields
        .next()
        .filter(|id| valid_container_id(id))
        .ok_or_else(|| error("Could not identify the BitBuddies container."))?;
    if fields.next() != Some("true") {
        return Ok(None);
    }
    let bindings = fields
        .next()
        .ok_or_else(|| error("The container has no port information."))?;
    let bindings: Value = serde_json::from_str(bindings)?;
    if !bindings["4747/tcp"].as_array().is_some_and(|entries| {
        entries.iter().any(|entry| {
            entry["HostIp"] == "127.0.0.1"
                && entry["HostPort"].as_str().and_then(|p| p.parse().ok()) == Some(port)
        })
    }) {
        return Err(error(
            "The BitBuddies container does not publish the configured loopback port.",
        ));
    }
    Ok(Some(id.to_owned()))
}

fn workspace_bridge(id: &str, port: u16) -> io::Result<()> {
    let mut command = std::process::Command::new(env::current_exe()?);
    command
        .args([
            "bitbuddies-host-bridge",
            "--workspace",
            "--port",
            &port.to_string(),
            "--docker-container",
            id,
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    hide_window(&mut command);
    command.spawn()?;
    Ok(())
}

fn is_docker_server(state: &Value) -> bool {
    state["ok"] == true && state["runtime"] == "rust" && state["docker"] == true
}

async fn bridge_running_container(
    client: &Client,
    url: &str,
    docker: &Path,
    port: u16,
) -> io::Result<()> {
    let Some(id) = workspace_target(docker, port).await? else {
        return Ok(());
    };
    let deadline = Instant::now() + Duration::from_secs(22);
    loop {
        if health(client, url)
            .await
            .is_some_and(|state| is_docker_server(&state))
        {
            if workspace_target(docker, port).await?.as_deref() == Some(id.as_str()) {
                workspace_bridge(&id, port)?;
            }
            return Ok(());
        }
        if Instant::now() >= deadline {
            return Ok(());
        }
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
}

#[tokio::main]
pub async fn run(mut args: impl Iterator<Item = String>) -> Result<(), Box<dyn std::error::Error>> {
    let mut action = args.next().unwrap_or_else(|| "up".into());
    let mut build = true;
    let mut logs = Vec::new();
    for arg in args {
        match arg.as_str() {
            _ if action == "logs" => logs.push(arg),
            "--no-build" => build = false,
            "--down" => action = "down".into(),
            "--rust" => {}
            _ => return Err(error(format!("Unknown option: {arg}.")).into()),
        }
    }
    if matches!(action.as_str(), "--help" | "-h") {
        println!(
            "docker up [--no-build] | docker start | docker restart | docker down | docker logs [OPTIONS] | docker config\nSet BITBUDDIES_PORT to choose the local port."
        );
        return Ok(());
    }
    if !matches!(
        action.as_str(),
        "up" | "start" | "restart" | "down" | "logs" | "config" | "bridge"
    ) {
        return Err(error(format!("Unknown Docker Command: {action}.")).into());
    }
    let root = env::current_dir()?;
    if !root.join("docker-compose.rust.yml").is_file() {
        return Err(error("Run the Docker command in the project folder.").into());
    }
    let port = config::setting("BITBUDDIES_PORT")
        .ok()
        .filter(|port| !port.trim().is_empty())
        .map(|port| {
            port.trim()
                .parse::<u16>()
                .ok()
                .filter(|p| *p != 0)
                .ok_or_else(|| error("Invalid BITBUDDIES_PORT."))
        })
        .transpose()?
        .unwrap_or(4747);
    let docker = docker()?;
    let url = format!("http://127.0.0.1:{port}");
    let client = Client::builder()
        .redirect(Policy::none())
        .no_proxy()
        .build()?;
    if action == "bridge" {
        return Ok(bridge_running_container(&client, &url, &docker, port).await?);
    }
    if matches!(action.as_str(), "up" | "start" | "restart")
        && let Some(existing) = health(&client, &url).await
        && (existing["docker"] != true || existing["runtime"] != "rust")
    {
        return Err(error(format!(
            "Another instance is already responding on port {port}."
        ))
        .into());
    }
    if matches!(action.as_str(), "up" | "start" | "restart" | "down") {
        let engine = tokio::time::timeout(
            Duration::from_secs(20),
            tokio::process::Command::new(&docker)
                .args(["info", "--format", "{{.ServerVersion}}"])
                .stdout(Stdio::null())
                .kill_on_drop(true)
                .status(),
        )
        .await
        .map_err(|_| error("The Docker Engine timed out."))??;
        if !engine.success() {
            return Err(error("The Docker Engine returned an error.").into());
        }
    }
    if matches!(action.as_str(), "up" | "start" | "restart") {
        crate::antigravity::ensure_installed(port);
    }
    if matches!(action.as_str(), "up" | "config") {
        generate(
            &root,
            &home().ok_or_else(|| error("Home directory unavailable."))?,
        )?;
    }
    let relay_setting = config::setting("BITBUDDIES_CIRCUIT_RELAY_ORIGIN").unwrap_or_default();
    let local_host_setting = config::setting("BITBUDDIES_CIRCUIT_LOCAL_HOST").unwrap_or_default();
    let relay_origin = if matches!(action.as_str(), "up" | "config" | "logs" | "down") {
        circuit_relay_origin(&relay_setting, &local_host_setting)?
    } else {
        None
    };
    let compose = || {
        let mut command = tokio::process::Command::new(&docker);
        command.current_dir(&root);
        command.args(BASE);
        if root.join(OVERRIDE).is_file() {
            command.args(["-f", OVERRIDE]);
        }
        if config::setting("BITBUDDIES_OWNER_LIVE").as_deref() == Ok("1") {
            command.args(["-f", "hosting/compose.owner-office.yml"]);
        }
        if let Some(origin) = relay_origin {
            command.args(["--profile", "circuit-hosting"]);
            command.env("BITBUDDIES_CIRCUIT_RELAY_ORIGIN", origin);
            command.env("BITBUDDIES_CIRCUIT_LOCAL_HOST", "1");
        }
        command.env("BITBUDDIES_PORT", port.to_string());
        command
    };
    if action == "up" && build && !compose().arg("build").status().await?.success() {
        return Err(error("Docker build failed. The running office has not been replaced.").into());
    }
    let mut command = if matches!(action.as_str(), "start" | "restart") {
        let mut command = tokio::process::Command::new(&docker);
        command.current_dir(&root).args(["container", &action, SERVICE]);
        command
    } else {
        let mut command = compose();
        command.arg(&action);
        command
    };
    if action == "config" {
        command.arg("--quiet");
    } else if action == "up" {
        command.args(["-d", "--no-build"]);
    } else if action == "logs" {
        if logs.is_empty() {
            logs.push("-f".into());
        }
        command.args(logs).arg(SERVICE);
    }
    let drain = if matches!(action.as_str(), "up" | "restart") {
        dot_drain::Drain::begin(&docker).await?
    } else {
        None
    };
    let status = if let Some(drain) = drain {
        let result = drain.replace(&mut command).await;
        drain.release().await;
        result?
    } else {
        command.status().await?
    };
    if !status.success() {
        return Err(error(format!("Docker {action} exited with {status}.")).into());
    }
    if matches!(action.as_str(), "up" | "start" | "restart") {
        let deadline = Instant::now() + Duration::from_secs(120);
        loop {
            if health(&client, &url)
                .await
                .is_some_and(|state| is_docker_server(&state))
            {
                println!("BitBuddies available at {url}/");
                if let Some(id) = workspace_target(&docker, port).await? {
                    workspace_bridge(&id, port)?;
                }
                break;
            }
            if Instant::now() >= deadline {
                return Err(error(
                    "The container did not respond to the health check within 120 seconds.",
                )
                .into());
            }
            tokio::time::sleep(Duration::from_secs(2)).await;
        }
    }
    Ok(())
}

#[cfg(test)]
mod preview_port_tests {
    #[test]
    fn new_installations_use_the_default_portal_and_existing_launchers_keep_their_port() {
        use super::{DEFAULT_CIRCUIT_RELAY, circuit_relay_origin};
        assert_eq!(circuit_relay_origin("", "").unwrap(), Some(DEFAULT_CIRCUIT_RELAY));
        assert_eq!(circuit_relay_origin("", "1").unwrap(), None);
        assert_eq!(circuit_relay_origin("", "0").unwrap(), None);
        assert_eq!(circuit_relay_origin("https://circuit.example.net", "1").unwrap(), Some("https://circuit.example.net"));
        assert!(circuit_relay_origin("https://circuit.example.net/path", "").is_err());
    }

    #[test]
    fn docker_can_skip_preview_bindings_without_changing_the_office_ports() {
        for remote in [false, true] {
            assert!(super::preview_ports(None, remote, Some("0")).unwrap().is_empty());
            assert!(super::preview_ports(Some("4800-4809"), remote, Some("0")).unwrap().is_empty());
        }
    }

    #[test]
    fn previews_publish_their_whole_port_range() {
        let published = super::preview_ports(Some("4800-4849"), false, None).unwrap();
        assert!(!published.is_empty() && published.iter().all(|binding| {
            binding.as_str().unwrap().ends_with(":4800-4849:4800-4849")
        }));
        assert!(super::preview_ports(Some("80-90"), false, None).is_err());
        assert!(super::preview_ports(Some("4800"), false, None).is_err());
    }
}
