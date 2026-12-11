use axum::http::{HeaderValue, uri::Authority};
use sha2::{Digest, Sha256};
use std::{collections::HashMap, io, path::PathBuf, sync::Mutex};

pub(super) const OFFICE_COOKIE: &str = "__Host-bitbuddies_remote";
pub(super) const CHALLENGE_COOKIE: &str = "__Host-bitbuddies_circuit_challenge";
pub(super) const PREVIEW_PROOF: &str = "__Host-bitbuddies_preview_owner";

/// One private office and its preview siblings under a dedicated DNS suffix.
pub(super) struct WebOffice {
    host: String,
    preview_ports: Option<HashMap<u16, u16>>,
    preference: Option<PathBuf>,
    activation: Mutex<Option<[u8; 32]>>,
    pub(super) transition: tokio::sync::Mutex<()>,
}

impl WebOffice {
    pub(super) fn parse(host: String) -> Option<Self> {
        Self::parse_with_suffix(host, 3)
    }

    pub(super) fn managed(host: String) -> Option<Self> {
        Self::parse_with_suffix(host, 2)
    }

    fn parse_with_suffix(host: String, min_labels: usize) -> Option<Self> {
        let (office, suffix) = host.split_once('.')?;
        if host.len() > 245 || office.len() > 55
            || suffix.split('.').count() < min_labels || !suffix.as_bytes().last()?.is_ascii_lowercase()
            || !host.split('.').all(|label| {
                !label.is_empty() && label.len() <= 63
                    && !label.starts_with('-') && !label.ends_with('-')
                    && label.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
            })
        {
            return None;
        }
        Some(Self { host, preview_ports: None, preference: None, activation: Mutex::new(None), transition: tokio::sync::Mutex::new(()) })
    }

    fn preference_value(&self, binding: [u8; 32]) -> serde_json::Value {
        serde_json::json!({"host": self.host, "owner": binding})
    }

    pub(super) fn restore_preference(&mut self, path: PathBuf, binding: Option<[u8; 32]>) -> io::Result<()> {
        if let Some(binding) = binding
            && crate::sources::read_json(&path, 2048).as_ref() == Some(&self.preference_value(binding))
        {
            self.set_enabled(true)?;
        }
        self.preference = Some(path);
        Ok(())
    }

    pub(super) fn change_enabled(&self, enabled: bool, binding: Option<[u8; 32]>) -> io::Result<()> {
        let preference = if enabled {
            binding.map(|owner| self.preference_value(owner)).ok_or_else(|| io::Error::other("Missing owner binding"))?
        } else {
            serde_json::Value::Null
        };
        self.set_enabled(enabled)?;
        if let Some(path) = self.preference.as_ref()
            && let Err(error) = crate::office::atomic_json(path, &preference)
        {
            self.set_enabled(false)?;
            return Err(error);
        }
        Ok(())
    }

    pub(super) fn set_preview_ports(&mut self, value: &str) -> Option<()> {
        let mut ports = HashMap::new();
        for pair in value.split(',') {
            let (local, public) = pair.trim().split_once(':')?;
            let (local, public): (u16, u16) = (local.parse().ok()?, public.parse().ok()?);
            if local < 1024 || public < 1024 || ports.contains_key(&local) || ports.values().any(|port| *port == public) {
                return None;
            }
            ports.insert(local, public);
        }
        self.preview_ports = Some(ports);
        Some(())
    }

    pub(super) fn office(&self, host: &Authority) -> bool {
        host.as_str() == self.host
    }

    pub(super) fn origin(&self) -> String {
        format!("https://{}", self.host)
    }

    pub(super) fn enabled(&self) -> bool {
        self.activation.lock().expect("remote activation").is_some()
    }

    pub(super) fn set_enabled(&self, enabled: bool) -> io::Result<()> {
        let mut active = self.activation.lock().expect("remote activation");
        if !enabled {
            *active = None;
        } else if active.is_none() {
            let mut nonce = [0; 32];
            getrandom::fill(&mut nonce).map_err(|_| io::Error::other("Random number generator unavailable"))?;
            *active = Some(nonce);
        }
        Ok(())
    }

    /// Tickets from before a disable or process restart cannot regain access on re-enable.
    pub(super) fn session_binding(&self, account: [u8; 32]) -> Option<[u8; 32]> {
        let activation = (*self.activation.lock().expect("remote activation"))?;
        Some(Sha256::new().chain_update(b"bitbuddies remote activation v1\0")
            .chain_update(activation).chain_update(account).finalize().into())
    }

    pub(super) fn preview_host(&self, port: u16) -> Option<String> {
        let port = match &self.preview_ports {
            Some(ports) => *ports.get(&port)?,
            None => port,
        };
        Some(format!("p{port}--{}", self.host))
    }

}

pub(super) fn proof_cookie(value: &str, max_age: u64) -> HeaderValue {
    HeaderValue::from_str(&format!("{PREVIEW_PROOF}={value}; Max-Age={max_age}; Path=/; HttpOnly; Secure; SameSite=Strict"))
        .expect("URL-safe proof")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn public_office_and_preview_addresses_stay_in_the_dedicated_zone() {
        let office = WebOffice::parse("office.pilot.example.test".into()).unwrap();
        assert!(office.office(&"office.pilot.example.test".parse().unwrap()));
        assert!(!office.office(&"office.pilot.example.test:4748".parse().unwrap()));
        assert_eq!(office.preview_host(4800).as_deref(), Some("p4800--office.pilot.example.test"));
        let proof = proof_cookie("test", 30);
        assert!(proof.to_str().unwrap().starts_with("__Host-bitbuddies_preview_owner="));
        assert!(!proof.to_str().unwrap().contains("Domain="));
        for invalid in ["localhost", "office.example.test", "https://office.pilot.example.test",
            "office.pilot.example.test:443", "office.pilot.example.test.", "office..example.test", "127.0.0.1"] {
            assert!(WebOffice::parse(invalid.into()).is_none(), "{invalid}");
        }
    }

    #[test]
    fn public_preview_ports_are_unique_and_explicit_when_mapped() {
        let mut office = WebOffice::parse("office.pilot.example.test".into()).unwrap();
        assert!(office.set_preview_ports("4800:23600,4801:23600").is_none());
        assert!(office.set_preview_ports("4800:23600,4801:23601").is_some());
        assert_eq!(office.preview_host(4800).as_deref(), Some("p23600--office.pilot.example.test"));
        assert_eq!(office.preview_host(4802), None);
    }

    #[test]
    fn restore_keeps_explicit_opt_in_but_not_old_sessions_or_another_account() {
        let state = crate::tests::Fixture::new();
        let path = state.config.data.join("remote-web-preference.json");
        let owner = [1; 32];
        let office = || WebOffice::parse("office.pilot.example.test".into()).unwrap();
        let mut first = office();
        first.restore_preference(path.clone(), Some(owner)).unwrap();
        assert!(!first.enabled());
        first.change_enabled(true, Some(owner)).unwrap();
        let old_session = first.session_binding(owner);
        let mut different = office();
        different.restore_preference(path.clone(), Some([2; 32])).unwrap();
        assert!(!different.enabled());
        let mut restarted = office();
        restarted.restore_preference(path.clone(), Some(owner)).unwrap();
        assert!(restarted.enabled());
        assert_ne!(old_session, restarted.session_binding(owner));
        restarted.change_enabled(false, None).unwrap();
        let mut disabled = office();
        disabled.restore_preference(path, Some(owner)).unwrap();
        assert!(!disabled.enabled());
    }

    #[test]
    fn activation_is_local_to_this_run_and_never_resurrects_previously_issued_bindings() {
        let office = WebOffice::parse("office.pilot.example.test".into()).unwrap();
        let account = [1; 32];
        assert_eq!(office.session_binding(account), None);
        office.set_enabled(true).unwrap();
        let previous = office.session_binding(account).unwrap();
        assert_ne!(previous, account);
        office.set_enabled(true).unwrap();
        assert_eq!(office.session_binding(account), Some(previous));
        office.set_enabled(false).unwrap();
        assert_eq!(office.session_binding(account), None);
        office.set_enabled(true).unwrap();
        assert_ne!(office.session_binding(account), Some(previous));
    }
}
