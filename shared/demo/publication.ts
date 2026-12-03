import type { FeedItem, Notice } from '../types';

/** Repeated mutations in a tick all target the same next revision. */
export class DemoPublication {
  private latest = 0;
  private scheduled = 1;
  private outbox = { feed: [] as FeedItem[], notices: [] as Notice[] };

  get revision(): number { return this.latest; }
  mark(): void { this.scheduled = this.latest + 1; }

  addActivity(activity: FeedItem): void {
    this.outbox.feed.push(activity);
    this.mark();
  }

  addNotice(notice: Notice): void { this.outbox.notices.push(notice); }

  discardOpeningMessages(): void {
    this.outbox = { feed: [], notices: [] };
  }

  publish() {
    const changed = this.latest !== this.scheduled;
    this.latest = this.scheduled;
    const batch = this.outbox;
    this.outbox = { feed: [], notices: [] };
    return { changed, ...batch };
  }
}
