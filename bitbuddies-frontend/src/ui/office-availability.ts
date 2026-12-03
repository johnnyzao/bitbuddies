import type { ConnectionState, OfficeStore } from '../net/store';

const WARN_AFTER_MS = 8_000;
const SECOND = 1_000;

export function startupPhase(hasSnapshot: boolean, connection: ConnectionState, elapsed: number) {
  if (hasSnapshot) return 'ready';
  if (elapsed >= WARN_AFTER_MS) return 'unreachable';
  return connection === 'closed' ? 'retrying' : 'connecting';
}

export function emptyOffice(store: Pick<OfficeStore, 'connection' | 'replaying' | 'snapshot'>): boolean {
  if (store.replaying || (store.connection !== 'open' && store.connection !== 'mock')) return false;
  const snapshot = store.snapshot;
  return snapshot !== null && !hasOfficeContents(snapshot);
}

function hasOfficeContents(snapshot: NonNullable<OfficeStore['snapshot']>): boolean {
  return snapshot.agents.length > 0 || snapshot.rooms.length > 0;
}

/** Keep the panels collapsed before the first snapshot and while the last known office is empty. */
export function compactOfficePanels({ snapshot, replaying }: Pick<OfficeStore, 'snapshot' | 'replaying'>): boolean {
  return !replaying && (!snapshot || !hasOfficeContents(snapshot));
}

export type ConnectionNotice =
  | { kind: 'quiet' }
  | { kind: 'pending'; wakeIn: number }
  | { kind: 'warning'; wakeIn: number; cachedOffice: boolean; retryIn: number | null };

export class OfficeAvailability {
  private offlineSince: number | undefined;

  notice(connection: ConnectionState, cachedOffice: boolean, nextRetry: number | null, now: number): ConnectionNotice {
    if (connection === 'open' || connection === 'mock') {
      this.offlineSince = undefined;
      return { kind: 'quiet' };
    }
    this.offlineSince ??= now;
    const remaining = this.offlineSince + WARN_AFTER_MS - now;
    if (remaining > 0) return { kind: 'pending', wakeIn: remaining + 50 };
    const retryIn = nextRetry === null ? null : Math.max(1, Math.ceil((nextRetry - now) / SECOND));
    return { kind: 'warning', wakeIn: SECOND, cachedOffice, retryIn };
  }
}

export class OfficeWakeup {
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly redraw: () => void) {}

  schedule(ms: number): void {
    if (this.timer !== null) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.redraw();
    }, ms);
  }

  cancel(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
