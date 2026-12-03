use super::windows_drive_path;

const BARE_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "webp", "gif", "svg", "pdf", "mp4", "mov", "webm", "htm", "html",
];

/// Explicit Markdown destinations have priority over bare mentions. This is only
/// lexical collection. The caller still resolves, authorizes and deduplicates files.
pub(super) fn mentions(text: &str) -> impl Iterator<Item = &str> {
    let mut markdown_end = 0;
    let markdown = text.match_indices("](").filter_map(move |(start, opener)| {
        if start < markdown_end {
            return None;
        }
        let body = text[start + opener.len()..].trim_start();
        let (target, close) = markdown_destination(body)?;
        markdown_end = text.len() - close.len() + 1;
        Some(target)
    });
    let mut bare_end = 0;
    let mut at_boundary = true;
    let bare = text.char_indices().filter_map(move |(offset, ch)| {
        let candidate = at_boundary && offset >= bare_end;
        at_boundary = ch.is_whitespace() || matches!(ch, '(' | '`' | '"' | '\'');
        if !candidate {
            return None;
        }
        let path = bare_path(&text[offset..])?;
        bare_end = offset + path.len();
        Some(path)
    });
    markdown.chain(bare)
}

fn markdown_destination(body: &str) -> Option<(&str, &str)> {
    if let Some(angle) = body.strip_prefix('<')
        && let Some((path, after)) = angle.split_once('>')
        && !path.is_empty()
        && after.trim_start().starts_with(')')
    {
        return Some((path, after.trim_start()));
    }
    let end = body.find(|ch: char| ch.is_whitespace() || ch == ')')?;
    let close = body[end..].trim_start();
    (end > 0 && close.starts_with(')')).then(|| (&body[..end], close))
}

fn bare_path(text: &str) -> Option<&str> {
    let prefix = if text.starts_with('/') {
        1
    } else if windows_drive_path(text) {
        3
    } else {
        return None;
    };
    let end = text
        .find(|ch: char| ch.is_whitespace() || matches!(ch, '`' | '"' | '\'' | ')' | '<' | '>'))
        .unwrap_or(text.len());
    for (dot, _) in text[..end].rmatch_indices('.') {
        if dot <= prefix {
            break;
        }
        for ext in BARE_EXTENSIONS {
            let last = dot + 1 + ext.len();
            if last <= end
                && text
                    .get(dot + 1..last)
                    .is_some_and(|s| s.eq_ignore_ascii_case(ext))
                && text[last..].chars().next().is_none_or(|ch| {
                    ch.is_whitespace()
                        || matches!(
                            ch,
                            '`' | '"' | '\'' | ')' | ',' | '.' | ';' | ':' | '!' | '?'
                        )
                })
            {
                return Some(&text[..last]);
            }
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn yields_explicit_destinations_then_adjacent_bare_paths() {
        let text = r#"/tmp/one.png /tmp/two.pdf [note](notes.txt:9) [report]( <a b.html> ) `C:\Lab\page.HTML` https://host/no.png"#;
        assert_eq!(
            mentions(text).collect::<Vec<_>>(),
            [
                "notes.txt:9",
                "a b.html",
                "/tmp/one.png",
                "/tmp/two.pdf",
                r"C:\Lab\page.HTML",
            ]
        );
    }

    #[test]
    fn stops_at_mention_boundaries_and_leaves_file_policy_to_the_caller() {
        let text = "/tmp/a.png.more.pdf, /tmp/b.png.backup `/tmp/c.svg` [web](https://site/a.pdf) /tmp/no.txt";
        assert_eq!(
            mentions(text).collect::<Vec<_>>(),
            [
                "https://site/a.pdf",
                "/tmp/a.png.more.pdf",
                "/tmp/b.png",
                "/tmp/c.svg",
            ]
        );
    }
}
