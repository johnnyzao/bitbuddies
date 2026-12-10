//! Private browser ingress for a personal office. The SSO gateway attaches an assertion
//! only after looking up the authenticated subject's configured office.
use crate::{api, config, remote};
use axum::{
    Router,
    extract::{Request, State},
    http::{HeaderMap, Method, StatusCode, header, uri::Authority},
    middleware::{self, Next},
    response::{IntoResponse, Response},
};
use std::{io, net::SocketAddr, path::PathBuf, sync::Arc};
use subtle::ConstantTimeEq;
use tokio::net::TcpListener;

pub(crate) const KEY: &str = "x-bitbuddies-office-key";
pub(crate) const BROWSER: &str = "x-bitbuddies-browser-proof";
const EXECUTOR_NAME: &str = "x-bitbuddies-executor-name";

#[derive(Clone)]
pub(crate) struct ExecutorName(pub(crate) String);

#[derive(Clone)]
pub(crate) struct Gateway {
    address: SocketAddr,
    key_path: PathBuf,
    pub(crate) authority: Authority,
    pub(crate) scheme: &'static str,
}

impl Gateway {
    pub(crate) fn load() -> io::Result<Option<Self>> {
        let Ok(address) = config::setting("BITBUDDIES_GATEWAY_LISTEN") else {
            return Ok(None);
        };
        let invalid = || io::Error::new(io::ErrorKind::InvalidInput, "Invalid personal office gateway configuration.");
        let address = address.parse().map_err(|_| invalid())?;
        let key_path = config::setting_os("BITBUDDIES_GATEWAY_KEY_FILE").map(PathBuf::from).ok_or_else(invalid)?;
        let public = config::setting("BITBUDDIES_GATEWAY_ORIGIN").map_err(|_| invalid())?;
        let (scheme, authority) = public.split_once("://").ok_or_else(invalid)?;
        let authority: Authority = authority.parse().map_err(|_| invalid())?;
        if !authority.host().bytes().all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, b'.' | b'-')) {
            return Err(invalid());
        }
        let scheme = match scheme {
            "https" => "https",
            "http" if authority.host().ends_with(".localhost") => "http",
            _ => return Err(invalid()),
        };
        let result = Self { address, key_path, authority, scheme };
        if result.key().is_none() {
            return Err(invalid());
        }
        Ok(Some(result))
    }

    fn key(&self) -> Option<String> {
        let key = std::fs::read_to_string(&self.key_path).ok()?;
        let key = key.trim();
        valid_key(key).then(|| key.to_owned())
    }

    pub(crate) fn proof(&self, headers: &HeaderMap) -> Option<remote::PreviewOwner> {
        let supplied = headers.get(KEY)?.to_str().ok()?;
        if !valid_key(supplied) || !bool::from(self.key()?.as_bytes().ct_eq(supplied.as_bytes())) {
            return None;
        }
        let browser = headers.get(BROWSER)?.to_str().ok()?;
        valid_key(browser).then(|| remote::PreviewOwner::from_gateway(browser.as_bytes()))
    }

    pub(crate) fn preview_authority(&self, port: u16) -> String {
        format!("p{port}--{}", self.authority)
    }

    pub(crate) fn origin(&self) -> String {
        format!("{}://{}", self.scheme, self.authority)
    }

    pub(crate) async fn serve(self, router: Router) -> io::Result<()> {
        let listener = TcpListener::bind(self.address).await?;
        let router = router.layer(middleware::from_fn_with_state(Arc::new(self), gate));
        tokio::spawn(async move {
            if let Err(error) = axum::serve(listener, router).await {
                eprintln!("Personal office gateway ingress failed ({error}).");
            }
        });
        Ok(())
    }
}

fn valid_key(key: &str) -> bool {
    key.len() == 64 && key.bytes().all(|ch| ch.is_ascii_hexdigit())
}

async fn gate(State(gateway): State<Arc<Gateway>>, mut request: Request, next: Next) -> Response {
    let path = request.uri().path();
    let headers = request.headers();
    let expected = gateway.origin();
    let read = matches!(*request.method(), Method::GET | Method::HEAD);
    let same_origin = headers.get(header::ORIGIN).is_some_and(|origin| origin == expected.as_str());
    if gateway.proof(headers).is_none()
        || !headers.get(header::HOST).is_some_and(|host| host == gateway.authority.as_str())
        || (headers.contains_key(header::ORIGIN) && !same_origin)
        || (!read && !same_origin)
        || (path.starts_with("/api/") && api::outside_browser_origin(headers))
        || !remote::Access::full().allows(path, request.method())
        // Never allow gateway users to configure the machine's infrastructure.
        || matches!(path, "/api/updates/check")
    {
        return (StatusCode::FORBIDDEN, "Personal office access denied.").into_response();
    }
    if let Some(name) = request.headers_mut().remove(EXECUTOR_NAME)
        && let Ok(name) = name.to_str()
        && let Ok(name) = percent_encoding::percent_decode_str(name).decode_utf8()
        && !name.is_empty() && name.chars().count() <= 80 && !name.chars().any(char::is_control)
    {
        request.extensions_mut().insert(ExecutorName(name.into_owned()));
    }
    request.extensions_mut().insert(remote::Access::full());
    next.run(request).await
}
