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
const SCOPE: &[u8] = b"BitBuddies remote browser session v3\0";
const STORE_LIMIT: u64 = 2 * 1024 * 1024;
pub(super) const LIFETIME_MS: u64 = 30 * 86_400_000;

pub(super) struct Sessions {
    keys: Keys,
    revocations: Revocations,
}

struct Keys {
    issued: Key,
    verify_only: Key,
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

impl Keys {
    fn for_account(secret: &Key, user: &str, password_record: &str) -> Self {
        let fields = [user.as_bytes(), password_record.as_bytes()];
        let mut current = mac(secret);
        current.update(SCOPE);
        for field in fields {
            current.update(&(field.len() as u64).to_be_bytes());
            current.update(field);
        }

        // Previously issued tickets bind these exact UTF-8 bytes. Never issue with this key.
        let mut previous_context = user.as_bytes().to_vec();
        previous_context.push(0);
        previous_context.extend_from_slice(password_record.as_bytes());
        Self {
            issued: current.finalize().into_bytes().into(),
            verify_only: mac(secret).chain_update(previous_context).finalize().into_bytes().into(),
        }
    }

    fn encode(&self, expires_at: u64, nonce: [u8; 16]) -> String {
        let frame = format!("v3.{expires_at}.{}", BASE64.encode(nonce));
        let proof = mac(&self.issued).chain_update(frame.as_bytes()).finalize().into_bytes();
        format!("{frame}.{}", BASE64.encode(proof))
    }

    fn authenticate(&self, encoded: &str, at: u64) -> Option<Ticket> {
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
        let key = match version {
            "v1" if fields.next().is_none() => &self.verify_only,
            "v2" | "v3" => {
                let _: [u8; 16] = BASE64.decode(fields.next()?).ok()?.try_into().ok()?;
                if fields.next().is_some() {
                    return None;
                }
                if version == "v3" { &self.issued } else { &self.verify_only }
            }
            _ => return None,
        };
        let proof: Signature = BASE64.decode(proof).ok()?.try_into().ok()?;
        mac(key).chain_update(frame.as_bytes()).verify_slice(&proof).ok()?;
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
    pub(super) fn load(state: &Path, secret: &Key, user: &str, password_record: &str, at: u64) -> Self {
        Self {
            keys: Keys::for_account(secret, user, password_record),
            revocations: Revocations::load(state.join("remote-revoked.json"), at),
        }
    }

    pub(super) fn issue(&self, at: u64) -> io::Result<String> {
        let mut nonce = [0; 16];
        getrandom::fill(&mut nonce)
            .map_err(|_| io::Error::other("Random number generator unavailable."))?;
        Ok(self.keys.encode(at + LIFETIME_MS, nonce))
    }

    pub(super) fn is_active(&self, encoded: &str, at: u64) -> bool {
        self.active_proof(encoded, at).is_some()
    }

    pub(super) fn active_proof(&self, encoded: &str, at: u64) -> Option<Signature> {
        let ticket = self.keys.authenticate(encoded, at)?;
        (!self.revocations.contains(&ticket.proof)).then_some(ticket.proof)
    }

    pub(super) fn end(&self, encoded: &str, at: u64) -> io::Result<()> {
        match self.keys.authenticate(encoded, at) {
            Some(ticket) => self.revocations.remember(ticket, at),
            None => Ok(()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::Fixture;

    // Independent HMAC-SHA256 vectors for synthetic credentials and a fixed fixture clock.
    const V1: &str = "v1.9000.OkWY2ZFhFo_CG_L1C1inY9_IZiPU5Laf44GVtzds8QU";
    const V2: &str = "v2.9000.BQUFBQUFBQUFBQUFBQUFBQ.54ZeR0Csso2yjEh71oBdKBOoK58uX1M5t70m9JTxsGI";
    const V3: &str = "v3.9000.BQUFBQUFBQUFBQUFBQUFBQ.BBe6LK0kbOxE4kArsfLiiUtOj8ELxELzyFd1wDeGbZg";

    fn account(root: &Path) -> Sessions {
        Sessions::load(root, &[34; 32], "fixture-alex", "fixture-credential", 1_000)
    }

    #[test]
    fn previously_issued_cookies_remain_valid_and_new_cookies_use_the_product_key() {
        let fixture = Fixture::new();
        let sessions = account(&fixture.root);
        assert_eq!(sessions.keys.encode(9_000, [5; 16]), V3);
        for token in [V1, V2, V3] {
            assert!(sessions.is_active(token, 8_999));
            assert!(!sessions.is_active(token, 9_000));
            assert!(!sessions.is_active(&token.replace("9000", "9999"), 8_999));
        }
        let first = sessions.issue(8_000).unwrap();
        let second = sessions.issue(8_000).unwrap();
        assert_ne!(first, second);
        assert!(first.starts_with("v3."));
        assert!(sessions.is_active(&first, 8_000));
        let other = Sessions::load(&fixture.root, &[34; 32], "fixture-bob", "fixture-credential", 1_000);
        assert!(!other.is_active(&first, 8_000));
        let rotated = Sessions::load(&fixture.root, &[34; 32], "fixture-alex", "new-credential", 1_000);
        assert!(!rotated.is_active(&first, 8_000));
        assert!(!rotated.is_active(V2, 8_000));
    }

    #[test]
    fn logout_persists_without_revoking_a_different_browser() {
        let fixture = Fixture::new();
        let stored = fixture.root.join("remote-revoked.json");
        let (_, proof_v1) = V1.rsplit_once('.').unwrap();
        atomic_json(&stored, &serde_json::json!({ proof_v1: 9_000 })).unwrap();
        let sessions = account(&fixture.root);
        assert!(!sessions.is_active(V1, 1_000));
        assert!(sessions.is_active(V2, 1_000));
        assert!(sessions.is_active(V3, 1_000));
        sessions.end(V2, 1_500).unwrap();
        sessions.end(V2, 1_600).unwrap();
        let reopened = account(&fixture.root);
        assert!(!reopened.is_active(V1, 1_600));
        assert!(!reopened.is_active(V2, 1_600));
        assert!(reopened.is_active(V3, 1_600));
        reopened.end(V3, 1_700).unwrap();
        assert!(!account(&fixture.root).is_active(V3, 1_800));
    }
}
