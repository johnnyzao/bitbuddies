use super::{Agent, MAX_GAP};
use std::collections::BTreeMap;

#[derive(Clone, Copy)]
pub(super) struct Observation {
    from: u64,
    to: u64,
}

impl Observation {
    pub(super) fn between(earlier: u64, latest: u64) -> Option<Self> {
        let duration = latest.saturating_sub(earlier);
        (earlier != 0 && duration > 0 && duration <= MAX_GAP).then_some(Self {
            from: earlier,
            to: latest,
        })
    }

    pub(super) fn split(self, old_status: &str, changed: Option<(&str, u64)>) -> u64 {
        match changed {
            Some((next_status, since)) if next_status != old_status => {
                since.clamp(self.from, self.to)
            }
            _ => self.to,
        }
    }

    pub(super) fn status_spans<'a>(
        self,
        before: &'a Agent,
        after: Option<&'a Agent>,
        swapped_at: u64,
    ) -> impl Iterator<Item = (u64, u64, &'a Agent)> {
        let tail = after
            .filter(|_| swapped_at < self.to)
            .map(|agent| (swapped_at, self.to, agent));
        (self.from < swapped_at)
            .then_some((self.from, swapped_at, before))
            .into_iter()
            .chain(tail)
    }
}

/// Running time means the union of waiting intervals, separately for real and demo agents.
#[derive(Default)]
pub(super) struct WaitCoverage {
    hours: BTreeMap<(bool, u64), Vec<(u64, u64)>>,
}

impl WaitCoverage {
    pub(super) fn record(&mut self, demo: bool, hour: u64, from: u64, to: u64) {
        if from < to {
            self.hours.entry((demo, hour)).or_default().push((from, to));
        }
    }

    pub(super) fn totals(self) -> impl Iterator<Item = (bool, u64, u64)> {
        self.hours.into_iter().map(|((demo, hour), mut events)| {
            events.sort_unstable_by_key(|&(from, _)| from);
            let mut last = 0;
            let mut duration = 0;
            for (from, to) in events {
                let uncovered = from.max(last);
                duration += to.saturating_sub(uncovered);
                last = last.max(to);
            }
            (demo, hour, duration)
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_provider_transition_to_the_sample_window_and_rejects_long_gaps() {
        assert!(Observation::between(0, 100).is_none());
        assert!(Observation::between(100, 100).is_none());
        assert!(Observation::between(100, 101 + MAX_GAP).is_none());
        let band = Observation::between(100, 200).unwrap();
        assert_eq!(band.split("idle", Some(("working", 80))), 100);
        assert_eq!(band.split("idle", Some(("working", 250))), 200);
        assert_eq!(band.split("idle", Some(("working", 170))), 170);
        assert_eq!(band.split("idle", Some(("idle", 170))), 200);
        assert_eq!(band.split("idle", None), 200);
    }

    #[test]
    fn counts_wall_wait_once_and_keeps_demo_and_hours_separate() {
        let mut sample = WaitCoverage::default();
        for (from, to) in [(25, 30), (20, 40), (10, 25), (50, 90), (50, 80), (90, 91)] {
            sample.record(false, 0, from, to);
        }
        sample.record(true, 0, 15, 25);
        sample.record(false, 1, 25, 55);
        assert_eq!(
            sample.totals().collect::<Vec<_>>(),
            vec![(false, 0, 71), (false, 1, 30), (true, 0, 10)]
        );
    }
}
