// BitBuddies' client-side reader and writer for version 1 office recordings.
// File names use the machine's calendar. Wire records remain newline-delimited JSON
// with the recording fields only. Session transcripts and command arguments stay out.
import type { AppearanceParts } from './appearance';
import type { AccountInfo, AccountUsage, Activity, ActivityKind, AgentInfo, AgentKind, AgentStatus, OfficeSnapshot, Provider, RoomInfo, ShellJob } from './types';

export const TIMELINE_VERSION = 1;

export interface TimelineActivity {
  kind: ActivityKind;
  icon: string;
  text: string;
  at: number;
  tool?: string;
  error?: true;
}

/** The recording stores a shell caption but never the command arguments. */
export interface TimelineShell {
  id: string;
  label: string;
  startedAt: number;
  background: boolean;
  kind: 'shell' | 'monitor';
}

export interface TimelineAgent {
  id: string;
  kind: AgentKind;
  /** Older keyframes omit this for Claude sessions. */
  provider?: Provider;
  parentId?: string;
  roomId: string;
  name: string;
  look: 'f' | 'm';
  role: string;
  account: string;
  status: AgentStatus;
  statusSince: number;
  startedAt: number;
  waitingFor?: string;
  activity?: TimelineActivity;
  seed: number;
  appearanceSeed?: number;
  /** Per-part overrides layered on top of the seeded portrait. */
  parts?: AppearanceParts;
  background?: true;
  title?: string;
  shells?: TimelineShell[];
  /** Marks synthetic activity so the replay view can exclude it. */
  demo?: true;
}

export interface TimelineRoom {
  id: string;
  name: string;
  path: string;
  slot: number;
  seed: number;
  createdAt: number;
  demo?: true;
}

/** Replay includes only the account badge and quota fields needed by the scene. */
export interface TimelineAccount {
  id: string;
  /** In recordings made before provider tagging, the account belongs to Claude. */
  provider?: Provider;
  short: string;
  name: string;
  color: string;
  plan?: string;
  sessions: number;
  usage?: Pick<AccountUsage, 'fiveHour' | 'sevenDay' | 'source' | 'noQuota'>;
  usageStatus: AccountInfo['usageStatus'];
  demo?: true;
}

export interface TimelineKeyframe {
  t: 'k';
  at: number;
  v: number;
  /** Interval between existing keyframes (ms). */
  every: number;
  /** First log after the server goes up. */
  boot?: true;
  rooms: TimelineRoom[];
  agents: TimelineAgent[];
  accounts: TimelineAccount[];
}

/** Missing keys leave the previous value alone. A null value clears the field. */
export type TimelinePatch<T> = { [K in keyof T]?: T[K] | null };

/** Rows use the recorded ID. A new ID carries a complete record and a removed ID carries null. */
export interface TimelineChanges {
  rooms?: [string, TimelineRoom | null][];
  agents?: [string, TimelinePatch<TimelineAgent> | null][];
  accounts?: [string, TimelineAccount | null][];
}

export interface TimelineDelta extends TimelineChanges {
  t: 'd';
  at: number;
}

export interface TimelineEnd {
  t: 'end';
  at: number;
  /** 'limit' = the day reached the size limit and the recording stopped until the turn. */
  reason?: 'stop' | 'limit';
}

export type TimelineRecord = TimelineKeyframe | TimelineDelta | TimelineEnd;

/** Complete state in an instant (what a keyframe describes). */
export interface TimelineFrame {
  rooms: Map<string, TimelineRoom>;
  agents: Map<string, TimelineAgent>;
  accounts: Map<string, TimelineAccount>;
}
const calendar = (at: number) => {
  const date = new Date(at);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()];
};

export function dayKey(at: number): string {
  return calendar(at).map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-');
}

const dateFromKey = (key: string, hour: number, days = 0): Date => {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day + days, hour);
};

export function isDayKey(key: unknown): key is string {
  if (typeof key !== 'string' || !/^[2-9]\d{3}-\d\d-\d\d$/.test(key)) return false;
  const [year, month, day] = key.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10) === key;
}

export const dayStart = (key: string): number => dateFromKey(key, 0).getTime();
export const shiftDay = (key: string, days: number): string => dayKey(dateFromKey(key, 12, days).getTime());

const agentKeys = [
  'id', 'kind', 'roomId', 'name', 'look', 'role', 'account', 'status', 'statusSince',
  'startedAt', 'seed', 'appearanceSeed', 'provider', 'parentId', 'waitingFor', 'background',
] as const;
const roomKeys = ['id', 'name', 'path', 'slot', 'seed', 'createdAt'] as const;
const accountKeys = ['id', 'short', 'name', 'color', 'sessions', 'usageStatus', 'provider', 'plan'] as const;
const activityKeys = ['kind', 'icon', 'at', 'tool', 'error'] as const;
const shellKeys = ['id', 'startedAt', 'background', 'kind'] as const;

function select<T extends object, K extends keyof T>(source: T, keys: readonly K[]): Pick<T, K> {
  const out = {} as Pick<T, K>;
  for (const key of keys) {
    if (source[key] !== undefined) out[key] = source[key];
  }
  return out;
}

const shorten = (text: string, limit: number) =>
  text.length <= limit ? text : text.slice(0, limit - 1) + '…';

export function compactActivity(activity: Activity): TimelineActivity {
  const { error, ...data } = select(activity, activityKeys);
  return { ...data, text: shorten(activity.text, 120), ...(error ? { error: true } : {}) };
}

export function compactShell(job: ShellJob): TimelineShell {
  return { ...select(job, shellKeys), label: shorten(job.label, 120) };
}

function copyUsage(usage: NonNullable<TimelineAccount['usage']>): NonNullable<TimelineAccount['usage']> {
  const { source, noQuota, fiveHour, sevenDay } = usage;
  return { source, ...(noQuota ? { noQuota: true } : {}),
    ...(fiveHour && { fiveHour: { ...fiveHour } }), ...(sevenDay && { sevenDay: { ...sevenDay } }) };
}

export function compactAgent(agent: AgentInfo, demo = false): TimelineAgent {
  const { background, ...identity } = select(agent, agentKeys);
  return {
    ...identity,
    ...(background ? { background: true } : {}),
    ...(agent.parts && Object.keys(agent.parts).length > 0 && { parts: { ...agent.parts } }),
    ...(agent.title && { title: shorten(agent.title, 160) }),
    ...(agent.activity && { activity: compactActivity(agent.activity) }),
    ...(agent.shells?.length && { shells: agent.shells.map(compactShell) }),
    ...(demo ? { demo: true } : {}),
  };
}

export function compactRoom(room: RoomInfo, demo = false): TimelineRoom {
  return { ...select(room, roomKeys), ...(demo ? { demo: true } : {}) };
}

export function compactAccount(account: AccountInfo, demo = false): TimelineAccount {
  return { ...select(account, accountKeys), ...(account.usage && { usage: copyUsage(account.usage) }),
    ...(demo ? { demo: true } : {}) };
}

function index<T extends { id: string }, U = T>(rows: Iterable<T>, convert: (row: T) => U): Map<string, U> {
  const table = new Map<string, U>();
  for (const row of rows) table.set(row.id, convert(row));
  return table;
}

export const isDemoId = (id: string): boolean => id.startsWith('demo:');

export function compactSnapshot(snap: OfficeSnapshot, isDemo: (id: string) => boolean = isDemoId): TimelineFrame {
  return {
    agents: index(snap.agents, row => compactAgent(row, isDemo(row.id))),
    accounts: index(snap.accounts, row => compactAccount(row, isDemo(row.id))),
    rooms: index(snap.rooms, row => compactRoom(row, isDemo(row.id))),
  };
}

export function keyframeOf(frame: TimelineFrame, at: number, every: number, boot = false): TimelineKeyframe {
  return { t: 'k', at, v: TIMELINE_VERSION, every, ...(boot ? { boot: true } : {}),
    rooms: Array.from(frame.rooms.values()), agents: Array.from(frame.agents.values()),
    accounts: Array.from(frame.accounts.values()) };
}

export function frameOf(record: TimelineKeyframe): TimelineFrame {
  return { rooms: index(record.rooms, row => row), agents: index(record.agents, row => row),
    accounts: index(record.accounts, row => row) };
}

export function emptyFrame(): TimelineFrame {
  return { rooms: new Map(), agents: new Map(), accounts: new Map() };
}

type Fields = Record<string, unknown>;
const fields = (value: unknown): Fields | undefined =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Fields : undefined;

function equivalent(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length
      && left.every((element, index) => equivalent(element, right[index]));
  }
  const a = fields(left);
  const b = fields(right);
  if (!a || !b) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every(key => Object.prototype.hasOwnProperty.call(b, key) && equivalent(a[key], b[key]));
}

type Mutation<T> = [id: string, value: T | null];

function diffTable<T, P>(
  earlier: ReadonlyMap<string, T>, later: ReadonlyMap<string, T>, edit: (old: T, row: T) => P | undefined,
  create: (row: T) => P,
): Mutation<P>[] {
  const batch: Mutation<P>[] = [];
  for (const [id, row] of later) {
    const old = earlier.get(id);
    const change = old === undefined ? create(row) : edit(old, row);
    if (change !== undefined) batch.push([id, change]);
  }
  for (const id of earlier.keys()) if (!later.has(id)) batch.push([id, null]);
  return batch;
}

const whole = <T>(old: T, row: T) => equivalent(old, row) ? undefined : row;

function agentEdit(old: TimelineAgent, row: TimelineAgent): TimelinePatch<TimelineAgent> | undefined {
  const previous = fields(old)!;
  const current = fields(row)!;
  const updates = new Map<string, unknown>();
  for (const [key, value] of Object.entries(current)) {
    if (!equivalent(previous[key], value)) updates.set(key, value);
  }
  for (const key of Object.keys(previous)) {
    if (!Object.prototype.hasOwnProperty.call(current, key)) updates.set(key, null);
  }
  return updates.size ? Object.fromEntries(updates) : undefined;
}

export function diffFrames(prev: TimelineFrame, next: TimelineFrame): TimelineChanges | null {
  const rooms = diffTable(prev.rooms, next.rooms, whole, row => row);
  const agents = diffTable(prev.agents, next.agents, agentEdit, row => row);
  const accounts = diffTable(prev.accounts, next.accounts, whole, row => row);
  if (!rooms.length && !agents.length && !accounts.length) return null;
  return { ...(rooms.length && { rooms }), ...(agents.length && { agents }), ...(accounts.length && { accounts }) };
}

const persistedAgentFields = new Set<string>([...agentKeys, 'parts', 'title', 'activity', 'shells', 'demo']);
const hasIdentity = (row: TimelinePatch<TimelineAgent>): boolean =>
  typeof row.id === 'string' && typeof row.name === 'string' && typeof row.roomId === 'string'
  && typeof row.status === 'string' && typeof row.seed === 'number';

function updateTable<T, P>(
  table: Map<string, T>, mutations: readonly Mutation<P>[] | undefined, edit: (old: T | undefined, patch: P) => T | undefined,
): void {
  if (!mutations) return;
  for (const [id, patch] of mutations) {
    if (patch === null) {
      table.delete(id);
    } else {
      const row = edit(table.get(id), patch);
      if (row !== undefined) table.set(id, row);
    }
  }
}

export function applyChanges(frame: TimelineFrame, changes: TimelineChanges): void {
  updateTable(frame.rooms, changes.rooms, (_old, row) => row);
  updateTable(frame.accounts, changes.accounts, (_old, row) => row);
  updateTable(frame.agents, changes.agents, (old, patch) => {
    if (!old && !hasIdentity(patch)) return undefined;
    const merged = new Map(Object.entries(old ?? {}));
    for (const [key, value] of Object.entries(patch)) {
      if (!persistedAgentFields.has(key)) continue;
      if (value === null) merged.delete(key);
      else merged.set(key, value);
    }
    return Object.fromEntries(merged) as unknown as TimelineAgent;
  });
}

const hasId = (value: unknown): boolean => typeof fields(value)?.id === 'string';
const keyframeRows = (value: unknown): boolean => Array.isArray(value) && value.every(hasId);
const validBatch = (value: unknown, allowPartial = false): boolean => value === undefined
  || (Array.isArray(value) && value.every(row => Array.isArray(row) && row.length === 2
    && typeof row[0] === 'string' && (row[1] === null || (allowPartial ? !!fields(row[1]) : hasId(row[1])))));

function isRecord(value: unknown): value is TimelineRecord {
  const row = fields(value);
  if (!row || typeof row.at !== 'number' || !Number.isFinite(row.at)) return false;
  switch (row.t) {
    case 'k': return typeof row.every === 'number' && keyframeRows(row.rooms)
      && keyframeRows(row.agents) && keyframeRows(row.accounts);
    case 'd': return validBatch(row.rooms) && validBatch(row.accounts) && validBatch(row.agents, true);
    default: return row.t === 'end';
  }
}

export function parseTimeline(text: string): TimelineRecord[] {
  const records: TimelineRecord[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let candidate: unknown;
    try { candidate = JSON.parse(line); } catch { continue; }
    if (!isRecord(candidate)) continue;
    const previous = records.at(-1)?.at ?? -Infinity;
    records.push(candidate.at < previous ? { ...candidate, at: previous } : candidate);
  }
  return records;
}

export function activityId(agent: string, event: Pick<TimelineActivity, 'at' | 'kind'>): string {
  return ['tl', agent, event.at, event.kind].join(':');
}

export function toActivity(agent: string, event: TimelineActivity): Activity {
  return { ...select(event, activityKeys), text: event.text, id: activityId(agent, event) };
}

export function toAgentInfo(row: TimelineAgent, recent?: Activity[]): AgentInfo {
  const activity = row.activity && toActivity(row.id, row.activity);
  return {
    ...select(row, agentKeys),
    ...select(row, ['title']),
    sessionId: row.id,
    tasks: [],
    recent: recent?.length ? Array.from(recent) : activity ? [activity] : [],
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    lastEventAt: Math.max(row.statusSince, activity?.at ?? 0),
    ...(activity && { activity }),
    ...(row.parts && { parts: { ...row.parts } }),
    ...(row.shells?.length && { shells: row.shells.map(job => ({ ...job })) }),
  };
}

export const toRoomInfo = (row: TimelineRoom): RoomInfo => select(row, roomKeys);

export function toAccountInfo(row: TimelineAccount, at: number): AccountInfo {
  return { ...select(row, accountKeys), configDir: '',
    ...(row.usage && { usage: { ...copyUsage(row.usage), fetchedAt: at } }) };
}
