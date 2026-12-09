//! When the office runs in Docker, a dev server listens on the host's `localhost`, out of the
//! container's reach. The host bridge carries each preview connection: the office asks for one
//! through a long poll, the bridge opens the dev server on the host and joins it to an upgraded
//! request back to the office. Only ports of registered previews are ever requested.

use crate::api::{ApiError, App, error, not_found};
use axum::{
    Json,
    extract::{Path, Request, State},
    http::{HeaderMap, StatusCode, header, uri::Authority},
    response::{IntoResponse, Response},
};
use hyper_util::rt::TokioIo;
use serde_json::{Value, json};
use std::{collections::HashMap, net::IpAddr, sync::{Arc, Mutex}, time::Duration};
use tokio::{
    io::{AsyncRead, AsyncWrite},
    net::TcpStream,
    sync::{Notify, oneshot},
    time::{sleep, timeout},
};

pub(crate) const PROTOCOL: &str = "bitbuddies-preview-v1";
const HEADER: &str = "x-bitbuddies-preview";
const REFUSED: &str = "x-bitbuddies-preview-refused";
const POLL: Duration = Duration::from_secs(25);
const OPEN: Duration = Duration::from_secs(5);

pub(crate) trait Stream: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> Stream for T {}
pub(crate) type Conn = Box<dyn Stream>;

struct Pending {
    target: u16,
    announced: bool,
    reply: oneshot::Sender<Option<Conn>>,
}

#[derive(Default)]
pub(crate) struct Tunnels {
    pending: Mutex<HashMap<String, Pending>>,
    ready: Notify,
}

impl Tunnels {
    /// Asks the host bridge for a connection to `target` on the host and waits for it.
    pub(crate) async fn open(&self, target: u16) -> Option<Conn> {
        let id = super::token(12);
        let (reply, answer) = oneshot::channel();
        self.pending
            .lock()
            .expect("preview tunnels")
            .insert(id.clone(), Pending { target, announced: false, reply });
        self.ready.notify_waiters();
        let conn = timeout(OPEN, answer).await.ok().and_then(Result::ok).flatten();
        self.pending.lock().expect("preview tunnels").remove(&id);
        conn
    }

    fn announce(&self) -> Vec<Value> {
        let mut pending = self.pending.lock().expect("preview tunnels");
        pending
            .iter_mut()
            .filter(|(_, entry)| !entry.announced)
            .map(|(id, entry)| {
                entry.announced = true;
                json!({"id": id, "target": entry.target})
            })
            .collect()
    }

    async fn wait(&self) -> Vec<Value> {
        let notified = self.ready.notified();
        tokio::pin!(notified);
        notified.as_mut().enable();
        let ready = self.announce();
        if !ready.is_empty() {
            return ready;
        }
        let _ = timeout(POLL, notified).await;
        self.announce()
    }

    #[cfg(test)]
    pub(crate) async fn wait_for_test(&self) -> Vec<Value> {
        self.wait().await
    }

    #[cfg(test)]
    pub(crate) fn answer_for_test(&self, id: &str, conn: Option<Conn>) {
        let _ = self.take(id).expect("pending connection").send(conn);
    }

    fn take(&self, id: &str) -> Option<oneshot::Sender<Option<Conn>>> {
        self.pending
            .lock()
            .expect("preview tunnels")
            .remove(id)
            .map(|entry| entry.reply)
    }
}

/// Only the host bridge reaches these routes: from loopback, outside a browser, in Docker.
fn require_bridge(app: &App, request: &Request) -> Result<(), ApiError> {
    let headers = request.headers();
    let loopback = headers
        .get(header::HOST)
        .and_then(|host| host.to_str().ok())
        .and_then(|host| host.parse::<Authority>().ok())
        .is_some_and(|host| {
            let name = host.host().trim_matches(['[', ']']);
            name == "localhost" || name.parse::<IpAddr>().is_ok_and(|ip| ip.is_loopback())
        });
    if request.extensions().get::<crate::remote::Access>().is_some()
        || !app.config.docker
        || !app.config.local
        || !loopback
        || headers.contains_key(header::ORIGIN)
        || headers.contains_key("sec-fetch-site")
        || !headers.get(HEADER).is_some_and(|value| value == "tunnel")
    {
        return Err(error(StatusCode::FORBIDDEN, "Access is restricted to the host helper."));
    }
    Ok(())
}

pub(crate) async fn poll(State(app): State<Arc<App>>, request: Request) -> Result<Json<Value>, ApiError> {
    require_bridge(&app, &request)?;
    Ok(Json(json!({"connections": app.previews.tunnels.wait().await})))
}

pub(crate) async fn join(
    State(app): State<Arc<App>>,
    Path(id): Path<String>,
    mut request: Request,
) -> Result<Response, ApiError> {
    require_bridge(&app, &request)?;
    let reply = app.previews.tunnels.take(&id).ok_or_else(not_found)?;
    if request.headers().contains_key(REFUSED) {
        let _ = reply.send(None);
        return Ok(StatusCode::NO_CONTENT.into_response());
    }
    if !upgrading(request.headers()) {
        return Err(error(StatusCode::BAD_REQUEST, "upgrade required"));
    }
    let upgrade = hyper::upgrade::on(&mut request);
    tokio::spawn(async move {
        let conn = match timeout(OPEN, upgrade).await {
            Ok(Ok(upgraded)) => Some(Box::new(TokioIo::new(upgraded)) as Conn),
            _ => None,
        };
        let _ = reply.send(conn);
    });
    Ok((
        StatusCode::SWITCHING_PROTOCOLS,
        [(header::CONNECTION, "upgrade"), (header::UPGRADE, PROTOCOL)],
    )
        .into_response())
}

fn upgrading(headers: &HeaderMap) -> bool {
    headers.get(header::UPGRADE).is_some_and(|value| value == PROTOCOL) && super::upgrading(headers)
}

/// A dev server on this machine, on IPv4 or on IPv6 (`localhost` often means `::1` on Windows).
pub(crate) async fn local(target: u16) -> Option<TcpStream> {
    for host in ["127.0.0.1", "::1"] {
        if let Ok(Ok(stream)) = timeout(Duration::from_secs(2), TcpStream::connect((host, target))).await {
            return Some(stream);
        }
    }
    None
}

/// The host bridge side: waits for connection requests and carries each one.
pub(crate) async fn connect(client: &reqwest::Client, base: &str) {
    loop {
        let reply = client
            .post(format!("{base}/api/host/previews/poll"))
            .header(HEADER, "tunnel")
            .header(header::CONTENT_TYPE, "application/json")
            .body("{}")
            .timeout(POLL + Duration::from_secs(10))
            .send()
            .await;
        let connections = match reply {
            Ok(reply) if reply.status().is_success() => reply.json::<Value>().await.ok(),
            _ => None,
        };
        let Some(connections) = connections else {
            sleep(Duration::from_secs(2)).await;
            continue;
        };
        for connection in connections["connections"].as_array().into_iter().flatten() {
            let (Some(id), Some(target)) = (
                connection["id"].as_str().map(str::to_owned),
                connection["target"].as_u64().and_then(|port| u16::try_from(port).ok()),
            ) else {
                continue;
            };
            tokio::spawn(carry(client.clone(), base.to_owned(), id, target));
        }
    }
}

async fn carry(client: reqwest::Client, base: String, id: String, target: u16) {
    let route = format!("{base}/api/host/previews/tunnel/{id}");
    let Some(mut server) = local(target).await else {
        let _ = client
            .post(route)
            .header(HEADER, "tunnel")
            .header(REFUSED, "1")
            .header(header::CONTENT_TYPE, "application/json")
            .body("{}")
            .timeout(OPEN)
            .send()
            .await;
        return;
    };
    let response = client
        .get(route)
        .header(HEADER, "tunnel")
        .header(header::CONNECTION, "upgrade")
        .header(header::UPGRADE, PROTOCOL)
        .timeout(OPEN)
        .send()
        .await;
    if let Ok(response) = response
        && response.status() == StatusCode::SWITCHING_PROTOCOLS
        && let Ok(mut office) = response.upgrade().await
    {
        let _ = tokio::io::copy_bidirectional(&mut office, &mut server).await;
    }
}
