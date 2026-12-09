use crate::{
    host_files::{error, optional, private_dir, write},
    host_hooks::home,
    host_install,
    host_tls::{self, REMOTE_PREFIX},
    office::display_path,
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use scrypt::{Params, scrypt};
use std::{
    collections::{BTreeMap, BTreeSet},
    env, fs,
    io::{self, BufRead, Read, Write},
    net::{Ipv4Addr, TcpListener},
    path::Path,
    process::{Command, Stdio},
};
use unicode_normalization::UnicodeNormalization;

const SERVICE: &str = "com.bitbuddies.remote-mdns";
const UNIT: &str = "bitbuddies-remote-mdns.service";
const REMOTE_KEYS: &[&str] = &[
    "USER",
    "PASSWORD",
    "PASSWORD_HASH",
    "BIND",
    "PORT",
    "HTTP_PORT",
    "NAME",
    "DOMAIN",
    "ALLOW",
];

#[derive(Default)]
struct Options {
    user: Option<String>,
    name: Option<String>,
    domain: Option<String>,
    port: Option<u16>,
    allow: Option<String>,
    password_stdin: bool,
    no_service: bool,
    off: bool,
}

fn parse(mut args: impl Iterator<Item = String>) -> io::Result<Option<Options>> {
    let mut options = Options::default();
    if args.next().filter(|mode| mode == "setup").is_none() {
        return Err(error("Use remote setup."));
    }
    while let Some(arg) = args.next() {
        let mut value = || {
            args.next()
                .filter(|val| !val.starts_with("--"))
                .ok_or_else(|| error(format!("Missing value for {arg}.")))
        };
        match arg.as_str() {
            "-h" | "--help" => {
                println!(
                    "remote setup [--user USERNAME] [--name HOSTNAME] [--domain DOMAIN] [--port PORT]\n  [--allow permissions,terminal,messages,spawn|full|none] [--password-stdin] [--no-service] [--off]"
                );
                return Ok(None);
            }
            "--user" => options.user = Some(value()?),
            "--name" => options.name = Some(value()?),
            "--domain" => options.domain = Some(value()?),
            "--port" => {
                options.port = Some(
                    value()?
                        .parse()
                        .ok()
                        .filter(|v| *v != 0)
                        .ok_or_else(|| error("Invalid HTTPS port."))?,
                )
            }
            "--allow" => options.allow = Some(value()?),
            "--password-stdin" => options.password_stdin = true,
            "--no-service" => options.no_service = true,
            "--off" => options.off = true,
            _ => return Err(error(format!("Unknown option: {arg}."))),
        }
    }
    Ok(Some(options))
}

fn password_hash(password: &str) -> io::Result<String> {
    let pass = password.nfc().collect::<String>();
    let mut salt = [0u8; 16];
    getrandom::fill(&mut salt).map_err(|err| error(err.to_string()))?;
    let mut hash = [0u8; 32];
    let params = Params::new(15, 8, 1, 32).map_err(|_| error("Invalid scrypt parameters."))?;
    scrypt(pass.as_bytes(), &salt, &params, &mut hash)
        .map_err(|_| error("Could not hash the password."))?;
    Ok(format!(
        "scrypt:15:8:1:{}:{}",
        URL_SAFE_NO_PAD.encode(salt),
        URL_SAFE_NO_PAD.encode(hash)
    ))
}

fn valid_password(password: &str, user: &str) -> bool {
    (10..=1024).contains(&password.chars().count())
        && password.trim() == password
        && !password.chars().any(char::is_control)
        && password.to_lowercase() != user.to_lowercase()
}

fn ask(question: &str, default: &str) -> io::Result<String> {
    print!("{question} [{default}] ");
    io::stdout().flush()?;
    let mut answer = String::new();
    if io::stdin().read_line(&mut answer)? == 0 {
        return Err(error("End of input."));
    }
    let answer = answer.trim();
    Ok(if answer.is_empty() {
        default.to_owned()
    } else {
        answer.to_owned()
    })
}

fn env_edit(current: &str, patch: &BTreeMap<String, Option<String>>) -> Vec<u8> {
    let source: Vec<_> = current.lines().collect();
    let mut locations = BTreeMap::<&str, Vec<usize>>::new();
    for (row, line) in source.iter().enumerate() {
        let field = line.trim_start();
        let assignment = field.strip_prefix("export ").unwrap_or(field);
        if let Some((name, _)) = assignment.split_once('=') {
            locations.entry(name.trim()).or_default().push(row);
        }
    }

    let mut revisions = BTreeMap::new();
    let mut additions = Vec::new();
    for (name, value) in patch {
        let rendered = value.as_ref().map(|value| format!("{name}='{value}'"));
        match locations.get(name.as_str()).and_then(|rows| rows.split_first()) {
            Some((&first, rest)) => {
                revisions.insert(first, rendered);
                revisions.extend(rest.iter().map(|&row| (row, None)));
            }
            None => additions.extend(rendered),
        }
    }

    let mut bytes = Vec::with_capacity(current.len());
    let mut write_line = |line: &str| {
        bytes.extend_from_slice(line.as_bytes());
        bytes.push(b'\n');
    };
    for (row, original) in source.into_iter().enumerate() {
        match revisions.get(&row) {
            Some(Some(new)) => write_line(new),
            Some(None) => {}
            None => write_line(original),
        }
    }
    for line in additions {
        write_line(&line);
    }
    bytes
}

fn service_cmd(bin: &str, args: &[&str]) -> io::Result<()> {
    let status = Command::new(bin).args(args).stdin(Stdio::null()).status()?;
    if !status.success() {
        return Err(error(format!(
            "{bin} did not complete the service configuration."
        )));
    }
    Ok(())
}

fn unit_quote(argument: &str) -> String {
    let escaped = argument
        .replace('\\', "\\\\")
        .replace('"', "\\\"")
        .replace('%', "%%")
        .replace('$', "$$")
        .replace('\n', "\\n")
        .replace('\r', "\\r");
    format!("\"{escaped}\"")
}

fn xml(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn service(home: &Path, root: &Path, binary: Option<&Path>) -> io::Result<()> {
    if cfg!(target_os = "linux") {
        let path = home.join(".config/systemd/user").join(UNIT);
        if let Some(binary) = binary {
            let exec = unit_quote(&display_path(binary));
            let cwd = unit_quote(&display_path(root));
            let body = format!(
                "[Unit]\nDescription=BitBuddies mDNS advertisement\nAfter=network-online.target\n\n[Service]\nWorkingDirectory={cwd}\nExecStart={exec} bitbuddies-remote-mdns\nRestart=always\nRestartSec=10\n\n[Install]\nWantedBy=default.target\n"
            );
            let raw = optional(&path)?;
            write(&path, raw.as_deref(), body.as_bytes(), false)?;
            service_cmd("systemctl", &["--user", "daemon-reload"])?;
            service_cmd("systemctl", &["--user", "enable", UNIT])?;
            service_cmd("systemctl", &["--user", "restart", UNIT])?;
        } else if path.is_file() {
            service_cmd("systemctl", &["--user", "disable", "--now", UNIT])?;
            fs::remove_file(path)?;
            service_cmd("systemctl", &["--user", "daemon-reload"])?;
        }
    } else if cfg!(target_os = "macos") {
        let path = home
            .join("Library/LaunchAgents")
            .join(format!("{SERVICE}.plist"));
        let uid = Command::new("/usr/bin/id").arg("-u").output()?;
        let uid = String::from_utf8_lossy(&uid.stdout);
        let uid = uid.trim();
        if uid.is_empty() || !uid.bytes().all(|b| b.is_ascii_digit()) {
            return Err(error(
                "Could not identify LaunchAgent user.",
            ));
        }
        let gui = format!("gui/{uid}");
        if let Some(binary) = binary {
            let logs = home.join(".bitbuddies/logs");
            private_dir(&logs)?;
            let logfile = xml(&display_path(&logs.join("remote-mdns.log")));
            let cwd = xml(&display_path(root));
            let program = xml(&display_path(binary));
            let body = format!(
                r#"<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>Label</key><string>{SERVICE}</string>
<key>WorkingDirectory</key><string>{cwd}</string>
<key>ProgramArguments</key><array><string>{program}</string><string>bitbuddies-remote-mdns</string></array>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
<key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>10</integer>
<key>StandardOutPath</key><string>{logfile}</string><key>StandardErrorPath</key><string>{logfile}</string>
</dict></plist>
"#
            );
            let raw = optional(&path)?;
            let _ = Command::new("launchctl")
                .args(["bootout", &format!("{gui}/{SERVICE}")])
                .output();
            write(&path, raw.as_deref(), body.as_bytes(), false)?;
            service_cmd("launchctl", &["bootstrap", &gui, &display_path(&path)])?;
        } else if path.is_file() {
            let _ = Command::new("launchctl")
                .args(["bootout", &format!("{gui}/{SERVICE}")])
                .output();
            fs::remove_file(path)?;
        }
    }
    Ok(())
}

pub fn run(args: impl Iterator<Item = String>) -> io::Result<()> {
    let Some(options) = parse(args)? else {
        return Ok(());
    };
    let root = env::current_dir()?;
    let path = root.join(".env");
    let home = home().ok_or_else(|| error("Home directory unavailable."))?;
    let raw = optional(&path)?;
    let current = std::str::from_utf8(raw.as_deref().unwrap_or(&[]))
        .map_err(|_| error("The .env file is not in UTF-8."))?;
    let mut patch: BTreeMap<String, Option<String>> = REMOTE_KEYS
        .iter()
        .map(|key| (format!("{REMOTE_PREFIX}{key}"), None))
        .collect();
    if options.off {
        if raw.is_some() {
            write(&path, raw.as_deref(), &env_edit(current, &patch), false)?;
        }
        if !options.no_service {
            service(&home, &root, None)?;
        }
        println!("Remote access disabled.");
        return Ok(());
    }
    let existing: BTreeMap<_, _> = dotenvy::from_read_iter(current.as_bytes())
        .filter_map(Result::ok)
        .collect();
    let previous = |key: &str| existing.get(key).map(String::as_str);
    let interactive = !options.password_stdin;
    let user = match options.user {
        Some(user) => user,
        None if interactive => {
            let account = env::var("USERNAME")
                .or_else(|_| env::var("USER"))
                .unwrap_or_default();
            ask(
                "Username",
                previous("BITBUDDIES_REMOTE_USER").unwrap_or(&account),
            )?
        }
        None => return Err(error("Enter --user when using --password-stdin .")),
    };
    if user.is_empty()
        || user
            .chars()
            .any(|c| c.is_whitespace() || c.is_control() || c == '\'' || c == '\\')
    {
        return Err(error("Invalid username."));
    }
    let name = match options.name {
        Some(name) => name,
        None if interactive => ask(
            ".local hostname",
            previous("BITBUDDIES_REMOTE_NAME").unwrap_or("bitbuddies"),
        )?,
        None => "bitbuddies".into(),
    }
    .to_ascii_lowercase();
    let domain = match options.domain {
        Some(domain) => domain,
        None if interactive => ask(
            "Custom domain (optional)",
            previous("BITBUDDIES_REMOTE_DOMAIN").unwrap_or(""),
        )?,
        None => "".into(),
    }
    .trim()
    .to_ascii_lowercase();
    let domain = (!domain.is_empty()).then_some(domain);
    if !host_tls::valid_label(&name)
        || domain
            .as_deref()
            .is_some_and(|d| !host_tls::valid_domain(d))
    {
        return Err(error("Invalid .local name or domain."));
    }
    let allow = options
        .allow
        .or_else(|| previous("BITBUDDIES_REMOTE_ALLOW").map(str::to_owned))
        .map(|value| value.trim().to_ascii_lowercase())
        .filter(|value| !value.is_empty());
    // `full` opens everything the owner does at home, terminals included, so it stands alone.
    if allow.as_deref().is_some_and(|raw| {
        (raw.contains("full") && raw.trim() != "full") || raw.split(',').any(|part| {
            !matches!(
                part.trim(),
                "permissions" | "terminal" | "messages" | "spawn" | "full" | "none"
            )
        })
    }) {
        return Err(error("Invalid remote access capabilities."));
    }
    let password = if interactive {
        loop {
            let password = rpassword::prompt_password("Password (at least 10 characters): ")?;
            if valid_password(&password, &user)
                && rpassword::prompt_password("Confirm the password: ")? == password
            {
                break password;
            }
            eprintln!("Use a valid password and confirm it again.");
        }
    } else {
        let mut password = String::new();
        io::stdin().lock().take(8192).read_line(&mut password)?;
        password.trim_end_matches(['\r', '\n']).to_owned()
    };
    if !valid_password(&password, &user) {
        return Err(error(
            "Invalid password. Use at least 10 characters, omit leading and trailing spaces, and choose a value different from the username.",
        ));
    }
    let free = |port| TcpListener::bind((Ipv4Addr::UNSPECIFIED, port)).is_ok();
    let port = options
        .port
        .or_else(|| {
            previous("BITBUDDIES_REMOTE_PORT")
                .and_then(|p| p.parse().ok())
                .filter(|p| *p != 0)
        })
        .unwrap_or_else(|| if free(443) { 443 } else { 4748 });
    let http = (port == 443 && (previous("BITBUDDIES_REMOTE_HTTP_PORT") == Some("80") || free(80)))
        .then_some("80".to_owned());
    let mut hosts: BTreeSet<_> = previous("BITBUDDIES_ALLOWED_HOSTS")
        .unwrap_or("")
        .split(',')
        .map(str::trim)
        .filter(|host| !host.is_empty() && !host.contains(['\'', '\r', '\n', '\\']))
        .map(str::to_owned)
        .collect();
    hosts.insert(format!("{name}.local"));
    hosts.extend(domain.iter().cloned());
    let digest = password_hash(&password)?;
    drop(password);
    let cert = host_tls::ensure(&home, &name, domain.as_deref(), true)?;
    for (key, value) in [
        ("USER", Some(user)),
        ("PASSWORD_HASH", Some(digest)),
        ("BIND", Some("0.0.0.0".into())),
        ("PORT", Some(port.to_string())),
        ("HTTP_PORT", http),
        ("NAME", Some(name.clone())),
        ("DOMAIN", domain.clone()),
        ("ALLOW", allow.clone()),
    ] {
        patch.insert(format!("{REMOTE_PREFIX}{key}"), value);
    }
    patch.insert(
        "BITBUDDIES_ALLOWED_HOSTS".into(),
        Some(hosts.into_iter().collect::<Vec<_>>().join(",")),
    );
    write(&path, raw.as_deref(), &env_edit(current, &patch), false)?;
    let port_suffix = if port == 443 {
        String::new()
    } else {
        format!(":{port}")
    };
    println!("HTTPS configured for https://{name}.local{port_suffix}");
    if let Some(domain) = domain {
        println!("Configured domain: https://{domain}{port_suffix}");
    }
    if cert.new_ca {
        println!("A new local CA has been created.");
    }
    if allow.as_deref() == Some("full") {
        println!(
            "Full access: whoever signs in can open terminals and run agents on this machine. Changes are recorded in remote-audit.jsonl."
        );
    }
    println!(
        "CA certificate: {}",
        cert.server.join("ca.crt").display()
    );
    println!("{}", cert.fingerprint);
    if !options.no_service {
        service(&home, &root, Some(&host_install::binary()?))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remote_setup_changes_only_the_selected_dotenv_assignments() {
        let input = concat!(
            "# header\r\nexport BITBUDDIES_REMOTE_USER = old\r\n\r\n",
            "KEEP=hello # comment\r\nBITBUDDIES_REMOTE_USER=duplicate\r\n",
            "BITBUDDIES_REMOTE_PORT =8081\r\nBITBUDDIES_REMOTE_PORT=8082\r\n",
            "BITBUDDIES_REMOTE_USERNAME=separate"
        );
        let patch = BTreeMap::from([
            ("BITBUDDIES_REMOTE_USER".into(), Some("local operator".into())),
            ("BITBUDDIES_REMOTE_PORT".into(), None),
            ("BITBUDDIES_REMOTE_NAME".into(), Some("home.local".into())),
            ("BITBUDDIES_REMOTE_BIND".into(), Some("127.0.0.1".into())),
        ]);
        let expected = concat!(
            "# header\nBITBUDDIES_REMOTE_USER='local operator'\n\n",
            "KEEP=hello # comment\nBITBUDDIES_REMOTE_USERNAME=separate\n",
            "BITBUDDIES_REMOTE_BIND='127.0.0.1'\nBITBUDDIES_REMOTE_NAME='home.local'\n"
        );
        assert_eq!(env_edit(input, &patch), expected.as_bytes());
        assert_eq!(env_edit(expected, &patch), expected.as_bytes());
        assert_eq!(env_edit("X=1\r\nX=2", &BTreeMap::from([("X".into(), None)])), b"");
    }
}
