use std::{
    collections::{HashMap, HashSet},
    fs,
    path::Path,
};

use super::{LOCK_SETTLE, LOCK_WINDOW, RECENT_WINDOW, epoch, valid_id};

#[derive(Clone, Copy)]
struct Freshness {
    expires: Option<u64>,
}

impl Freshness {
    fn new(observed_at: u64, lifetime: u64) -> Self {
        Self { expires: observed_at.checked_add(lifetime) }
    }

    fn holds(self, at: u64) -> bool {
        self.expires.is_none_or(|expires| at < expires)
    }
}

struct WriterLease {
    ready_at: Option<u64>,
    freshness: Freshness,
}

impl WriterLease {
    fn observed(birth: u64) -> Self {
        Self {
            ready_at: birth.checked_add(LOCK_SETTLE),
            freshness: Freshness::new(birth, LOCK_WINDOW),
        }
    }

    fn covers(&self, modified: u64, at: u64) -> bool {
        self.ready_at.is_some_and(|ready| ready <= at)
            && (self.freshness.holds(at) || Freshness::new(modified, LOCK_WINDOW).holds(at))
    }
}

/// Projects the evidence visible to the local scanner. An empty mounted directory is
/// authoritative. A missing or unreadable directory permits the recent-rollout fallback.
#[derive(Default)]
pub(crate) struct CodexPresence {
    leases: Option<HashMap<String, WriterLease>>,
}

impl CodexPresence {
    pub(crate) fn at_home(home: &Path) -> Self {
        let Ok(entries) = fs::read_dir(home.join("thread-writer-locks")) else {
            return Self::default();
        };
        let mut leases = HashMap::new();
        for entry in entries.flatten() {
            let filename = entry.file_name();
            let Some(thread) = filename.to_str().and_then(|name| name.strip_suffix(".lock")) else {
                continue;
            };
            if !valid_id(thread) || !entry.file_type().is_ok_and(|kind| kind.is_file()) {
                continue;
            }
            if let Ok(metadata) = entry.metadata()
                && let Ok(birth) = metadata.created().or_else(|_| metadata.modified())
            {
                leases.insert(thread.to_ascii_lowercase(), WriterLease::observed(epoch(birth)));
            }
        }
        Self { leases: Some(leases) }
    }

    pub(crate) fn indexed_threads(&self) -> Option<HashSet<&str>> {
        self.leases.as_ref().map(|leases| leases.keys().map(String::as_str).collect())
    }

    pub(crate) fn shows(&self, thread: &str, modified: u64, at: u64) -> bool {
        if let Some(leases) = &self.leases {
            return leases.get(thread).is_some_and(|lease| lease.covers(modified, at));
        }
        Freshness::new(modified, RECENT_WINDOW).holds(at)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn directory_mount_state_changes_the_fallback() {
        let fixture = crate::tests::Fixture::new();
        let now = 1_800_000_000_000;
        let missing = CodexPresence::at_home(&fixture.root);
        assert!(missing.indexed_threads().is_none());
        assert!(missing.shows("unlocked", now - 1, now));
        let locks = fixture.root.join("thread-writer-locks");
        fs::create_dir(&locks).unwrap();
        let empty = CodexPresence::at_home(&fixture.root);
        assert!(empty.indexed_threads().unwrap().is_empty());
        assert!(!empty.shows("unlocked", now - 1, now));
        let upper = "019A2300-00BB-47C4-FA19-C10000000FA0";
        fs::write(locks.join(format!("{upper}.lock")), []).unwrap();
        fs::write(locks.join(".coordination.lock"), []).unwrap();
        let mounted = CodexPresence::at_home(&fixture.root);
        assert_eq!(mounted.indexed_threads().unwrap(), HashSet::from(["019a2300-00bb-47c4-fa19-c10000000fa0"]));
    }

    #[test]
    fn deadline_policy_keeps_settle_and_expiry_boundaries() {
        let start = 1_800_000_000_000;
        let mounted = CodexPresence { leases: Some(HashMap::from([("session".into(), WriterLease::observed(start))])) };
        assert!(!mounted.shows("session", start, start + LOCK_SETTLE - 1));
        assert!(mounted.shows("session", start, start + LOCK_SETTLE));
        let at = start + LOCK_WINDOW + 5_000;
        assert!(mounted.shows("session", at - 1_000, at));
        assert!(!mounted.shows("session", start, at));
        assert!(!mounted.shows("unknown", at - 1_000, at));
        let fallback = CodexPresence::default();
        assert!(fallback.shows("session", at - RECENT_WINDOW + 1, at));
        assert!(!fallback.shows("session", at - RECENT_WINDOW, at));
        assert!(fallback.shows("session", u64::MAX - 1, u64::MAX));
        assert!(!WriterLease::observed(u64::MAX - 1).covers(u64::MAX, u64::MAX));
    }
}
