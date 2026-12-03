import { expect, it } from 'vitest';
import { DemoSimulator } from '../../../shared/demo/simulator';
import { seedDemoHistory } from '../../../shared/demo/daystats';
import { StatsBook, queryDay } from '../../../shared/daystats';
import type { AgentInfo, PermissionRequestInfo } from '../../../shared/types';
import {
  ALL_VISIBLE, accountCards, daysUrl, highlights, hourColumns, isEmptyDay,
  roomRows, shouldRefresh, statsUrl, statusTable, waitRows,
} from './daystats-model';
import { computeCounters, groupRooms, mergeHistory } from './model';
import { nextPermissionAgent, permissionAgents, permissionCount } from './permission';

const now = Date.UTC(2026, 8, 24, 16, 23);
const fileDay = (t: number) => new Date(t).toISOString().slice(0, 10);

it('projects an office report into the same room, account and time totals as the recorded data', () => {
  const demo = new DemoSimulator({ seed: 834, sessions: 14 }, now);
  const source = demo.snapshot(now);
  const codex = { ...source.accounts[0], id: 'fixture-codex', provider: 'codex' as const };
  const lead = { ...source.agents[0], id: 'fixture-lead', roomId: '/fixture/benchmark', account: codex.id };
  const office = { ...source, accounts: [...source.accounts, codex], agents: [...source.agents, lead] };
  const book = new StatsBook(fileDay);
  seedDemoHistory(book, office, now, 'UTC', 71);
  const day = fileDay(now);
  const stats = queryDay(book.list(), day, 'UTC', now);
  expect(isEmptyDay(stats)).toBe(false);
  expect(isEmptyDay(queryDay([], day, 'UTC', now))).toBe(true);
  expect(stats.totals.ms.working).toBeGreaterThan(0);
  const summedAccounts = stats.accounts.reduce((acc, row) => acc + row.ms.working, 0);
  expect(Math.abs(summedAccounts - stats.totals.ms.working)).toBeLessThanOrEqual(stats.accounts.length);
  const cards = accountCards(stats.accounts, id => office.accounts.some(account => account.id === id && account.provider === 'codex'));
  expect(cards.some(card => card.codex && card.cost === null)).toBe(true);
  expect(cards.some(card => !card.codex && card.cost !== null)).toBe(true);
  const clock = (at: number) => new Date(at).toISOString().slice(11, 16);
  expect(highlights(stats, clock, true).waitingMs).toBe(stats.totals.ms.waiting);
  const waits = waitRows(stats.waits, clock);
  expect(waits.map(row => row.rank)).toEqual(stats.waits.map((_, i) => i + 1));
  const { columns, axis } = hourColumns(stats.hours, ALL_VISIBLE, now);
  expect(columns.filter(row => row.now).map(row => row.hour)).toEqual([16]);
  expect(Math.max(...columns.map(row => row.total))).toBeLessThanOrEqual(axis.max);
  expect(columns.filter(row => row.future).every(row => row.total === 0)).toBe(true);
  expect(roomRows(stats.rooms, ALL_VISIBLE).map(row => row.id).sort()).toEqual(stats.rooms.map(room => room.id).sort());
  const table = statusTable(stats.rooms, room => room.name, new Set(['working', 'waiting']));
  expect(table.rows).toHaveLength(stats.rooms.length);
  expect(table.rows.map(row => row[0])).toEqual(stats.rooms.map(room => room.name));
  expect(table.rows.every(row => row.slice(1).length === table.head.length)).toBe(true);
  expect(statsUrl(day, 'Europe/Lisbon', 'demo')).toContain('tz=Europe%2FLisbon');
  expect(daysUrl('Europe/Lisbon')).toContain('tz=Europe%2FLisbon');
  expect(shouldRefresh(false, day, day)).toBe(false);
  expect(shouldRefresh(true, day, day)).toBe(true);
});

it('keeps waiting, offline and working agents distinct while cycling live approvals by age', () => {
  const demo = new DemoSimulator({ seed: 227, sessions: 5 }, now).snapshot(now);
  const one = demo.agents.find(agent => agent.kind === 'main')!;
  const request = (id: string, createdAt: number): PermissionRequestInfo => ({
    id, createdAt, expiresAt: now + 60_000, tool: 'Review', icon: '…', title: 'Review', text: 'Approve a draft',
  });
  const agent = (id: string, status: AgentInfo['status'], current?: PermissionRequestInfo): AgentInfo => ({
    ...one, id, status, statusSince: current?.createdAt ?? now, permission: current, shells: [],
  });
  const members = [agent('recent', 'waiting', request('q4', now - 100)),
    agent('old', 'waiting', request('q2', now - 500)), agent('off', 'offline'), agent('working', 'working')];
  expect(computeCounters({ rooms: demo.rooms, agents: members }, now)).toMatchObject({ agents: 3, waiting: 2, working: 1 });
  expect(permissionCount(members)).toBe(2);
  expect(permissionAgents(members).map(row => row.id)).toEqual(['old', 'recent']);
  expect(nextPermissionAgent(members, 'recent')?.id).toBe('old');
  const dock = groupRooms({ ...demo, agents: members });
  expect(dock.map(group => group.room.id)).toContain(one.roomId);
  const logs = mergeHistory([{ id: 'later', at: 400 }], [{ id: 'start', at: 100 }, { id: 'later', at: 400 }]);
  expect(logs.map(row => row.id)).toEqual(['start', 'later']);
});
