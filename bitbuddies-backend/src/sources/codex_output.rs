//! Decode Codex transport metadata separately from arbitrary command stdout.

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Process {
    Running(Option<u64>),
    Exited(i64),
    Unknown,
}

pub(crate) struct CommandOutput<'a> {
    pub(crate) body: &'a str,
    pub(crate) process: Process,
}

impl<'a> CommandOutput<'a> {
    pub(crate) fn read(text: &'a str) -> Option<Self> {
        let text = text.trim_start();
        let mut lines = text.split_inclusive('\n');
        let chunk = lines.next()?;
        chunk.strip_prefix("Chunk ID:")?;
        let wall_time = lines.next()?;
        wall_time.strip_prefix("Wall time:")?;
        let status = lines.next()?;
        let status_line = status.trim_end();
        let process = if let Some(code) = status_line.strip_prefix("Process exited with code ") {
            Process::Exited(code.parse().ok()?)
        } else if let Some(id) = status_line
            .strip_prefix("Process running with session ID")
            .or_else(|| status_line.strip_prefix("Process still running with session ID"))
        {
            if !id.is_empty() && !id.starts_with(' ') {
                return None;
            }
            Process::Running(id.trim().parse().ok())
        } else {
            // Some versions omit the exit status. Preserve the existing
            // foreground result policy but don't infer a terminal poll.
            Process::Unknown
        };
        let mut body = "";
        let metadata_len = chunk.len() + wall_time.len() + status.len();
        let mut end = metadata_len;
        if matches!(status_line, "Output:" | "Final output:") {
            body = &text[end..];
        } else {
            for header in lines.take(9) {
                end += header.len();
                if matches!(header.trim_end(), "Output:" | "Final output:") {
                    body = &text[end..];
                    break;
                }
            }
        }
        Some(Self { body, process })
    }
}
