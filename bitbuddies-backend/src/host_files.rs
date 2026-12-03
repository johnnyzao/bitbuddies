use crate::office::unique_id;
use serde_json::Value;
use std::{
    fs,
    io::{self, Write},
    path::Path,
};

pub fn error(message: impl Into<String>) -> io::Error {
    io::Error::other(message.into())
}

pub fn optional(path: &Path) -> io::Result<Option<Vec<u8>>> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(bytes)),
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err),
    }
}

pub fn private_dir(path: &Path) -> io::Result<()> {
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        builder.mode(0o700);
    }
    builder.create(path)
}

pub fn settings(path: &Path) -> io::Result<(Option<Vec<u8>>, Value)> {
    let raw = optional(path)?;
    let value = match &raw {
        Some(bytes) => {
            serde_json::from_slice(bytes.strip_prefix(&[0xef, 0xbb, 0xbf]).unwrap_or(bytes))?
        }
        None => serde_json::json!({}),
    };
    if !value.is_object() {
        return Err(error(format!(
            "Invalid configuration in {}.",
            path.display()
        )));
    }
    Ok((raw, value))
}

pub fn write(path: &Path, previous: Option<&[u8]>, content: &[u8], backup: bool) -> io::Result<()> {
    let parent = path
        .parent()
        .ok_or_else(|| error("Invalid configuration folder."))?;
    private_dir(parent)?;
    // Replacing a provider configuration should never replace a symlink to someone else's file.
    if fs::symlink_metadata(path).is_ok_and(|meta| meta.file_type().is_symlink()) {
        return Err(error(format!(
            "The configuration is a symbolic link: {}.",
            path.display()
        )));
    }
    let suffix = unique_id();
    let tmp = parent.join(format!(".bitbuddies-{suffix}.tmp"));
    let result = (|| {
        write_new(&tmp, content)?;
        if optional(path)?.as_deref() != previous {
            return Err(error(
                "File changed during operation. Run again.",
            ));
        }
        if backup && let Some(old) = previous {
            let name = path
                .file_name()
                .ok_or_else(|| error("Invalid filename."))?;
            let mut backup_name = name.to_owned();
            backup_name.push(format!(".bitbuddies-backup-{suffix}"));
            write_new(&parent.join(backup_name), old)?;
        }
        fs::rename(&tmp, path)
    })();
    if result.is_err() {
        let _ = fs::remove_file(tmp);
    }
    result
}

fn write_new(path: &Path, content: &[u8]) -> io::Result<()> {
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(path)?;
    file.write_all(content)?;
    file.sync_all()
}

pub fn write_json(
    path: &Path,
    previous: Option<&[u8]>,
    value: &Value,
    backup: bool,
) -> io::Result<()> {
    let mut content = serde_json::to_vec_pretty(value)?;
    content.push(b'\n');
    write(path, previous, &content, backup)
}
