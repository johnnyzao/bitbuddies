use crate::{
    quota::{QuotaObservation, QuotaOrigin, quota_time},
    sources::read_json,
};
use serde_json::Value;
use std::{
    collections::{BTreeMap, btree_map::Entry},
    ffi::OsStr,
    fs,
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};

const STATUSLINE_LIMIT: u64 = 64 * 1024;

#[derive(Clone, Copy, PartialEq, Eq)]
struct Generation {
    length: u64,
    modified_ms: u64,
}

pub(super) struct Observation {
    generation: Generation,
    pub(super) account_id: Option<String>,
    pub(super) config_dir: Option<String>,
    usage: QuotaObservation,
}

impl Observation {
    fn read(generation: Generation, file: Value) -> Option<Self> {
        let measured_at = quota_time(&file["fetchedAt"]).unwrap_or(generation.modified_ms);
        let source = QuotaOrigin::Statusline {
            official_mod: file["source"] == "mod",
        };
        let usage = QuotaObservation::claude(source, measured_at, &file)
            .or_else(|| QuotaObservation::claude(source, measured_at, &file["rate_limits"]))?;
        Some(Self {
            generation,
            account_id: file["accountId"]
                .as_str()
                .map(|value| value.trim().to_owned()),
            config_dir: file["configDir"].as_str().map(str::to_owned),
            usage,
        })
    }

    pub(super) fn project(&self, now: u64) -> QuotaObservation {
        self.usage.capped_at(now)
    }
}

/// Keep the last complete observation for each eligible file, not its most recent bytes.
#[derive(Default)]
pub(super) struct QuotaLedger {
    records: BTreeMap<PathBuf, Observation>,
}

impl QuotaLedger {
    pub(super) fn refresh(&mut self, roots: impl IntoIterator<Item = PathBuf>) {
        let eligible = roots
            .into_iter()
            .filter_map(|root| fs::read_dir(root).ok())
            .flatten()
            .filter_map(Result::ok)
            .filter_map(|entry| {
                let path = entry.path();
                if path.extension() != Some(OsStr::new("json")) {
                    return None;
                }
                let info = entry.metadata().ok()?;
                if !info.is_file() || info.len() > STATUSLINE_LIMIT {
                    return None;
                }
                let modified_ms = info
                    .modified()
                    .ok()
                    .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
                    .map_or(0, |time| time.as_millis() as u64);
                Some((
                    path,
                    Generation {
                        length: info.len(),
                        modified_ms,
                    },
                ))
            })
            .collect();
        self.reconcile(eligible, |path| read_json(path, STATUSLINE_LIMIT));
    }

    fn reconcile(
        &mut self,
        eligible: BTreeMap<PathBuf, Generation>,
        mut load: impl FnMut(&Path) -> Option<Value>,
    ) {
        self.records.retain(|file, _| eligible.contains_key(file));
        for (path, generation) in eligible {
            match self.records.entry(path) {
                Entry::Occupied(entry) if entry.get().generation == generation => {}
                entry => {
                    let Some(reading) =
                        load(entry.key()).and_then(|file| Observation::read(generation, file))
                    else {
                        continue;
                    };
                    match entry {
                        Entry::Occupied(mut entry) => {
                            entry.insert(reading);
                        }
                        Entry::Vacant(entry) => {
                            entry.insert(reading);
                        }
                    }
                }
            }
        }
    }

    pub(super) fn iter(&self) -> impl Iterator<Item = (&PathBuf, &Observation)> {
        self.records.iter()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn retains_a_good_observation_until_a_complete_new_generation_arrives() {
        let mut ledger = QuotaLedger::default();
        let path = PathBuf::from("account.json");
        let generation = |length| {
            BTreeMap::from([(
                path.clone(),
                Generation {
                    length,
                    modified_ms: 5500,
                },
            )])
        };
        let valid =
            json!({"accountId":"  primary ", "rate_limits":{"five_hour":{"utilization":41}}});
        ledger.reconcile(generation(80), |_| Some(valid.clone()));
        ledger.reconcile(generation(80), |_| {
            panic!("unchanged generations are not loaded")
        });
        ledger.reconcile(generation(82), |_| {
            Some(json!({"rate_limits":{"five_hour":{"utilization":"wrong"}}}))
        });
        let prior = &ledger.records[&path];
        assert_eq!(prior.account_id.as_deref(), Some("primary"));
        assert_eq!(
            prior.project(5000).publish(5000),
            json!({"source":"statusline","fetchedAt":5000,"fiveHour":{"utilization":41.0},"via":"tap"})
        );
        ledger.reconcile(generation(82), |_| {
            Some(json!({
                "source":"mod","configDir":"/profiles/primary","fetchedAt":8,
                "seven_day":{"utilization":23,"resets_at":9}
            }))
        });
        let next = &ledger.records[&path];
        assert_eq!(next.config_dir.as_deref(), Some("/profiles/primary"));
        assert_eq!(
            next.project(8500).publish(8500),
            json!({"source":"statusline","fetchedAt":8000,"sevenDay":{"utilization":23.0,"resetsAt":9000},"via":"mod"})
        );
        assert_eq!(next.project(7100).measured_at(), 7100);
        ledger.reconcile(BTreeMap::new(), |_| {
            panic!("a removed file is not reopened")
        });
        assert!(ledger.iter().next().is_none());
    }

    #[test]
    fn a_valid_root_sample_takes_precedence_over_a_nested_sample() {
        let generation = Generation {
            length: 101,
            modified_ms: 5500,
        };
        let observation = Observation::read(
            generation,
            json!({
                "five_hour":{"utilization":28}, "rate_limits":{"seven_day":{"utilization":36}}
            }),
        )
        .unwrap();
        assert_eq!(
            observation.project(9000).publish(9000),
            json!({
                "source":"statusline", "fetchedAt":5500, "via":"tap", "fiveHour":{"utilization":28.0}
            })
        );
    }
}
