use std::{
    collections::{HashMap, HashSet},
    env,
    ffi::OsString,
    io,
    net::{IpAddr, Ipv4Addr},
    path::PathBuf,
    sync::LazyLock,
};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");
const PREFIX: &str = "BITBUDDIES_";

static DOTENV: LazyLock<HashMap<String, String>> = LazyLock::new(|| {
    dotenvy::from_path_iter(".env")
        .into_iter()
        .flatten()
        .filter_map(Result::ok)
        .filter(|(name, _)| name.starts_with(PREFIX))
        .collect()
});

pub fn setting(name: &str) -> Result<String, env::VarError> {
    setting_os(name)
        .ok_or(env::VarError::NotPresent)?
        .into_string()
        .map_err(env::VarError::NotUnicode)
}

pub fn setting_os(name: &str) -> Option<OsString> {
    if !name.starts_with(PREFIX) {
        return env::var_os(name);
    }
    env::var_os(name).or_else(|| DOTENV.get(name).map(OsString::from))
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Hash)]
pub enum Provider {
    Claude,
    Codex,
    Antigravity,
}

impl Provider {
    pub fn name(self) -> &'static str {
        match self {
            Self::Claude => "claude",
            Self::Codex => "codex",
            Self::Antigravity => "antigravity",
        }
    }
}

#[derive(Clone, Debug)]
pub struct Profile {
    pub id: String,
    pub provider: Provider,
    pub path: PathBuf,
}

impl Profile {
    pub fn metadata(&self) -> serde_json::Value {
        let Ok(raw) = setting("BITBUDDIES_ACCOUNTS") else {
            return serde_json::Value::Null;
        };
        let Ok(data) = serde_json::from_str::<serde_json::Value>(&raw) else {
            return serde_json::Value::Null;
        };
        data.as_array()
            .into_iter()
            .flatten()
            .find(|entry| {
                let path = entry["mountDir"]
                    .as_str()
                    .or_else(|| entry["configDir"].as_str());
                path.is_some_and(|path| {
                    crate::office::path_key(path)
                        == crate::office::path_key(&crate::office::display_path(&self.path))
                }) && entry["provider"].as_str().unwrap_or("claude") == self.provider.name()
            })
            .cloned()
            .unwrap_or_default()
    }

    pub fn host_path(&self) -> String {
        self.metadata()["configDir"]
            .as_str()
            .map(str::to_owned)
            .unwrap_or_else(|| crate::office::display_path(&self.path))
    }
}

#[derive(Clone)]
pub struct Config {
    pub port: u16,
    pub host: IpAddr,
    pub docker: bool,
    pub local: bool,
    pub allowed_hosts: HashSet<String>,
    pub client: PathBuf,
    pub data: PathBuf,
    pub profiles: Vec<Profile>,
    pub demo: bool,
    pub terminal: bool,
    pub messages: bool,
    pub codex_bin: Option<PathBuf>,
    pub claude_bin: Option<PathBuf>,
    /// Antigravity CLI used to run background sessions over ACP outside Docker.
    pub agy_bin: Option<PathBuf>,
    pub spawn: bool,
    pub whisper: Option<crate::jobs::Whisper>,
    pub timeline: bool,
}

impl Config {
    pub fn load() -> io::Result<Self> {
        let docker = enabled(
            "BITBUDDIES_IN_DOCKER",
            std::path::Path::new("/.dockerenv").is_file(),
        );
        let parse_address = |address: &str| {
            if address.eq_ignore_ascii_case("localhost") {
                Ok(IpAddr::V4(Ipv4Addr::LOCALHOST))
            } else {
                address.trim_matches(['[', ']']).parse::<IpAddr>()
            }
        };
        let host = variable("BITBUDDIES_HOST")
            .map(|host| parse_address(&host))
            .transpose()
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "Invalid BITBUDDIES_HOST."))?
            .unwrap_or(IpAddr::V4(Ipv4Addr::LOCALHOST));
        let local = if docker {
            variable("BITBUDDIES_BIND")
                .and_then(|bind| parse_address(&bind).ok())
                .is_some_and(|host| host.is_loopback())
        } else {
            host.is_loopback()
        };
        let allowed_hosts = variable("BITBUDDIES_ALLOWED_HOSTS")
            .unwrap_or_default()
            .split(',')
            .map(|host| host.trim().to_ascii_lowercase())
            .filter(|host| !host.is_empty())
            .collect();
        let home = variable("HOME")
            .or_else(|| variable("USERPROFILE"))
            .map(PathBuf::from)
            .ok_or_else(|| {
                io::Error::new(io::ErrorKind::NotFound, "Home directory unavailable.")
            })?;
        let client = variable("BITBUDDIES_CLIENT_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| {
                ["bitbuddies-frontend/dist", "../bitbuddies-frontend/dist", "dist/client"]
                    .into_iter()
                    .map(PathBuf::from)
                    .find(|directory| directory.join("index.html").is_file())
                    .unwrap_or_else(|| PathBuf::from("bitbuddies-frontend/dist"))
            });
        let client = client.canonicalize().map_err(|error| {
            io::Error::new(
                error.kind(),
                format!(
                    "{}: build the client with npm run build:client.",
                    client.display()
                ),
            )
        })?;
        if !client.join("index.html").is_file() {
            return Err(io::Error::new(
                io::ErrorKind::NotFound,
                "The built client is missing index.html.",
            ));
        }
        let data = variable("BITBUDDIES_DATA_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join(".bitbuddies-backend"));
        let port = variable("BITBUDDIES_PORT")
            .map(|p| p.parse::<u16>())
            .transpose()
            .map_err(|error| io::Error::new(io::ErrorKind::InvalidInput, error))?
            .unwrap_or(4747);
        let profiles = profiles(&home);
        let terminal = local && enabled("BITBUDDIES_TERMINAL", true);
        let messages = terminal && enabled("BITBUDDIES_MESSAGES", enabled("BITBUDDIES_MENSAGENS", true));
        let pty = terminal && enabled("BITBUDDIES_PTY", false);
        Ok(Self {
            port,
            host,
            docker,
            local,
            allowed_hosts,
            client,
            data,
            profiles,
            demo: enabled("BITBUDDIES_DEMO", false),
            terminal,
            messages,
            codex_bin: (messages && !docker)
                .then(|| executable("BITBUDDIES_CODEX_BIN", "codex"))
                .flatten(),
            claude_bin: (pty && !docker)
                .then(|| executable("BITBUDDIES_CLAUDE_BIN", "claude"))
                .flatten(),
            agy_bin: (messages && !docker)
                .then(|| executable("BITBUDDIES_ANTIGRAVITY_BIN", "agy"))
                .flatten(),
            // In Docker the host helper starts Claude Code on the computer that owns the folders.
            spawn: messages && (pty || docker),
            whisper: (messages && !docker)
                .then(|| crate::jobs::Whisper::find(&home))
                .flatten(),
            timeline: enabled("BITBUDDIES_TIMELINE", true),
        })
    }
}

pub(crate) fn profiles(home: &std::path::Path) -> Vec<Profile> {
    crate::profile_discovery::discover(home, variable, enabled("BITBUDDIES_CODEX", true))
}

pub(crate) fn executable(setting: &str, name: &str) -> Option<PathBuf> {
    let valid = |path: &PathBuf| {
        path.is_absolute()
            && path.is_file()
            && (!cfg!(windows)
                || path
                    .extension()
                    .is_some_and(|ext| ext.eq_ignore_ascii_case("exe")))
    };
    if let Some(path) = variable(setting).map(PathBuf::from) {
        return valid(&path).then_some(path);
    }
    let name = if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.to_owned()
    };
    env::var_os("PATH")
        .as_deref()
        .map(env::split_paths)?
        .map(|dir| dir.join(&name))
        .find(valid)
}

fn variable(name: &str) -> Option<String> {
    setting(name)
        .ok()
        .map(|v| v.trim().to_owned())
        .filter(|v| !v.is_empty())
}

fn enabled(name: &str, default: bool) -> bool {
    variable(name).map_or(default, |v| match v.to_ascii_lowercase().as_str() {
        "1" | "true" | "on" | "yes" => true,
        "0" | "false" | "off" | "no" => false,
        _ => default,
    })
}
