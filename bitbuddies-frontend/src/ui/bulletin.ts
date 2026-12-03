import type { Notice } from '../../../shared/types';

const MAX_ACTIVE = 4;
const REPEAT_WINDOW = 20_000;

export interface BulletinEntry {
  notice: Notice;
  repeats: number;
}

export class Bulletin<T extends BulletinEntry> {
  private readonly visible = new Set<T>();

  entries(): T[] { return Array.from(this.visible); }
  contains(entry: T): boolean { return this.visible.has(entry); }
  remove(entry: T): boolean { return this.visible.delete(entry); }

  repeat(incoming: Notice): T | undefined {
    for (const entry of this.visible) {
      const last = entry.notice;
      if (last.level !== incoming.level || last.agentId !== incoming.agentId || last.text !== incoming.text
        || incoming.at - last.at >= REPEAT_WINDOW) continue;
      entry.notice = incoming;
      entry.repeats += 1;
      return entry;
    }
  }

  superseded(incoming: Notice): T[] {
    if (!incoming.agentId || incoming.level !== 'alert') return [];
    return this.entries().filter(entry => entry.notice.level === 'alert' && entry.notice.agentId === incoming.agentId);
  }

  add(entry: T): T | undefined {
    this.visible.add(entry);
    if (this.visible.size <= MAX_ACTIVE) return;
    for (const item of this.visible) if (item.notice.level !== 'alert') return item;
    return this.visible.values().next().value;
  }
}
