import { fetchTimelineDay, fetchTimelineDays, TimelineReplay, type TimelineDays } from '../net/timeline';

type ArchiveSource = {
  dates: typeof fetchTimelineDays;
  openDay: typeof fetchTimelineDay;
};
type ArchiveLease = {
  lifetime: AbortController;
  frames: Map<string, Promise<TimelineReplay>>;
  selection?: object;
};
type DayResult =
  | { kind: 'ready'; replay: TimelineReplay; applies: () => boolean }
  | { kind: 'failed'; error: unknown; applies: () => boolean };

/** Cache recordings within one viewing session, without updating a player that has moved on. */
export class TimelapseSession {
  private lease?: ArchiveLease;
  constructor(private readonly source: ArchiveSource = { dates: fetchTimelineDays, openDay: fetchTimelineDay }) {}

  async open(): Promise<({ dates: TimelineDays } | { error: unknown }) & { applies: () => boolean }> {
    this.close();
    const lease: ArchiveLease = { lifetime: new AbortController(), frames: new Map() };
    this.lease = lease;
    const applies = () => this.lease === lease;
    try { return { dates: await this.source.dates(lease.lifetime.signal), applies }; }
    catch (error) { return { error, applies }; }
  }

  close(): void {
    this.lease?.lifetime.abort();
    this.lease = undefined;
  }

  async select(day: string, loading: () => void): Promise<DayResult | undefined> {
    const lease = this.lease;
    if (!lease) return;
    const selection = {};
    lease.selection = selection;
    const applies = () => this.lease === lease && lease.selection === selection;
    let task = lease.frames.get(day);
    if (!task) {
      task = this.source.openDay(day, lease.lifetime.signal).then(records => new TimelineReplay(day, records));
      lease.frames.set(day, task);
      loading();
    }
    try {
      const replay = await task;
      if (applies()) return { kind: 'ready', replay, applies };
    } catch (error) {
      if (lease.frames.get(day) === task) lease.frames.delete(day);
      if (applies()) return { kind: 'failed', error, applies };
    }
  }
}

/** Converts real elapsed time into archive time. The view owns rendering and animation callbacks. */
export class TimelineCursor {
  time = 0;
  running = false;
  private frameAt = 0;
  private publishedAt = 0;

  start(moment: number): void {
    this.running = true;
    this.frameAt = this.publishedAt = moment;
  }

  move(time: number, from: number, to: number, moment: number): void {
    this.time = Math.max(from, Math.min(time, to));
    this.publishedAt = moment;
  }

  frame(moment: number, speed: number, until: number) {
    const step = Math.min(250, Math.max(0, moment - this.frameAt)) * speed;
    this.frameAt = moment;
    this.time = Math.min(until, this.time + step);
    const ended = this.time === until;
    const publish = ended || moment - this.publishedAt >= 200;
    if (publish) this.publishedAt = moment;
    return { publish, ended };
  }
}

/** Limit reconstruction while dragging, with a final commit and no carry-over between recordings. */
export class ReplayScrub {
  private lastCommit = 0;
  private pending?: { timer: ReturnType<typeof setTimeout> };

  constructor(private readonly now = () => performance.now(), private readonly interval = 120) {}

  submit(final: boolean, update: () => void): void {
    this.cancel();
    const remaining = this.lastCommit + this.interval - this.now();
    const commit = () => { this.lastCommit = this.now(); update(); };
    if (final || remaining <= 0) { commit(); return; }
    const pending = { timer: setTimeout(() => {
      if (this.pending !== pending) return;
      this.pending = undefined;
      commit();
    }, remaining) };
    this.pending = pending;
  }

  cancel(): void {
    if (!this.pending) return;
    clearTimeout(this.pending.timer);
    this.pending = undefined;
  }
}
