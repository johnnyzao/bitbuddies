use crate::office::{display_path, unique_id};
use base64::{Engine as _, engine::general_purpose::STANDARD};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    fmt::Write as _,
    fs, io,
    io::Write as _,
    path::{Path, PathBuf},
};

const FILE_MAX: usize = 15 * 1024 * 1024;
const MAX_FILES: usize = 8;
const VAULT_SIZE: usize = 120 * 1024 * 1024;
const UPLOAD_LIFETIME: u64 = 30 * 60_000;
pub const ATTACHMENT_BODY: usize = FILE_MAX * 4 / 3 + 65_536;

pub(super) struct Upload {
    name: String,
    bytes: Vec<u8>,
}

impl Upload {
    pub fn from_json(body: &Value) -> Option<Self> {
        Some(Self {
            name: safe_name(body["name"].as_str().unwrap_or("file")),
            bytes: decode(body, 1, FILE_MAX)?,
        })
    }

    pub fn handoff(&self) -> Value {
        json!({"name":self.name,"data":STANDARD.encode(&self.bytes)})
    }
}

pub(super) fn decode(body: &Value, min: usize, max: usize) -> Option<Vec<u8>> {
    let bytes = STANDARD.decode(body["data"].as_str()?).ok()?;
    (min..=max).contains(&bytes.len()).then_some(bytes)
}

fn safe_name(raw: &str) -> String {
    let mut name = String::new();
    let basename = raw.rsplit(['/', '\\']).next().unwrap_or_default();
    for ch in basename.trim().trim_matches(['.', ' ']).chars().take(120) {
        name.push(
            if ch.is_control() || matches!(ch, ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                '_'
            } else {
                ch
            },
        );
    }
    let stem = name.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reserved = match stem.as_bytes() {
        b"CON" | b"PRN" | b"AUX" | b"NUL" => true,
        [b'C', b'O', b'M', b'0'..=b'9'] | [b'L', b'P', b'T', b'0'..=b'9'] => true,
        _ => false,
    };
    if name.is_empty() || reserved {
        name.insert_str(0, "file-");
    }
    name
}

#[derive(Default)]
pub(super) struct Uploads {
    entries: HashMap<String, (u64, Upload)>,
    bytes: usize,
}

impl Uploads {
    fn expire(&mut self, now: u64) {
        self.entries.retain(|_, (time, file)| {
            if now.saturating_sub(*time) < UPLOAD_LIFETIME {
                return true;
            }
            self.bytes -= file.bytes.len();
            false
        });
    }

    pub fn deposit(&mut self, now: u64, file: Upload) -> Option<Value> {
        self.expire(now);
        let size = file.bytes.len();
        if self.bytes + size > VAULT_SIZE {
            return None;
        }
        let id = unique_id();
        let receipt = json!({"id":id,"name":file.name,"size":size});
        self.entries.insert(id, (now, file));
        self.bytes += size;
        Some(receipt)
    }

    pub fn redeem(&mut self, now: u64, ids: &[&str]) -> Option<Vec<Upload>> {
        self.expire(now);
        if !ids.iter().all(|id| self.entries.contains_key(*id)) {
            return None;
        }
        Some(
            ids.iter()
                .map(|id| {
                    let (_, file) = self.entries.remove(*id).expect("validated upload token");
                    self.bytes -= file.bytes.len();
                    file
                })
                .collect(),
        )
    }
}

pub(super) fn upload_ids(value: Option<&Value>) -> Option<Vec<&str>> {
    let Some(value) = value else {
        return Some(Vec::new());
    };
    let array = value.as_array().filter(|items| items.len() <= MAX_FILES)?;
    let mut seen = HashSet::new();
    array
        .iter()
        .map(|item| item.as_str().filter(|id| seen.insert(*id)))
        .collect()
}

pub(super) fn bridge_uploads(value: Option<&Value>) -> Result<Vec<Upload>, &'static str> {
    let Some(value) = value else {
        return Ok(Vec::new());
    };
    let files = value
        .as_array()
        .filter(|files| files.len() <= MAX_FILES)
        .ok_or("invalid attachments")?;
    files
        .iter()
        .map(|file| Upload::from_json(file).ok_or("invalid attachment"))
        .collect()
}

/// One private directory per request. A partially prepared batch is never handed to Claude.
pub(super) fn prepare(root: &Path, mut prompt: String, files: Vec<Upload>) -> io::Result<String> {
    if files.is_empty() {
        return Ok(prompt);
    }
    let mut batch = PrivateDirectory::create(root)?;
    let mut names = HashSet::with_capacity(files.len());
    prompt.push_str("\n\nAttachments from BitBuddies (read before starting):");
    for file in files {
        let name = std::iter::once(file.name.clone())
            .chain((2..).map(|n| format!("{n}-{}", file.name)))
            .find(|name| names.insert(name.to_lowercase()))
            .expect("unique name for attachment");
        let path = batch.write(&name, &file.bytes)?;
        write!(&mut prompt, "\n- {}", display_path(&path)).expect("write to string");
    }
    batch.keep = true;
    Ok(prompt)
}

pub(super) struct PrivateDirectory {
    path: PathBuf,
    keep: bool,
}

impl PrivateDirectory {
    pub fn create(root: &Path) -> io::Result<Self> {
        fs::create_dir_all(root)?;
        let path = root.canonicalize()?.join(unique_id());
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            fs::DirBuilder::new().mode(0o700).create(&path)?;
        }
        #[cfg(not(unix))]
        fs::create_dir(&path)?;
        Ok(Self { path, keep: false })
    }

    pub fn path(&self, name: &str) -> PathBuf {
        self.path.join(name)
    }

    pub fn write(&self, name: &str, data: &[u8]) -> io::Result<PathBuf> {
        let path = self.path(name);
        let mut options = fs::OpenOptions::new();
        options.write(true).create_new(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        options.open(&path)?.write_all(data)?;
        Ok(path)
    }
}

impl Drop for PrivateDirectory {
    fn drop(&mut self) {
        if !self.keep {
            let _ = fs::remove_dir_all(&self.path);
        }
    }
}
