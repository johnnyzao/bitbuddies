// The local office keeps its own ledger. Historical foreign actors can only have a transient balance.
import { tr } from '../../../../shared/i18n';

/** Opening balances for new main and subagent wallets. */
export const START_COINS: Readonly<Record<'main' | 'sub', number>> = { main: 100, sub: 30 };
/** Coins awarded on completing a task. */
export const TASK_REWARD = 10;
/** Coins awarded when a subagent hands work back to its parent. */
export const DELIVERY_REWARD = 15;
/** Coins awarded when a user request is complete. */
export const TURN_REWARD = 5;

export function formatCoins(amount: number): string {
  return amount === 1 ? tr("1 coin") : tr("{0} coins", [amount]);
}

export function formatCoinDelta(delta: number, withUnit = false): string {
  const amount = Math.abs(delta);
  return `${delta >= 0 ? '+' : '−'}${withUnit ? formatCoins(amount) : amount}`;
}

export const STORAGE_KEY = 'bitbuddies.wallets.v1';
const LEDGER_MAX = 12;
const PAID_MAX = 300;
/** Forget wallets after three days without seeing their agent. */
const FORGET_MS = 3 * 24 * 3_600_000;
const MAX_WALLETS = 400;

export interface LedgerEntry {
  at: number;
  delta: number;
  icon: string;
  text: string;
}

export interface WalletEntry {
  name: string;
  coins: number;
  /** Starting coins plus work rewards, without wager transfers. */
  earned: number;
  wins: number;
  losses: number;
  /** Wins and losses against each known opponent. */
  vs: Record<string, [number, number]>;
  /** Task identities that have already received a coin award. */
  paid: string[];
  /** Recent changes in reverse chronological order. */
  ledger: LedgerEntry[];
  createdAt: number;
  seenAt: number;
}

type WalletData = {
  wallets?: Record<string, Partial<WalletEntry>>;
};

/** The minimum AgentInfo the wallet uses. */
export interface WalletAgent {
  id: string;
  name: string;
  kind: 'main' | 'sub';
  tasks: readonly { id: string; title: string; status: string }[];
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

const archivedForeignId = (id: string) => id.startsWith('world:');

/** Return browser storage when the current tab can use it, otherwise keep a transient ledger. */
export function browserStorage(): StorageLike | null {
  try {
    const s = (globalThis as { localStorage?: StorageLike }).localStorage;
    if (!s) return null;
    s.getItem(STORAGE_KEY);
    return s;
  } catch {
    return null;
  }
}

const taskIdentity = (task: { id: string; title: string }) => task.id + '|' + task.title;

function record(wallet: WalletEntry, event: LedgerEntry): void {
  wallet.ledger = [event, ...wallet.ledger].slice(0, LEDGER_MAX);
}

function addEarnings(wallet: WalletEntry, value: number, entry: Omit<LedgerEntry, 'delta'>): void {
  wallet.coins += value;
  wallet.earned += value;
  record(wallet, { ...entry, delta: value });
}

function restoreBalance(id: string, value: Partial<WalletEntry> | null): WalletEntry | undefined {
  if (!value || typeof value.coins !== 'number' || !Number.isFinite(value.coins)) return;
  const balance = Math.max(0, Math.floor(value.coins));
  const readNumber = (field: keyof WalletEntry, otherwise: number) => {
    const n = value[field];
    return typeof n === 'number' ? n : otherwise;
  };
  return {
    coins: balance, name: typeof value.name === 'string' ? value.name : id,
    earned: readNumber('earned', value.coins), wins: readNumber('wins', 0), losses: readNumber('losses', 0),
    vs: Object.assign(Object.create(null), value.vs && typeof value.vs === 'object' ? value.vs : {}),
    paid: Array.isArray(value.paid) ? value.paid.filter((item): item is string => typeof item === 'string') : [],
    ledger: Array.isArray(value.ledger) ? value.ledger.slice(0, LEDGER_MAX) : [],
    createdAt: readNumber('createdAt', 0), seenAt: readNumber('seenAt', 0),
  };
}

class Book {
  readonly entries = new Map<string, WalletEntry>();
  changed = false;

  constructor(private readonly store: StorageLike | null) {
    if (!store) return;
    try {
      const reading = JSON.parse(store.getItem(STORAGE_KEY) || '{}') as WalletData;
      for (const [id, data] of Object.entries(reading.wallets ?? {})) {
        if (archivedForeignId(id)) continue;
        const wallet = restoreBalance(id, data);
        if (wallet) this.entries.set(id, wallet);
      }
    } catch { /* A missing or unreadable local book starts with an empty ledger. */ }
  }

  prune(at: number): void {
    const stale = at - FORGET_MS;
    for (const [id, wallet] of this.entries) if (wallet.seenAt < stale) this.entries.delete(id);
    const excess = this.entries.size - MAX_WALLETS;
    if (excess <= 0) return;
    const seniority = [...this.entries].sort((a, b) => a[1].seenAt - b[1].seenAt);
    for (let i = 0; i < excess; i++) this.entries.delete(seniority[i][0]);
  }

  flush(at: number): void {
    if (!this.changed) return;
    this.changed = false;
    this.prune(at);
    try { this.store?.setItem(STORAGE_KEY, JSON.stringify({v:1,wallets:Object.fromEntries(this.entries)})); }
    catch { /* Storage is optional and balances remain usable in memory. */ }
  }
}

export class Wallets {
  private readonly office: Book;
  private readonly archive = new Book(null);

  constructor(store: StorageLike | null) {
    this.office = new Book(store);
  }

  private route(id: string): Book { return archivedForeignId(id) ? this.archive : this.office; }
  get(id: string): WalletEntry | undefined { return this.route(id).entries.get(id); }
  coins(id: string): number { return this.get(id)?.coins ?? 0; }

  ensure(agent: WalletAgent, at: number): { entry: WalletEntry; created: boolean } {
    const book = this.route(agent.id);
    const previous = book.entries.get(agent.id);
    if (previous) {
      previous.name = agent.name;
      if (at - previous.seenAt > 60_000) {
        previous.seenAt = at;
        book.changed = true;
      }
      return {entry: previous, created:false};
    }

    const start = START_COINS[agent.kind] ?? START_COINS.main;
    const entry: WalletEntry = {
      name: agent.name, coins: 0, earned: 0, createdAt: at, seenAt: at,
      wins: 0, losses: 0, vs: Object.create(null), paid: [], ledger: [],
    };
    addEarnings(entry, start, {at, icon:'\u{1f3e2}', text:tr("Arrived at the office")});
    const paid = agent.tasks.filter(task => task.status === 'completed').map(taskIdentity);
    if (paid.length > 0) {
      entry.paid = paid;
      const title = paid.length === 1 ? tr("1 task already done") : tr("{0} tasks already done", [paid.length]);
      addEarnings(entry, paid.length * TASK_REWARD, {at,icon:'\u2705',text:title});
    }
    book.entries.set(agent.id, entry);
    book.changed = true;
    return {entry, created:true};
  }

  /** Opening balances already include the completed work in that first snapshot. */
  observe(agent: WalletAgent, at: number): number {
    const opening = this.ensure(agent, at);
    return opening.created ? 0 : this.creditTasks(this.route(agent.id), opening.entry, agent, at);
  }

  private creditTasks(book: Book, entry: WalletEntry, agent: WalletAgent, at: number): number {
    let credited = 0;
    const known = new Map<string, number>();
    for (const key of entry.paid) known.set(key, (known.get(key) ?? 0) + 1);
    for (const task of agent.tasks) {
      if (task.status !== 'completed') continue;
      const key = taskIdentity(task);
      if (known.has(key)) continue;
      entry.paid.push(key);
      known.set(key, 1);
      const overflow = entry.paid.length - PAID_MAX;
      if (overflow > 0) {
        for (const removed of entry.paid.splice(0,overflow)) {
          const left = (known.get(removed) ?? 1) - 1;
          if (left > 0) known.set(removed,left);
          else known.delete(removed);
        }
      }
      addEarnings(entry, TASK_REWARD, {at,icon:'\u2705',text:tr("Task done: {0}",[task.title])});
      credited += TASK_REWARD;
    }
    if (credited > 0) book.changed = true;
    return credited;
  }

  credit(id: string, value: number, icon: string, text: string, at: number): number {
    const book = this.route(id);
    const entry = book.entries.get(id);
    if (!entry || value <= 0) return 0;
    addEarnings(entry, value, {at,icon,text});
    book.changed = true;
    return value;
  }

  transfer(from: string, to: string, offer: number, icon: string, topic: string, at: number): number {
    if (from === to || this.route(from) !== this.route(to)) return 0;
    const payer = this.get(from);
    const receiver = this.get(to);
    if (!payer || !receiver) return 0;
    const value = Math.max(0, Math.min(Math.floor(offer), payer.coins));
    if (!value) return 0;
    payer.coins -= value;
    receiver.coins += value;
    record(payer, {at,delta:-value,icon,text:tr("Lost {0} to {1}",[topic,receiver.name])});
    record(receiver, {at,delta:value,icon,text:tr("Won {0} against {1}",[topic,payer.name])});
    this.mark(from, to);
    return value;
  }

  recordMatch(winner: string, loser: string): void {
    if (this.route(winner) !== this.route(loser)) return;
    const first = this.get(winner);
    const second = this.get(loser);
    if (!first || !second) return;
    first.wins++;
    second.losses++;
    (first.vs[loser] ??= [0,0])[0]++;
    (second.vs[winner] ??= [0,0])[1]++;
    this.mark(winner, loser);
  }

  save(at: number): void {
    this.office.flush(at);
    this.archive.flush(at);
  }

  private mark(...ids: string[]): void {
    for (const id of ids) this.route(id).changed = true;
  }
}
