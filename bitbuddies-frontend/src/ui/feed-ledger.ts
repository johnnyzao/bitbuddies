import type { FeedItem } from '../../../shared/types';

const WINDOW = 50;
type FeedAccount = (event: FeedItem) => string | undefined;

/** Preserve the visible window and separately account for everything received while paused. */
export class FeedLedger {
  private committed: FeedItem[] = [];
  private waiting: FeedItem[] = [];
  private counts = new Map<string | undefined, number>();

  constructor(private readonly accountOf: FeedAccount) {}

  get hasWaiting(): boolean { return this.waiting.length !== 0; }
  get hasCommitted(): boolean { return this.committed.length !== 0; }

  seed(events: readonly FeedItem[]): void {
    this.append(events.slice(-WINDOW));
  }

  append(events: readonly FeedItem[]): void {
    for (const event of events) {
      const owner = this.accountOf(event);
      this.counts.set(owner, (this.counts.get(owner) ?? 0) + 1);
    }
    const tail = events.slice(-WINDOW);
    this.waiting = tail.length === WINDOW ? tail : this.waiting.slice(tail.length - WINDOW).concat(tail);
  }

  commit(): void {
    const previousIds = new Set(this.committed.map(event => event.id));
    const fresh = this.waiting.filter(event => !previousIds.has(event.id));
    this.committed = this.committed.concat(fresh).slice(-WINDOW);
    this.waiting = [];
    this.counts.clear();
  }

  view(muted: readonly string[]) {
    const hidden = new Set(muted);
    const accepts = (event: FeedItem) => {
      const owner = this.accountOf(event);
      return !owner || !hidden.has(owner);
    };
    const rows = hidden.size ? this.committed.filter(accepts) : this.committed;
    let latest = rows.at(-1);
    for (let index = this.waiting.length - 1; index >= 0; index--) {
      const next = this.waiting[index];
      if (hidden.size && !accepts(next)) continue;
      latest = next;
      break;
    }
    let unseen = 0;
    for (const [owner, count] of this.counts) if (!owner || !hidden.has(owner)) unseen += count;
    return { rows, latest, unseen };
  }

  rememberAgents(onDuty: Iterable<string>): Set<string> {
    const referenced = new Set(onDuty);
    for (const window of [this.committed, this.waiting]) for (const event of window) referenced.add(event.agentId);
    return referenced;
  }
}
