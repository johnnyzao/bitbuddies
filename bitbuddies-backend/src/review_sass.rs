use crate::deliveries::{preview_folder, protected_path};
use std::{
    io::{self, Read, Write},
    path::{Component, Path, PathBuf},
    process::Stdio,
    sync::atomic::{AtomicUsize, Ordering},
    time::Duration,
};
use tokio::{io::AsyncReadExt, process::Command, sync::Semaphore};

const INPUT_BYTES: usize = 2 * 1024 * 1024;
const OUTPUT_BYTES: usize = 1024 * 1024;
static COMPILERS: Semaphore = Semaphore::const_new(2);

pub(crate) fn is_sass(path: &Path) -> bool {
    path.extension().and_then(|ext| ext.to_str()).is_some_and(|ext|
        ext.eq_ignore_ascii_case("scss") || ext.eq_ignore_ascii_case("sass"))
}

fn unavailable() -> io::Error {
    io::Error::other("Could not compile the preview stylesheet")
}

pub(crate) async fn compile(root: &Path, sheet: &Path) -> io::Result<Vec<u8>> {
    tokio::time::timeout(Duration::from_secs(5), async {
        let _slot = COMPILERS.acquire().await.map_err(|_| unavailable())?;
        let mut command = Command::new(std::env::current_exe()?);
        command.arg("review-sass-worker").arg(root).arg(sheet)
            .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).kill_on_drop(true);
        #[cfg(windows)]
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
        let mut child = command.spawn()?;
        let stdout = child.stdout.take().ok_or_else(unavailable)?;
        let mut output = Vec::new();
        stdout.take(OUTPUT_BYTES as u64 + 1).read_to_end(&mut output).await?;
        if output.len() > OUTPUT_BYTES || !child.wait().await?.success() {
            return Err(unavailable());
        }
        Ok(output)
    }).await.map_err(|_| unavailable())?
}

pub(crate) fn worker(mut args: impl Iterator<Item = String>) -> Result<(), Box<dyn std::error::Error>> {
    let root = PathBuf::from(args.next().ok_or_else(unavailable)?).canonicalize()?;
    let sheet = PathBuf::from(args.next().ok_or_else(unavailable)?);
    if args.next().is_some() || !is_sass(&sheet) {
        return Err(unavailable().into());
    }
    let css = compile_css(&root, &sheet)?;
    io::stdout().lock().write_all(css.as_bytes())?;
    Ok(())
}

pub(crate) fn compile_css(root: &Path, sheet: &Path) -> io::Result<String> {
    if sheet.components().any(|part| !matches!(part, Component::Normal(_))) {
        return Err(unavailable());
    }
    let fs = ProjectFs { root: root.to_owned(), left: AtomicUsize::new(INPUT_BYTES) };
    let path = root.join(sheet);
    let css = grass_compiler::from_path(&path, &grass_compiler::Options::default()
        .fs(&fs).quiet(true).style(grass_compiler::OutputStyle::Compressed))
        .map_err(|_| unavailable())?;
    if css.len() > OUTPUT_BYTES { return Err(unavailable()); }
    Ok(css)
}

#[derive(Debug)]
struct ProjectFs {
    root: PathBuf,
    left: AtomicUsize,
}

impl ProjectFs {
    fn resolve(&self, path: &Path) -> io::Result<PathBuf> {
        let local = path.strip_prefix(&self.root).map_err(|_| unavailable())?;
        let mut clean = PathBuf::new();
        for component in local.components() {
            match component {
                Component::Normal(name) if !name.to_string_lossy().contains([':', '\\', '\0']) => clean.push(name),
                Component::CurDir => {}
                Component::ParentDir if clean.pop() => {}
                _ => return Err(unavailable()),
            }
        }
        if protected_path(&clean) || clean.iter().enumerate().any(|(index, part)| {
            let part = part.to_string_lossy();
            part.starts_with('.') && !(index == 0 && (part == ".artifacts" || part == ".runtime"))
        }) || clean.starts_with(".runtime") && preview_folder(&clean).is_none() {
            return Err(unavailable());
        }
        let expected = self.root.join(clean);
        let resolved = expected.canonicalize()?;
        if resolved != expected { return Err(unavailable()); }
        Ok(resolved)
    }
}

impl grass_compiler::Fs for ProjectFs {
    fn is_file(&self, path: &Path) -> bool {
        is_stylesheet(path) && self.resolve(path).is_ok_and(|path| path.is_file())
    }

    fn is_dir(&self, path: &Path) -> bool {
        self.resolve(path).is_ok_and(|path| path.is_dir())
    }

    fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        if !is_stylesheet(path) { return Err(unavailable()); }
        let path = self.resolve(path)?;
        let mut file = std::fs::OpenOptions::new();
        file.read(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            file.custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK);
        }
        let file = file.open(path)?;
        if !file.metadata()?.is_file() { return Err(unavailable()); }
        let left = self.left.load(Ordering::Relaxed);
        let mut bytes = Vec::new();
        file.take(left as u64 + 1).read_to_end(&mut bytes)?;
        let remaining = left.checked_sub(bytes.len()).ok_or_else(unavailable)?;
        self.left.compare_exchange(left, remaining, Ordering::Relaxed, Ordering::Relaxed)
            .map_err(|_| unavailable())?;
        Ok(bytes)
    }

    fn canonicalize(&self, path: &Path) -> io::Result<PathBuf> {
        self.resolve(path)
    }
}

fn is_stylesheet(path: &Path) -> bool {
    is_sass(path) || path.extension().is_some_and(|ext| ext.eq_ignore_ascii_case("css"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::Fixture;
    use std::fs;

    #[test]
    fn compiles_sass_with_project_imports_without_writing_css() {
        let fixture = Fixture::new();
        let root = fixture.root.join("project");
        fs::create_dir_all(root.join(".artifacts/card")).unwrap();
        fs::create_dir_all(root.join("styles")).unwrap();
        fs::write(root.join("styles/_palette.scss"), "$tone: #123456;").unwrap();
        let sheet = Path::new(".artifacts/card/main.scss");
        fs::write(root.join(sheet), r#"@use "../../styles/palette"; main { button { color: palette.$tone; background: url(../../image.svg) } }"#).unwrap();
        let root = root.canonicalize().unwrap();
        let css = compile_css(&root, sheet).unwrap();
        assert!(css.contains("main button{color:#123456"), "{css}");
        assert!(css.contains("url(../../image.svg)"));
        assert!(!root.join(sheet.with_extension("css")).exists());
        fs::write(fixture.root.join("_outside.scss"), "$value: red;").unwrap();
        fs::write(root.join(sheet), r#"@use "../../../outside";"#).unwrap();
        assert!(compile_css(&root, sheet).is_err());
        fs::write(root.join("styles/_secret.scss"), "$value: red;").unwrap();
        fs::write(root.join(sheet), r#"@use "../../styles/secret";"#).unwrap();
        assert!(compile_css(&root, sheet).is_err());
    }
}
