use super::*;
use crate::quota::quota_time;

pub(super) const TIMEOUT: Duration = Duration::from_secs(12);
pub(super) const UNAVAILABLE: &str = "Could not reach Codex for banked resets.";
const BRIDGE_REQUIRED: &str = "Update the BitBuddies host bridge to manage Codex banked resets.";
const MAX_PENDING_REQUESTS: usize = 8;
const MAX_CREDIT_ID_LEN: usize = 256;
const MAX_TEXT_LEN: usize = 240;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ResetCredit {
    pub(crate) id: String,
    pub(crate) reset_type: String,
    pub(crate) status: String,
    pub(crate) granted_at: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) expires_at: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) description: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct UsageWindowSnapshot {
    pub(crate) utilization: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) resets_at: Option<u64>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BankedResetsSnapshot {
    pub(crate) available_count: u64,
    pub(crate) credits: Vec<ResetCredit>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) five_hour: Option<UsageWindowSnapshot>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) seven_day: Option<UsageWindowSnapshot>,
    pub(crate) fetched_at: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ConsumeBody {
    pub(crate) credit_id: Option<String>,
    pub(crate) idempotency_key: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ConsumeResult {
    pub(crate) outcome: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) snapshot: Option<BankedResetsSnapshot>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum HostAction {
    Read,
    Consume {
        #[serde(rename = "idempotencyKey")]
        idempotency_key: String,
        #[serde(rename = "creditId", skip_serializing_if = "Option::is_none")]
        credit_id: Option<String>,
    },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HostRequest {
    pub(crate) id: String,
    pub(crate) action: HostAction,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HostReply {
    pub(crate) id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) snapshot: Option<BankedResetsSnapshot>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) consume: Option<ConsumeResult>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) error: Option<String>,
}

type Pending = (HostRequest, oneshot::Sender<HostReply>, bool);

#[derive(Default)]
pub(super) struct Requests(BTreeMap<String, Pending>);

impl Requests {
    fn enqueue(&mut self, action: HostAction) -> Result<oneshot::Receiver<HostReply>, ApiError> {
        self.0.retain(|_, (_, reply, _)| !reply.is_closed());
        if self.0.len() >= MAX_PENDING_REQUESTS {
            return Err(unavailable());
        }
        let id = unique_id();
        let request = HostRequest {
            id: id.clone(),
            action,
        };
        let (send, receive) = oneshot::channel();
        self.0.insert(id, (request, send, false));
        Ok(receive)
    }

    pub(super) fn take_batch(&mut self) -> Vec<HostRequest> {
        self.0.retain(|_, (_, reply, _)| !reply.is_closed());
        self.0
            .values_mut()
            .filter(|(_, _, sent)| !*sent)
            .take(4)
            .map(|(request, _, sent)| {
                *sent = true;
                request.clone()
            })
            .collect()
    }

    fn complete(&mut self, body: HostReply) {
        if let Some((_, reply, true)) = self.0.remove(&body.id) {
            let _ = reply.send(body);
        }
    }
}

pub(super) fn unavailable() -> ApiError {
    error(StatusCode::SERVICE_UNAVAILABLE, UNAVAILABLE)
}

fn bridge_required() -> ApiError {
    error(StatusCode::SERVICE_UNAVAILABLE, BRIDGE_REQUIRED)
}

fn valid_opaque_id(raw: &str) -> bool {
    !raw.is_empty()
        && raw.len() <= MAX_CREDIT_ID_LEN
        && !raw.chars().any(char::is_control)
}

fn clean_text(value: Option<&Value>) -> Option<String> {
    let text = value?.as_str()?.trim();
    if text.is_empty() {
        return None;
    }
    let clean: String = text
        .chars()
        .filter(|ch| !ch.is_control())
        .take(MAX_TEXT_LEN)
        .collect();
    (!clean.is_empty()).then_some(clean)
}

fn working_dir() -> Option<PathBuf> {
    project_association::local_root()
        .or_else(crate::host_hooks::home)
        .or_else(|| std::env::current_dir().ok())
}

fn decode_window(bucket: &Value) -> Option<UsageWindowSnapshot> {
    let pct = bucket
        .get("usedPercent")
        .or_else(|| bucket.get("used_percent"))?
        .as_f64()
        .filter(|value| value.is_finite())?;
    let resets_at = bucket
        .get("resetsAt")
        .or_else(|| bucket.get("resets_at"))
        .and_then(quota_time);
    Some(UsageWindowSnapshot {
        utilization: pct.clamp(0.0, 100.0),
        resets_at,
    })
}

fn pick_codex_limits(reply: &Value) -> &Value {
    reply
        .get("rateLimitsByLimitId")
        .and_then(|map| map.get("codex"))
        .filter(|value| !value.is_null())
        .or_else(|| reply.get("rateLimits"))
        .unwrap_or(&Value::Null)
}

fn read_window(limits: &Value, minutes: u64) -> Option<UsageWindowSnapshot> {
    let primary = limits.get("primary").unwrap_or(&Value::Null);
    let secondary = limits.get("secondary").unwrap_or(&Value::Null);
    [primary, secondary]
        .into_iter()
        .filter(|bucket| {
            bucket
                .get("windowDurationMins")
                .or_else(|| bucket.get("window_minutes"))
                .and_then(Value::as_u64)
                == Some(minutes)
        })
        .find_map(decode_window)
}

pub(crate) fn parse_rate_limits_reply(reply: &Value, fetched_at: u64) -> BankedResetsSnapshot {
    let summary = reply
        .get("rateLimitResetCredits")
        .filter(|value| value.is_object());
    let credits: Vec<ResetCredit> = summary
        .and_then(|value| value.get("credits"))
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|item| {
                    let id = item.get("id")?.as_str()?.trim();
                    if !valid_opaque_id(id) {
                        return None;
                    }
                    let status = item
                        .get("status")
                        .and_then(Value::as_str)
                        .unwrap_or("unknown")
                        .to_owned();
                    let reset_type = item
                        .get("resetType")
                        .and_then(Value::as_str)
                        .unwrap_or("codexRateLimits")
                        .to_owned();
                    let granted_at = item
                        .get("grantedAt")
                        .and_then(quota_time)
                        .unwrap_or(0);
                    let expires_at = item.get("expiresAt").and_then(quota_time);
                    Some(ResetCredit {
                        id: id.to_owned(),
                        reset_type,
                        status,
                        granted_at,
                        expires_at,
                        title: clean_text(item.get("title")),
                        description: clean_text(item.get("description")),
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    let available_count = summary
        .and_then(|value| value.get("availableCount"))
        .and_then(Value::as_u64)
        .unwrap_or(credits.len() as u64);

    let limits = pick_codex_limits(reply);
    BankedResetsSnapshot {
        available_count,
        credits,
        five_hour: read_window(limits, 300),
        seven_day: read_window(limits, 10_080),
        fetched_at,
    }
}

async fn read_via_engine(engine: &mut Engine) -> EngineResult<BankedResetsSnapshot> {
    let reply = engine
        .call(
            "account/rateLimits/read",
            json!({"excludeResetCreditDetails": false}),
        )
        .await?;
    Ok(parse_rate_limits_reply(&reply, now()))
}

async fn fetch_resets_local(bin: Option<&FsPath>) -> Result<BankedResetsSnapshot, &'static str> {
    let bin = bin.ok_or(UNAVAILABLE)?;
    let folder = working_dir().ok_or(UNAVAILABLE)?;
    tokio::time::timeout(TIMEOUT, async {
        let mut engine = Engine::connect(bin, &folder).await?;
        read_via_engine(&mut engine).await
    })
    .await
    .map_err(|_| UNAVAILABLE)?
}

async fn consume_reset_local(
    bin: Option<&FsPath>,
    idempotency_key: &str,
    credit_id: Option<&str>,
) -> Result<ConsumeResult, &'static str> {
    let bin = bin.ok_or(UNAVAILABLE)?;
    let folder = working_dir().ok_or(UNAVAILABLE)?;
    let mut params = json!({"idempotencyKey": idempotency_key});
    if let Some(id) = credit_id {
        params["creditId"] = json!(id);
    }
    tokio::time::timeout(TIMEOUT, async {
        let mut engine = Engine::connect(bin, &folder).await?;
        let reply = engine
            .call("account/rateLimitResetCredit/consume", params)
            .await?;
        let outcome = reply["outcome"]
            .as_str()
            .unwrap_or("unknown")
            .to_owned();
        let snapshot = read_via_engine(&mut engine).await.ok();
        Ok::<_, &'static str>(ConsumeResult { outcome, snapshot })
    })
    .await
    .map_err(|_| UNAVAILABLE)?
}

pub(crate) async fn execute(bin: Option<&FsPath>, request: HostRequest) -> HostReply {
    match request.action {
        HostAction::Read => match fetch_resets_local(bin).await {
            Ok(snapshot) => HostReply {
                id: request.id,
                snapshot: Some(snapshot),
                consume: None,
                error: None,
            },
            Err(message) => HostReply {
                id: request.id,
                snapshot: None,
                consume: None,
                error: Some(message.to_owned()),
            },
        },
        HostAction::Consume {
            idempotency_key,
            credit_id,
        } => match consume_reset_local(bin, &idempotency_key, credit_id.as_deref()).await {
            Ok(consume) => HostReply {
                id: request.id,
                snapshot: None,
                consume: Some(consume),
                error: None,
            },
            Err(message) => HostReply {
                id: request.id,
                snapshot: None,
                consume: None,
                error: Some(message.to_owned()),
            },
        },
    }
}

pub(crate) async fn read(State(app): State<Arc<App>>) -> ApiResult {
    let remote = {
        let mut workspace = app.codex_workspace.lock().expect("codex workspace");
        if app.config.docker {
            if !workspace.ready(&app) {
                return Err(unavailable());
            }
            if !workspace.host_banked_resets {
                return Err(bridge_required());
            }
            Some(workspace.reset_requests.enqueue(HostAction::Read)?)
        } else {
            if app.config.codex_bin.is_none() {
                return Err(unavailable());
            }
            None
        }
    };
    let snapshot = match remote {
        Some(reply) => tokio::time::timeout(TIMEOUT + Duration::from_secs(3), reply)
            .await
            .ok()
            .and_then(Result::ok)
            .and_then(|reply| reply.snapshot),
        None => fetch_resets_local(app.config.codex_bin.as_deref())
            .await
            .ok(),
    }
    .ok_or_else(unavailable)?;
    Ok(Json(json!(snapshot)))
}

pub(crate) async fn consume(
    State(app): State<Arc<App>>,
    Json(body): Json<ConsumeBody>,
) -> ApiResult {
    let credit_id = match body.credit_id {
        Some(id) => {
            let trimmed = id.trim().to_owned();
            if !valid_opaque_id(&trimmed) {
                return Err(bad_input());
            }
            Some(trimmed)
        }
        None => None,
    };
    let idempotency_key = match body.idempotency_key {
        Some(key) => {
            let trimmed = key.trim().to_owned();
            if !valid_opaque_id(&trimmed) {
                return Err(bad_input());
            }
            trimmed
        }
        None => unique_id(),
    };
    let remote = {
        let mut workspace = app.codex_workspace.lock().expect("codex workspace");
        if app.config.docker {
            if !workspace.ready(&app) {
                return Err(unavailable());
            }
            if !workspace.host_banked_resets {
                return Err(bridge_required());
            }
            Some(workspace.reset_requests.enqueue(HostAction::Consume {
                idempotency_key: idempotency_key.clone(),
                credit_id: credit_id.clone(),
            })?)
        } else {
            if app.config.codex_bin.is_none() {
                return Err(unavailable());
            }
            None
        }
    };
    let result = match remote {
        Some(reply) => tokio::time::timeout(TIMEOUT + Duration::from_secs(3), reply)
            .await
            .ok()
            .and_then(Result::ok)
            .and_then(|reply| reply.consume),
        None => consume_reset_local(
            app.config.codex_bin.as_deref(),
            &idempotency_key,
            credit_id.as_deref(),
        )
        .await
        .ok(),
    }
    .ok_or_else(unavailable)?;
    Ok(Json(json!(result)))
}

pub(crate) async fn complete(
    State(app): State<Arc<App>>,
    headers: HeaderMap,
    Json(body): Json<HostReply>,
) -> ApiResult {
    let id = bridge_id(&app, &headers)?;
    let mut workspace = app.codex_workspace.lock().expect("codex workspace");
    if workspace.host_id != id {
        return Err(bridge_conflict());
    }
    workspace.reset_requests.complete(body);
    Ok(Json(json!({"ok": true})))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_codex_rate_limits_and_reset_credits_with_ms_timestamps() {
        let payload = json!({
            "rateLimits": {
                "limitId": "codex",
                "primary": {"usedPercent": 88.5, "windowDurationMins": 300, "resetsAt": 1796568600},
                "secondary": {"usedPercent": 42, "windowDurationMins": 10080, "resetsAt": 1797091200}
            },
            "rateLimitResetCredits": {
                "availableCount": 2,
                "credits": [
                    {
                        "id": "credit-1",
                        "resetType": "codexRateLimits",
                        "status": "available",
                        "grantedAt": 1796000000,
                        "expiresAt": 1798592000,
                        "title": "Promotional reset",
                        "description": "Resets your Codex rate limit"
                    },
                    {
                        "id": "credit-2",
                        "resetType": "codexRateLimits",
                        "status": "available",
                        "grantedAt": 1796100000,
                        "expiresAt": null,
                        "title": null,
                        "description": null
                    }
                ]
            }
        });
        let snapshot = parse_rate_limits_reply(&payload, 1796555000000);
        assert_eq!(snapshot.available_count, 2);
        assert_eq!(snapshot.credits.len(), 2);
        assert_eq!(snapshot.credits[0].id, "credit-1");
        assert_eq!(snapshot.credits[0].granted_at, 1796000000_000);
        assert_eq!(snapshot.credits[0].expires_at, Some(1798592000_000));
        assert_eq!(
            snapshot.credits[0].title.as_deref(),
            Some("Promotional reset")
        );
        assert_eq!(snapshot.credits[1].expires_at, None);
        assert_eq!(snapshot.five_hour.as_ref().unwrap().utilization, 88.5);
        assert_eq!(
            snapshot.five_hour.as_ref().unwrap().resets_at,
            Some(1796568600_000)
        );
        assert_eq!(snapshot.seven_day.as_ref().unwrap().utilization, 42.0);
    }

    #[test]
    fn handles_missing_or_empty_reset_credits() {
        let payload = json!({
            "rateLimits": {
                "primary": {"usedPercent": 15, "windowDurationMins": 300}
            },
            "rateLimitResetCredits": null
        });
        let snapshot = parse_rate_limits_reply(&payload, 1000);
        assert_eq!(snapshot.available_count, 0);
        assert!(snapshot.credits.is_empty());
        assert_eq!(snapshot.five_hour.as_ref().unwrap().utilization, 15.0);
        assert!(snapshot.seven_day.is_none());
    }
}
