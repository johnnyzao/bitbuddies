use super::{Access, Audit, Remote, Sessions, WebOffice, now, secret, start};
use crate::{api::{self, App}, circuit::OfficeConnection, config};
use serde::Deserialize;
use std::{io, net::{Ipv4Addr, SocketAddr}, path::PathBuf, process::Stdio, sync::{Arc, Mutex}, time::Duration};
use tokio::{process::{Child, Command}, sync::{Semaphore, oneshot, watch}, task::JoinHandle};

pub(super) struct Settings {
    broker: reqwest::Url,
    circuit: String,
    suffix: String,
}

pub(crate) fn circuit_origin() -> Option<String> {
    config::setting("BITBUDDIES_MANAGED_CIRCUIT_ORIGIN").ok()
        .or_else(|| option_env!("BITBUDDIES_MANAGED_CIRCUIT_ORIGIN").map(str::to_owned))
        .filter(|value| https_origin(value).is_some())
}

fn https_origin(value: &str) -> Option<reqwest::Url> {
    let url = reqwest::Url::parse(value).ok()?;
    (url.scheme() == "https" && url.origin().ascii_serialization() == value).then_some(url)
}

fn managed_client(timeout: Duration) -> io::Result<reqwest::Client> {
    let mut builder = reqwest::Client::builder().redirect(reqwest::redirect::Policy::none()).timeout(timeout);
    if let Some(path) = config::setting_os("BITBUDDIES_MANAGED_CA_FILE") {
        let pem = std::fs::read(path)?;
        let ca = reqwest::Certificate::from_pem(&pem).map_err(io::Error::other)?;
        builder = builder.tls_built_in_root_certs(false).add_root_certificate(ca);
    }
    builder.build().map_err(io::Error::other)
}

pub(super) fn settings(app: &App) -> Option<Settings> {
    if !app.config.local || super::configured() || crate::personal_executor::enabled()
        || (!app.config.docker && !app.config.host.is_loopback()) { return None; }
    let broker = config::setting("BITBUDDIES_MANAGED_OFFICE_ORIGIN").ok()
        .or_else(|| option_env!("BITBUDDIES_MANAGED_OFFICE_ORIGIN").map(str::to_owned))?;
    let suffix = config::setting("BITBUDDIES_MANAGED_OFFICE_DOMAIN").ok()
        .or_else(|| option_env!("BITBUDDIES_MANAGED_OFFICE_DOMAIN").map(str::to_owned))?;
    WebOffice::managed(format!("office-test.{suffix}"))?;
    Some(Settings { broker: https_origin(&broker)?.join("/v1/offices/provision").ok()?, circuit: circuit_origin()?, suffix })
}

#[derive(Deserialize)]
struct Ticket { host: String, token: String }

fn office_name(host: &str, suffix: &str) -> bool {
    host.strip_suffix(suffix).and_then(|host| host.strip_suffix('.'))
        .and_then(|host| host.strip_prefix("office-"))
        .is_some_and(|id| id.len() == 24 && id.bytes().all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f')))
}

pub(super) struct Connector {
    token: String,
    binding: [u8; 32],
    probe: reqwest::Client,
    running: tokio::sync::Mutex<Option<Running>>,
}

struct Running {
    stop: oneshot::Sender<()>,
    task: JoinHandle<()>,
}

fn spawn_connector(binary: &PathBuf, token: &str) -> io::Result<Child> {
    let mut command = Command::new(binary);
    command.args(["tunnel", "--no-autoupdate", "run"])
        .env("TUNNEL_TOKEN", token).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(0x0800_0000);
    command.spawn()
}

impl Connector {
    pub(super) fn owns(&self, binding: [u8; 32]) -> bool { self.binding == binding }

    pub(super) async fn reachable(&self, origin: &str) -> bool {
        // Confirm the public route, since a running connector may still be negotiating its tunnel.
        let Ok(mut response) = self.probe.get(format!("{origin}/api/remote/login")).send().await else { return false; };
        if !response.status().is_success() || response.content_length().is_some_and(|size| size > 256) { return false; }
        let mut bytes = Vec::new();
        loop {
            match response.chunk().await {
                Ok(Some(chunk)) if bytes.len() + chunk.len() <= 256 => bytes.extend_from_slice(&chunk),
                Ok(None) => break,
                _ => return false,
            }
        }
        serde_json::from_slice::<serde_json::Value>(&bytes).is_ok_and(|value| value["remote"] == true)
    }

    pub(super) async fn change(&self, enabled: bool) -> io::Result<()> {
        let mut running = self.running.lock().await;
        if !enabled {
            if let Some(task) = running.take() {
                let _ = task.stop.send(());
                let _ = task.task.await;
            }
            return Ok(());
        }
        if running.as_ref().is_some_and(|task| !task.task.is_finished()) { return Ok(()); }
        let binary = config::setting_os("BITBUDDIES_CLOUDFLARED_BIN").map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("cloudflared"));
        let mut child = spawn_connector(&binary, &self.token)?;
        let token = self.token.clone();
        let (stop, mut shutdown) = oneshot::channel();
        let task = tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = &mut shutdown => { let _ = child.kill().await; return; }
                    _ = child.wait() => {}
                }
                // cloudflared reconnects to its edge itself. Restart the process if it exits.
                loop {
                    tokio::select! {
                        _ = &mut shutdown => return,
                        _ = tokio::time::sleep(Duration::from_secs(8)) => {}
                    }
                    if let Ok(restarted) = spawn_connector(&binary, &token) {
                        child = restarted;
                        break;
                    }
                }
            }
        });
        *running = Some(Running { stop, task });
        Ok(())
    }
}

impl Settings {
    pub(super) fn accepts(&self, account: &OfficeConnection) -> bool {
        account.provisioning_token(&self.circuit).is_some()
    }

    pub(super) fn should_resume(&self, app: &App, account: &OfficeConnection) -> bool {
        let Some(value) = crate::sources::read_json(&app.config.data.join("managed-remote-preference.json"), 2048) else { return false; };
        value["owner"] == serde_json::json!(account.binding)
            && value["host"].as_str().is_some_and(|host| office_name(host, &self.suffix))
            && self.accepts(account)
    }

    pub(super) async fn provision(self, app: &Arc<App>, account: &OfficeConnection) -> io::Result<Arc<Remote>> {
        self.provision_at(app, account, SocketAddr::from((Ipv4Addr::LOCALHOST, 4748))).await
    }

    async fn provision_at(self, app: &Arc<App>, account: &OfficeConnection, bind: SocketAddr) -> io::Result<Arc<Remote>> {
        let unavailable = || io::Error::other("Managed office setup is unavailable");
        let token = account.provisioning_token(&self.circuit).ok_or_else(unavailable)?;
        let state = &app.config.data;
        let device = secret(&state.join("managed-device-key"))?;
        let id = device[..24].iter().map(|byte| format!("{byte:02x}")).collect::<String>();
        let client = managed_client(Duration::from_secs(22))?;
        let reply = client.post(self.broker).bearer_auth(token).json(&serde_json::json!({"device": id}))
            .send().await.map_err(|_| unavailable())?.error_for_status().map_err(|_| unavailable())?;
        if reply.content_length().is_some_and(|size| size > 8192) { return Err(unavailable()); }
        let mut bytes = Vec::new();
        let mut reply = reply;
        while let Some(chunk) = reply.chunk().await.map_err(|_| unavailable())? {
            if bytes.len() + chunk.len() > 8192 { return Err(unavailable()); }
            bytes.extend_from_slice(&chunk);
        }
        let ticket: Ticket = serde_json::from_slice(&bytes).map_err(|_| unavailable())?;
        if !office_name(&ticket.host, &self.suffix) || ticket.token.len() < 32 || ticket.token.len() > 4096
            || !ticket.token.bytes().all(|byte| byte.is_ascii_alphanumeric() || b"+/=_-".contains(&byte)) {
            return Err(unavailable());
        }
        let mut web = WebOffice::managed(ticket.host).ok_or_else(unavailable)?;
        web.set_preview_ports(&app.previews.managed_ports()).ok_or_else(unavailable)?;
        web.restore_preference(state.join("managed-remote-preference.json"), Some(account.binding))?;
        let signing_key = secret(&state.join("remote-secret"))?;
        let probe = managed_client(Duration::from_secs(2))?;
        let remote = Arc::new(Remote {
            app: Arc::downgrade(app), verified_owner: Mutex::default(),
            #[cfg(test)]
            fixture_binding: None,
            sessions: Sessions::load(state, &signing_key, now()),
            addrs: bind, http_addr: None, public_port: 443,
            access: Access::full(), hosts: Default::default(), cert: None, web: Some(web),
            connector: Some(Connector { token: ticket.token, binding: account.binding, probe, running: Default::default() }),
            revocation: watch::Sender::new(()), attempts: Mutex::default(), login_slots: Semaphore::new(2),
            audit: Audit::new(state.join("remote-audit.jsonl")),
        });
        if remote.web.as_ref().is_some_and(WebOffice::enabled) {
            remote.confirm(account.binding);
        }
        start(remote.clone(), api::router(app.clone())).await?;
        app.previews.serve_remote(remote.clone());
        Ok(remote)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::{Request, StatusCode}, middleware};
    use tower::ServiceExt;

    #[test]
    fn returned_office_must_be_inside_the_exact_configured_zone() {
        let host = "office-0123456789abcdef01234567.example.net";
        assert!(office_name(host, "example.net"));
        assert!(!office_name(host, "ample.net"));
        assert!(!office_name(&format!("{host}.other.net"), "example.net"));
        assert!(https_origin("http://example.net").is_none());
        assert!(https_origin("https://user@example.net").is_none());
    }

    #[tokio::test]
    async fn tls_terminated_at_the_connector_still_enforces_the_browser_boundary() {
        let fixture = crate::tests::Fixture::new();
        let (_app, router) = fixture.app();
        let owner = [5; 32];
        let host = "office-0123456789abcdef01234567.example.net";
        let web = WebOffice::managed(host.into()).unwrap();
        web.set_enabled(true).unwrap();
        let issued = web.session_binding(owner).unwrap();
        let remote = Arc::new(Remote {
            app: std::sync::Weak::new(), verified_owner: Mutex::new(Some((owner, now()))),
            fixture_binding: Some(owner), sessions: Sessions::load(&fixture.root, &[2; 32], now()),
            addrs: SocketAddr::from((Ipv4Addr::LOCALHOST, 4748)), http_addr: None, public_port: 443,
            access: Access::full(), hosts: Default::default(), cert: None, web: Some(web),
            connector: Some(Connector { token: String::new(), binding: owner, probe: reqwest::Client::new(), running: Default::default() }),
            revocation: watch::Sender::new(()), attempts: Mutex::default(), login_slots: Semaphore::new(2),
            audit: Audit::new(fixture.root.join("remote-audit.jsonl")),
        });
        let cookie = format!("{}={}", remote.office_cookie(), remote.sessions.issue(&issued, now()).unwrap());
        let app = router.layer(middleware::from_fn_with_state((remote.clone(), Ipv4Addr::LOCALHOST.into()), super::super::gate));
        let request = |path, supplied_host: &str, origin: &str| {
            Request::builder().uri(path).header("host", supplied_host).header("origin", origin)
                .header("cookie", &cookie).body(Body::empty()).unwrap()
        };
        let origin = format!("https://{host}");
        assert_eq!(app.clone().oneshot(request("/api/access", host, &origin)).await.unwrap().status(), StatusCode::OK);
        assert_eq!(app.clone().oneshot(request("/api/access", host, &format!("http://{host}"))).await.unwrap().status(), StatusCode::FORBIDDEN);
        assert_eq!(app.clone().oneshot(request("/api/access", "other.example.net", &origin)).await.unwrap().status(), StatusCode::FORBIDDEN);
        assert_eq!(app.clone().oneshot(request("/api/host/remote-access", host, &origin)).await.unwrap().status(), StatusCode::FORBIDDEN);
        remote.web.as_ref().unwrap().set_enabled(false).unwrap();
        assert_eq!(app.oneshot(request("/api/access", host, &origin)).await.unwrap().status(), StatusCode::SERVICE_UNAVAILABLE);
    }

    #[tokio::test]
    async fn clean_installation_provisions_with_only_its_linked_account_and_keeps_the_connector_token_off_disk() {
        use axum::{Json, Router, http::HeaderMap, routing::post};
        use serde_json::{Value, json};
        const USER_TOKEN: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        const CONNECTOR_TOKEN: &str = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
        let fixture = crate::tests::Fixture::new();
        let port = tokio::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).await.unwrap();
        let origin = format!("http://{}", port.local_addr().unwrap());
        let broker = Router::new().route("/v1/offices/provision", post(async |header: HeaderMap, Json(body): Json<Value>| {
            assert_eq!(header["authorization"], format!("Bearer {USER_TOKEN}"));
            assert_eq!(body.as_object().unwrap().len(), 1);
            assert_eq!(body["device"].as_str().unwrap().len(), 48);
            Json(json!({ "host": "office-0123456789abcdef01234567.example.net", "token": CONNECTOR_TOKEN }))
        }));
        let task = tokio::spawn(async move { axum::serve(port, broker).await.unwrap() });
        std::fs::create_dir_all(&fixture.config.data).unwrap();
        crate::office::atomic_json(&fixture.config.data.join("circuit-session.json"), &json!({"origin": origin, "token": USER_TOKEN})).unwrap();
        let (app, _) = fixture.app();
        *app.circuit.write().unwrap() = Some(Arc::new(crate::circuit::Circuit::from_remote_url(&fixture.config.data, &origin).unwrap()));
        let account = OfficeConnection::linked(&app).await.unwrap();
        let settings = Settings { broker: format!("{origin}/v1/offices/provision").parse().unwrap(),
            circuit: origin, suffix: "example.net".into() };
        let office = settings.provision_at(&app, &account, SocketAddr::from((Ipv4Addr::LOCALHOST, 0))).await.unwrap();
        assert_eq!(office.office_web_origin().as_deref(), Some("https://office-0123456789abcdef01234567.example.net"));
        assert!(!office.web.as_ref().unwrap().enabled());
        for entry in std::fs::read_dir(&fixture.config.data).unwrap() {
            let entry = entry.unwrap();
            if entry.file_type().unwrap().is_file() {
                assert!(!std::fs::read_to_string(entry.path()).unwrap_or_default().contains(CONNECTOR_TOKEN));
            }
        }
        task.abort();
    }
}
