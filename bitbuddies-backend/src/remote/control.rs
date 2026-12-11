use super::{Access, Remote, WebOffice, managed};
use crate::{api::{ApiError, App, error, matches_origin, outside_browser_origin}, circuit::OfficeConnection};
use axum::{Extension, Json, extract::{ConnectInfo, State}, http::{HeaderMap, StatusCode, header, uri::Authority}};
use serde::{Deserialize, Serialize};
use std::{net::{IpAddr, SocketAddr}, sync::Arc};

#[derive(Serialize)]
pub(crate) struct Status {
    configured: bool,
    linked: bool,
    enabled: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    url: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Change {
    enabled: bool,
}

fn local(app: &App, address: Option<Extension<ConnectInfo<SocketAddr>>>, remote: Option<Extension<Access>>,
    headers: &HeaderMap, write: bool) -> Result<(), ApiError> {
    let host = headers.get(header::HOST).and_then(|host| host.to_str().ok()).and_then(|host| host.parse::<Authority>().ok());
    let loopback = host.as_ref().is_some_and(|host| {
        let name = host.host().trim_matches(['[', ']']);
        name.eq_ignore_ascii_case("localhost") || name.eq_ignore_ascii_case("bitbuddies.localhost") ||
            name.parse::<IpAddr>().is_ok_and(|ip| ip.is_loopback())
    });
    if remote.is_some() || !app.config.local || !loopback ||
        !address.is_some_and(|Extension(ConnectInfo(peer))| peer.ip().is_loopback()
            || crate::bitbuddies_office::from_docker_host(&app.config, peer, headers)) || outside_browser_origin(headers) ||
        (write && !headers.contains_key(header::ORIGIN)) || !matches_origin(headers, "http", host.as_ref()) {
        return Err(error(StatusCode::FORBIDDEN, "remote_local_only"));
    }
    Ok(())
}

async fn view(remote: Option<&Remote>, web: Option<&WebOffice>) -> Json<Status> {
    let enabled = web.is_some_and(WebOffice::enabled);
    let mut url = web.filter(|_| enabled).map(WebOffice::origin);
    if let Some(connector) = remote.and_then(|remote| remote.connector.as_ref())
        && let Some(origin) = url.as_deref() && !connector.reachable(origin).await
    {
        url = None;
    }
    Json(Status {
        configured: web.is_some(),
        linked: web.is_some() && remote.is_some_and(|remote| remote.binding().is_some()),
        enabled,
        url,
    })
}

pub(crate) async fn status(State(app): State<Arc<App>>, address: Option<Extension<ConnectInfo<SocketAddr>>>,
    remote: Option<Extension<Access>>, headers: HeaderMap) -> Result<Json<Status>, ApiError> {
    local(&app, address, remote, &headers, false)?;
    let listener = app.remote_control.get().map(Arc::as_ref);
    if listener.is_none() && let Some(settings) = managed::settings(&app) {
        let linked = OfficeConnection::linked(&app).await.is_some_and(|account| settings.accepts(&account));
        return Ok(Json(Status { configured: true, linked, enabled: false, url: None }));
    }
    Ok(view(listener, listener.and_then(|remote| remote.web.as_ref())).await)
}

pub(crate) async fn resume_managed(app: Arc<App>) {
    let _setup = app.remote_setup.lock().await;
    if app.remote_control.get().is_some() { return; }
    if let Some(settings) = managed::settings(&app)
        && let Some(account) = OfficeConnection::linked(&app).await
        && settings.should_resume(&app, &account) && account.validate().await
        && let Ok(listener) = settings.provision(&app, &account).await
    {
        let _ = app.remote_control.set(listener);
    }
}

pub(crate) async fn change(State(app): State<Arc<App>>, address: Option<Extension<ConnectInfo<SocketAddr>>>,
    remote: Option<Extension<Access>>, headers: HeaderMap, Json(change): Json<Change>) -> Result<Json<Status>, ApiError> {
    local(&app, address, remote, &headers, true)?;
    let unavailable = || error(StatusCode::CONFLICT, "remote_not_configured");
    let _setup = app.remote_setup.lock().await;
    if app.remote_control.get().is_none() && let Some(settings) = managed::settings(&app) {
        let account = OfficeConnection::linked(&app).await.filter(|account| settings.accepts(account))
            .ok_or_else(|| error(StatusCode::CONFLICT, "remote_unlinked"))?;
        if !change.enabled { return Ok(Json(Status { configured: true, linked: true, enabled: false, url: None })); }
        if !account.validate().await { return Err(error(StatusCode::CONFLICT, "remote_unlinked")); }
        let listener = settings.provision(&app, &account).await
            .map_err(|_| error(StatusCode::BAD_GATEWAY, "remote_setup_unavailable"))?;
        let _ = app.remote_control.set(listener);
    }
    let listener = app.remote_control.get().ok_or_else(unavailable)?;
    let web = listener.web.as_ref().ok_or_else(unavailable)?;
    let _guard = web.transition.lock().await;
    if change.enabled && !web.enabled() {
        let Some(connection) = OfficeConnection::linked(&app).await else {
            return Err(error(StatusCode::CONFLICT, "remote_unlinked"));
        };
        if !connection.validate().await || listener.binding() != Some(connection.binding) {
            return Err(error(StatusCode::CONFLICT, "remote_unlinked"));
        }
        if listener.connector.as_ref().is_some_and(|connector| !connector.owns(connection.binding)) {
            return Err(error(StatusCode::CONFLICT, "remote_unlinked"));
        }
        listener.confirm(connection.binding);
    }
    if change.enabled && let Some(connector) = &listener.connector {
        connector.change(true).await.map_err(|_| error(StatusCode::BAD_GATEWAY, "remote_setup_unavailable"))?;
    }
    let updated = web.change_enabled(change.enabled, listener.binding());
    if !change.enabled || updated.is_err() {
        listener.revocation.send_replace(());
        if let Some(connector) = &listener.connector { let _ = connector.change(false).await; }
    }
    updated.map_err(|_| error(StatusCode::INTERNAL_SERVER_ERROR, "remote_activation_failed"))?;
    Ok(view(Some(listener), Some(web)).await)
}
