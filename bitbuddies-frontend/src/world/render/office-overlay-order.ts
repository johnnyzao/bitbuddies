export interface OfficeBadge {
  type: 'bubble' | 'label';
  prio: number;
  head: { feetY: number };
}

type Row<T> = { bubbles: T[]; labels: T[] };

/** Use the same priority buckets for reservation and reverse painter order. */
export class OfficeOverlayOrder<T extends OfficeBadge> {
  private readonly priorities = new Map<number, Row<T>>();
  private readonly spare: Row<T>[] = [];
  private readonly levels: number[] = [];
  private readonly accepted: T[] = [];

  paint(entries: readonly T[], reserve: (item: T) => boolean, draw: (item: T) => void): void {
    this.accepted.length = 0;
    for (const candidate of entries) {
      let row = this.priorities.get(candidate.prio);
      if (!row) {
        row = this.spare.pop() ?? { labels: [], bubbles: [] };
        this.priorities.set(candidate.prio, row);
        this.levels.push(candidate.prio);
      }
      (candidate.type === 'bubble' ? row.bubbles : row.labels).push(candidate);
    }
    this.levels.sort((a, b) => b - a);
    try {
      for (const level of this.levels) {
        const row = this.priorities.get(level)!;
        row.bubbles.sort((a, b) => a.head.feetY - b.head.feetY);
        row.labels.sort((a, b) => a.head.feetY - b.head.feetY);
        for (const item of row.bubbles) if (reserve(item)) this.accepted.push(item);
        for (const item of row.labels) if (reserve(item)) this.accepted.push(item);
      }
      for (let cursor = this.accepted.length; cursor > 0;) draw(this.accepted[--cursor]);
    } finally {
      for (const row of this.priorities.values()) {
        row.bubbles.length = 0;
        row.labels.length = 0;
        this.spare.push(row);
      }
      this.priorities.clear();
      this.levels.length = 0;
      this.accepted.length = 0;
    }
  }
}

type Hit = { x: number; right: number; y: number; bottom: number; agent: string };
const bandSize = 24;

/** Labels are recorded frontmost first. Only the visible rectangle is indexed. */
export class OfficeLabelHits {
  private readonly rows = new Map<number, Hit[]>();

  reset(): void { this.rows.clear(); }

  add(agent: string, x: number, y: number, width: number, height: number): void {
    if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return;
    const hit = { x, right: x + width, y, bottom: y + height, agent };
    const first = Math.floor(y / bandSize);
    const after = Math.ceil(hit.bottom / bandSize);
    for (let index = first; index < after; index++) {
      const row = this.rows.get(index);
      if (row) row.push(hit);
      else this.rows.set(index, [hit]);
    }
  }

  at(x: number, y: number): string | null {
    const row = this.rows.get(Math.floor(y / bandSize));
    for (const hit of row ?? []) if (x >= hit.x && x < hit.right && y >= hit.y && y < hit.bottom) return hit.agent;
    return null;
  }
}
