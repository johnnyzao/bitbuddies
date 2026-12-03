const HEADLINE: usize = 180;
const REQUEST: usize = 240;
const SUMMARY: usize = 600;

fn visible_sections(input: &str, separator: &str) -> String {
    let mut buffer = String::new();
    let mut remaining = input;
    while let Some(open) = remaining.find("```") {
        let middle = open + 3;
        let Some(close) = remaining[middle..].find("```") else {
            break;
        };
        buffer.push_str(&remaining[..open]);
        buffer.push_str(separator);
        remaining = &remaining[middle + close + 3..];
    }
    buffer.push_str(remaining);
    buffer
}

fn ordered_marker(text: &str) -> Option<&str> {
    let after_digits = text.trim_start_matches(|c: char| c.is_ascii_digit());
    if after_digits.len() == text.len() {
        return None;
    }
    after_digits
        .strip_prefix('.')
        .or_else(|| after_digits.strip_prefix(')'))
}

fn line_marker(text: &str) -> Option<&str> {
    let tail = match text.as_bytes().first()? {
        b'#' => {
            let tail = text.trim_start_matches('#');
            if text.len() - tail.len() > 6 {
                return None;
            }
            tail
        }
        b'>' | b'-' | b'+' | b'*' => &text[1..],
        _ => ordered_marker(text)?,
    };
    (tail.starts_with(char::is_whitespace)).then(|| tail.trim_start())
}

fn display_segments(mut text: &str, out: &mut String) {
    let mut previous = None;
    while let Some(c) = text.chars().next() {
        let rest = &text[c.len_utf8()..];
        let link = text.strip_prefix("![").or_else(|| text.strip_prefix('['));
        let fragment = if let Some(label) = link {
            label.split_once(']').and_then(|(label, target)| {
                let (_, after) = target.strip_prefix('(')?.split_once(')')?;
                Some((label, after, true))
            })
        } else if c == '`' {
            rest.split_once('`')
                .filter(|(code, _)| !code.is_empty())
                .map(|(code, after)| (code, after, false))
        } else if matches!(c, '*' | '_') {
            if let Some(start) = rest.strip_prefix(c) {
                let marker = if c == '*' { "**" } else { "__" };
                start
                    .split_once(marker)
                    .filter(|(word, _)| !word.is_empty() && !word.contains('\n'))
                    .map(|(word, after)| (word, after, false))
            } else if previous.is_none_or(char::is_whitespace)
                && rest.chars().next().is_some_and(|c| !c.is_whitespace())
            {
                rest.match_indices(c).find_map(|(offset, _)| {
                    if offset == 0 {
                        return None;
                    }
                    let (word, close) = rest.split_at(offset);
                    let after = &close[1..];
                    (word.contains(c) == false
                        && after
                            .chars()
                            .next()
                            .is_none_or(|next| next.is_whitespace() || ".,;:!?".contains(next)))
                    .then_some((word, after, false))
                })
            } else {
                None
            }
        } else {
            None
        };
        if let Some((display, after, from_link)) = fragment {
            if from_link {
                // A label can contain inline notation. It is still emitted as plain text.
                if display.contains('[') || display.contains('!') {
                    out.push_str(display);
                } else {
                    display_segments(display, out);
                }
            } else {
                out.push_str(display);
            }
            previous = display.chars().next_back().or(previous);
            text = after;
        } else {
            out.push(c);
            previous = Some(c);
            text = rest;
        }
    }
}

fn display_text(input: &str) -> String {
    let visible = visible_sections(input, " ");
    let mut words = Vec::new();
    for line in visible.split('\n') {
        let body = line.trim_start();
        let indent = line.len() - body.len();
        let body = if indent <= 3 {
            line_marker(body).unwrap_or(body)
        } else {
            body
        };
        let mut line = String::new();
        display_segments(body, &mut line);
        if !line.trim().is_empty() {
            words.push(line.split_whitespace().collect::<Vec<_>>().join(" "));
        }
    }
    words.join(" ")
}

fn fit(text: String, width: usize) -> String {
    let mut places = text.char_indices();
    let Some((last, _)) = places.nth(width - 1) else {
        return text;
    };
    if places.next().is_none() {
        return text;
    }
    let clipped = &text[..last];
    let natural = clipped
        .rfind(' ')
        .filter(|&boundary| clipped[..boundary].chars().count() > width * 3 / 5);
    let cutoff = &clipped[..natural.unwrap_or(clipped.len())];
    let mut output = cutoff
        .trim_end_matches(|c: char| c.is_whitespace() || ",;:.-".contains(c))
        .to_owned();
    output.push('…');
    output
}

fn prose(paragraph: &str) -> bool {
    if paragraph.starts_with(['|', '#', '>']) || paragraph.starts_with("```") {
        return false;
    }
    if line_marker(paragraph).is_some() {
        return false;
    }
    !paragraph.split_once(':').is_some_and(|(label, tail)| {
        !label.is_empty()
            && label
                .bytes()
                .all(|c| c.is_ascii_uppercase() || c == b'_' || c == b' ')
            && tail.starts_with(char::is_whitespace)
    })
}

fn first_sentence(text: String) -> String {
    let end = text.char_indices().skip(1).find_map(|(index, c)| {
        let next = index + c.len_utf8();
        (matches!(c, '.' | '!' | '?')
            && text[next..].chars().next().is_none_or(char::is_whitespace))
        .then_some(next)
    });
    end.map_or(text.clone(), |end| text[..end].to_owned())
}

pub(super) fn request(input: &str) -> String {
    fit(display_text(input), REQUEST)
}

pub(super) fn describe(input: &str) -> (String, Option<String>) {
    let visible = visible_sections(input, "\n\n");
    let mut first = None;
    let mut opening = None;
    let mut closing = None;
    let mut rows = Vec::new();
    for row in visible.split('\n').chain(std::iter::once("")) {
        if !row.trim().is_empty() {
            rows.push(row);
        } else if !rows.is_empty() {
            let paragraph = rows.join("\n").trim().to_owned();
            rows.clear();
            if first.is_none() {
                first = Some(paragraph.clone());
            }
            if prose(&paragraph) {
                if opening.is_none() {
                    opening = Some(paragraph);
                } else {
                    closing = Some(paragraph);
                }
            }
        }
    }
    let introduced = opening.or(first).unwrap_or_default();
    let headline = fit(first_sentence(display_text(&introduced)), HEADLINE);
    let summary = closing
        .map(|p| display_text(&p))
        .filter(|text| {
            text.chars().count() >= 60 && !text.starts_with(headline.trim_end_matches('…'))
        })
        .map(|text| fit(text, SUMMARY));
    (headline, summary)
}

#[cfg(test)]
mod tests {
    use super::{describe, request};

    #[test]
    fn removes_fenced_code_and_uses_the_opening_and_closing_prose() {
        let intro = "# Test results\n\nMain **checks** have passed. Next steps follow.\n\n```rs\n# hidden\n```\n\n";
        let last =
            "This paragraph explains what was completed and where to find the full test report.";
        assert_eq!(
            describe(&format!("{intro}{last}")),
            ("Main checks have passed.".into(), Some(last.into()))
        );
        assert_eq!(describe("# One fallback").0, "One fallback");
    }

    #[test]
    fn keeps_labels_and_content_without_treating_a_destination_as_text() {
        assert_eq!(
            request(
                "> Report [results](/workspace/report.md) after `npm test`.\n1. Keep _my changes_."
            ),
            "Report results after npm test. Keep my changes."
        );
    }

    #[test]
    fn clips_at_character_boundaries_and_suppresses_duplicate_summaries() {
        let long = "á".repeat(242);
        assert_eq!(request(&long).chars().count(), 240);
        let repeated = "This response repeats itself. It has text to exceed the minimum length for a meaningful summary.";
        assert_eq!(describe(&format!("{repeated}\n\n{repeated}")).1, None);
    }
}
