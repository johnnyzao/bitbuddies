use std::collections::VecDeque;

const HOST_LEASE: u64 = 10_000;
const NO_ACK: &str = "the host helper did not acknowledge the request";

enum Phase<T, R> {
    Local,
    Waiting(T),
    CheckedOut,
    Finished(Result<R, String>),
}

struct Ticket<T, R, M> {
    id: String,
    metadata: M,
    phase: Phase<T, R>,
    since: u64,
}

pub(super) struct Mailbox<T, R, M = ()> {
    tickets: VecDeque<Ticket<T, R, M>>,
    last_contact: Option<u64>,
    active_limit: usize,
    ack_timeout: u64,
    retention: u64,
}

pub(super) enum View<'a, R> {
    Queued,
    Sent,
    Finished(&'a Result<R, String>),
}

impl<T, R, M> Mailbox<T, R, M> {
    pub fn new(active_limit: usize, ack_timeout: u64, retention: u64) -> Self {
        Self {
            tickets: VecDeque::new(),
            last_contact: None,
            active_limit,
            ack_timeout,
            retention,
        }
    }

    fn advance(&mut self, now: u64) {
        self.tickets.retain_mut(|ticket| {
            let age = now.saturating_sub(ticket.since);
            if age >= self.retention {
                return false;
            }
            if age > self.ack_timeout
                && matches!(ticket.phase, Phase::Waiting(_) | Phase::CheckedOut)
            {
                ticket.phase = Phase::Finished(Err(NO_ACK.into()));
                ticket.since = now;
            }
            true
        });
    }

    pub fn host_ready(&self, now: u64) -> bool {
        self.last_contact
            .is_some_and(|last| now.saturating_sub(last) < HOST_LEASE)
    }

    pub fn has_room(&mut self, now: u64) -> bool {
        self.advance(now);
        self.tickets
            .iter()
            .filter(|ticket| !matches!(ticket.phase, Phase::Finished(_)))
            .count()
            < self.active_limit
    }

    pub fn start(&mut self, id: &str, metadata: M, handoff: Option<T>, now: u64) {
        self.tickets.push_back(Ticket {
            id: id.into(),
            metadata,
            phase: handoff.map_or(Phase::Local, Phase::Waiting),
            since: now,
        });
    }

    pub fn read(&mut self, id: &str, now: u64) -> Option<(&M, View<'_, R>)> {
        self.advance(now);
        let t = self.tickets.iter().find(|t| t.id == id)?;
        let view = match &t.phase {
            Phase::Local | Phase::CheckedOut => View::Sent,
            Phase::Waiting(_) => View::Queued,
            Phase::Finished(result) => View::Finished(result),
        };
        Some((&t.metadata, view))
    }

    pub fn checkout(&mut self, now: u64, limit: usize) -> Vec<(String, T)> {
        self.last_contact = Some(now);
        self.advance(now);
        let mut batch = Vec::new();
        for ticket in self
            .tickets
            .iter_mut()
            .filter(|t| matches!(t.phase, Phase::Waiting(_)))
            .take(limit)
        {
            if let Phase::Waiting(payload) = std::mem::replace(&mut ticket.phase, Phase::CheckedOut)
            {
                ticket.since = now;
                batch.push((ticket.id.clone(), payload));
            }
        }
        batch
    }

    pub fn acknowledge(&mut self, now: u64) {
        self.last_contact = Some(now);
        self.advance(now);
    }

    pub fn finish(&mut self, id: &str, result: Result<R, String>, host: bool, now: u64) {
        if let Some(ticket) = self.tickets.iter_mut().find(|t| t.id == id)
            && matches!(
                (&ticket.phase, host),
                (Phase::CheckedOut, true) | (Phase::Local, false)
            )
        {
            ticket.phase = Phase::Finished(result);
            ticket.since = now;
        }
    }

    pub fn checked_out(&self, id: &str) -> bool {
        self.tickets.iter().any(|ticket| ticket.id == id && matches!(ticket.phase, Phase::CheckedOut))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checkout_is_fifo_and_only_the_current_worker_can_complete_it() {
        let mut queue = Mailbox::new(2, 60, 600);
        queue.start("z", (), Some("first"), 100);
        queue.start("a", (), Some("second"), 100);
        assert!(!queue.has_room(100));
        queue.finish("a", Ok(123), true, 101);
        assert_eq!(queue.checkout(101, 1), [("z".into(), "first")]);
        assert_eq!(queue.checkout(102, 1), [("a".into(), "second")]);
        assert!(queue.checkout(103, 1).is_empty());
        queue.finish("a", Ok(123), false, 103);
        assert!(matches!(queue.read("a", 103), Some(((), View::Sent))));
        queue.finish("a", Ok(456), true, 103);
        queue.finish("a", Ok(789), true, 104);
        assert!(matches!(
            queue.read("a", 104),
            Some(((), View::Finished(Ok(456))))
        ));
        assert!(matches!(
            queue.read("z", 162),
            Some(((), View::Finished(Err(_))))
        ));
        assert!(queue.read("z", 762).is_none());
        assert!(!queue.host_ready(10_103));
    }
}
