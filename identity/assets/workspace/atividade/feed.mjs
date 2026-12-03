export const VISIBLE_LIMIT = 50;
const HISTORY_LIMIT = 200;

export class ActivityFeed {
  items = [];
  pending = [];
  open = true;
  hovering = false;
  readingHistory = false;
  hiddenAccounts = new Set();
  #known = new Set();
  #pendingByContext = new Map();
  #include;

  constructor(include = () => true) {
    this.#include = include;
  }

  #visibleEvent(event) {
    return !this.hiddenAccounts.has(event.account) && this.#include(event);
  }

  get paused() {
    return this.open && (this.hovering || this.readingHistory);
  }

  get visible() {
    return this.items.filter(event => this.#visibleEvent(event));
  }

  get latest() {
    return this.pending.findLast(event => this.#visibleEvent(event)) ?? this.visible.at(-1);
  }

  get newCount() {
    let count = 0;
    for (const { event, count: amount } of this.#pendingByContext.values()) {
      if (this.#visibleEvent(event)) count += amount;
    }
    return count;
  }

  clear() {
    this.items = [];
    this.pending = [];
    this.#known.clear();
    this.#pendingByContext.clear();
  }

  receive(events) {
    for (const event of events) {
      if (this.#known.has(event.id)) continue;
      this.#known.add(event.id);
      if (this.#known.size > HISTORY_LIMIT) this.#known.delete(this.#known.values().next().value);
      this.pending.push(event);
      const key = JSON.stringify([event.account, event.project, event.agent, event.kind]);
      const context = this.#pendingByContext.get(key);
      if (context) context.count++;
      else this.#pendingByContext.set(key, { event, count: 1 });
    }
    this.pending = this.pending.slice(-VISIBLE_LIMIT);
    return this.follow();
  }

  follow() {
    if (this.paused || !this.pending.length) return false;
    this.items = [...this.items, ...this.pending].slice(-VISIBLE_LIMIT);
    this.pending = [];
    this.#pendingByContext.clear();
    return true;
  }
}
