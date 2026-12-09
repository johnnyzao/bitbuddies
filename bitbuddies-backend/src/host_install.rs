use crate::{
    config::{self, Profile, Provider},
    host_files::{error, settings, write_json},
    host_hooks::{absolute_path, home},
    office::display_path,
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use serde_json::{Map, Value, json};
use std::{
    env, io,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};

const CODEX_HOOK: &str = "bitbuddies-codex-hook";
const CLAUDE_HOOK: &str = "bitbuddies-claude-permission-hook";
const STATUSLINE: &str = "bitbuddies-statusline";
const PERMISSION_PLUGIN: &str = "bitbuddies-permissions@bitbuddies";
const MESSAGE_PLUGIN: &str = "bitbuddies-messages@bitbuddies";
const RENAMED_PLUGINS: [(&str, &str); 2] = [
    (PERMISSION_PLUGIN, "bitbuddies-permissoes@bitbuddies"),
    (MESSAGE_PLUGIN, "bitbuddies-mensagens@bitbuddies"),
];
const PERMISSION: &str = "PermissionRequest";
const CODEX_EVENTS: [&str; 9] = [
    "SessionStart",
    "SessionEnd",
    "UserPromptSubmit",
    "PreToolUse",
    "PostToolUse",
    "Stop",
    "SubagentStart",
    "SubagentStop",
    PERMISSION,
];

#[derive(Clone, Copy, Eq, PartialEq)]
pub enum Kind {
    Codex,
    Hooks,
    Statusline,
    Mods,
}

#[derive(Clone, Copy, Eq, PartialEq)]
enum Action {
    Install,
    Uninstall,
    Status,
}

struct Options {
    action: Action,
    dry_run: bool,
    port: u16,
    wait: u32,
    accounts: Vec<String>,
    permissions: Option<bool>,
    messages: Option<bool>,
    claude: Option<PathBuf>,
    marketplace: Option<String>,
}

fn parse(kind: Kind, mut args: impl Iterator<Item = String>) -> io::Result<Option<Options>> {
    let mut action = None;
    let mut options = Options {
        action: Action::Status,
        dry_run: false,
        port: config::setting("BITBUDDIES_PORT")
            .ok()
            .and_then(|port| port.parse().ok())
            .filter(|port| *port != 0)
            .unwrap_or(4747),
        wait: if kind == Kind::Codex { 25 } else { 300 },
        accounts: Vec::new(),
        permissions: None,
        messages: None,
        claude: None,
        marketplace: None,
    };
    while let Some(arg) = args.next() {
        let mut value = || {
            args.next()
                .filter(|val| !val.starts_with("--"))
                .ok_or_else(|| error(format!("Missing value for {arg}.")))
        };
        match arg.as_str() {
            "-h" | "--help" => {
                println!("install | uninstall | status [--dry-run] [--account PROFILE]");
                match kind {
                    Kind::Codex => println!("Options: --port PORT --wait SECONDS (5–120)"),
                    Kind::Hooks => println!("Options: --port PORT --timeout SECONDS (5–86400)"),
                    Kind::Mods => {
                        println!("Options: --marketplace HTTPS_GIT_URL --with-permissions --no-permissions --with-messages --no-messages --claude PATH")
                    }
                    Kind::Statusline => {}
                }
                return Ok(None);
            }
            "install" if action.is_none() => action = Some(Action::Install),
            "uninstall" if action.is_none() => action = Some(Action::Uninstall),
            "status" if action.is_none() => action = Some(Action::Status),
            "--dry-run" => options.dry_run = true,
            "--account" => options.accounts.push(value()?),
            "--port" if matches!(kind, Kind::Hooks | Kind::Codex) => {
                options.port = value()?
                    .parse::<u16>()
                    .ok()
                    .filter(|port| *port != 0)
                    .ok_or_else(|| error("The port must be between 1 and 65535."))?;
            }
            "--wait" if kind == Kind::Codex => {
                options.wait = value()?
                    .parse::<u32>()
                    .ok()
                    .filter(|v| (5..=120).contains(v))
                    .ok_or_else(|| error("The wait should be between 5 and 120 seconds."))?;
            }
            "--timeout" if kind == Kind::Hooks => {
                options.wait = value()?
                    .parse::<u32>()
                    .ok()
                    .filter(|v| (5..=86400).contains(v))
                    .ok_or_else(|| error("The wait should be between 5 and 86400 seconds."))?;
            }
            "--no-permissions" if kind == Kind::Mods => options.permissions = Some(false),
            "--with-permissions" if kind == Kind::Mods => options.permissions = Some(true),
            "--no-messages" if kind == Kind::Mods => options.messages = Some(false),
            "--with-messages" if kind == Kind::Mods => options.messages = Some(true),
            "--claude" if kind == Kind::Mods => options.claude = Some(PathBuf::from(value()?)),
            "--marketplace" if kind == Kind::Mods => {
                let source = value()?;
                let url = reqwest::Url::parse(&source).map_err(|_| error("Invalid marketplace URL."))?;
                if url.scheme() != "https" || url.host_str().is_none()
                    || !url.username().is_empty() || url.password().is_some()
                    || url.query().is_some() || !url.path().ends_with(".git")
                {
                    return Err(error("Use an HTTPS Git marketplace URL ending in .git, with an optional #ref."));
                }
                options.marketplace = Some(source);
            }
            _ => return Err(error(format!("Unknown option: {arg}."))),
        }
    }
    options.action = action.ok_or_else(|| error("Choose install, uninstall or status."))?;
    if options.marketplace.is_some() && options.action != Action::Install {
        return Err(error("Use --marketplace with mod install."));
    }
    Ok(Some(options))
}

// The provider starts these commands through a shell. Keep the executable literal, including spaces.
fn shell_path(path: &Path) -> String {
    let raw = display_path(path);
    let raw = if cfg!(windows) {
        raw.replace('\\', "/")
    } else {
        raw
    };
    if !raw.contains(['$', '"', '\\', '\x60', '\n', '\r']) {
        format!("\"{raw}\"")
    } else {
        format!("'{}'", raw.replace('\'', "'\\''"))
    }
}

pub(crate) fn binary() -> io::Result<PathBuf> {
    let path = config::setting_os("BITBUDDIES_INTEGRATION_BIN")
        .filter(|p| !p.is_empty())
        .map(PathBuf::from)
        .map_or_else(env::current_exe, |path| path.canonicalize())?;
    if !path.is_file() {
        return Err(error("Rust executable path is not a file."));
    }
    Ok(path)
}

fn requested(kind: Kind, options: &Options, home: &Path) -> io::Result<Vec<Profile>> {
    let provider = if kind == Kind::Codex {
        Provider::Codex
    } else {
        Provider::Claude
    };
    let mut profiles: Vec<_> = config::profiles(home)
        .into_iter()
        .filter(|p| p.provider == provider)
        .collect();
    if options.accounts.is_empty() {
        return Ok(profiles);
    }
    let mut selected = Vec::new();
    for account in &options.accounts {
        let path = absolute_path(account, home).and_then(|p| p.canonicalize().ok());
        if let Some(index) = profiles
            .iter()
            .position(|p| p.id == *account || Some(&p.path) == path.as_ref())
        {
            selected.push(profiles.remove(index));
        } else if kind == Kind::Mods
            && let Some(path) = path.filter(|p| p.is_dir())
        {
            if !selected.iter().any(|p| p.path == path) {
                selected.push(Profile {
                    id: account.clone(),
                    path,
                    provider,
                });
            }
        } else {
            return Err(error(format!("Unknown profile: {account}.")));
        }
    }
    Ok(selected)
}

fn managed_handler(handler: &Value, kind: Kind) -> bool {
    let Some(cmd) = handler["command"]
        .as_str()
        .and_then(|cmd| shell_words::split(cmd).ok())
    else {
        return false;
    };
    let Some(subcommand) = cmd.get(1) else {
        return false;
    };
    let current = if kind == Kind::Codex { CODEX_HOOK } else { CLAUDE_HOOK };
    subcommand == current
}

fn hook_entry(kind: Kind, event: &str, executable: &Path, opts: &Options) -> Value {
    let command = shell_path(executable);
    if kind == Kind::Codex {
        let command = format!("{command} {CODEX_HOOK}");
        let mut entry = match event {
            PERMISSION => {
                json!({"type":"command","command":command,"timeout":opts.wait+10,"statusMessage":"Waiting for a response in BitBuddies…"})
            }
            "SessionEnd" => json!({"type":"command","command":command,"timeout":1}),
            // Codex waits for this one, because the session starts with what it answers.
            "SessionStart" => json!({"type":"command","command":command,"timeout":5}),
            _ => json!({"type":"command","command":command,"async":true,"timeout":5}),
        };
        if cfg!(windows) {
            // Codex cannot start a command that begins with a quote there. `command` still names the entry as ours.
            entry["commandWindows"] = json!(crate::antigravity::windows_command(&display_path(executable), CODEX_HOOK));
        }
        entry
    } else {
        let mut command = format!("{command} {CLAUDE_HOOK}");
        if opts.port != 4747 {
            command.push_str(&format!(" --port {}", opts.port));
        }
        if opts.wait != 300 {
            command.push_str(&format!(" --timeout {}", opts.wait));
        }
        json!({"type":"command","command":command,"timeout":opts.wait+30,"statusMessage":"Waiting for a response in BitBuddies…"})
    }
}

fn update_hooks(
    settings: &mut Value,
    kind: Kind,
    replacement: Option<(&Options, &Path)>,
) -> io::Result<()> {
    let install_events: &[&str] = if kind == Kind::Codex {
        &CODEX_EVENTS
    } else {
        &[PERMISSION]
    };
    let mut hooks = match settings.get("hooks") {
        None => Map::new(),
        Some(value) => value
            .as_object()
            .cloned()
            .ok_or_else(|| error("The hooks field needs to be an object."))?,
    };
    let names: Vec<_> = if replacement.is_none() && kind == Kind::Codex {
        hooks.keys().cloned().collect()
    } else {
        install_events
            .iter()
            .map(|name| (*name).to_owned())
            .collect()
    };
    for event in names {
        let entry = replacement.map(|(options, bin)| hook_entry(kind, &event, bin, options));
        let mut found = false;
        let original = match hooks.get(&event) {
            Some(raw) => raw
                .as_array()
                .ok_or_else(|| error(format!("Invalid format for hooks.{event}.")))?
                .as_slice(),
            None => &[],
        };
        let mut groups = Vec::new();
        for group in original {
            let Some(handlers) = group["hooks"].as_array() else {
                groups.push(group.clone());
                continue;
            };
            let mut kept = Vec::new();
            for handler in handlers {
                if !managed_handler(handler, kind) {
                    kept.push(handler.clone());
                } else if !found {
                    if let Some(ref handler) = entry {
                        kept.push(handler.clone());
                    }
                    found = true;
                }
            }
            if kept.is_empty() && !handlers.is_empty() {
                continue;
            }
            let mut group = group.clone();
            group["hooks"] = json!(kept);
            groups.push(group);
        }
        if !found && let Some(entry) = entry {
            groups.push(if kind == Kind::Hooks {
                json!({"matcher":"*","hooks":[entry]})
            } else {
                json!({"hooks":[entry]})
            });
        }
        if groups.is_empty() {
            hooks.remove(&event);
        } else {
            hooks.insert(event, json!(groups));
        }
    }
    if hooks.is_empty() {
        settings.as_object_mut().unwrap().remove("hooks");
    } else {
        settings["hooks"] = Value::Object(hooks);
    }
    Ok(())
}

fn original_statusline(command: &str) -> io::Result<Option<String>> {
    let parsed = shell_words::split(command);
    let parts = match parsed {
        Ok(parts) => parts,
        Err(_) if command.contains("statusline-tap.mjs") || command.contains(STATUSLINE) => {
            return Err(error("The BitBuddies statusline has an unknown format."));
        }
        Err(_) => return Ok(None),
    };
    let Some(subcommand) = parts.get(1) else {
        return Ok(None);
    };
    if subcommand == STATUSLINE && parts.get(2).is_some_and(|opt| opt == "--encoded") {
        let raw = parts
            .get(3)
            .and_then(|encoded| URL_SAFE_NO_PAD.decode(encoded).ok())
            .and_then(|raw| String::from_utf8(raw).ok())
            .ok_or_else(|| error("The original statusline is unreadable."))?;
        return Ok(Some(raw));
    }
    if subcommand == STATUSLINE
        || subcommand
            .replace('\\', "/")
            .ends_with("/scripts/statusline-tap.mjs")
    {
        match parts.get(2).map(String::as_str) {
            None => Ok(Some(String::new())),
            Some("--") => Ok(Some(parts[3..].join(" "))),
            _ => Err(error("The BitBuddies statusline has an unknown format.")),
        }
    } else {
        Ok(None)
    }
}

fn update_statusline(settings: &mut Value, executable: Option<&Path>) -> io::Result<()> {
    let current = match settings.get("statusLine") {
        None => "",
        Some(line) => {
            if line.get("type").is_some_and(|kind| kind != "command") {
                return if executable.is_none() {
                    Ok(())
                } else {
                    Err(error("Statusline is not a command."))
                };
            }
            line["command"]
                .as_str()
                .ok_or_else(|| error("The statusline command is unreadable."))?
        }
    };
    let saved = original_statusline(current)?;
    if let Some(executable) = executable {
        let original = saved.as_deref().unwrap_or(current);
        let command = if original.is_empty() {
            format!("{} {STATUSLINE}", shell_path(executable))
        } else {
            format!(
                "{} {STATUSLINE} --encoded {}",
                shell_path(executable),
                URL_SAFE_NO_PAD.encode(original)
            )
        };
        settings["statusLine"]["type"] = json!("command");
        settings["statusLine"]["command"] = json!(command);
    } else if let Some(original) = saved {
        if original.is_empty() {
            settings.as_object_mut().unwrap().remove("statusLine");
        } else {
            settings["statusLine"]["command"] = json!(original);
        }
    }
    Ok(())
}

fn update_profile(
    profile: &Profile,
    kind: Kind,
    options: &Options,
    bin: &Path,
) -> io::Result<bool> {
    let path = profile.path.join(if kind == Kind::Codex {
        "hooks.json"
    } else {
        "settings.json"
    });
    let (raw, mut value) = settings(&path)?;
    let before = value.clone();
    let install = options.action == Action::Install;
    let status = options.action == Action::Status;
    if kind == Kind::Statusline {
        update_statusline(&mut value, install.then_some(bin))?;
    } else if kind == Kind::Hooks
        && install
        && (value["enabledPlugins"][PERMISSION_PLUGIN] == true
            || value["enabledPlugins"][RENAMED_PLUGINS[0].1] == true)
    {
        return Err(error(
            "The permission plugin is enabled. Use mod install to update the plugin.",
        ));
    } else {
        update_hooks(&mut value, kind, install.then_some((options, bin)))?;
    }
    let changed = before != value;
    if status {
        println!(
            "{}: {}",
            profile.id,
            if changed { "instalado" } else { "por instalar" }
        );
    } else if !changed {
        println!("{}: no changes", profile.id);
    } else if options.dry_run {
        println!("{}: proposed change in {}", profile.id, path.display());
    } else {
        write_json(&path, raw.as_deref(), &value, true)?;
        println!("{}: configuration updated", profile.id);
    }
    Ok(changed)
}

async fn claude(bin: &Path, profile: &Path, args: &[&str]) -> io::Result<Vec<u8>> {
    let mut command = tokio::process::Command::new(bin);
    command
        .args(args)
        .env("CLAUDE_CONFIG_DIR", display_path(profile))
        .env_remove("CLAUDECODE")
        .env_remove("CLAUDE_CODE_ENTRYPOINT")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    let wait = if args.starts_with(&["plugin", "marketplace"]) { 150 } else { 45 };
    let output = tokio::time::timeout(Duration::from_secs(wait), command.output())
        .await
        .map_err(|_| error("Claude Code timed out."))??;
    if !output.status.success() {
        return Err(error(format!(
            "Claude Code returned an error in {}.",
            args.join(" ")
        )));
    }
    Ok(output.stdout)
}

fn cli_json(output: &[u8]) -> io::Result<Value> {
    if let Ok(value) = serde_json::from_slice(output) {
        return Ok(value);
    }
    for (index, _) in output
        .iter()
        .enumerate()
        .filter(|(_, byte)| matches!(byte, b'[' | b'{'))
    {
        if let Ok(value) = serde_json::from_slice(&output[index..]) {
            return Ok(value);
        }
    }
    Err(error("Claude Code returned an unreadable list."))
}

async fn replace_directory_marketplace(
    claude_bin: &Path,
    profile: &Path,
    settings_path: &Path,
    source: &str,
) -> io::Result<()> {
    let (raw, mut config) = settings(settings_path)?;
    // Claude rejects a changed source when its previous declaration is still present.
    // Do not remove the marketplace via CLI: that also uninstalls its plugins.
    let declared = config["extraKnownMarketplaces"]
        .as_object_mut()
        .and_then(|entries| entries.remove("bitbuddies"));
    if let Some(entry) = &declared {
        if entry["source"]["source"] != "directory" {
            return Err(error("The BitBuddies marketplace is no longer declared as a directory."));
        }
        write_json(settings_path, raw.as_deref(), &config, true)?;
    }

    let result = async {
        claude(claude_bin, profile, &["plugin", "marketplace", "add", source]).await?;
        let output = claude(claude_bin, profile, &["plugin", "marketplace", "list", "--json"]).await?;
        if cli_json(&output)?.as_array().is_some_and(|entries| {
            entries.iter().any(|entry| entry["name"] == "bitbuddies" && entry["source"] == "git")
        }) {
            Ok(())
        } else {
            Err(error("The Git repository did not register a marketplace named bitbuddies."))
        }
    }.await;

    if result.is_err() && let Some(entry) = declared {
        let (raw, mut latest) = settings(settings_path)?;
        if let Some(entries) = latest["extraKnownMarketplaces"].as_object_mut()
            && !entries.contains_key("bitbuddies")
        {
            entries.insert("bitbuddies".into(), entry);
            write_json(settings_path, raw.as_deref(), &latest, false)?;
        }
    }
    result
}

async fn update_mods(profile: &Profile, opts: &Options, bin: &Path, root: &Path) -> io::Result<()> {
    let claude_bin = opts
        .claude
        .clone()
        .filter(|p| p.is_file())
        .or_else(|| {
            if opts
                .claude
                .as_deref()
                .is_none_or(|p| p == Path::new("claude"))
            {
                config::executable("BITBUDDIES_CLAUDE_BIN", "claude")
            } else {
                None
            }
        })
        .ok_or_else(|| error("Claude Code executable unavailable."))?;
    let marketplaces = cli_json(
        &claude(
            &claude_bin,
            &profile.path,
            &["plugin", "marketplace", "list", "--json"],
        )
        .await?,
    )?;
    let plugins =
        cli_json(&claude(&claude_bin, &profile.path, &["plugin", "list", "--json"]).await?)?;
    let markets = marketplaces
        .as_array()
        .ok_or_else(|| error("Invalid marketplace list."))?;
    let plugins = plugins
        .as_array()
        .or_else(|| plugins["installed"].as_array())
        .ok_or_else(|| error("Invalid plugin list."))?;
    let installed = |id: &str| {
        plugins
            .iter()
            .find(|p| p["id"] == id && p.get("scope").is_none_or(|scope| scope == "user"))
    };
    let market = |id: &str| markets.iter().find(|entry| entry["name"] == id);
    let owned = ["bitbuddies@bitbuddies", PERMISSION_PLUGIN, MESSAGE_PLUGIN];
    let renamed_ids = || RENAMED_PLUGINS.into_iter().map(|(_, previous)| previous);
    if opts.action == Action::Status {
        for id in owned.into_iter().chain(renamed_ids()) {
            if let Some(plugin) = installed(id) {
                println!(
                    "{}: {id} ({})",
                    profile.id,
                    if plugin["enabled"] == false {
                        "disabled"
                    } else {
                        "enabled"
                    }
                );
            }
        }
        return Ok(());
    }
    let settings_path = profile.path.join("settings.json");
    let (raw, mut config) = settings(&settings_path)?;
    let before = config.clone();
    let install = opts.action == Action::Install;
    let current_market = market("bitbuddies");
    let hosted = opts.marketplace.is_some()
        || current_market.is_some_and(|entry| entry["source"] == "git" || entry["source"] == "github");
    let selected = |id, preference: Option<bool>| {
        preference.unwrap_or_else(|| {
            !hosted || installed(id).is_some() || renamed_ids().any(|previous| {
                RENAMED_PLUGINS.contains(&(id, previous)) && installed(previous).is_some()
            })
        })
    };
    let permissions = selected(PERMISSION_PLUGIN, opts.permissions);
    let messages = selected(MESSAGE_PLUGIN, opts.messages);
    if install && !hosted && !root.join(".claude-plugin/marketplace.json").is_file() {
        return Err(error("Run mod install from the project folder or specify --marketplace."));
    }
    if install && permissions {
        if config.get("env").is_some_and(|value| !value.is_object()) {
            return Err(error(
                "Claude Code's env field needs to be an object.",
            ));
        }
        config["env"]["BITBUDDIES_INTEGRATION_BIN"] = json!(display_path(bin));
        // Validate and replace the direct hook in the same profile update.
        update_hooks(&mut config, Kind::Hooks, None)?;
    }
    if install {
        update_statusline(&mut config, None)?;
    }
    let step = |args: Vec<String>| {
        let profile = &profile.path;
        let claude_bin = &claude_bin;
        async move {
            if opts.dry_run {
                println!("{}: claude {}", profile.display(), args.join(" "));
                return Ok(());
            }
            let args: Vec<_> = args.iter().map(String::as_str).collect();
            claude(claude_bin, profile, &args).await.map(|_| ())
        }
    };
    for id in owned.into_iter().chain(renamed_ids()).filter(|_| !install) {
        if installed(id).is_some() {
            step(
                ["plugin", "uninstall", id, "--scope", "user"]
                    .map(str::to_owned)
                    .to_vec(),
            )
            .await?;
        }
    }
    if !install && current_market.is_some() {
        step(
            ["plugin", "marketplace", "remove", "bitbuddies"]
                .map(str::to_owned)
                .to_vec(),
        )
        .await?;
    }
    if install {
        let root = display_path(root);
        let source = opts.marketplace.as_deref().map(|source| {
            source.split_once('#').map_or((source, None), |(url, reference)| (url, Some(reference)))
        });
        let same = if let Some((url, reference)) = source {
            current_market.is_some_and(|m| {
                m["source"] == "git" && m["url"] == url && m["ref"].as_str() == reference
            })
        } else {
            hosted || current_market.and_then(|m| m["path"].as_str())
                .is_some_and(|path| crate::office::path_key(path) == crate::office::path_key(&root))
        };
        if !same && let Some(source) = &opts.marketplace
            && current_market.is_some_and(|m| m["source"] == "directory")
            && !opts.dry_run
        {
            replace_directory_marketplace(&claude_bin, &profile.path, &settings_path, source).await?;
        } else {
            step([
                "plugin", "marketplace", if same { "update" } else { "add" },
                if same { "bitbuddies" } else { opts.marketplace.as_deref().unwrap_or(&root) },
            ].map(str::to_owned).to_vec()).await?;
        }
        for id in owned {
            if (id == PERMISSION_PLUGIN && !permissions) || (id == MESSAGE_PLUGIN && !messages) {
                continue;
            }

            let previous = RENAMED_PLUGINS
                .iter()
                .find(|(current, _)| *current == id)
                .and_then(|(_, previous)| installed(previous).map(|plugin| (*previous, plugin)));
            let current = installed(id);
            let operation = if current.is_some() { "update" } else { "install" };
            step(["plugin", operation, id, "--scope", "user"].map(str::to_owned).to_vec()).await?;

            if let Some((previous_id, previous_plugin)) = previous {
                // Keep the installed predecessor until the replacement has been configured.
                let operation = if previous_plugin["enabled"] == false { "disable" } else { "enable" };
                step(["plugin", operation, id, "--scope", "user"].map(str::to_owned).to_vec()).await?;
                step(["plugin", "uninstall", previous_id, "--scope", "user"].map(str::to_owned).to_vec()).await?;
            }
        }
    } else if let Some(env) = config.get_mut("env").and_then(Value::as_object_mut) {
        env.remove("BITBUDDIES_INTEGRATION_BIN");
        if env.is_empty() {
            config.as_object_mut().unwrap().remove("env");
        }
    }
    if config != before && !opts.dry_run {
        // The Claude CLI may have updated enabledPlugins in settings.json while managing the plugins.
        let (latest_raw, mut latest) = settings(&settings_path)?;
        for key in ["env", "hooks", "statusLine"] {
            if before.get(key) == config.get(key) {
                continue;
            }
            if latest.get(key) != before.get(key) || raw.is_some() && latest_raw.is_none() {
                return Err(error(
                    "Profile configuration changed. Run the installer again.",
                ));
            }
            if let Some(value) = config.get(key) {
                latest[key] = value.clone();
            } else {
                latest.as_object_mut().unwrap().remove(key);
            }
        }
        write_json(&settings_path, latest_raw.as_deref(), &latest, true)?;
    }
    Ok(())
}

#[tokio::main]
pub async fn run(kind: Kind, args: impl Iterator<Item = String>) -> io::Result<()> {
    let Some(options) = parse(kind, args)? else {
        return Ok(());
    };
    let home = home().ok_or_else(|| error("Home directory unavailable."))?;
    let profiles = requested(kind, &options, &home)?;
    if profiles.is_empty() {
        return Err(error("No profile found."));
    }
    let bin = binary()?;
    let root = env::current_dir()?;
    let mut changes = false;
    let mut failed = false;
    for profile in &profiles {
        let result = if kind == Kind::Mods {
            update_mods(profile, &options, &bin, &root)
                .await
                .map(|_| false)
        } else {
            update_profile(profile, kind, &options, &bin)
        };
        match result {
            Ok(changed) => changes |= changed,
            Err(err) => {
                eprintln!("{}: {err}", profile.id);
                failed = true;
            }
        }
    }
    if kind == Kind::Codex && options.action == Action::Install && !options.dry_run && !failed {
        let path = home.join(".bitbuddies/codex-hook.json");
        let (raw, mut value) = settings(&path)?;
        let before = value.clone();
        value["port"] = json!(options.port);
        value["permissionTimeoutS"] = json!(options.wait);
        if value != before {
            write_json(&path, raw.as_deref(), &value, true)?;
        }
        if changes {
            println!("Review and approve new or changed commands in Codex under /hooks.");
        }
    }
    if kind == Kind::Codex && options.action == Action::Status {
        let (_, config) = settings(&home.join(".bitbuddies/codex-hook.json"))?;
        let port = config["port"].as_u64().unwrap_or(u64::from(options.port));
        let wait = config["permissionTimeoutS"]
            .as_u64()
            .unwrap_or(u64::from(options.wait));
        println!("Hook endpoint: http://127.0.0.1:{port}. Decision timeout: {wait} s.");
    }
    if kind == Kind::Codex && options.action == Action::Uninstall && changes && !options.dry_run {
        println!("Review trust for commands that changed position under /hooks.");
    }
    if failed {
        Err(error("One or more profiles could not be updated."))
    } else {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn installing_and_removing_current_hooks_leaves_other_projects_untouched() {
        let options = parse(
            Kind::Codex,
            ["install", "--wait", "40"].map(str::to_owned).into_iter(),
        )
        .unwrap()
        .unwrap();
        let other = json!({"type":"command","command":"echo third"});
        let external = json!({"type":"command","command":"node \"/old/mod/external-codex/hook.mjs\""});
        let mut settings = json!({
            "notes":"kept",
            "hooks":{"SessionStart":[{"matcher":"*", "hooks":[other, external]}]}
        });
        update_hooks(
            &mut settings,
            Kind::Codex,
            Some((&options, Path::new("/path with spaces/bitbuddies-backend"))),
        )
        .unwrap();
        assert_eq!(settings["hooks"]["SessionStart"][0]["hooks"][0], other);
        assert_eq!(settings["hooks"]["SessionStart"][0]["matcher"], "*");
        assert_eq!(settings["hooks"][PERMISSION][0]["hooks"][0]["timeout"], 50);
        assert!(settings["hooks"]["SessionStart"][1]["hooks"][0].get("async").is_none());
        assert_eq!(settings["hooks"]["Stop"][0]["hooks"][0]["async"], true);
        update_hooks(&mut settings, Kind::Codex, None).unwrap();
        assert_eq!(
            settings["hooks"]["SessionStart"][0]["hooks"],
            json!([other, external])
        );
        assert_eq!(settings["notes"], "kept");
    }

    #[cfg(windows)]
    #[test]
    fn codex_hooks_start_without_a_leading_quote_on_windows() {
        let options = parse(Kind::Codex, ["install".to_owned()].into_iter()).unwrap().unwrap();
        let plain = hook_entry(Kind::Codex, "SessionStart", Path::new(r"C:\Tools\bitbuddies-backend.exe"), &options);
        assert_eq!(plain["commandWindows"], format!(r"C:\Tools\bitbuddies-backend.exe {CODEX_HOOK}"));
        assert!(managed_handler(&plain, Kind::Codex));
        let spaced = hook_entry(Kind::Codex, "Stop", Path::new(r"C:\My Tools\bitbuddies-backend.exe"), &options);
        assert!(spaced["commandWindows"].as_str().unwrap().starts_with("powershell.exe "));
        assert!(managed_handler(&spaced, Kind::Codex));
    }

    #[test]
    fn statusline_round_trip_preserves_the_command_and_custom_settings() {
        let original = "printf \"a  b\" | cat";
        let value = json!({"statusLine":{"type":"command","command":original,"padding":3}});
        let mut patched = value.clone();
        update_statusline(
            &mut patched,
            Some(Path::new("/path with spaces/bitbuddies-backend")),
        )
        .unwrap();
        let native = patched["statusLine"]["command"].as_str().unwrap();
        assert_eq!(
            original_statusline(native).unwrap().as_deref(),
            Some(original)
        );
        update_statusline(&mut patched, None).unwrap();
        assert_eq!(patched, value);
    }
}
