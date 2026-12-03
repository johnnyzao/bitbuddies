use regex::Regex;
use std::{collections::VecDeque, ops::Range, sync::LazyLock};

const MAX_TRANSCRIPT_COMMAND: usize = 20_000;
static HERE_OPENERS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"<<-?\s*['"]?([A-Za-z_][\w-]*)['"]?"#).expect("fixed delimiter syntax")
});

fn executable_lines(command: &str) -> String {
    let mut pending = VecDeque::new();
    let mut code = String::new();
    for line in command[..command.floor_char_boundary(MAX_TRANSCRIPT_COMMAND)].lines() {
        match pending.front() {
            Some(delimiter) if line.trim() == *delimiter => {
                pending.pop_front();
            }
            Some(_) => {}
            None => {
                for opener in HERE_OPENERS.captures_iter(line) {
                    let range = opener.get(0).expect("opener").range();
                    if range.start == 0 || line.as_bytes()[range.start - 1] != b'<' {
                        pending.push_back(opener.get(1).expect("delimiter").as_str());
                    }
                }
                code.extend([line, "\n"]);
            }
        }
    }
    code
}

#[derive(Default)]
struct Boundary {
    quotation: Option<u8>,
    escaped: bool,
    depth: usize,
}

impl Boundary {
    fn cut(&mut self, input: &[u8], index: usize) -> bool {
        let token = input[index];
        if self.escaped {
            self.escaped = false;
            return false;
        }
        match self.quotation {
            Some(mark) if mark == token => self.quotation = None,
            quoted if token == b'\\' && quoted != Some(b'\'') => self.escaped = true,
            Some(_) => {}
            None if matches!(token, b'\'' | b'"' | b'`') => self.quotation = Some(token),
            None if token == b'$' && input.get(index + 1) == Some(&b'(') => {
                self.depth += 1;
                self.escaped = true;
            }
            None if self.depth > 0 => match token {
                b'(' => self.depth += 1,
                b')' => self.depth -= 1,
                _ => {}
            },
            None if token == b'&'
                && (matches!(index.checked_sub(1).map(|p| input[p]), Some(b'<' | b'>'))
                    || input.get(index + 1) == Some(&b'>')) => {}
            None => {
                return matches!(
                    token,
                    b'\n' | b';' | b'(' | b')' | b'{' | b'}' | b'|' | b'&'
                );
            }
        }
        false
    }
}

fn windows(code: &str) -> impl Iterator<Item = Range<usize>> + '_ {
    let mut boundary = Boundary::default();
    let mut start = 0;
    code.bytes().enumerate().filter_map(move |(offset, _)| {
        if !boundary.cut(code.as_bytes(), offset) {
            return None;
        }
        let span = start..offset;
        start = offset + 1;
        Some(span)
    })
}

/// Extract command words from saved tool transcripts. This code never starts a shell.
pub(super) fn segments(command: &str) -> Vec<Vec<String>> {
    let code = executable_lines(command);
    windows(&code)
        .filter_map(|span| shell_words::split(&code[span]).ok())
        .filter(|words| !words.is_empty())
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_runnable_windows_without_treating_data_as_commands() {
        assert_eq!(
            segments("echo 'a|b' 2>&1; gh pr checks\ncat <<'EOF'\ngh pr merge\nEOF\ngh run view"),
            [
                ["echo", "a|b", "2>&1"].as_slice(),
                &["gh", "pr", "checks"],
                &["cat", "<<EOF"],
                &["gh", "run", "view"]
            ]
        );
    }
}
