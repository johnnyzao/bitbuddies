//! How much of the model's context window a session occupies, read from its own transcript.
//!
//! The reading is honest about its source: a provider that records only a total never gains a
//! category breakdown here, and a limit is published only when the provider records it.

use super::claude_context::{self, Breakdown};
use serde_json::{Value, json};

/// The most recent compaction the transcript recorded.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Compaction {
    pub at: u64,
    pub before: Option<u64>,
    pub after: Option<u64>,
    pub automatic: Option<bool>,
}

#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct ContextUsage {
    /// Tokens the next request would carry, from the last completed model call.
    pub used: Option<u64>,
    /// The model's context window when the provider records it.
    pub limit: Option<u64>,
    pub measured_at: u64,
    pub compaction: Option<Compaction>,
    claude_breakdown: Option<Breakdown>,
    claude_breakdown_at: Option<u64>,
}

impl ContextUsage {
    pub fn observe(&mut self, used: u64, limit: Option<u64>, at: u64) {
        if at < self.measured_at {
            return;
        }
        self.used = Some(used);
        if let Some(limit) = limit.filter(|limit| *limit > 0) {
            self.limit = Some(limit);
        }
        self.measured_at = at;
    }

    /// A compaction resets the occupancy; `after` is known only when the provider reports it.
    pub fn compacted(&mut self, at: u64, before: Option<u64>, after: Option<u64>, automatic: Option<bool>) {
        let before = before.or(self.used);
        self.compaction = Some(Compaction { at, before, after, automatic });
        if at >= self.measured_at {
            self.used = after;
            self.measured_at = at;
        }
    }

    /// Claude: the input of the last assistant call is what the conversation now occupies.
    pub fn claude_usage(&mut self, usage: &serde_json::Map<String, Value>, at: u64) {
        let used = ["input_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"]
            .into_iter()
            .filter_map(|field| usage.get(field).and_then(Value::as_u64))
            .fold(0u64, u64::saturating_add);
        // Synthetic and interrupted messages carry an empty usage block.
        if used > 0 {
            self.observe(used, None, at);
        }
    }

    pub fn claude_compaction(&mut self, metadata: &Value, at: u64) {
        let automatic = metadata["trigger"].as_str().map(|trigger| trigger == "auto");
        self.compacted(at, metadata["preTokens"].as_u64(), metadata["postTokens"].as_u64(), automatic);
    }

    /// Keep a manual report separate from the exact per-turn reading. A newer report
    /// in an unknown format must not leave the old detail looking like the latest one.
    pub fn claude_detail_event(&mut self, row: &Value, at: u64) {
        if at == 0 || self.claude_breakdown_at.is_some_and(|read_at| at < read_at)
        {
            return;
        }
        if claude_context::is_command(row) {
            self.claude_breakdown = row["content"].as_str().and_then(|text| claude_context::parse(text, at));
        } else if row["type"] == "system" && row["subtype"] == "compact_boundary" {
            self.claude_breakdown = None;
        } else {
            return;
        }
        self.claude_breakdown_at = Some(at);
    }

    /// Codex: `last_token_usage` is the last call and `model_context_window` the model's window.
    pub fn codex_usage(&mut self, info: &Value, at: u64) {
        let last = &info["last_token_usage"];
        let used = last["total_tokens"].as_u64().or_else(|| {
            let input = last["input_tokens"].as_u64()?;
            Some(input.saturating_add(last["output_tokens"].as_u64().unwrap_or(0)))
        });
        if let Some(used) = used.filter(|used| *used > 0) {
            self.observe(used, info["model_context_window"].as_u64(), at);
        }
    }

    pub fn is_empty(&self) -> bool {
        self.used.is_none() && self.compaction.is_none() && self.claude_breakdown.is_none()
    }

    /// The published shape: only counts and times, never transcript content.
    pub fn view(&self, window: Option<u64>) -> Value {
        let mut view = json!({"measuredAt": self.measured_at});
        if let Some(used) = self.used {
            view["used"] = json!(used);
        }
        if let Some(limit) = self.limit.or(window.filter(|size| *size > 0)) {
            view["limit"] = json!(limit);
        }
        if let Some(compaction) = &self.compaction {
            let mut last = json!({"at": compaction.at});
            if let Some(before) = compaction.before {
                last["before"] = json!(before);
            }
            if let Some(after) = compaction.after {
                last["after"] = json!(after);
            }
            if let Some(automatic) = compaction.automatic {
                last["automatic"] = json!(automatic);
            }
            view["lastCompaction"] = last;
        }
        if let Some(detail) = &self.claude_breakdown {
            view["breakdown"] = json!(detail);
        }
        view
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codex_reads_the_last_call_and_the_model_window_not_the_running_total() {
        let mut context = ContextUsage::default();
        context.codex_usage(
            &json!({
                "total_token_usage": {"input_tokens": 900_000, "output_tokens": 4_000, "total_tokens": 904_000},
                "last_token_usage": {"input_tokens": 142_000, "output_tokens": 700, "total_tokens": 142_700},
                "model_context_window": 475_000
            }),
            10,
        );
        assert_eq!(context.view(None), json!({"measuredAt": 10, "used": 142_700, "limit": 475_000}));
    }

    #[test]
    fn claude_uses_the_last_call_input_and_keeps_a_window_from_the_status_line() {
        let mut context = ContextUsage::default();
        let usage = json!({"input_tokens": 12, "cache_read_input_tokens": 50_000, "cache_creation_input_tokens": 8_188, "output_tokens": 900});
        context.claude_usage(usage.as_object().unwrap(), 20);
        let empty = json!({"input_tokens": 0, "output_tokens": 0});
        context.claude_usage(empty.as_object().unwrap(), 30);
        assert_eq!(context.view(Some(400_000)), json!({"measuredAt": 20, "used": 58_200, "limit": 400_000}));
        assert_eq!(context.view(None)["limit"], Value::Null);
    }

    #[test]
    fn a_compaction_lowers_the_occupancy_until_the_next_call() {
        let mut context = ContextUsage::default();
        context.observe(366_899, Some(400_000), 5);
        context.claude_compaction(&json!({"trigger": "auto", "preTokens": 366_899, "postTokens": 31_772}), 7);
        assert_eq!(
            context.view(None),
            json!({"measuredAt": 7, "used": 31_772, "limit": 400_000,
                "lastCompaction": {"at": 7, "before": 366_899, "after": 31_772, "automatic": true}})
        );
        // Codex records the compaction without counts; the previous reading becomes `before`.
        let mut codex = ContextUsage::default();
        codex.observe(420_000, Some(475_000), 5);
        codex.compacted(8, None, None, None);
        assert_eq!(codex.view(None)["used"], Value::Null);
        assert_eq!(codex.view(None)["lastCompaction"], json!({"at": 8, "before": 420_000}));
        codex.observe(40_000, None, 9);
        assert_eq!(codex.view(None)["used"], 40_000);
        assert_eq!(codex.view(None)["limit"], 475_000);
    }

    #[test]
    fn an_older_reading_never_replaces_a_newer_one() {
        let mut context = ContextUsage::default();
        context.observe(100, Some(1_000), 50);
        context.observe(900, Some(1_000), 40);
        assert_eq!(context.used, Some(100));
    }
}
