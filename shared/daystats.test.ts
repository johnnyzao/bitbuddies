import { describe, expect, it } from 'vitest';
import type { Activity, AgentInfo, TaskItem } from './types';
import {
  addDays, dayKeyOf, dayRange, dayStart, fileDaysCovering, isValidTimeZone,
  mergeIntervals, parseDayFile, parseDayKey, queryDay, reportHourStarts, withinReportDay,
  StatsBook, StatsTracker, MAX_GAP_MS, MAX_WAITS_PER_DAY, MIN_WAIT_MS, SETTLE_MS,
  type StatsView,
} from './daystats';
import { seedDemoHistory } from './demo/daystats';
import { DEMO_PROJECT_NAMES } from './demo/simulator';

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const instant = (text: string) => Date.parse(text);
const day = '2026-10-08';
const base = instant(day + 'T10:00:00Z');

type ActorPatch = Omit<Partial<AgentInfo>, 'stats'> & { stats?: Partial<AgentInfo['stats']> };

function actor(id = 'desk', { stats, ...patch }: ActorPatch = {}): AgentInfo {
  return {
    id, sessionId: 'transcript-' + id, kind: 'main', name: id, role: 'Main agent',
    roomId: '/office/store', account: '.first', look: 'f', seed: 912,
    status: 'working', startedAt: base - 2 * HOUR, statusSince: base - MINUTE, lastEventAt: base,
    recent: [], tasks: [], stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0, ...stats }, ...patch,
  };
}

const rooms = [{ id: '/office/store', name: 'Store' }, { id: '/office/api', name: 'API' }];
const accounts = [
  { id: '.first', name: 'Studio', short: 'S', color: '#afb5ed' },
  { id: '.second', name: 'Work', short: 'W', color: '#8065c0' },
];

class Shift {
  readonly book: StatsBook;
  readonly meter: StatsTracker;

  constructor(startedAt = base - HOUR, zone = 'UTC') {
    this.book = new StatsBook(at => dayKeyOf(at, zone));
    this.meter = new StatsTracker(this.book, { startedAt });
  }

  sample(offset: number, ...agents: AgentInfo[]): this {
    return this.absolute(base + offset, ...agents);
  }

  absolute(at: number, ...agents: AgentInfo[]): this {
    this.meter.observe({ agents, rooms, accounts }, at);
    return this;
  }

  read(key = day, zone = 'UTC', at = base + HOUR) {
    return queryDay(this.book.list(), key, zone, at);
  }
}

const prompt = (id: string, offset: number): Activity => ({
  id, kind: 'prompt', at: base + offset, icon: '>', text: 'Start a task',
});

it('reports the existing hourly totals for each project without mixing simultaneous agents', () => {
  const first = actor('first');
  const second = actor('second', { roomId: '/office/api' });
  const stats = new Shift(base).sample(0, first, second).sample(5 * SECOND, first, second).read();
  const bucket = stats.hours.find(hour => hour.t === base)!;
  expect(bucket.rooms?.[first.roomId].working).toBe(5 * SECOND);
  expect(bucket.rooms?.[second.roomId].working).toBe(5 * SECOND);
  expect(bucket.ms.working).toBe(10 * SECOND);
});

describe('civil dates for the office reports', () => {
  it.each(['2026-02-30', '2025-02-29', '2026-13-01', '2026-1-08', ' 2026-10-08', '2026-10-08 ', '2026/10/08', '20261008', '', '1969-12-31'])(
    'rejects malformed or out-of-range day %j', value => { expect(parseDayKey(value)).toBeNull(); },
  );

  it('accepts leap dates and keeps previous and next days in the local calendar', () => {
    expect(parseDayKey('2024-02-29')).toEqual({ y: 2024, m: 2, d: 29 });
    expect(parseDayKey(day)).toEqual({ y: 2026, m: 10, d: 8 });
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
  });

  it.each(['UTC', 'Europe/Lisbon', 'America/Sao_Paulo'])('accepts the time zone %s', zone => {
    expect(isValidTimeZone(zone)).toBe(true);
  });

  it.each(['', 'Marte/Olimpo', '../etc/passwd', 'America/Sao_Paulo; invalid', 'z'.repeat(80)])('rejects invalid time zone %j', zone => {
    expect(isValidTimeZone(zone)).toBe(false);
  });

  it('uses the observer time zone and the actual duration of a civil day', () => {
    expect(dayStart(day, 'UTC')).toBe(instant(day + 'T00:00Z'));
    const brazilStart = instant(day + 'T03:00Z');
    expect(dayKeyOf(brazilStart - 1, 'America/Sao_Paulo')).toBe('2026-10-07');
    expect(dayStart(day, 'America/Sao_Paulo')).toBe(brazilStart);
    const lisbon = dayRange('2026-03-29', 'Europe/Lisbon');
    expect(lisbon.end - lisbon.start).toBe(23 * HOUR);
  });

  it.each([
    ['Australia/Adelaide', '2026-10-04', 23],
    ['America/St_Johns', '2026-11-01', 25],
    ['Asia/Kathmandu', '2026-10-08', 24],
    ['Pacific/Apia', '2011-12-30', 0],
  ] as const)('enumerates the UTC buckets of %s on %s', (zone, date, count) => {
    const { start, end } = dayRange(date, zone);
    const starts = [...reportHourStarts(start, end)];
    expect(starts).toHaveLength(count);
    const expected = Array.from({ length: 28 }, (_, index) => (Math.floor(start / HOUR) + index - 1) * HOUR)
      .filter(bucket => withinReportDay(bucket, start, end));
    expect(starts).toEqual(expected);
    expect(queryDay([], date, zone, end).hours.map(hour => hour.t)).toEqual(expected);
  });

  it('opens at the first available instant after a missing midnight or day', () => {
    expect(dayStart('2018-11-04', 'America/Sao_Paulo')).toBe(instant('2018-11-04T03:00Z'));
    const transition = instant('2011-12-30T10:00Z');
    expect(dayRange('2011-12-30', 'Pacific/Apia')).toEqual({ start: transition, end: transition });
  });

  it('looks up the correct backing files before the epoch and across a skipped date', () => {
    expect(fileDaysCovering(-HOUR, HOUR, 'UTC')).toEqual(['1969-12-31', '1970-01-01']);
    expect(fileDaysCovering(instant('2011-12-29T11:00Z'), instant('2011-12-31T11:00Z'), 'Pacific/Apia'))
      .toEqual(['2011-12-29', '2011-12-31', '2012-01-01']);
  });

  it('unions touching and overlapping time spans but ignores zero-width spans', () => {
    expect(mergeIntervals([[7, 9], [4, 8], [11, 12], [12, 14], [18, 18]])).toEqual([[4, 9], [11, 14]]);
  });
});

describe('time credited to the office', () => {
  it('splits time between reports at the transition timestamp', () => {
    const shift = new Shift();
    const rows = [
      [0, 'working', -90], [60, 'working', -90],
      [120, 'waiting', 90], [180, 'waiting', 90],
      [240, 'idle', 200], [260, 'shell', 250],
    ] as const;
    for (const [t, status, changed] of rows) {
      shift.sample(t * SECOND, actor('Audrey', {
        status, statusSince: base + changed * SECOND, ...(t === 120 ? { waitingFor: 'approval' } : {}),
      }));
    }
    const result = shift.read();
    expect(result.totals).toMatchObject({
      sessions: 1, ms: { working: 90_000, waiting: 110_000, idle: 50_000, shell: 10_000 },
      waitWallMs: 110_000, waits: 1, longestWaitMs: 110_000,
    });
    expect(result.waits[0]).toMatchObject({
      agentId: 'Audrey', agentName: 'Audrey', roomName: 'Store', start: base + 90_000, end: base + 200_000, reason: 'approval',
    });
    expect(result.hours).toHaveLength(24);
    expect(result.hours[10]).toMatchObject({ hour: 10, ms: { working: 90_000, waiting: 110_000 } });
    expect(result.rooms.map(room => room.name)).toEqual(['Store']);
    expect(result.accounts[0]).toMatchObject({ ...accounts[0], sessions: 1 });
  });

  it('ends a turn at the offline timestamp and does not fill a disconnected interval', () => {
    const shift = new Shift()
      .sample(0, actor('previous'))
      .sample(30_000, actor('previous', { status: 'offline', statusSince: base + 10_000 }))
      .sample(31_000, actor('next', { status: 'idle' }))
      .sample(31_000 + MAX_GAP_MS + SECOND, actor('next', { status: 'idle' }));
    expect(shift.read().totals.ms).toEqual({ idle: 0, shell: 0, waiting: 0, working: 10_000 });
  });

  it('reports the union of simultaneous waits and separate project totals', () => {
    const waiting = (id: string, slot: number) => actor(id, { status: 'waiting', statusSince: base, roomId: rooms[slot].id, account: accounts[slot].id });
    const trace = [waiting('left', 0), waiting('right', 1)];
    const shift = new Shift();
    for (const offset of [0, MINUTE, 2 * MINUTE]) shift.sample(offset, ...trace);
    const result = shift.read();
    expect(result.totals).toMatchObject({ ms: { waiting: 4 * MINUTE }, waitWallMs: 2 * MINUTE, waits: 2 });
    expect(result.rooms.map(room => [room.name, room.ms.waiting])).toEqual([['API', 2 * MINUTE], ['Store', 2 * MINUTE]]);
    expect(result.accounts.map(account => account.id).sort()).toEqual(['.first', '.second']);
  });

  it('credits a momentary request without adding it to the waiting list', () => {
    const shift = new Shift().sample(0, actor())
      .sample(60_000, actor('desk', { status: 'waiting', statusSince: base + 59_000 }))
      .sample(61_000, actor('desk', { statusSince: base + 60_500 }));
    const result = shift.read();
    expect(result.totals.ms.waiting).toBeGreaterThan(0);
    expect(result.totals.ms.waiting).toBeLessThan(MIN_WAIT_MS);
    expect(result.totals.waits).toBe(0);
    expect(result.waits).toHaveLength(0);
  });

  it('resumes a briefly missing agent without losing its tool baseline or its existing wait', () => {
    const initial = actor('desk', { status: 'waiting', statusSince: base, stats: { toolCalls: 10, tokensIn: 10_000 } });
    const shift = new Shift().sample(0, initial).sample(30_000, initial).sample(31_000).sample(60_000)
      .sample(90_000, actor('desk', { statusSince: base + 80_000, stats: { toolCalls: 15, tokensIn: 15_000 } }));
    const result = shift.read();
    expect(result.totals).toMatchObject({ counts: { toolCalls: 5, tokensIn: 5_000 }, waits: 1 });
    expect(result.waits[0].end).toBe(base + 80_000);
    expect(shift.meter.size).toBe(1);
  });

  it('closes a wait across a long interruption and starts the next observation separately', () => {
    const away = actor('desk', { status: 'waiting', statusSince: base });
    const resumes = 32_000 + MAX_GAP_MS;
    const shift = new Shift().sample(0, away).sample(30_000, away).sample(31_000).sample(resumes - SECOND)
      .sample(resumes, away).sample(resumes + 10_000, away);
    const result = shift.read();
    expect(result.totals.ms.waiting).toBe(40_000);
    expect(result.waits.map(wait => wait.ms)).toEqual([30_000, 10_000]);
  });

  it('allocates minutes to adjacent files while preserving the original wait across midnight', () => {
    const midnight = instant('2026-10-09T00:00Z');
    const before = midnight - 30_000, after = midnight + 30_000;
    const agent = actor('later', { status: 'waiting', statusSince: midnight - 5 * MINUTE });
    const shift = new Shift().absolute(before, agent).absolute(after, agent);
    const days = [day, '2026-10-09'];
    expect(shift.book.list().map(book => book.key).sort()).toEqual(days);
    days.forEach((key, index) => {
      const report = shift.read(key, 'UTC', after);
      expect(report.totals.ms.waiting).toBe(30_000);
      expect(report.hours[index ? 0 : 23].ms.waiting).toBe(30_000);
      expect(report.waits[0].ms).toBe(MINUTE);
    });
    expect(shift.read(days[1], 'UTC', after).waits[0]).toMatchObject({ start: before, end: after, ongoing: true });
  });

  it('re-aggregates hour buckets without changing the amount of time credited', () => {
    const starts = instant(day + 'T02:00Z');
    const shift = new Shift();
    for (let minute = 0; minute <= 10; minute++) shift.absolute(starts + minute * MINUTE, actor('desk', { statusSince: starts - MINUTE }));
    const samples = [[day, 'UTC', 2], ['2026-10-07', 'America/Sao_Paulo', 23]] as const;
    for (const [key, zone, hour] of samples) {
      const report = shift.read(key, zone, starts + HOUR);
      expect(report.totals.ms.working).toBe(10 * MINUTE);
      expect(report.hours[hour].ms.working).toBe(10 * MINUTE);
    }
    expect(shift.read(day, 'America/Sao_Paulo', starts + HOUR).totals.ms.working).toBe(0);
  });
});

describe('counted work', () => {
  it('does not count the preexisting transcript or an implausible reread as new work', () => {
    const shift = new Shift();
    const offsets = [0, 10_000, SETTLE_MS + 10_000, SETTLE_MS + 11_000, SETTLE_MS + 12_000, SETTLE_MS + 13_000, SETTLE_MS + 14_000, SETTLE_MS + 15_000];
    const totals = [[100, 1_000_000], [150, 1_500_000], [152, 1_550_000], [20, 200_000], [152, 1_550_000], [155, 1_560_000], [300, 9_000_000], [301, 9_001_000]];
    totals.forEach(([toolCalls, tokensIn], index) => shift.sample(offsets[index], actor('desk', { stats: { toolCalls, tokensIn, tokensOut: tokensIn / 100 } })));
    expect(shift.read().totals.counts).toMatchObject({ toolCalls: 6, tokensIn: 61_000, tokensOut: 610 });
  });

  it('baselines a cost on first report and counts completed tasks only within the same list', () => {
    const shift = new Shift();
    const rows = [[0, undefined, 1, 3], [SETTLE_MS + 1000, 5, 1, 3], [SETTLE_MS + 2000, 5.5, 2, 3],
      [SETTLE_MS + 3000, 5.5, 0, 4], [SETTLE_MS + 4000, 5.75, 1, 4]] as const;
    for (const [offset, costUSD, completed, length] of rows) {
      const tasks = Array.from({ length }, (_, i): TaskItem => ({ id: 'todo-' + i, title: 'Task ' + i, status: i < completed ? 'completed' : 'pending' }));
      shift.sample(offset, actor('desk', { tasks, stats: { toolCalls: 0, costUSD } }));
    }
    expect(shift.read().totals.counts).toMatchObject({ costUSD: .75, tasksDone: 2 });
  });

  it('counts new sessions and children from their first observations', () => {
    const leader = actor('leader'), child = actor('child', {
      kind: 'sub', parentId: 'leader', startedAt: base + 5_000, stats: { toolCalls: 3, tokensIn: 20_000, tokensOut: 300 },
    });
    const newcomer = actor('newcomer', { startedAt: base + 4_000 });
    const shift = new Shift().sample(0, leader).sample(6_000, leader, child, newcomer)
      .sample(7_000, { ...newcomer, stats: { ...newcomer.stats, toolCalls: 2, tokensIn: 9_000, tokensOut: 100 } });
    expect(shift.read().totals).toMatchObject({ sessions: 2, subagents: 1, counts: { toolCalls: 5, tokensIn: 29_000 } });
  });

  it('starts fresh after an empty reset and re-baselines a resumed transcript with history', () => {
    const observations = [
      [0, 'old', 50], [SETTLE_MS + 1_000, 'old', 52], [SETTLE_MS + 2_000, 'fresh', 0],
      [SETTLE_MS + 3_000, 'fresh', 4], [SETTLE_MS + 4_000, 'reopened', 40],
      [SETTLE_MS + 5_000, 'reopened', 41], [2 * SETTLE_MS + 10_000, 'reopened', 43],
    ] as const;
    const shift = new Shift();
    for (const [offset, sessionId, toolCalls] of observations) shift.sample(offset, actor('desk', { sessionId, stats: { toolCalls } }));
    expect(shift.read().totals).toMatchObject({ sessions: 3, counts: { toolCalls: 8 } });
  });

  it('deduplicates prompts, including the first observation of a changed transcript', () => {
    const first = [prompt('before-start', -MINUTE), prompt('ask', 2_000)];
    const next = [...first, prompt('follow-up', 4_000)];
    const shift = new Shift(base).sample(3_000, actor('desk', { recent: first }))
      .sample(5_000, actor('desk', { recent: next })).sample(6_000, actor('desk', { recent: next }));
    expect(shift.read().totals.counts.prompts).toBe(2);

    const reset = new Shift(base).sample(0, actor('desk'));
    const replacement = actor('desk', { sessionId: 'replacement', recent: [prompt('new', 1000)] });
    reset.sample(2_000, replacement).sample(3_000, replacement);
    expect(reset.read().totals.counts.prompts).toBe(1);
  });
});

describe('the wait log and stored summaries', () => {
  it.each([false, true])('bounds the log and distinguishes retained waits when open is %s', open => {
    const shift = new Shift();
    const dayLog = shift.book.day(day);
    for (let i = 0; i < MAX_WAITS_PER_DAY + 17; i++) {
      shift.book.addWait({ agentId: 'desk-' + i, agentName: 'Desk', roomId: rooms[0].id,
        account: accounts[0].id, start: base + i, end: base + 2_000 + 2 * i, open });
    }
    shift.book.addWait({ agentId: 'tiny', agentName: 'Desk', roomId: rooms[0].id, account: accounts[0].id, start: base, end: base + 1, open });
    const retained = new Set(dayLog.waits.map(item => item.agentId));
    expect(retained.size).toBe(MAX_WAITS_PER_DAY);
    expect(retained.has('desk-0')).toBe(false);
    expect(retained.has('tiny')).toBe(!open);
    expect(retained.has('desk-' + (MAX_WAITS_PER_DAY + 16))).toBe(true);
  });

  it('reads serialized day data back without changing its presentation or closing the wait', () => {
    const pending = actor('pending', { status: 'waiting', statusSince: base, roomId: rooms[1].id });
    const shift = new Shift().sample(0, actor(), pending).sample(MINUTE, actor(), pending);
    const before = shift.read();
    const reconstructed = shift.book.list().map(item => parseDayFile(JSON.parse(JSON.stringify(item.toFile())), item.key)!);
    const hideRealtime = (view: typeof before) => ({ ...view, waits: view.waits.map(({ ongoing: _, ...details }) => details) });
    expect(hideRealtime(queryDay(reconstructed, day, 'UTC', base + HOUR))).toEqual(hideRealtime(before));
    expect(reconstructed[0].waits[0].open).toBe(true);
  });

  it.each([null, 'unstructured', { version: 2, hours: [] }])('rejects unsupported day file %j', value => {
    expect(parseDayFile(value, day)).toBeNull();
  });

  it('drops corrupt records, sanitizes labels and treats keys as map entries', () => {
    const file = parseDayFile({
      version: 1,
      hours: [
        { t: base, ms: { working: -7, waiting: 'wrong', idle: Infinity, shell: 9 }, counts: { prompts: 4 },
          rooms: [['__proto__', { ms: { working: 5 } }], 'bad-room'], agents: [['m:s', '/office', '.x'], 55] },
        { t: base + 1, ms: { working: 4 } },
      ],
      rooms: [['__proto__', 'Unusual key'], [1, 2]],
      accounts: [['.x', { name: 'Fixture', short: 'LONGER', color: 'not-a-color' }]],
      waits: [{ agentId: 'reverse', start: base, end: base - 1 },
        { agentId: 'valid', agentName: 'Desk', start: base, end: base + 10_000, open: true }],
    }, day)!;
    expect([...file.hours.keys()]).toEqual([base]);
    const hour = file.hours.get(base)!;
    expect(hour.ms).toEqual({ working: 0, waiting: 0, idle: 0, shell: 9 });
    expect(Object.getPrototypeOf(hour.rooms)).toBe(Map.prototype);
    expect(hour.rooms.get('__proto__')?.ms.working).toBe(5);
    expect(file.accounts.get('.x')).toEqual({ name: 'Fixture', short: 'LON', color: '#8b98b3' });
    expect(file.waits.map(wait => wait.agentId)).toEqual(['valid']);
    expect(() => queryDay([file], day, 'UTC', base)).not.toThrow();
  });
});

it('generates repeatable past and current demo work without leaking real rooms or future use', () => {
  const view: StatsView = {
    agents: [
      actor('demo:one', { roomId: 'demo:/dev/loja-virtual', account: 'demo:.claude' }),
      actor('demo:two', { roomId: 'demo:/dev/api-pagamentos', account: 'demo:.claude-conta2' }),
    ],
    rooms: [
      { id: 'demo:/dev/loja-virtual', name: 'loja-virtual' },
      { id: 'demo:/dev/api-pagamentos', name: 'api-pagamentos' },
    ],
    accounts: [
      { id: 'demo:.claude', name: 'First fixture', short: 'A', color: '#6052a1' },
      { id: 'demo:.claude-conta2', name: 'Second fixture', short: 'B', color: '#5260a1' },
    ],
  };
  const now = instant(day + 'T18:30Z');
  const exhibit = () => {
    const shift = new Shift();
    seedDemoHistory(shift.book, view, now, 'UTC', 42);
    return shift;
  };
  const shift = exhibit();
  const result = shift.read(day, 'UTC', now);
  expect(exhibit().read(day, 'UTC', now)).toEqual(result);
  expect(shift.read('2026-10-07', 'UTC', now).hours.filter(hour => hour.ms.working > 0).length).toBeGreaterThan(12);
  expect(result.totals.ms.working).toBeGreaterThan(HOUR);
  expect(result.totals.ms.waiting).toBeGreaterThan(0);
  expect(result.totals.counts.tokensIn).toBeGreaterThan(0);
  expect(result.totals.counts.costUSD).toBeGreaterThan(0);
  expect(result.waits.length).toBeGreaterThan(0);
  expect(new Set(result.rooms.map(room => room.name))).toEqual(new Set(DEMO_PROJECT_NAMES));
  expect(result.rooms.every(room => room.id.startsWith('demo:/dev/'))).toBe(true);
  expect(result.accounts.every(account => account.id.startsWith('demo:'))).toBe(true);
  expect(result.hours.filter(hour => hour.t > now).every(hour => hour.ms.working === 0)).toBe(true);
  expect(result.hours[3].ms.working).toBe(0);
});
