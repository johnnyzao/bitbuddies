import type { Activity } from '../../../shared/types';
import { mergeHistory } from './model';

type Frame = { replay: boolean; at: number };
type Source = {
  frame: () => Frame;
  read: (id: string) => Promise<Activity[]>;
  changed: () => void;
};

const capacity = 200;
export const activityPage = 15;

/** Snapshot and saved entries share a buffer scoped to one agent and playback direction. */
export class DrawerActivityLog {
  private owner = '';
  private entries: Activity[] = [];
  private lastFrame?: Frame;
  private request?: symbol;
  private limit = activityPage;

  constructor(private readonly source: Source) {}

  select(id: string): void {
    this.owner = id;
    this.entries = [];
    this.limit = activityPage;
    this.request = undefined;
    this.readArchive();
  }

  revealMore(): void {
    this.limit += activityPage;
  }

  fold(): void {
    this.limit = activityPage;
  }

  collect(recent: readonly Activity[]) {
    const now = this.source.frame();
    const before = this.lastFrame;
    this.lastFrame = now;
    if (before && now.replay !== before.replay) {
      this.entries = [];
      this.request = undefined;
      if (!now.replay) this.readArchive();
    } else if (before && now.replay && now.at < before.at) {
      this.request = undefined;
    }

    this.entries = mergeHistory(this.entries, recent, capacity, now.replay ? now.at : undefined);
    return {
      rows: this.entries.slice(-this.limit).reverse(),
      total: this.entries.length,
      more: Math.max(0, this.entries.length - this.limit),
      compactable: this.limit > activityPage && this.entries.length > activityPage,
    };
  }

  private readArchive(): void {
    if (!this.owner) return;
    const lease = Symbol(this.owner);
    this.request = lease;
    void this.source.read(this.owner).then(rows => {
      if (this.request !== lease) return;
      const { replay, at } = this.source.frame();
      this.entries = mergeHistory(rows, this.entries, capacity, replay ? at : undefined);
      this.source.changed();
    }).catch(() => {
      // Snapshot entries are still available if the saved archive could not be read.
    });
  }
}
