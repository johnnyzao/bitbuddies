import { expect, it } from 'vitest';
import { queryDay, type DayStats, type RoomDayStats, type TimedStatus, zeroCounts } from '../../../shared/daystats';
import { accountCards, axisLabel, dayLabel, formatAgentTime, highlights, hourColumns, niceAxis, roomRows, segments, statsUrl, statusSummary, statusTable, waitRows } from './daystats-model';

const minute = 60_000;
const now = Date.UTC(2026, 8, 8, 9, 15);
const day = '2026-09-08';
const ms = (working: number, waiting: number, idle: number, shell: number) =>
  ({ working: working * minute, waiting: waiting * minute, idle: idle * minute, shell: shell * minute });
const totals = (working: number, waiting: number, idle = 0, shell = 0) => ({
  ms: ms(working, waiting, idle, shell), counts: zeroCounts(), sessions: 1, subagents: 0, waits: 0, longestWaitMs: 0, waitWallMs: 0,
});
const visible = new Set<TimedStatus>(['working', 'waiting']);
const clock = (at: number) => new Date(at).toISOString().slice(11, 16);

it('compares desks on a shared visible scale while preserving report order and an equivalent accessible table', () => {
  const desks: RoomDayStats[] = [
    { id: 'large', name: 'Proof desk', ...totals(12, 8, 2, 1) },
    { id: 'small', name: 'Print desk', ...totals(5, 0, 40) },
    { id: 'hidden-only', name: 'Archive', ...totals(0, 0, 7) },
    { id: 'empty', name: 'Lobby', ...totals(0, 0) },
  ];
  const plotted = roomRows(desks, visible);
  expect(plotted.map(row => [row.id, row.segments.map(segment => [segment.status, segment.pct])])).toEqual([
    ['large', [['waiting', 40], ['working', 60]]], ['small', [['working', 25]]], ['hidden-only', []],
  ]);
  expect(plotted[0].label).toMatch(/waiting.*8 min.*working.*12 min/);
  expect(statusSummary(desks[2].ms, visible)).toBe('no time recorded');
  expect(segments(desks[0].ms, visible, 0)).toEqual([]);
  const accessible = statusTable(desks.slice(0, 3), row => row.name, visible);
  expect(accessible.head).toEqual(['Waiting on you', 'Working', 'Total']);
  expect(accessible.rows).toEqual([
    ['Proof desk', '8 min', '12 min', '20 min'], ['Print desk', '—', '5 min', '5 min'], ['Archive', '—', '—', '0 s'],
  ]);
});

it('uses agent-hours instead of elapsed days and marks the active column and future buckets separately', () => {
  const start = Date.UTC(2026, 8, 8, 8);
  const hours = [8, 9, 10, 11, 12].map((hour, i) => ({
    t: start + i * 60 * minute, hour, ms: ms(hour === 9 ? 77 : i < 2 ? 18 : 0, 0, 0, 0),
    counts: zeroCounts(),
  }));
  const { columns, axis } = hourColumns(hours, visible, now);
  expect(columns.map(({ hour, now, future, tick }) => [hour, now, future, tick])).toEqual([
    [8, false, false, false], [9, true, false, true], [10, false, true, false],
    [11, false, true, false], [12, false, true, true],
  ]);
  expect(axis).toEqual({ max: 90 * minute, ticks: [30, 60, 90].map(mark => mark * minute) });
  expect(columns[1].segments[0].pct).toBeCloseTo(77 / 90 * 100);
  expect(niceAxis(30 * 60 * minute).max).toBeGreaterThanOrEqual(30 * 60 * minute);
  expect(axisLabel(63 * minute)).toBe('1 h 03');
  expect(formatAgentTime(29 * 60 * minute + 7 * minute)).toBe('29 h 7 min');
});

it('separates provider cost from time, annotates ongoing waits and forwards the selected day and source', () => {
  const account = (id: string, work: number, costUSD: number) => ({
    id, name: id, short: 'T', color: '#765432', ...totals(work, 2),
    counts: { ...zeroCounts(), costUSD, tokensIn: 380, tokensOut: 40 },
  });
  const accounts = [account('draft-codex', 45, 0), account('draft-claude', 15, 2.4)];
  expect(accountCards(accounts, id => id.endsWith('codex')).map(({ share, cost, tokens }) => [share, cost === null, tokens]))
    .toEqual([[75, true, '420'], [25, false, '420']]);
  const waits: DayStats['waits'] = [
    { agentId: 'desk-9', agentName: 'Faro', account: accounts[0].id, roomId: 'print', roomName: 'Print desk',
      start: now - 11 * minute, end: now, ms: 11 * minute, ongoing: true, reason: 'proof approval' },
    { agentId: 'desk-2', agentName: 'Iris', account: accounts[1].id, roomId: 'proof', roomName: 'Proof desk',
      start: now - 10 * minute, end: now - 9 * minute, ms: minute },
  ];
  const stats = { ...queryDay([], day, 'UTC', now), waits,
    totals: { ...totals(60, 12), waits: 2, waitWallMs: 11 * minute, counts: accounts[0].counts } };
  const rows = waitRows(waits, clock);
  expect(rows[0]).toMatchObject({ rank: 1, pct: 100, ongoing: true, label: expect.stringMatching(/proof approval.*still waiting/) });
  expect(rows[1].pct).toBeCloseTo(100 / 11);
  const summary = highlights(stats, clock, true);
  expect(summary).toMatchObject({ cost: '—', costHint: expect.stringMatching(/Codex.*only tokens/), longest: expect.stringMatching(/Faro.*still waiting/),
    wall: expect.stringContaining('11 min'), waitingMs: 12 * minute, waits: '2 waits', tokens: '420' });
  expect(dayLabel(day, day)).toBe('Today');
  expect(dayLabel('2026-07-31', '2026-08-01')).toBe('Yesterday');
  const url = new URL(statsUrl(day, 'America/Los_Angeles', 'real'), 'https://office.example.test');
  expect(Object.fromEntries(url.searchParams)).toEqual({ day, source: 'real', tz: 'America/Los_Angeles' });
});
