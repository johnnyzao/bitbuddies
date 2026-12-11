use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as BASE64};
use hmac::{Hmac, Mac};
use sha2::Sha256;
use std::{
    collections::{BTreeMap, HashMap},
    io,
    path::{Path, PathBuf},
    sync::Mutex,
};

use crate::{office::atomic_json, sources::read_json};

type Key = [u8; 32];
type Signature = [u8; 32];
type Signer = Hmac<Sha256>;
const SCOPE: &[u8] = b"BitBuddies Circuit remote browser session v4\0";
const STORE_LIMIT: u64 = 2 * 1024 * 1024;
pub(super) const LIFETIME_MS: u64 = 30 * 86_400_000;

pub(super) struct Sessions {
    secret: Key,
    revocations: Revocations,
}

struct Ticket {
    proof: Signature,
    expires_at: u64,
}

struct Revocations {
    file: PathBuf,
    entries: Mutex<HashMap<Signature, u64>>,
}

fn mac(key: &Key) -> Signer {
    Signer::new_from_slice(key).expect("fixed HMAC key size")
}

impl Sessions {
    fn key(&self, binding: &Key) -> Key {
        mac(&self.secret).chain_update(SCOPE).chain_update(binding).finalize().into_bytes().into()
    }

    fn encode(&self, binding: &Key, expires_at: u64, nonce: [u8; 16]) -> String {
        let frame = format!("v4.{expires_at}.{}", BASE64.encode(nonce));
        let proof = mac(&self.key(binding)).chain_update(frame.as_bytes()).finalize().into_bytes();
        format!("{frame}.{}", BASE64.encode(proof))
    }

    fn authenticate(&self, binding: &Key, encoded: &str, at: u64) -> Option<Ticket> {
        if encoded.len() > 180 {
            return None;
        }
        let (frame, proof) = encoded.rsplit_once('.')?;
        let mut fields = frame.split('.');
        let version = fields.next()?;
        let expires_at = fields.next()?.parse().ok()?;
        if expires_at <= at {
            return None;
        }
        let _: [u8; 16] = BASE64.decode(fields.next()?).ok()?.try_into().ok()?;
        if version != "v4" || fields.next().is_some() { return None; }
        let proof: Signature = BASE64.decode(proof).ok()?.try_into().ok()?;
        mac(&self.key(binding)).chain_update(frame.as_bytes()).verify_slice(&proof).ok()?;
        Some(Ticket { proof, expires_at })
    }
}

impl Revocations {
    fn load(file: PathBuf, at: u64) -> Self {
        let rows: BTreeMap<String, u64> = read_json(&file, STORE_LIMIT)
            .and_then(|json| serde_json::from_value(json).ok())
            .unwrap_or_default();
        let entries = rows.into_iter().filter_map(|(proof, expiry)| {
            let bytes = BASE64.decode(proof).ok()?.try_into().ok()?;
            (expiry > at).then_some((bytes, expiry))
        }).collect();
        Self { file, entries: Mutex::new(entries) }
    }

    fn contains(&self, proof: &Signature) -> bool {
        self.entries.lock().expect("revocations").contains_key(proof)
    }

    fn remember(&self, ticket: Ticket, at: u64) -> io::Result<()> {
        let mut entries = self.entries.lock().expect("revocations");
        if entries.contains_key(&ticket.proof) {
            return Ok(());
        }
        entries.retain(|_, expiry| *expiry > at);
        entries.insert(ticket.proof, ticket.expires_at);

        // Keep the installed file readable by the preceding BitBuddies version.
        let snapshot: BTreeMap<_, _> = entries.iter()
            .map(|(proof, expiry)| (BASE64.encode(proof), *expiry))
            .collect();
        atomic_json(&self.file, &serde_json::to_value(snapshot)?)
    }
}

impl Sessions {
    pub(super) fn load(state: &Path, secret: &Key, at: u64) -> Self {
        Self {
            secret: *secret,
            revocations: Revocations::load(state.join("remote-revoked.json"), at),
        }
    }

    pub(super) fn issue(&self, binding: &Key, at: u64) -> io::Result<String> {
        let mut nonce = [0; 16];
        getrandom::fill(&mut nonce)
            .map_err(|_| io::Error::other("Random number generator unavailable."))?;
        Ok(self.encode(binding, at + LIFETIME_MS, nonce))
    }

    pub(super) fn active_proof(&self, binding: &Key, encoded: &str, at: u64) -> Option<Signature> {
        let ticket = self.authenticate(binding, encoded, at)?;
        (!self.revocations.contains(&ticket.proof)).then_some(ticket.proof)
    }

    /// The sibling-domain cookie proves only preview access. Neither its frame nor
    /// its signature is usable as the office ticket.
    pub(super) fn preview_ticket(&self, binding: &Key, encoded: &str, at: u64) -> Option<String> {
        let ticket = self.authenticate(binding, encoded, at)?;
        let frame = format!("p1.{}.{}", ticket.expires_at, BASE64.encode(ticket.proof));
        let signed = mac(&self.key(binding)).chain_update(frame.as_bytes()).finalize().into_bytes();
        Some(format!("{frame}.{}", BASE64.encode(signed)))
    }

    pub(super) fn preview_proof(&self, binding: &Key, encoded: &str, at: u64) -> Option<Signature> {
        if encoded.len() > 180 {
            return None;
        }
        let (frame, signature) = encoded.rsplit_once('.')?;
        let (expiry, proof) = frame.strip_prefix("p1.")?.split_once('.')?;
        if expiry.parse::<u64>().ok()? <= at {
            return None;
        }
        let proof: Signature = BASE64.decode(proof).ok()?.try_into().ok()?;
        let signature: Signature = BASE64.decode(signature).ok()?.try_into().ok()?;
        mac(&self.key(binding)).chain_update(frame.as_bytes()).verify_slice(&signature).ok()?;
        (!self.revocations.contains(&proof)).then_some(proof)
    }

    pub(super) fn end(&self, binding: &Key, encoded: &str, at: u64) -> io::Result<()> {
        match self.authenticate(binding, encoded, at) {
            Some(ticket) => self.revocations.remember(ticket, at),
            None => Ok(()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::Fixture;

    const BINDING: Key = [12; 32];
    const LEGACY: &str = "v3.9000.BQUFBQUFBQUFBQUFBQUFBQ.BBe6LK0kbOxE4kArsfLiiUtOj8ELxELzyFd1wDeGbZg";

    fn account(root: &Path) -> Sessions { Sessions::load(root, &[34; 32], 1_000) }

    #[test]
    fn only_a_current_circuit_binding_can_validate_a_new_ticket() {
        let fixture = Fixture::new();
        let sessions = account(&fixture.root);
        let token = sessions.encode(&BINDING, 9_000, [5; 16]);
        assert!(sessions.active_proof(&BINDING, &token, 8_999).is_some());
        assert!(sessions.active_proof(&BINDING, &token, 9_000).is_none());
        assert!(sessions.active_proof(&BINDING, &token.replace("9000", "9999"), 8_999).is_none());
        let first = sessions.issue(&BINDING, 8_000).unwrap();
        let second = sessions.issue(&BINDING, 8_000).unwrap();
        assert_ne!(first, second);
        assert!(first.starts_with("v4."));
        assert!(sessions.active_proof(&BINDING, &first, 8_000).is_some());
        assert!(sessions.active_proof(&[13; 32], &first, 8_000).is_none());
        assert!(sessions.active_proof(&BINDING, LEGACY, 8_000).is_none());
    }

    #[test]
    fn logout_persists_without_revoking_a_different_browser() {
        let fixture = Fixture::new();
        let sessions = account(&fixture.root);
        let first = sessions.issue(&BINDING, 1_000).unwrap();
        let other = sessions.issue(&BINDING, 1_000).unwrap();
        sessions.end(&BINDING, &first, 1_500).unwrap();
        sessions.end(&BINDING, &first, 1_600).unwrap();
        let reopened = account(&fixture.root);
        assert!(reopened.active_proof(&BINDING, &first, 1_600).is_none());
        assert!(reopened.active_proof(&BINDING, &other, 1_600).is_some());
    }

    #[test]
    fn sibling_proof_is_preview_only_and_follows_the_original_ticket_revocation() {
        let fixture = Fixture::new();
        let sessions = account(&fixture.root);
        let token = sessions.encode(&BINDING, 9_000, [5; 16]);
        let preview = sessions.preview_ticket(&BINDING, &token, 8_000).unwrap();
        let expected = sessions.active_proof(&BINDING, &token, 8_000).unwrap();
        assert_eq!(sessions.preview_proof(&BINDING, &preview, 8_000), Some(expected));
        assert!(sessions.active_proof(&BINDING, &preview, 8_000).is_none());
        assert!(sessions.preview_proof(&BINDING, &token, 8_000).is_none());
        assert!(sessions.preview_proof(&[13; 32], &preview, 8_000).is_none());
        assert!(sessions.preview_proof(&BINDING, &preview, 9_000).is_none());
        sessions.end(&BINDING, &token, 8_000).unwrap();
        assert!(account(&fixture.root).preview_proof(&BINDING, &preview, 8_001).is_none());
    }
}
