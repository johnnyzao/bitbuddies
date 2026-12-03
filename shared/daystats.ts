// Reporting contracts, the version 1 day ledger, and the browser's mock office
// accumulator. Collection stays in UTC hour buckets. The requested time zone
// decides the calendar boundaries only when the ledger is read.
import type { AgentInfo, AgentStatus } from './types';
import { tr } from './i18n';

import { HOUR_MS, dayKeyOf, dayRange, parseDayKey, forEachHour, hourCenter, hourStart, localHourOf, mergeIntervals, reportHourStarts, withinReportDay } from './daystats-calendar';
export * from './daystats-calendar';
const DAY_MS = 24 * HOUR_MS;
/** Interval between samples above this is not integrated (server locked, computer sleeping). */
export const MAX_GAP_MS = 120_000;
/**
 * Baseline: In the first seconds of an agent that already existed (boot, session resumed), cumulative numbers
 * only rise to the reference — reading the beginning of a long transcript arrives later and is not new use.
 */
export const SETTLE_MS = 20_000;
/** Agents seen soon on boot gain a larger window (file start readings line up). */
export const BOOT_SETTLE_MS = 90_000;
/** Agent who disappeared from the office: the baseline is guarded for this time (if back, it doesn't count again). */
export const KEEP_GONE_MS = 6 * HOUR_MS;
/** It expects shorter than this (record wink) does not enter the count or ranking. */
export const MIN_WAIT_MS = 3_000;
/** Saved waits per file day (shortest ones come out first). */
export const MAX_WAITS_PER_DAY = 1_000;
/** Bigger waits returned for the appointment. */
export const TOP_WAITS = 10;
/** Days saved beyond today. */
export const RETENTION_DAYS = 30;
/**
 * Impossible jump in a sample (tens of tools or millions of tokens in seconds): it is rereading (transscript
 * start, rerecorded file), not new use — it only moves the baseline.
 */
const JUMP_WINDOW_MS = 10_000;
const JUMP_LIMITS = { toolCalls: 60, tokensIn: 5_000_000, tokensOut: 500_000, costUSD: 50 } as const;
/** Two waits from the same agent separated by less than this saw one. */
const WAIT_JOIN_MS = 1_500;

// ------------------------------------------------------------------ protocolo (GET /api/stats)

/** Status with time counted, in the order in which the bars stack (waiting you first, next to the base). */
export const TIMED_STATUSES = ['waiting', 'working', 'idle', 'shell'] as const;
export type TimedStatus = (typeof TIMED_STATUSES)[number];
/** Milisseconds of agent in each status (two agents working 1 h = 2 h). */
export type StatusMs = Record<TimedStatus, number>;

export const COUNT_KEYS = ['prompts', 'toolCalls', 'tasksDone', 'tokensIn', 'tokensOut', 'costUSD'] as const;
export type CountKey = (typeof COUNT_KEYS)[number];
/** Counts added (tokens and cost from the cumulative numbers of each agent). */
export type StatsCounts = Record<CountKey, number>;

export interface StatsTotals {
  ms: StatusMs;
  counts: StatsCounts;
  /** Sessions (main agents; /clear opens a new one) with time in the day. */
  sessions: number;
  /** Subagents with time in the day. */
  subagents: number;
  /** Wait for you (episodes of at least MIN_WAIT_MS ). */
  waits: number;
  longestWaitMs: number;
}

export interface RoomDayStats extends StatsTotals {
  /** = RoomInfo .id (project cwd). */
  id: string;
  name: string;
}

export interface AccountDayStats extends StatsTotals {
  /** = AccountInfo.id. */
  id: string;
  name: string;
  short: string;
  color: string;
}

export interface HourDayStats {
  /** Start of bucket (epoch ms). */
  t: number;
  /** Local time ( 0–23 ) in the query spindle. */
  hour: number;
  ms: StatusMs;
  /** Per-project activity in the same time bucket. Absent on older servers. */
  rooms?: Record<string, StatusMs>;
}

export interface WaitDayStats {
  agentId: string;
  agentName: string;
  roomId: string;
  roomName: string;
  account: string;
  start: number;
  end: number;
  ms: number;
  /** Reason (e.g. "approve permission"), when known. */
  reason?: string;
  /** The agent's still waiting now. */
  ongoing?: boolean;
}

export interface DayStats {
  /** AAAA - MM - DD in `tz` . */
  day: string;
  tz: string;
  start: number;
  end: number;
  /** Last sample received on this day. */
  updatedAt?: number;
  totals: StatsTotals & {
    /** Clock time with at least one agent waiting for you (without adding agents). */
    waitWallMs: number;
  };
  /** More than expected you for what you least expected. */
  rooms: RoomDayStats[];
  /** What else did you work for the least of what you worked for? */
  accounts: AccountDayStats[];
  hours: HourDayStats[];
  /** Larger waits, from the longest to the shortest (maximum TOP_WAITS ). */
  waits: WaitDayStats[];
  currentWait?: WaitDayStats;
}

/** 'real' = real sessions (persisted); 'demo' = agents of demonstration mode (ficticians, only in memory). */
export type StatsSource = 'real' | 'demo';

/** GET / api/stats ?day= AAAA - MM - DD &tz=< IANA >&source=real */
export interface DayStatsResponse {
  source: StatsSource;
  /** The demo mode is turned on (you can ask for source=demo). */
  demoAvailable: boolean;
  /** Today ( AAAA - MM - DD ) in the query spindle. */
  today: string;
  serverTime: number;
  stats: DayStats;
}

/** GET / api/stats/days response ?tz=< IANA > */
export interface StatsDaysResponse {
  tz: string;
  today: string;
  /** Days with real data (most recent first; today always appears). */
  days: string[];
  demoAvailable: boolean;
  /** Days with demo data (only with the demo on). */
  demoDays?: string[];
}

// ------------------------------------------------------------------ numbers

function metricRow<K extends string>(keys: readonly K[], at: (key: K) => number): Record<K, number> {
  return Object.fromEntries(keys.map(key => [key, at(key)])) as Record<K, number>;
}

const zero = () => 0;
const timed = new Set<string>(TIMED_STATUSES);
export const zeroMs = (): StatusMs => metricRow(TIMED_STATUSES, zero);
export const zeroCounts = (): StatsCounts => metricRow(COUNT_KEYS, zero);

export function totalMs(ms: StatusMs): number {
  const [first, ...others] = TIMED_STATUSES;
  return others.reduce((sum, state) => sum + ms[state], ms[first]);
}

export function isTimedStatus(status: AgentStatus | string): status is TimedStatus {
  return timed.has(status);
}

function roundMs(ms: StatusMs): StatusMs {
  return metricRow(TIMED_STATUSES, key => Math.round(ms[key]));
}

function accumulate<K extends string>(keys: readonly K[], into: Record<K, number>, from: Record<K, number>): void {
  for (const key of keys) into[key] += from[key];
}

const addMsTo = (into: StatusMs, from: StatusMs) => accumulate(TIMED_STATUSES, into, from);
const addCountsTo = (into: StatsCounts, from: StatsCounts) => accumulate(COUNT_KEYS, into, from);

// ----------------------------------------------------------------- File day (in memory)

export interface StatsPart {
  ms: StatusMs;
  counts: StatsCounts;
}

export interface HourBucket {
  /** Start of the hour (epoch ms, aligned in UTC ). */
  t: number;
  ms: StatusMs;
  waitWallMs: number;
  counts: StatsCounts;
  rooms: Map<string, StatsPart>;
  accounts: Map<string, StatsPart>;
  /** Who was present at this time: 'm:< sessionId >' (session) or 's:<id>' (subagent) -> [room, account]. */
  agents: Map<string, [string, string]>;
}

export interface AccountMeta {
  name: string;
  short: string;
  color: string;
}

/** An episode of waiting for you (continuous status waiting of an agent). */
export interface WaitRecord {
  agentId: string;
  agentName: string;
  roomId: string;
  account: string;
  start: number;
  end: number;
  reason?: string;
  /** Still open in the last sample (in a file loaded to boot: the server stopped while waiting). */
  open?: boolean;
}

const blankPart = (): StatsPart => ({ ms: zeroMs(), counts: zeroCounts() });

function openRow<T>(table: Map<string, T>, id: string, create: () => T): T {
  const prior = table.get(id);
  if (prior !== undefined) return prior;
  const row = create();
  table.set(id, row);
  return row;
}

const newBucket = (at: number): HourBucket => ({
  ...blankPart(), t: at, waitWallMs: 0, rooms: new Map(), accounts: new Map(), agents: new Map(),
});

function writeParts(parts: ReadonlyMap<string, StatsPart>): Array<[string, StatsPart]> {
  return Array.from(parts, ([id, { ms, counts }]) => [id, { ms: { ...ms }, counts: { ...counts } }]);
}

export class DayData {
  readonly hours = new Map<number, HourBucket>();
  readonly rooms = new Map<string, string>();
  readonly accounts = new Map<string, AccountMeta>();
  waits: WaitRecord[] = [];
  dirty = false;
  updatedAt = 0;

  constructor(readonly key: string) {}

  hour(at: number): HourBucket {
    const current = this.hours.get(at);
    if (current) return current;
    const bin = newBucket(at);
    this.hours.set(at, bin);
    return bin;
  }

  hoursWithData(): number[] {
    const recorded: number[] = [];
    for (const [at, cell] of this.hours) {
      const { prompts, toolCalls, tokensIn, tokensOut } = cell.counts;
      if (totalMs(cell.ms) + prompts + toolCalls + tokensIn + tokensOut > 0) recorded.push(at);
    }
    return recorded;
  }

  toFile(): StatsDayFile {
    const keys = Array.from(this.hours.keys()).sort((a, b) => a - b);
    const hours = keys.map(t => {
      const bin = this.hours.get(t)!;
      return {
        t, ms: { ...bin.ms }, counts: { ...bin.counts }, waitWallMs: bin.waitWallMs,
        rooms: writeParts(bin.rooms), accounts: writeParts(bin.accounts),
        agents: Array.from(bin.agents, ([agent, pair]): [string, string, string] => [agent, ...pair]),
      };
    });
    return { version: 1, day: this.key, updatedAt: this.updatedAt, hours,
      rooms: Array.from(this.rooms), accounts: Array.from(this.accounts, ([id, details]) => [id, { ...details }]),
      waits: this.waits.map(wait => ({ ...wait })),
    };
  }
}

/** Version 1 stores keyed sections as tuples, never as prototype-bearing dictionaries. */
export interface StatsDayFile {
  version: 1;
  day: string;
  updatedAt: number;
  hours: Array<{
    t: number;
    ms: StatusMs;
    waitWallMs: number;
    counts: StatsCounts;
    rooms: Array<[string, StatsPart]>;
    accounts: Array<[string, StatsPart]>;
    agents: Array<[string, string, string]>;
  }>;
  rooms: Array<[string, string]>;
  accounts: Array<[string, AccountMeta]>;
  waits: WaitRecord[];
}

const numberOrZero = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
const clipText = (value: unknown, limit = 512): string | undefined =>
  typeof value === 'string' && value !== '' ? value.slice(0, limit) : undefined;
const recordOf = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined;

function* boundedList(raw: unknown, limit: number): Iterable<unknown> {
  if (!Array.isArray(raw)) return;
  for (let i = 0; i < Math.min(limit, raw.length); i += 1) yield raw[i];
}

function readMetrics<K extends string>(raw: unknown, keys: readonly K[]): Record<K, number> {
  const fields = recordOf(raw);
  return metricRow(keys, key => numberOrZero(fields?.[key]));
}

function decodePart(raw: unknown): StatsPart | undefined {
  const fields = recordOf(raw);
  if (fields) return { ms: readMetrics(fields.ms, TIMED_STATUSES), counts: readMetrics(fields.counts, COUNT_KEYS) };
}

function decodeIndex<T>(raw: unknown, limit: number, entry: (id: string, row: unknown[]) => T | undefined): Map<string, T> {
  const rows = new Map<string, T>();
  for (const item of boundedList(raw, limit)) {
    if (!Array.isArray(item)) continue;
    const id = clipText(item[0]);
    if (id === undefined) continue;
    const data = entry(id, item);
    if (data !== undefined) rows.set(id, data);
  }
  return rows;
}

function readHour(raw: unknown): HourBucket | undefined {
  const fields = recordOf(raw);
  const at = fields?.t;
  if (!fields || typeof at !== 'number' || !Number.isFinite(at) || at % HOUR_MS !== 0) return undefined;
  return { ...decodePart(fields)!, t: at, waitWallMs: numberOrZero(fields.waitWallMs),
    rooms: decodeIndex(fields.rooms, 500, (_id, row) => decodePart(row[1])),
    accounts: decodeIndex(fields.accounts, 500, (_id, row) => decodePart(row[1])),
    agents: decodeIndex(fields.agents, 5_000, (_id, row) => [clipText(row[1]) ?? '', clipText(row[2]) ?? '']),
  };
}

function readAccount(id: string, raw: unknown): AccountMeta | undefined {
  const fields = recordOf(raw);
  if (!fields) return undefined;
  const color = clipText(fields.color, 32);
  return {
    name: clipText(fields.name, 120) ?? id, short: clipText(fields.short, 3) ?? '?',
    color: color && /^#[\da-f]{3,8}$/i.test(color) ? color : '#8b98b3',
  };
}

function readWait(raw: unknown): WaitRecord | undefined {
  const fields = recordOf(raw);
  if (!fields) return undefined;
  const agentId = clipText(fields.agentId);
  const start = numberOrZero(fields.start);
  const end = numberOrZero(fields.end);
  if (!agentId || !start || end < start) return undefined;
  const reason = clipText(fields.reason, 120);
  return { agentId, start, end,
    agentName: clipText(fields.agentName, 120) ?? tr("Agent"),
    roomId: clipText(fields.roomId) ?? '', account: clipText(fields.account) ?? '',
    ...(reason && { reason }), ...(fields.open === true && { open: true }),
  };
}

export function parseDayFile(raw: unknown, key: string): DayData | null {
  const fields = recordOf(raw);
  if (fields?.version !== 1 || !Array.isArray(fields.hours)) return null;
  const day = new DayData(key);
  day.updatedAt = numberOrZero(fields.updatedAt);
  for (const row of boundedList(fields.hours, 30)) {
    const bucket = readHour(row);
    if (bucket) day.hours.set(bucket.t, bucket);
  }
  for (const [id, label] of decodeIndex(fields.rooms, 500, (_id, row) => clipText(row[1], 120))) day.rooms.set(id, label);
  for (const [id, value] of decodeIndex(fields.accounts, 500, (id, row) => readAccount(id, row[1]))) day.accounts.set(id, value);
  for (const row of boundedList(fields.waits, MAX_WAITS_PER_DAY)) {
    const wait = readWait(row);
    if (wait) day.waits.push(wait);
  }
  return day;
}

export interface AgentRef {
  key: string;
  room: string;
  roomName: string;
  account: string;
  accountMeta?: AccountMeta;
}

type BucketRef = { day: DayData; cell: HourBucket };
const stamp = (day: DayData, at: number) => {
  day.dirty = true;
  day.updatedAt = Math.max(day.updatedAt, at);
};

function shortWaitIndex(waits: readonly WaitRecord[], appended: WaitRecord): number {
  let shorter = Infinity;
  let smallest = 0;
  let disposable = Infinity;
  let closed = -1;
  for (const [index, wait] of waits.entries()) {
    const age = wait.end - wait.start;
    if (age < shorter) {
      smallest = index;
      shorter = age;
    }
    if (wait !== appended && !wait.open && age < disposable) {
      closed = index;
      disposable = age;
    }
  }
  return closed >= 0 ? closed : smallest;
}

/** Manages loaded reporting days and applies a mutation to the office, project and account together. */
export class StatsBook {
  private readonly days = new Map<string, DayData>();
  private lastBin?: BucketRef;

  constructor(readonly fileDayOf: (t: number) => string, private readonly load?: (key: string) => DayData | null) {}

  day(key: string): DayData {
    return openRow(this.days, key, () => this.load?.(key) ?? new DayData(key));
  }

  peek(key: string): DayData | undefined { return this.days.get(key); }

  list(): DayData[] { return Array.from(this.days.values()); }

  evictBefore(key: string): void {
    for (const [date, day] of this.days) {
      if (date >= key || day.dirty) continue;
      this.days.delete(date);
      if (this.lastBin?.day === day) this.lastBin = undefined;
    }
  }

  private at(instant: number): BucketRef {
    const hour = hourStart(instant);
    if (this.lastBin?.cell.t === hour) return this.lastBin;
    const day = this.day(this.fileDayOf(hour));
    this.lastBin = { day, cell: day.hour(hour) };
    return this.lastBin;
  }

  private note(ref: AgentRef, day: DayData): void {
    if (ref.roomName && day.rooms.get(ref.room) !== ref.roomName) day.rooms.set(ref.room, ref.roomName);
    const known = day.accounts.get(ref.account);
    const current = ref.accountMeta;
    if (current && (!known || known.name !== current.name || known.short !== current.short || known.color !== current.color)) {
      day.accounts.set(ref.account, { ...current });
    }
  }

  private contribute(
    bin: BucketRef, ref: AgentRef, observedAt: number, apply: (row: StatsPart) => void,
  ): void {
    apply(bin.cell);
    apply(openRow(bin.cell.rooms, ref.room, blankPart));
    apply(openRow(bin.cell.accounts, ref.account, blankPart));
    this.note(ref, bin.day);
    stamp(bin.day, observedAt);
  }

  addMsAt(ref: AgentRef, status: TimedStatus, hour: number, ms: number, at = hour): void {
    if (!(ms > 0)) return;
    const bin = this.at(hour);
    this.contribute(bin, ref, at, row => { row.ms[status] += ms; });
    if (!bin.cell.agents.has(ref.key)) bin.cell.agents.set(ref.key, [ref.room, ref.account]);
  }

  markPresent(ref: AgentRef, at: number): void {
    const bin = this.at(at);
    if (bin.cell.agents.has(ref.key)) return;
    bin.cell.agents.set(ref.key, [ref.room, ref.account]);
    this.note(ref, bin.day);
    stamp(bin.day, at);
  }

  addTime(ref: AgentRef, status: TimedStatus, from: number, to: number): void {
    forEachHour(from, to, (hour, amount) => this.addMsAt(ref, status, hour, amount, to));
  }

  addCount(ref: AgentRef, key: CountKey, amount: number, at: number): void {
    if (amount > 0) this.contribute(this.at(at), ref, at, row => { row.counts[key] += amount; });
  }

  addWaitWallAt(hour: number, ms: number, at = hour): void {
    if (!(ms > 0)) return;
    const { day, cell } = this.at(hour);
    cell.waitWallMs += ms;
    stamp(day, at);
  }

  addWaitWall(from: number, to: number): void {
    forEachHour(from, to, (hour, elapsed) => this.addWaitWallAt(hour, elapsed, to));
  }

  addWait(wait: WaitRecord): void {
    const { day } = this.at(wait.start);
    day.waits.push(wait);
    if (day.waits.length > MAX_WAITS_PER_DAY) day.waits.splice(shortWaitIndex(day.waits, wait), 1);
    stamp(day, wait.end);
  }

  touchWait(wait: WaitRecord): void { stamp(this.at(wait.start).day, wait.end); }

  removeWait(wait: WaitRecord): void {
    const { day } = this.at(wait.start);
    const index = day.waits.indexOf(wait);
    if (index < 0) return;
    day.waits.splice(index, 1);
    stamp(day, wait.end);
  }

  findOpenWait(agentId: string, since: number): WaitRecord | undefined {
    for (const { waits } of this.days.values()) {
      const found = waits.findLast(wait => wait.agentId === agentId && wait.open && wait.end >= since);
      if (found) return found;
    }
  }
}

class StatsCell {
  private readonly unique = new Set<string>();
  private readonly time = zeroMs();
  private readonly counts = zeroCounts();
  private waitCount = 0;
  private longest = 0;
  private sessionCount = 0;
  private workerCount = 0;

  absorb({ ms, counts }: StatsPart): void {
    addMsTo(this.time, ms);
    addCountsTo(this.counts, counts);
  }

  present(key: string): void {
    if (this.unique.has(key)) return;
    this.unique.add(key);
    if (key.startsWith('m:')) this.sessionCount += 1;
    else if (key.startsWith('s:')) this.workerCount += 1;
  }

  addWait(elapsed: number): void {
    this.waitCount += 1;
    this.longest = Math.max(this.longest, elapsed);
  }

  finish(): StatsTotals {
    return {
      ms: roundMs(this.time),
      counts: { ...this.counts, costUSD: Math.round(this.counts.costUSD * 10_000) / 10_000 },
      sessions: this.sessionCount, subagents: this.workerCount,
      waits: this.waitCount, longestWaitMs: Math.round(this.longest),
    };
  }
}

class StatsMatrix {
  private readonly sections = new Map<string, StatsCell>();

  open(key: string): StatsCell {
    const current = this.sections.get(key);
    if (current) return current;
    const created = new StatsCell();
    this.sections.set(key, created);
    return created;
  }

  rows<T>(label: (id: string, totals: StatsTotals) => T): T[] {
    return Array.from(this.sections, ([id, cell]) => label(id, cell.finish()));
  }
}

const basename = (path: string): string => {
  const clean = path.replace(/[\\/]+$/, '');
  return clean.slice(Math.max(clean.lastIndexOf('/'), clean.lastIndexOf('\\')) + 1) || path;
};

function reportInputs(days: readonly DayData[], start: number, end: number) {
  const rooms = new Map<string, string>();
  const accounts = new Map<string, AccountMeta>();
  const bins = new Map<number, { data: HourBucket; stamp: number }>();
  const waits: WaitRecord[] = [];
  const firstSeen = new Map<string, Set<number>>();
  for (const day of days.slice().sort((a, b) => a.key.localeCompare(b.key))) {
    day.rooms.forEach((name, id) => rooms.set(id, name));
    day.accounts.forEach((meta, id) => accounts.set(id, meta));
    day.hours.forEach((data, t) => {
      if (withinReportDay(t, start, end)) bins.set(t, { data, stamp: day.updatedAt });
    });
    for (const wait of day.waits) {
      if (wait.end <= start || wait.start >= end || wait.end - wait.start < MIN_WAIT_MS) continue;
      const seen = firstSeen.get(wait.agentId);
      if (seen?.has(wait.start)) continue;
      if (seen) seen.add(wait.start);
      else firstSeen.set(wait.agentId, new Set([wait.start]));
      waits.push(wait);
    }
  }
  return { rooms, accounts, bins, waits };
}

const sortByTime = (status: TimedStatus) => (
  a: StatsTotals & { name: string }, b: StatsTotals & { name: string },
) => b.ms[status] - a.ms[status] || totalMs(b.ms) - totalMs(a.ms) || a.name.localeCompare(b.name);

export function queryDay(days: readonly DayData[], day: string, tz: string, now: number, opts: { top?: number } = {}): DayStats {
  const { start, end } = dayRange(day, tz);
  const input = reportInputs(days, start, end);
  const roomName = (id: string) => input.rooms.get(id) ?? basename(id);
  const report = new StatsCell();
  const projects = new StatsMatrix();
  const providers = new StatsMatrix();
  let stamp = 0;
  let wall = 0;

  for (const { data, stamp: observed } of input.bins.values()) {
    stamp = Math.max(stamp, observed);
    wall += data.waitWallMs;
    report.absorb(data);
    data.rooms.forEach((part, id) => projects.open(id).absorb(part));
    data.accounts.forEach((part, id) => providers.open(id).absorb(part));
    data.agents.forEach(([room, account], key) => {
      report.present(key);
      projects.open(room).present(key);
      providers.open(account).present(key);
    });
  }

  for (const wait of input.waits) {
    const duration = wait.end - wait.start;
    report.addWait(duration);
    projects.open(wait.roomId).addWait(duration);
    providers.open(wait.account).addWait(duration);
  }

  const hours: HourDayStats[] = [];
  for (const t of reportHourStarts(start, end)) {
    const data = input.bins.get(t)?.data;
    const rooms = Object.fromEntries(Array.from(data?.rooms ?? [], ([id, part]) => [id, roundMs(part.ms)]));
    hours.push({ t, hour: localHourOf(Math.max(t, start), tz), ms: data ? roundMs(data.ms) : zeroMs(), rooms });
  }

  const rooms = projects.rows<RoomDayStats>((id, totals) => ({ id, name: roomName(id), ...totals }));
  const accounts = providers.rows<AccountDayStats>((id, totals) => ({
    id, ...(input.accounts.get(id) ?? { name: id, short: '?', color: '#8b98b3' }), ...totals,
  }));
  const entries = input.waits
    .sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.start - b.start);
  const reading = (entry: typeof entries[number]): WaitDayStats => {
      const { agentId, agentName, roomId, account, start, end, reason, open } = entry;
      return { agentId, agentName, roomId, roomName: roomName(roomId), account, start, end, ms: end - start,
        ...(reason && { reason }), ...(open && now - end < 10_000 && { ongoing: true }) };
  };
  const waits = entries.slice(0, opts.top ?? TOP_WAITS).map(reading);
  const current = entries.find(entry => entry.open && now - entry.end < 10_000);

  return { day, tz, start, end, totals: { ...report.finish(), waitWallMs: Math.round(wall) },
    rooms: rooms.sort(sortByTime('waiting')), accounts: accounts.sort(sortByTime('working')),
    hours, waits, ...(current && { currentWait: reading(current) }), ...(stamp && { updatedAt: stamp }) };
}

export function daysFromHours(hours: Iterable<number>, tz: string): Set<string> {
  const keys = new Set<string>();
  for (const hour of hours) keys.add(dayKeyOf(hourCenter(hour), tz));
  return keys;
}

export function fileDaysCovering(from: number, to: number, zone: string): string[] {
  const first = dayKeyOf(from, zone);
  const last = dayKeyOf(Math.max(from, to - 1), zone);
  const result: string[] = [];
  const lastDate = Date.parse(last + 'T00:00:00Z');
  for (let cursor = Date.parse(first + 'T00:00:00Z'); cursor <= lastDate; cursor += DAY_MS) {
    const key = new Date(cursor).toISOString().slice(0, 10);
    if (key !== first && key !== last && parseDayKey(key)) {
      const { start, end } = dayRange(key, zone);
      if (start === end) continue;
    }
    result.push(key);
  }
  return result;
}

export interface StatsView {
  agents: readonly AgentInfo[];
  rooms: readonly { id: string; name: string }[];
  accounts: readonly { id: string; name: string; short: string; color: string }[];
}

export interface TrackerOptions {
  /** Start of observation (epoch ms): prompts prior to this (rereading of transcript in boot) do not count. */
  startedAt: number;
}

type UsageKey = keyof typeof JUMP_LIMITS;
type UsageTotals = Record<UsageKey, number>;
const usageKeys = Object.keys(JUMP_LIMITS) as UsageKey[];

const counters = (agent: AgentInfo, initial = true): UsageTotals =>
  Object.fromEntries(usageKeys.map(key => [key, initial ? numberOrZero(agent.stats[key]) : 0])) as UsageTotals;

const newTranscript = (totals: UsageTotals): boolean =>
  totals.toolCalls === 0 && totals.tokensIn === 0 && totals.tokensOut === 0;

function taskCount(agent: AgentInfo): number {
  return agent.tasks.filter(task => task.status === 'completed').length;
}

class SessionCounters {
  private high: UsageTotals;
  private sawCost: boolean;
  private completed: number;
  private readonly prompts = new Set<string>();

  constructor(readonly sessionId: string, agent: AgentInfo, private readonly importUntil: number, fresh: boolean) {
    this.high = counters(agent, !fresh);
    this.sawCost = fresh || agent.stats.costUSD !== undefined;
    this.completed = fresh ? 0 : taskCount(agent);
  }

  measure(agent: AgentInfo, at: number, gap: number, count: (key: CountKey, amount: number, timestamp: number) => void): void {
    const current = counters(agent);
    if (!this.sawCost && agent.stats.costUSD !== undefined) {
      this.high.costUSD = Math.max(this.high.costUSD, current.costUSD);
      this.sawCost = true;
    }

    const increment: Array<[UsageKey, number]> = [];
    for (const key of usageKeys) {
      const amount = current[key] - this.high[key];
      if (amount <= 0) continue;
      increment.push([key, amount]);
      this.high[key] = current[key];
    }
    const done = taskCount(agent);
    const tasks = done - this.completed;
    this.completed = done;
    const importing = at < this.importUntil || gap <= JUMP_WINDOW_MS
      && increment.some(([key, amount]) => amount > JUMP_LIMITS[key]);
    if (importing) return;
    for (const [key, amount] of increment) count(key, amount, at);
    if (tasks > 0) count('tasksDone', tasks, at);
  }

  addPrompts(agent: AgentInfo, startedAt: number, observedAt: number, count: (timestamp: number) => void): void {
    for (const event of agent.recent) {
      if (event.kind !== 'prompt' || event.at < startedAt || this.prompts.has(event.id)) continue;
      this.prompts.add(event.id);
      if (this.prompts.size > 64) this.prompts.delete(this.prompts.values().next().value!);
      count(Math.min(event.at, observedAt));
    }
  }
}

interface Observation {
  seen: number;
  status: AgentStatus;
  usage: SessionCounters;
  openWait?: WaitRecord;
}

/**
 * Compare office observations, not the age of the transcript. The book receives
 * the resulting durations and counts, while the tracker retains only per-agent
 * high-water marks and open waits.
 */
export class StatsTracker {
  private readonly observations = new Map<string, Observation>();
  private sampledAt: number | undefined;
  readonly startedAt: number;

  constructor(readonly book: StatsBook, options: TrackerOptions) {
    this.startedAt = options.startedAt;
  }

  get size(): number {
    return this.observations.size;
  }

  observe(view: StatsView, now: number): void {
    const delta = this.sampledAt === undefined ? Infinity : now - this.sampledAt;
    this.sampledAt = now;
    const labels = new Map(view.rooms.map(room => [room.id, room.name]));
    const accounts = new Map(view.accounts.map(({ id, name, short, color }) => [id, { name, short, color }]));
    const active = new Set<string>();
    const waits: Array<[number, number]> = [];

    for (const agent of view.agents) {
      const accountMeta = accounts.get(agent.account);
      const ref: AgentRef = {
        key: agent.kind === 'main' ? 'm:' + agent.sessionId : 's:' + agent.id,
        room: agent.roomId,
        roomName: labels.get(agent.roomId) ?? basename(agent.roomId),
        account: agent.account,
        ...(accountMeta && { accountMeta }),
      };
      active.add(agent.id);
      const state = this.observations.get(agent.id);
      const write = (key: CountKey, amount: number, timestamp: number) => this.book.addCount(ref, key, amount, timestamp);
      if (!state) {
        const fresh = agent.startedAt >= this.startedAt && (agent.kind === 'sub' || newTranscript(counters(agent)));
        const settle = Math.max(now + SETTLE_MS, this.startedAt + BOOT_SETTLE_MS);
        const usage = new SessionCounters(agent.sessionId, agent, fresh ? -Infinity : settle, fresh);
        this.observations.set(agent.id, { seen: now, status: agent.status, usage });
        if (fresh || isTimedStatus(agent.status)) this.book.markPresent(ref, now);
        usage.addPrompts(agent, this.startedAt, now, at => write('prompts', 1, at));
        usage.measure(agent, now, 0, write);
        continue;
      }

      this.sampleTime(state, agent, ref, now, waits);
      if (state.usage.sessionId !== agent.sessionId) {
        const fresh = newTranscript(counters(agent));
        state.usage = new SessionCounters(agent.sessionId, agent, fresh ? -Infinity : now + SETTLE_MS, fresh);
        state.usage.addPrompts(agent, this.startedAt, now, at => write('prompts', 1, at));
      } else {
        state.usage.addPrompts(agent, this.startedAt, now, at => write('prompts', 1, at));
        state.usage.measure(agent, now, delta, write);
      }
    }

    for (const [id, state] of this.observations) {
      if (active.has(id)) continue;
      const absent = now - state.seen;
      if (absent > MAX_GAP_MS) this.finishWait(state);
      if (absent > KEEP_GONE_MS) this.observations.delete(id);
    }
    for (const [from, to] of mergeIntervals(waits)) this.book.addWaitWall(from, to);
  }

  private sampleTime(
    state: Observation, agent: AgentInfo, ref: AgentRef, now: number, waits: Array<[number, number]>,
  ): void {
    const { seen, status } = state;
    state.seen = now;
    state.status = agent.status;
    if (now - seen > MAX_GAP_MS) {
      this.finishWait(state);
    } else if (now > seen) {
      const boundary = agent.statusSince;
      if (agent.status !== status && seen < boundary && boundary < now) {
        this.writeSpan(state, agent, ref, status, seen, boundary, waits);
        this.writeSpan(state, agent, ref, agent.status, boundary, now, waits);
      } else {
        this.writeSpan(state, agent, ref, agent.status, seen, now, waits);
      }
    }
  }

  private writeSpan(
    state: Observation, agent: AgentInfo, ref: AgentRef, status: AgentStatus,
    from: number, to: number, waits: Array<[number, number]>,
  ): void {
    if (isTimedStatus(status)) this.book.addTime(ref, status, from, to);
    if (status !== 'waiting') {
      this.finishWait(state);
      return;
    }

    waits.push([from, to]);
    if (state.openWait && from > state.openWait.end + WAIT_JOIN_MS) this.finishWait(state);
    const current = state.openWait ?? this.book.findOpenWait(agent.id, from - MAX_GAP_MS);
    if (current) {
      current.end = to;
      this.book.touchWait(current);
      state.openWait = current;
    } else {
      const next: WaitRecord = {
        agentId: agent.id, agentName: agent.name, roomId: agent.roomId, account: agent.account,
        start: from, end: to, open: true, ...(agent.waitingFor && { reason: agent.waitingFor }),
      };
      this.book.addWait(next);
      state.openWait = next;
    }
  }

  private finishWait(state: Observation): void {
    const recorded = state.openWait;
    if (recorded === undefined) return;
    delete state.openWait;
    delete recorded.open;
    if (recorded.end - recorded.start >= MIN_WAIT_MS) this.book.touchWait(recorded);
    else this.book.removeWait(recorded);
  }
}
