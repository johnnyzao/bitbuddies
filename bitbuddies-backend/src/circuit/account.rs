use super::{Circuit, bounded_reply, local_circuit, unavailable, valid_token};
use crate::{
    api::{ApiError, App, error},
    office::atomic_json,
    remote,
};
use axum::{
    Extension, Json,
    extract::{ConnectInfo, State},
    http::{HeaderMap, StatusCode, header, uri::Authority},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    fs, io,
    net::SocketAddr,
    path::{Path, PathBuf},
    sync::{Arc, RwLock},
};
use tokio::sync::Mutex;

pub(super) struct LocalAccount {
    path: PathBuf,
    origin: String,
    state: Mutex<LocalState>,
    office_binding: RwLock<Option<[u8; 32]>>,
}

#[derive(Default)]
struct LocalState {
    token: Option<String>,
    pending: Option<Pending>,
    office_shared: bool,
}

enum Pending {
    Code(String),
    Name(String),
}

#[derive(Deserialize)]
struct Stored {
    origin: String,
    token: String,
    #[serde(default)]
    office_shared: bool,
}

#[derive(Deserialize, Serialize)]
struct Profile {
    id: String,
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    appearance: Option<Value>,
    #[serde(skip_serializing_if = "Option::is_none")]
    wardrobe: Option<Value>,
}

#[derive(Deserialize)]
#[serde(tag = "state", rename_all = "snake_case")]
enum Upstream {
    CodeSent {
        challenge: String,
    },
    ChooseName {
        ticket: String,
    },
    SignedIn {
        profile: Profile,
        token: Option<String>,
        #[serde(rename = "officeShared")]
        office_shared: Option<bool>,
    },
    OfficeSharing {
        enabled: bool,
    },
    SignedOut,
    GoogleAvailable {
        enabled: bool,
        #[serde(default, rename = "googleOnly")]
        google_only: bool,
    },
    GoogleStarted {
        url: String,
    },
    OfficeVerified,
}

#[derive(Deserialize)]
#[serde(tag = "action", rename_all = "snake_case", deny_unknown_fields)]
pub(crate) enum Action {
    Status,
    RequestCode {
        email: String,
    },
    VerifyCode {
        code: String,
    },
    ChooseName {
        name: String,
    },
    GoogleAvailable,
    GoogleStart {
        #[serde(rename = "flowProof")]
        flow_proof: String,
    },
    GoogleFinish {
        state: String,
        code: String,
        #[serde(rename = "flowSecret")]
        flow_secret: String,
    },
    EnterCircuit {},
    SetOfficeSharing {
        enabled: bool,
    },
    Logout,
    SaveAppearance {
        appearance: Option<Value>,
        wardrobe: Option<Value>,
    },
}

fn state_unavailable() -> ApiError {
    error(StatusCode::INTERNAL_SERVER_ERROR, "circuit_session_storage")
}

fn google_redirect(headers: &HeaderMap) -> Result<String, ApiError> {
    let host = headers
        .get(header::HOST)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.parse::<Authority>().ok())
        .filter(|value| {
            matches!(value.host(), "127.0.0.1" | "localhost") && value.port_u16().is_some()
        })
        .ok_or_else(|| error(StatusCode::FORBIDDEN, "circuit_google_unavailable"))?;
    Ok(format!("http://{host}/circuit/google/"))
}

fn google_authorization_url(value: &str) -> bool {
    reqwest::Url::parse(value).is_ok_and(|url| {
        url.origin().ascii_serialization() == "https://accounts.google.com"
            && url.path() == "/o/oauth2/v2/auth"
            && url.username().is_empty()
            && url.password().is_none()
            && url.fragment().is_none()
    })
}

impl LocalAccount {
    pub(super) fn load(data: &Path, url: &reqwest::Url) -> io::Result<Self> {
        let path = data.join("circuit-session.json");
        let origin = url.origin().ascii_serialization();
        let stored = match fs::read(&path) {
            Ok(bytes) => serde_json::from_slice::<Stored>(&bytes)
                .ok()
                .filter(|stored| stored.origin == origin && valid_token(&stored.token)),
            Err(error) if error.kind() == io::ErrorKind::NotFound => None,
            Err(error) => return Err(error),
        };
        let (token, office_shared) = stored.map_or((None, false), |stored| {
            (Some(stored.token), stored.office_shared)
        });
        let binding = token.as_deref().map(|token| office_binding(&origin, token));
        Ok(Self {
            path,
            origin,
            state: Mutex::new(LocalState {
                token,
                pending: None,
                office_shared,
            }),
            office_binding: RwLock::new(binding),
        })
    }

    pub(super) async fn token(&self) -> Option<String> {
        self.state.lock().await.token.clone()
    }

    pub(super) async fn sharing_token(&self) -> Option<String> {
        let state = self.state.lock().await;
        if state.office_shared {
            state.token.clone()
        } else {
            None
        }
    }

    fn remove(&self, state: &mut LocalState) -> Result<(), ApiError> {
        *self.office_binding.write().expect("Circuit office binding") = None;
        state.token = None;
        state.office_shared = false;
        match fs::remove_file(&self.path) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
            Err(_) => Err(state_unavailable()),
        }
    }

    pub(super) async fn clear_if(&self, token: &str) -> Result<(), ApiError> {
        let mut state = self.state.lock().await;
        if state.token.as_deref() == Some(token) {
            self.remove(&mut state)?;
        }
        Ok(())
    }

    fn save(
        &self,
        state: &mut LocalState,
        token: String,
        office_shared: bool,
    ) -> Result<(), ApiError> {
        self.store(&token, office_shared)?;
        *self.office_binding.write().expect("Circuit office binding") =
            Some(office_binding(&self.origin, &token));
        state.token = Some(token);
        state.pending = None;
        state.office_shared = office_shared;
        Ok(())
    }

    fn sync_sharing(&self, state: &mut LocalState, enabled: bool) -> Result<(), ApiError> {
        let token = state.token.as_deref().ok_or_else(state_unavailable)?;
        // Stop local publishing even if the session file cannot be updated.
        if !enabled {
            state.office_shared = false;
        }
        self.store(token, enabled)?;
        state.office_shared = enabled;
        Ok(())
    }

    fn store(&self, token: &str, office_shared: bool) -> Result<(), ApiError> {
        atomic_json(
            &self.path,
            &json!({ "origin": self.origin, "token": token, "office_shared": office_shared }),
        )
        .map_err(|_| state_unavailable())
    }
}

fn office_binding(origin: &str, token: &str) -> [u8; 32] {
    Sha256::new().chain_update(origin).chain_update([0]).chain_update(token).finalize().into()
}

fn owner_account(app: &App) -> Option<Arc<Circuit>> {
    app.owner_account.clone().or_else(|| app.circuit.read().expect("circuit lock").clone())
}

pub(crate) fn remote_binding(app: &App) -> Option<[u8; 32]> {
    let circuit = owner_account(app)?;
    let binding = *circuit.account.office_binding.read().expect("Circuit office binding");
    binding
}

pub(crate) enum OfficeSignIn {
    CodeSent(String),
    GoogleAvailable(bool, bool),
    GoogleStarted(String),
    Verified,
}

pub(crate) struct OfficeConnection {
    circuit: Arc<Circuit>,
    token: String,
    pub(crate) binding: [u8; 32],
}

impl OfficeConnection {
    pub(crate) fn provisioning_token(&self, authority: &str) -> Option<&str> {
        (self.circuit.account.origin == authority).then_some(&self.token)
    }

    pub(crate) async fn linked(app: &App) -> Option<Self> {
        let circuit = owner_account(app)?;
        let token = circuit.account.token().await?;
        let binding = office_binding(&circuit.account.origin, &token);
        Some(Self { circuit, token, binding })
    }

    async fn call(&self, action: &str, payload: Value) -> Result<Upstream, ApiError> {
        self.circuit.ensure_protocol().await?;
        let url = self.circuit.url.join(&format!("/v1/circuit/account/{action}"))
            .map_err(|_| unavailable())?;
        let reply = self.circuit.client.post(url).bearer_auth(&self.token)
            .timeout(std::time::Duration::from_secs(if action == "office-google-finish" { 10 } else { 6 }))
            .json(&payload).send().await.map_err(|_| unavailable())?;
        let status = reply.status();
        if status.is_success() {
            return bounded_reply(reply).await;
        }
        let payload: Value = bounded_reply(reply).await?;
        let reason = match payload["error"].as_str() {
            Some("invalid_credential") if status == StatusCode::UNAUTHORIZED => {
                self.circuit.account.clear_if(&self.token).await?;
                "circuit_remote_unavailable"
            }
            Some("invalid_email") => "circuit_invalid_email",
            Some("code_rate_limited") => "circuit_code_rate_limited",
            Some("mail_unavailable") => "circuit_mail_unavailable",
            Some("invalid_code") => "circuit_invalid_code",
            Some("google_unavailable") => "circuit_google_unavailable",
            Some("invalid_google_flow") => "circuit_google_failed",
            Some("not_office_owner") => "circuit_not_office_owner",
            _ => return Err(unavailable()),
        };
        Err(error(status, reason))
    }

    pub(crate) async fn validate(&self) -> bool {
        matches!(self.call("session", json!({})).await, Ok(Upstream::SignedIn { token: None, .. }))
    }

    pub(crate) async fn sign_in(&self, action: Action, challenge: Option<&str>, redirect: &str)
        -> Result<OfficeSignIn, ApiError>
    {
        let (route, payload) = match action {
            Action::RequestCode { email } => ("office-request-code", json!({ "email": email })),
            Action::VerifyCode { code } => {
                let challenge = challenge.filter(|value| valid_token(value))
                    .ok_or_else(|| error(StatusCode::UNAUTHORIZED, "circuit_code_expired"))?;
                ("office-verify-code", json!({ "challenge": challenge, "code": code }))
            }
            Action::GoogleAvailable => ("office-google-available", json!({ "redirect": redirect })),
            Action::GoogleStart { flow_proof } if valid_token(&flow_proof) =>
                ("office-google-start", json!({ "redirect": redirect, "flowProof": flow_proof })),
            Action::GoogleFinish { state, code, flow_secret }
                if valid_token(&state) && valid_token(&flow_secret) && code.len() <= 2048 =>
                ("office-google-finish", json!({ "redirect": redirect, "state": state, "code": code, "flowSecret": flow_secret })),
            _ => return Err(error(StatusCode::FORBIDDEN, "circuit_remote_unavailable")),
        };
        match (route, self.call(route, payload).await?) {
            ("office-request-code", Upstream::CodeSent { challenge }) if valid_token(&challenge) =>
                Ok(OfficeSignIn::CodeSent(challenge)),
            ("office-google-available", Upstream::GoogleAvailable { enabled, google_only }) =>
                Ok(OfficeSignIn::GoogleAvailable(enabled, google_only)),
            ("office-google-start", Upstream::GoogleStarted { url }) if google_authorization_url(&url) =>
                Ok(OfficeSignIn::GoogleStarted(url)),
            ("office-verify-code" | "office-google-finish", Upstream::OfficeVerified) =>
                Ok(OfficeSignIn::Verified),
            _ => Err(unavailable()),
        }
    }
}

pub(crate) async fn account(
    State(app): State<Arc<App>>,
    uri: axum::http::Uri,
    address: Option<Extension<ConnectInfo<SocketAddr>>>,
    remote: Option<Extension<remote::Access>>,
    headers: HeaderMap,
    Json(action): Json<Action>,
) -> Result<Json<Value>, ApiError> {
    if remote.is_some() && !matches!(action, Action::Status | Action::EnterCircuit {} |
        Action::SetOfficeSharing { .. } | Action::SaveAppearance { .. }) {
        return Err(error(StatusCode::FORBIDDEN, "circuit_account_on_host_only"));
    }
    let circuit = if uri.path() == "/api/host/remote-access/account" {
        if remote.is_some() || !headers.contains_key(header::ORIGIN) ||
            matches!(action, Action::EnterCircuit {} | Action::SetOfficeSharing { .. } | Action::SaveAppearance { .. }) {
            return Err(error(StatusCode::FORBIDDEN, "circuit_account_on_host_only"));
        }
        super::require_local_request(&app, address, remote, &headers, false)?;
        owner_account(&app).ok_or_else(unavailable)?
    } else {
        local_circuit(&app, address, remote, &headers)?
    };
    circuit.ensure_protocol().await?;
    if circuit.credential.is_some() {
        return match action {
            Action::Status | Action::SaveAppearance { .. } => {
                Ok(Json(json!({ "state": "test_credential" })))
            }
            _ => Err(error(StatusCode::FORBIDDEN, "circuit_test_credential")),
        };
    }
    if matches!(action, Action::GoogleAvailable) {
        let url = circuit
            .url
            .join("/v1/circuit/account/google-available")
            .map_err(|_| unavailable())?;
        let reply = circuit
            .client
            .post(url)
            .json(&json!({ "redirect": google_redirect(&headers)? }))
            .send()
            .await
            .map_err(|_| unavailable())?;
        if !reply.status().is_success() {
            return Err(unavailable());
        }
        return match bounded_reply(reply).await? {
            Upstream::GoogleAvailable { enabled, google_only } => Ok(Json(if google_only {
                json!({ "enabled": enabled, "googleOnly": true })
            } else { json!({ "enabled": enabled }) })),
            _ => Err(unavailable()),
        };
    }
    let mut state = circuit
        .account
        .state
        .try_lock()
        .map_err(|_| error(StatusCode::TOO_MANY_REQUESTS, "circuit_busy"))?;
    let signed_out = || Ok(Json(json!({ "state": "signed_out" })));
    let sign_in_required = || error(StatusCode::UNAUTHORIZED, "circuit_sign_in_required");
    let sharing_request = match &action {
        Action::EnterCircuit {} => Some((true, true)),
        Action::SetOfficeSharing { enabled } => Some((*enabled, false)),
        _ => None,
    };
    if let Some((enabled, legacy_entry)) = sharing_request {
        let token = state.token.as_deref().ok_or_else(sign_in_required)?;
        let url = circuit
            .url
            .join("/v1/circuit/office/sharing")
            .map_err(|_| unavailable())?;
        let reply = circuit
            .client
            .post(url)
            .bearer_auth(token)
            .json(&json!({ "enabled": enabled }))
            .send()
            .await
            .map_err(|_| unavailable())?;
        if reply.status() == StatusCode::UNAUTHORIZED {
            circuit.account.remove(&mut state)?;
            return Err(sign_in_required());
        }
        if !reply.status().is_success() {
            return Err(unavailable());
        }
        match bounded_reply(reply).await? {
            Upstream::OfficeSharing { enabled: current } if current == enabled => {
                circuit.account.sync_sharing(&mut state, enabled)?;
                return Ok(Json(if legacy_entry {
                    json!({ "state": "entered" })
                } else {
                    json!({ "state": "office_sharing", "enabled": enabled })
                }));
            }
            _ => return Err(unavailable()),
        }
    }
    let (path, body, credential) = match action {
        Action::Status | Action::Logout => {
            let Some(token) = state.token.as_deref() else {
                return signed_out();
            };
            (
                if matches!(action, Action::Logout) {
                    "logout"
                } else {
                    "session"
                },
                json!({}),
                Some(token),
            )
        }
        Action::RequestCode { email } => {
            if state.token.is_some() {
                return Err(error(StatusCode::CONFLICT, "circuit_signed_in"));
            }
            ("request-code", json!({ "email": email }), None)
        }
        Action::VerifyCode { code } => {
            let Some(Pending::Code(challenge)) = &state.pending else {
                return Err(error(StatusCode::UNAUTHORIZED, "circuit_code_expired"));
            };
            (
                "verify-code",
                json!({ "challenge": challenge, "code": code }),
                None,
            )
        }
        Action::ChooseName { name } => {
            let Some(Pending::Name(ticket)) = &state.pending else {
                return Err(sign_in_required());
            };
            (
                "choose-name",
                json!({ "ticket": ticket, "name": name }),
                None,
            )
        }
        Action::GoogleStart { flow_proof } => {
            if state.token.is_some() {
                return Err(error(StatusCode::CONFLICT, "circuit_signed_in"));
            }
            if !valid_token(&flow_proof) {
                return Err(error(StatusCode::BAD_REQUEST, "circuit_google_failed"));
            }
            (
                "google-start",
                json!({ "redirect": google_redirect(&headers)?, "flowProof": flow_proof }),
                None,
            )
        }
        Action::GoogleFinish {
            state: oauth_state,
            code,
            flow_secret,
        } => {
            if state.token.is_some() {
                return Err(error(StatusCode::CONFLICT, "circuit_signed_in"));
            }
            if !valid_token(&oauth_state) || !valid_token(&flow_secret) || code.len() > 2048 {
                return Err(error(StatusCode::BAD_REQUEST, "circuit_google_failed"));
            }
            (
                "google-finish",
                json!({ "redirect": google_redirect(&headers)?, "state": oauth_state, "code": code, "flowSecret": flow_secret }),
                None,
            )
        }
        Action::SaveAppearance {
            appearance,
            wardrobe,
        } => {
            let Some(token) = state.token.as_deref() else {
                return signed_out();
            };
            let mut payload = serde_json::Map::new();
            if let Some(value) = appearance {
                payload.insert("appearance".to_owned(), value);
            }
            if let Some(value) = wardrobe {
                payload.insert("wardrobe".to_owned(), value);
            }
            if payload.is_empty() {
                return Err(error(StatusCode::BAD_REQUEST, "circuit_invalid_appearance"));
            }
            ("save-appearance", Value::Object(payload), Some(token))
        }
        Action::EnterCircuit {} | Action::SetOfficeSharing { .. } | Action::GoogleAvailable => {
            unreachable!()
        }
    };
    let url = circuit
        .url
        .join(&format!("/v1/circuit/account/{path}"))
        .map_err(|_| unavailable())?;
    let mut request = circuit.client.post(url).json(&body);
    if path == "google-finish" {
        request = request.timeout(std::time::Duration::from_secs(10));
    }
    if let Some(token) = credential {
        request = request.bearer_auth(token);
    }
    let reply = request.send().await.map_err(|_| unavailable())?;
    let status = reply.status();
    if status == StatusCode::UNAUTHORIZED && credential.is_some() {
        circuit.account.remove(&mut state)?;
        return signed_out();
    }
    if status != StatusCode::OK {
        let payload: Value = bounded_reply(reply).await?;
        let reason = match (path, payload.get("error").and_then(Value::as_str)) {
            ("request-code", Some("invalid_email")) => "circuit_invalid_email",
            ("request-code", Some("code_rate_limited")) => "circuit_code_rate_limited",
            ("request-code", Some("mail_unavailable")) => "circuit_mail_unavailable",
            ("verify-code", Some("invalid_code")) => "circuit_invalid_code",
            ("choose-name", Some("invalid_name")) => "circuit_invalid_name",
            ("choose-name", Some("name_taken")) => "circuit_name_taken",
            ("choose-name", Some("enrollment_expired")) => {
                state.pending = None;
                "circuit_code_expired"
            }
            ("choose-name", Some("circuit_full")) => "circuit_no_address",
            ("save-appearance", Some("invalid_appearance")) => "circuit_invalid_appearance",
            ("google-start" | "google-finish", Some("google_unavailable")) => {
                "circuit_google_unavailable"
            }
            ("google-start" | "google-finish", Some("invalid_google_flow")) => {
                "circuit_google_failed"
            }
            (
                "google-finish",
                Some("google_email_not_authoritative" | "google_account_conflict"),
            )
            | ("choose-name", Some("google_account_conflict")) => "circuit_google_use_email",
            _ => return Err(unavailable()),
        };
        return Err(error(status, reason));
    }
    let response: Upstream = bounded_reply(reply).await?;
    let public = match (path, response) {
        ("request-code", Upstream::CodeSent { challenge }) if valid_token(&challenge) => {
            state.pending = Some(Pending::Code(challenge));
            json!({ "state": "code_sent" })
        }
        ("verify-code" | "google-finish", Upstream::ChooseName { ticket })
            if valid_token(&ticket) =>
        {
            state.pending = Some(Pending::Name(ticket));
            json!({ "state": "choose_name" })
        }
        (
            "verify-code" | "google-finish" | "choose-name",
            Upstream::SignedIn {
                profile,
                token: Some(token),
                office_shared,
            },
        ) if valid_token(&token) => {
            let enabled = office_shared.unwrap_or(false);
            circuit.account.save(&mut state, token, enabled)?;
            json!({ "state": "signed_in", "profile": profile, "officeShared": enabled })
        }
        (
            "session",
            Upstream::SignedIn {
                profile,
                token: None,
                office_shared,
            },
        ) => {
            if let Some(enabled) = office_shared.filter(|enabled| *enabled != state.office_shared) {
                circuit.account.sync_sharing(&mut state, enabled)?;
            }
            json!({ "state": "signed_in", "profile": profile, "officeShared": state.office_shared })
        }
        (
            "save-appearance",
            Upstream::SignedIn {
                profile,
                token: None,
                ..
            },
        ) => {
            json!({ "state": "signed_in", "profile": profile })
        }
        ("logout", Upstream::SignedOut) => {
            circuit.account.remove(&mut state)?;
            json!({ "state": "signed_out" })
        }
        ("google-start", Upstream::GoogleStarted { url }) if google_authorization_url(&url) => {
            json!({ "url": url })
        }
        _ => return Err(unavailable()),
    };
    Ok(Json(public))
}
