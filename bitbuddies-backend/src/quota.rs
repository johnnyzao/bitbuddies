use serde::Serialize;
use serde_json::{Value, json};
use time::{OffsetDateTime, format_description::well_known::Rfc3339};

const STALE_QUOTA_MS: u64 = 30 * 60_000;

#[derive(Clone, Copy, Debug)]
pub(crate) enum QuotaOrigin {
    Cache,
    Statusline { official_mod: bool },
    Codex,
}

#[derive(Clone, Copy, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct Measurement {
    utilization: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    resets_at: Option<u64>,
}

impl Measurement {
    fn decode(bucket: &Value, metric: &str) -> Option<Self> {
        let value = bucket.get(metric)?;
        let number = match value {
            Value::String(number) => number.trim().parse::<f64>().ok()?,
            other => other.as_f64()?,
        };
        number.is_finite().then(|| Self {
            utilization: number.clamp(0.0, 100.0),
            resets_at: bucket
                .get("resets_at")
                .or_else(|| bucket.get("resetsAt"))
                .and_then(quota_time),
        })
    }

    fn valid_at(self, now: u64) -> bool {
        self.resets_at.is_none_or(|deadline| deadline > now)
    }
}

// The storage names below are provider contracts; the wire names have a separate lifetime.
const CLAUDE_BUCKETS: [&str; 4] = [
    "five_hour",
    "seven_day",
    "seven_day_opus",
    "seven_day_sonnet",
];
const OFFICE_BUCKETS: [&str; 4] = ["fiveHour", "sevenDay", "sevenDayOpus", "sevenDaySonnet"];

#[derive(Clone, Debug)]
pub(crate) struct QuotaObservation {
    origin: QuotaOrigin,
    at: u64,
    buckets: [Option<Measurement>; OFFICE_BUCKETS.len()],
    no_quota: bool,
}

impl QuotaObservation {
    pub(crate) fn claude(origin: QuotaOrigin, at: u64, buckets: &Value) -> Option<Self> {
        Self::record(
            origin,
            at,
            CLAUDE_BUCKETS.map(|key| Measurement::decode(buckets.get(key)?, "utilization")),
            false,
        )
    }

    pub(crate) fn codex(at: u64, limits: &Value) -> Option<Self> {
        match limits["limit_id"].as_str().unwrap_or("") {
            "" | "codex" => {}
            _ => return None,
        }
        let primary = limits.get("primary").unwrap_or(&Value::Null);
        let secondary = limits.get("secondary").unwrap_or(&Value::Null);
        let read = |minutes| {
            [primary, secondary]
                .into_iter()
                .filter(|bucket| bucket["window_minutes"].as_u64() == Some(minutes))
                .find_map(|bucket| Measurement::decode(bucket, "used_percent"))
        };
        let hint = limits["rate_limit_reached_type"].as_str().unwrap_or("");
        let no_quota = primary.is_null() && !hint.trim().is_empty();
        Self::record(
            QuotaOrigin::Codex,
            at,
            [read(300), read(10_080), None, None],
            no_quota,
        )
    }

    fn record(
        origin: QuotaOrigin,
        at: u64,
        buckets: [Option<Measurement>; 4],
        no_quota: bool,
    ) -> Option<Self> {
        (no_quota || buckets.iter().any(Option::is_some)).then_some(Self {
            origin,
            at,
            buckets,
            no_quota,
        })
    }

    pub(crate) fn measured_at(&self) -> u64 {
        self.at
    }

    pub(crate) fn capped_at(&self, now: u64) -> Self {
        Self {
            at: self.at.min(now),
            ..self.clone()
        }
    }

    pub(crate) fn freshness(&self, now: u64) -> &'static str {
        if now.saturating_sub(self.at) > STALE_QUOTA_MS {
            "stale"
        } else {
            "ok"
        }
    }

    pub(crate) fn publish(&self, now: u64) -> Value {
        let mut reading = match self.origin {
            QuotaOrigin::Cache => json!({"source":"cache"}),
            QuotaOrigin::Codex => json!({"source":"codex"}),
            QuotaOrigin::Statusline { official_mod } => {
                json!({"source":"statusline","via":if official_mod {"mod"} else {"tap"}})
            }
        };
        reading["fetchedAt"] = json!(self.at);
        if self.no_quota {
            reading["noQuota"] = json!(true);
        }
        for (name, sample) in OFFICE_BUCKETS.into_iter().zip(self.buckets) {
            if let Some(window) = sample.filter(|window| window.valid_at(now)) {
                reading[name] = json!(window);
            }
        }
        reading
    }
}

pub(crate) fn quota_time(value: &Value) -> Option<u64> {
    match value {
        Value::String(raw) => {
            let stamp = OffsetDateTime::parse(raw, &Rfc3339).ok()?;
            u64::try_from(stamp.unix_timestamp_nanos() / 1_000_000).ok()
        }
        Value::Number(raw) => {
            let count = raw.as_f64().filter(|n| *n >= 0.0)?;
            let scale = if count >= 1e12 { 1.0 } else { 1000.0 };
            Some((count * scale).round() as u64)
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_valid_receipt_survives_when_its_only_bucket_reaches_the_reset_boundary() {
        let sample = QuotaObservation::claude(
            QuotaOrigin::Cache,
            450,
            &json!({"seven_day_opus":{"utilization":" -12 ", "resetsAt":1200}}),
        )
        .unwrap();
        assert_eq!(
            sample.publish(1_199_999)["sevenDayOpus"],
            json!({"utilization":0.0,"resetsAt":1200000})
        );
        assert_eq!(
            sample.publish(1_200_000),
            json!({"source":"cache","fetchedAt":450})
        );
        assert_eq!(sample.freshness(450 + STALE_QUOTA_MS), "ok");
        assert_eq!(sample.freshness(451 + STALE_QUOTA_MS), "stale");
        assert_eq!(sample.freshness(449), "ok");
    }

    #[test]
    fn only_supported_codex_windows_are_used_and_invalid_primary_does_not_hide_secondary() {
        let sample = json!({
            "limit_id":"codex",
            "primary":{"used_percent":"missing","window_minutes":300},
            "secondary":{"used_percent":12,"window_minutes":300},
        });
        assert_eq!(
            QuotaObservation::codex(400, &sample).unwrap().publish(500),
            json!({
                "source":"codex", "fetchedAt":400, "fiveHour":{"utilization":12.0},
            })
        );
        let mut other = sample;
        other["limit_id"] = json!("special");
        assert!(QuotaObservation::codex(400, &other).is_none());
        assert!(
            QuotaObservation::codex(
                400,
                &json!({"primary":{"used_percent":40,"window_minutes":1440}})
            )
            .is_none()
        );
    }

    #[test]
    fn credits_exhausted_does_not_turn_into_a_zero_percent_measurement() {
        let input = json!({"primary":null,"rate_limit_reached_type":"credits_exhausted"});
        let reading = QuotaObservation::codex(730, &input).unwrap();
        assert_eq!(
            reading.publish(730),
            json!({"source":"codex","fetchedAt":730,"noQuota":true})
        );
        assert!(
            QuotaObservation::codex(730, &json!({"primary":null,"rate_limit_reached_type":" "}))
                .is_none()
        );
    }
}
