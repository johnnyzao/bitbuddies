const HEARTBEAT: u64 = 5 * 60_000;
pub(super) const MAX_BYTES: u64 = 30 * 1024 * 1024;
pub(super) const SLOW_BYTES: u64 = 20 * 1024 * 1024;
pub(super) const SLOW_EVERY: u64 = 15 * 60_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum RecordIntent {
    Nothing,
    LimitReached,
    Full { interval: u64 },
    Delta,
}

pub(super) struct Sample {
    pub(super) bytes: u64,
    pub(super) moment: u64,
    pub(super) last_write: u64,
    pub(super) last_full: u64,
    pub(super) rollover: bool,
    pub(super) changed: bool,
    pub(super) closing: bool,
}

impl Sample {
    pub(super) fn intent(self) -> RecordIntent {
        let Self {
            bytes,
            moment,
            last_write,
            last_full,
            rollover,
            changed,
            closing,
        } = self;
        if bytes >= MAX_BYTES {
            return RecordIntent::LimitReached;
        }
        let (interval, delay) = match bytes {
            SLOW_BYTES.. => (SLOW_EVERY, 15_000),
            _ => (HEARTBEAT, 1_000),
        };
        let full = rollover || last_full == 0 || moment.saturating_sub(last_full) >= interval;
        if full {
            return RecordIntent::Full { interval };
        }
        if changed && (closing || moment.saturating_sub(last_write) >= delay) {
            return RecordIntent::Delta;
        }
        RecordIntent::Nothing
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(moment: u64) -> Sample {
        Sample {
            bytes: 0,
            moment,
            last_write: 100,
            last_full: 100,
            rollover: false,
            changed: true,
            closing: false,
        }
    }

    #[test]
    fn periodic_checkpoints_do_not_require_a_revision_change() {
        let sample = Sample {
            changed: false,
            ..at(100 + HEARTBEAT)
        };
        assert_eq!(
            sample.intent(),
            RecordIntent::Full {
                interval: HEARTBEAT
            }
        );
        assert_eq!(
            Sample {
                rollover: true,
                bytes: SLOW_BYTES,
                ..at(101)
            }
            .intent(),
            RecordIntent::Full {
                interval: SLOW_EVERY
            }
        );
    }

    #[test]
    fn prefers_a_limit_marker_over_a_checkpoint_and_flushes_a_final_delta() {
        assert_eq!(
            Sample {
                bytes: MAX_BYTES,
                rollover: true,
                ..at(100)
            }
            .intent(),
            RecordIntent::LimitReached
        );
        assert_eq!(at(101).intent(), RecordIntent::Nothing);
        assert_eq!(
            Sample {
                closing: true,
                ..at(101)
            }
            .intent(),
            RecordIntent::Delta
        );
        assert_eq!(
            Sample {
                bytes: SLOW_BYTES,
                ..at(15099)
            }
            .intent(),
            RecordIntent::Nothing
        );
        assert_eq!(
            Sample {
                bytes: SLOW_BYTES,
                ..at(15100)
            }
            .intent(),
            RecordIntent::Delta
        );
    }
}
