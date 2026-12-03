use serde_json::Value;

#[derive(Default)]
pub(crate) struct ForkContext(Preface);

#[derive(Default)]
enum Preface {
    #[default]
    None,
    ParentCall,
    ParentReceipt(String),
}

#[derive(Default)]
pub(crate) struct ForkFrame<'a> {
    pub(crate) copy: Option<usize>,
    pub(crate) instruction: Option<(usize, &'a str)>,
    pub(crate) receipt: bool,
}

impl ForkContext {
    pub(crate) fn observe<'a>(&mut self, row: &'a Value) -> ForkFrame<'a> {
        let kind = row["type"].as_str().unwrap_or_default();
        if kind == "fork-context-ref" {
            self.0 = Preface::ParentCall;
            return ForkFrame::default();
        }
        let blocks = row["message"]["content"].as_array();
        let mut frame = ForkFrame::default();
        match (&self.0, kind) {
            (Preface::ParentCall, "assistant") => {
                let found = blocks
                    .into_iter()
                    .flatten()
                    .enumerate()
                    .find_map(|(i, part)| {
                        (part["type"] == "tool_use"
                            && matches!(part["name"].as_str(), Some("Agent" | "Task")))
                        .then(|| (i, part["id"].as_str().unwrap_or_default()))
                        .filter(|(_, id)| !id.is_empty())
                    });
                self.0 = if let Some((i, id)) = found {
                    frame.copy = Some(i);
                    Preface::ParentReceipt(id.into())
                } else {
                    Preface::None
                };
            }
            (Preface::ParentReceipt(call), "user") => {
                let Some(copy) = blocks.into_iter().flatten().position(|part| {
                    part["type"] == "tool_result" && part["tool_use_id"].as_str() == Some(call)
                }) else {
                    return frame;
                };
                self.0 = Preface::None;
                frame.copy = Some(copy);
                frame.receipt = true;
                let texts = || {
                    blocks
                        .into_iter()
                        .flatten()
                        .enumerate()
                        .filter_map(|(i, part)| {
                            (part["type"] == "text")
                                .then(|| Some((i, part["text"].as_str()?)))
                                .flatten()
                        })
                };
                frame.instruction = texts()
                    .find_map(|(i, text)| {
                        let (_, remainder) = text.rsplit_once("</fork-boilerplate>")?;
                        let directive = directive_text(remainder);
                        (!directive.is_empty()).then_some((i, directive))
                    })
                    .or_else(|| {
                        texts().find_map(|(i, text)| {
                            if text.trim_start().starts_with("<fork-boilerplate>") {
                                return None;
                            }
                            let directive = directive_text(text);
                            (!directive.is_empty()).then_some((i, directive))
                        })
                    });
            }
            _ => {}
        }
        frame
    }
}

fn directive_text(text: &str) -> &str {
    let text = text.trim();
    if let Some((label, directive)) = text.split_once(':')
        && label.eq_ignore_ascii_case("your directive")
    {
        return directive.trim();
    }
    text
}
