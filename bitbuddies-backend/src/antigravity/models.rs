//! Model and reasoning-effort catalog helpers for Antigravity (`agy models` and ACP).
use crate::{office::atomic_json, sources::read_json};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    process::Stdio,
    sync::{LazyLock, Mutex},
    time::{Duration, SystemTime, UNIX_EPOCH},
};

pub(crate) const MODELS_FILE: &str = "models.json";
const MODELS_RECORD_BYTES: u64 = 64 * 1024;
const MODELS_FRESH_MS: u64 = 10 * 60_000;
const MODELS_MAX_AGE_MS: u64 = 7 * 24 * 60 * 60_000;
const CLI_TIMEOUT: Duration = Duration::from_secs(15);

const EFFORT_ORDER: &[&str] = &["low", "medium", "high", "xhigh", "max"];

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct TurnSettings {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) effort: Option<String>,
}

impl TurnSettings {
    pub(crate) fn parse(value: Option<&Value>) -> Result<Option<Self>, ()> {
        let Some(value) = value else {
            return Ok(None);
        };
        if value.is_null() {
            return Ok(None);
        }
        let parsed: Self = serde_json::from_value(value.clone()).map_err(|_| ())?;
        if parsed.model.as_deref().is_some_and(|model| !valid_model_id(model)) {
            return Err(());
        }
        if parsed
            .effort
            .as_deref()
            .is_some_and(|effort| !valid_effort(effort))
        {
            return Err(());
        }
        Ok((parsed.model.is_some() || parsed.effort.is_some()).then_some(parsed))
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub(crate) struct ModelOption {
    pub(crate) id: String,
    pub(crate) label: String,
    pub(crate) levels: Vec<String>,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
pub(crate) struct ModelCatalog {
    pub(crate) models: Vec<ModelOption>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) model: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) default: Option<String>,
}

impl ModelCatalog {
    pub(crate) fn to_value(&self) -> Value {
        json!(self)
    }
}

pub(crate) fn valid_model_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 128
        && id.as_bytes()[0].is_ascii_alphanumeric()
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"-_.:/".contains(&byte))
}

pub(crate) fn valid_effort(level: &str) -> bool {
    EFFORT_ORDER.contains(&level)
}

fn split_model_effort<'a>(id: &'a str, label: &'a str) -> (&'a str, String, Option<&'static str>) {
    for &effort in EFFORT_ORDER {
        let suffix = format!("-{effort}");
        if let Some(base_id) = id.strip_suffix(&suffix)
            && !base_id.is_empty()
        {
            return (base_id, strip_effort_suffix(label), Some(effort));
        }
    }
    (id, label.trim().to_owned(), None)
}

fn strip_effort_suffix(label: &str) -> String {
    let trimmed = label.trim();
    if let Some((head, tail)) = trimmed.rsplit_once(" (")
        && let Some(inner) = tail.strip_suffix(')')
        && matches!(
            inner.to_ascii_lowercase().as_str(),
            "low" | "medium" | "high" | "xhigh" | "extra" | "extra high" | "max"
        )
    {
        return head.trim_end().to_owned();
    }
    trimmed.to_owned()
}

fn push_level(levels: &mut Vec<String>, effort: &str) {
    if !valid_effort(effort) || levels.iter().any(|existing| existing == effort) {
        return;
    }
    levels.push(effort.to_owned());
    levels.sort_by_key(|item| {
        EFFORT_ORDER
            .iter()
            .position(|known| *known == item.as_str())
            .unwrap_or(usize::MAX)
    });
}

fn upsert_model(
    list: &mut Vec<ModelOption>,
    index: &mut HashMap<String, usize>,
    id: &str,
    label: &str,
    effort: Option<&str>,
) {
    if !valid_model_id(id) {
        return;
    }
    let clean_label = if label.trim().is_empty() {
        id.to_owned()
    } else {
        label.trim().chars().take(96).collect()
    };
    let slot = if let Some(&existing) = index.get(id) {
        existing
    } else {
        let pos = list.len();
        index.insert(id.to_owned(), pos);
        list.push(ModelOption {
            id: id.to_owned(),
            label: clean_label,
            levels: Vec::new(),
        });
        pos
    };
    if let Some(level) = effort {
        push_level(&mut list[slot].levels, level);
    }
}

/// Parses `agy models` stdout (`<model-id>\t<Display Name>`) into grouped models and efforts.
pub(crate) fn parse_cli_output(output: &str) -> Option<ModelCatalog> {
    let mut models = Vec::new();
    let mut index = HashMap::new();
    for line in output.lines() {
        let Some((raw_id, raw_label)) = line.split_once('\t') else {
            continue;
        };
        let id = raw_id.trim();
        let label = raw_label.trim();
        if !valid_model_id(id) {
            continue;
        }
        let (base_id, base_label, effort) = split_model_effort(id, label);
        upsert_model(&mut models, &mut index, base_id, &base_label, effort);
    }
    (!models.is_empty()).then_some(ModelCatalog {
        models,
        model: None,
        default: None,
    })
}

fn find_config_option<'a>(config_options: &'a Value, id: &str) -> Option<&'a Value> {
    config_options
        .as_array()?
        .iter()
        .find(|entry| entry["id"] == id || entry["category"] == id)
}

/// Builds a `ChatModelControls`-compatible catalog from ACP `models` and `configOptions`.
pub(crate) fn from_acp(models_value: &Value, config_options: &Value) -> Option<ModelCatalog> {
    let mut models = Vec::new();
    let mut index = HashMap::new();

    // Start with the clean base models from `configOptions` when available.
    if let Some(model_opt) = find_config_option(config_options, "model") {
        for option in model_opt["options"].as_array().into_iter().flatten() {
            if let Some(id) = option["value"].as_str() {
                let label = option["name"].as_str().unwrap_or(id);
                upsert_model(&mut models, &mut index, id, label, None);
            }
        }
    }

    // Populate supported effort levels per model from `availableModels`.
    for entry in models_value["availableModels"]
        .as_array()
        .into_iter()
        .flatten()
    {
        let Some(id) = entry["modelId"].as_str() else {
            continue;
        };
        let label = entry["name"].as_str().unwrap_or(id);
        let (base_id, base_label, effort) = split_model_effort(id, label);
        upsert_model(&mut models, &mut index, base_id, &base_label, effort);
    }

    if models.is_empty() {
        return None;
    }

    let current_base_id = find_config_option(config_options, "model")
        .and_then(|opt| opt["currentValue"].as_str())
        .or_else(|| {
            models_value["currentModelId"]
                .as_str()
                .map(|id| split_model_effort(id, id).0)
        });

    let thought_opt = find_config_option(config_options, "thought_level");
    let current_effort = thought_opt
        .and_then(|opt| opt["currentValue"].as_str())
        .filter(|value| valid_effort(value))
        .or_else(|| {
            models_value["currentModelId"]
                .as_str()
                .and_then(|id| split_model_effort(id, id).2)
        })
        .map(str::to_owned);

    // Ensure the active model includes any thought levels advertised in `configOptions`.
    if let (Some(base_id), Some(thought)) = (current_base_id, thought_opt)
        && let Some(&slot) = index.get(base_id)
    {
        for option in thought["options"].as_array().into_iter().flatten() {
            if let Some(level) = option["value"].as_str() {
                push_level(&mut models[slot].levels, level);
            }
        }
    }

    let current_label = current_base_id.and_then(|id| {
        index
            .get(id)
            .map(|&slot| models[slot].label.clone())
            .or_else(|| Some(id.to_owned()))
    });

    Some(ModelCatalog {
        models,
        model: current_label,
        default: current_effort,
    })
}

/// Human-readable active model name for presence and session headers (e.g. `Gemini 4 Neon (High)`).
pub(crate) fn display_label(models_value: &Value, config_options: &Value) -> Option<String> {
    let model_opt = find_config_option(config_options, "model");
    let thought_opt = find_config_option(config_options, "thought_level");
    if let Some(model_opt) = model_opt
        && let Some(base_id) = model_opt["currentValue"].as_str()
    {
        let effort = thought_opt.and_then(|opt| opt["currentValue"].as_str());
        let combined = effort.map(|level| format!("{base_id}-{level}"));
        if let Some(exact) = models_value["availableModels"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|entry| {
                let candidate = entry["modelId"].as_str();
                combined.as_deref().is_some_and(|id| candidate == Some(id))
                    || (combined.is_none() && candidate == Some(base_id))
            })
            .and_then(|entry| entry["name"].as_str())
        {
            return Some(exact.chars().take(100).collect());
        }
        let base_name = model_opt["options"]
            .as_array()
            .into_iter()
            .flatten()
            .find(|option| option["value"].as_str() == Some(base_id))
            .and_then(|option| option["name"].as_str())
            .unwrap_or(base_id);
        let full = match effort.and_then(|level| {
            thought_opt?["options"]
                .as_array()?
                .iter()
                .find(|option| option["value"].as_str() == Some(level))
                .and_then(|option| option["name"].as_str())
                .or(Some(level))
        }) {
            Some(level_name) if !level_name.is_empty() => format!("{base_name} ({level_name})"),
            _ => base_name.to_owned(),
        };
        return Some(full.chars().take(100).collect());
    }

    let current = models_value["currentModelId"].as_str()?;
    models_value["availableModels"]
        .as_array()
        .into_iter()
        .flatten()
        .find(|entry| entry["modelId"].as_str() == Some(current))
        .and_then(|entry| entry["name"].as_str())
        .or(Some(current))
        .map(|name| name.chars().take(100).collect())
}

/// Resolves a combined ACP `modelId` for fallback `session/set_model` when `configOptions` is absent.
pub(crate) fn resolve_model_id(
    models_value: &Value,
    settings: &TurnSettings,
) -> Option<String> {
    let available = models_value["availableModels"].as_array()?;
    let base = settings.model.as_deref().or_else(|| {
        models_value["currentModelId"]
            .as_str()
            .map(|id| split_model_effort(id, id).0)
    })?;
    if let Some(effort) = settings.effort.as_deref() {
        let wanted = format!("{base}-{effort}");
        if let Some(id) = available
            .iter()
            .find_map(|entry| (entry["modelId"].as_str() == Some(wanted.as_str())).then_some(wanted.as_str()))
        {
            return Some(id.to_owned());
        }
    }
    if let Some(exact) = available
        .iter()
        .find_map(|entry| (entry["modelId"].as_str() == Some(base)).then_some(base))
    {
        return Some(exact.to_owned());
    }
    available.iter().find_map(|entry| {
        let id = entry["modelId"].as_str()?;
        (split_model_effort(id, id).0 == base).then(|| id.to_owned())
    })
}

pub(crate) fn has_config_option(config_options: &Value, id: &str, value: &str) -> bool {
    find_config_option(config_options, id).is_some_and(|opt| {
        opt["options"]
            .as_array()
            .is_some_and(|options| options.iter().any(|entry| entry["value"].as_str() == Some(value)))
    })
}

pub(crate) fn current_config_value<'a>(config_options: &'a Value, id: &str) -> Option<&'a str> {
    find_config_option(config_options, id).and_then(|opt| opt["currentValue"].as_str())
}

fn file_mtime_ms(path: &Path) -> Option<u64> {
    let meta = std::fs::symlink_metadata(path).ok()?;
    if !meta.file_type().is_file() || meta.len() > MODELS_RECORD_BYTES {
        return None;
    }
    Some(
        meta.modified()
            .ok()?
            .duration_since(UNIX_EPOCH)
            .ok()?
            .as_millis() as u64,
    )
}

/// Reads the cached `models.json` from the Antigravity usage folder.
/// Returns `(catalog, fresh)` so callers know whether to trigger a background refresh.
pub(crate) fn read_cached(dir: &Path, at: u64) -> Option<(ModelCatalog, bool)> {
    static CACHE: LazyLock<Mutex<HashMap<PathBuf, (SystemTime, u64, ModelCatalog)>>> =
        LazyLock::new(Mutex::default);
    let path = dir.join(MODELS_FILE);
    let modified_ms = file_mtime_ms(&path)?;
    if at.saturating_sub(modified_ms) >= MODELS_MAX_AGE_MS {
        return None;
    }
    let fresh = at.saturating_sub(modified_ms) < MODELS_FRESH_MS;
    let meta = std::fs::symlink_metadata(&path).ok()?;
    let stamp = (meta.modified().ok()?, meta.len());
    {
        let cache = CACHE.lock().expect("antigravity models cache");
        if let Some((seen_time, seen_len, catalog)) = cache.get(&path)
            && (*seen_time, *seen_len) == stamp
        {
            return Some((catalog.clone(), fresh));
        }
    }
    let value = read_json(&path, MODELS_RECORD_BYTES)?;
    let catalog: ModelCatalog = serde_json::from_value(value).ok()?;
    if catalog.models.is_empty() {
        return None;
    }
    let mut cache = CACHE.lock().expect("antigravity models cache");
    cache.retain(|known, _| known.exists());
    cache.insert(path, (stamp.0, stamp.1, catalog.clone()));
    Some((catalog, fresh))
}

/// Runs `agy models`, parses the catalog, and writes `models.json` into the usage folder.
pub(crate) async fn refresh_from_cli(bin: &Path, dir: &Path) -> Option<ModelCatalog> {
    let mut command = tokio::process::Command::new(bin);
    command
        .arg("models")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x08000000);
    let output = tokio::time::timeout(CLI_TIMEOUT, command.output())
        .await
        .ok()?
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let catalog = parse_cli_output(&stdout)?;
    let _ = std::fs::create_dir_all(dir);
    let _ = atomic_json(&dir.join(MODELS_FILE), &catalog.to_value());
    Some(catalog)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_agy_models_output_grouping_efforts_in_canonical_order() {
        let sample = "\
Fetching available models...\n\
gemini-4-neon-high\tGemini 4 Neon (High)\n\
gemini-4-neon-xhigh\tGemini 4 Neon (XHigh)\n\
gemini-4-neon-medium\tGemini 4 Neon (Medium)\n\
gemini-4-neon-low\tGemini 4 Neon (Low)\n\
gemini-pro-orchestrator-neon\tOrchestrator (Neon)\n\
claude-opus-5-5-high\tClaude Opus 5.5 (High)\n\
claude-opus-5-5-low\tClaude Opus 5.5 (Low)\n";
        let catalog = parse_cli_output(sample).unwrap();
        assert_eq!(catalog.models.len(), 3);
        assert_eq!(catalog.models[0].id, "gemini-4-neon");
        assert_eq!(catalog.models[0].label, "Gemini 4 Neon");
        assert_eq!(catalog.models[0].levels, vec!["low", "medium", "high", "xhigh"]);
        assert_eq!(catalog.models[1].id, "gemini-pro-orchestrator-neon");
        assert_eq!(catalog.models[1].label, "Orchestrator (Neon)");
        assert!(catalog.models[1].levels.is_empty());
        assert_eq!(catalog.models[2].id, "claude-opus-5-5");
        assert_eq!(catalog.models[2].label, "Claude Opus 5.5");
        assert_eq!(catalog.models[2].levels, vec!["low", "high"]);
    }

    #[test]
    fn builds_catalog_and_display_label_from_acp_session_state() {
        let models = json!({
            "currentModelId": "gemini-4-neon-high",
            "availableModels": [
                {"modelId": "gemini-4-neon-high", "name": "Gemini 4 Neon (High)"},
                {"modelId": "gemini-4-neon-xhigh", "name": "Gemini 4 Neon (XHigh)"},
                {"modelId": "gemini-4-neon-low", "name": "Gemini 4 Neon (Low)"},
                {"modelId": "gemini-pro-orchestrator-neon", "name": "Orchestrator (Neon)"}
            ]
        });
        let config_options = json!([
            {
                "id": "model",
                "category": "model",
                "currentValue": "gemini-4-neon",
                "options": [
                    {"value": "gemini-4-neon", "name": "Gemini 4 Neon"},
                    {"value": "gemini-pro-orchestrator-neon", "name": "Orchestrator (Neon)"}
                ]
            },
            {
                "id": "thought_level",
                "category": "thought_level",
                "currentValue": "xhigh",
                "options": [
                    {"value": "low", "name": "Low"},
                    {"value": "high", "name": "High"},
                    {"value": "xhigh", "name": "Extra"}
                ]
            }
        ]);
        let catalog = from_acp(&models, &config_options).unwrap();
        assert_eq!(catalog.model.as_deref(), Some("Gemini 4 Neon"));
        assert_eq!(catalog.default.as_deref(), Some("xhigh"));
        assert_eq!(catalog.models[0].levels, vec!["low", "high", "xhigh"]);
        assert!(catalog.models[1].levels.is_empty());
        assert_eq!(
            display_label(&models, &config_options).as_deref(),
            Some("Gemini 4 Neon (XHigh)")
        );
    }

    #[test]
    fn validates_turn_settings_and_resolves_fallback_model_ids() {
        assert!(TurnSettings::parse(None).unwrap().is_none());
        let ok = TurnSettings::parse(Some(&json!({"model":"gemini-4-neon","effort":"xhigh"})))
            .unwrap()
            .unwrap();
        assert_eq!(ok.model.as_deref(), Some("gemini-4-neon"));
        assert_eq!(ok.effort.as_deref(), Some("xhigh"));
        assert!(TurnSettings::parse(Some(&json!({"effort":"bogus"}))).is_err());
        assert!(TurnSettings::parse(Some(&json!({"model":"../evil"}))).is_err());

        let models = json!({
            "currentModelId": "gemini-4-neon-high",
            "availableModels": [
                {"modelId": "gemini-4-neon-xhigh", "name": "Gemini 4 Neon (XHigh)"},
                {"modelId": "gemini-pro-orchestrator-neon", "name": "Orchestrator (Neon)"}
            ]
        });
        assert_eq!(
            resolve_model_id(&models, &ok).as_deref(),
            Some("gemini-4-neon-xhigh")
        );
        let orch = TurnSettings {
            model: Some("gemini-pro-orchestrator-neon".into()),
            effort: None,
        };
        assert_eq!(
            resolve_model_id(&models, &orch).as_deref(),
            Some("gemini-pro-orchestrator-neon")
        );
    }
}
