import { expect, it } from 'vitest';
import { DemoSimulator } from '../../../shared/demo/simulator';
import type { AccountInfo, AgentInfo } from '../../../shared/types';
import { chatWindowChanges, initialChatAgent, readChatWindow, readSubscriptions } from './chat-window-model';

const now = Date.UTC(2026, 11, 7, 14, 30);
const office = new DemoSimulator({ seed: 412, sessions: 6 }, now).snapshot(now);
const main = office.agents.find(agent => agent.kind === 'main')!;
const at = (agent: AgentInfo, patch: Partial<AgentInfo>): AgentInfo => ({ ...agent, ...patch });

it('lists every present session once under its project and surfaces the ones waiting for an answer', () => {
  const waiting = at(main, { id: 'fixture-waiting', status: 'waiting', statusSince: now - 5_000 });
  const reading = readChatWindow({ ...office, agents: [...office.agents, waiting] });
  const listed = reading.projects.flatMap(project => project.nodes.flatMap(node => [node.agent.id, ...node.subs.map(sub => sub.id)]));
  expect(new Set(listed).size).toBe(listed.length);
  expect(listed).toContain('fixture-waiting');
  expect(reading.attention.map(agent => agent.id)).toContain('fixture-waiting');
  expect(reading.attention.every(agent => agent.status === 'waiting' || agent.permission)).toBe(true);
});

it('filters projects by the search and keeps attention within the filtered sessions', () => {
  const reading = readChatWindow(office, 'no-session-matches-this-query');
  expect(reading.projects).toEqual([]);
  expect(reading.attention).toEqual([]);
  expect(readChatWindow(null)).toEqual({ attention: [], projects: [], subscriptions: [] });
});

it('filters by account even with two subscriptions for one engine and keeps every quota available', () => {
  const accounts = ['personal', 'work', 'other'].map(id => ({ ...office.accounts[0], id, name: id, provider: 'claude' as const }));
  const agents = [
    at(main, { id: 'one', account: 'personal', status: 'waiting' }),
    at(main, { id: 'two', account: 'work', status: 'waiting', title: 'Review navigation' }),
    at(main, { id: 'three', account: 'work', kind: 'sub', parentId: 'two' }),
  ];
  const snapshot = { ...office, accounts, agents };
  const read = (id?: string, query = '') => readChatWindow(snapshot, query, now, [], id);
  const selected = read('work', 'navigation');
  expect(selected.projects).toHaveLength(1);
  expect(selected.projects[0].nodes).toMatchObject([{ agent: { id: 'two' }, subs: [{ id: 'three' }] }]);
  expect(selected.activeSubscription?.id).toBe('work');
  expect(selected.subscriptions).toEqual(read().subscriptions);
  expect(selected.attention.map(agent => agent.id)).toContain('two');
  expect(selected.attention.every(agent => agent.account === 'work')).toBe(true);
  expect(read('personal', 'navigation')).toMatchObject({ projects: [], attention: [] });
  expect(read('other')).toMatchObject({ projects: [], attention: [], activeSubscription: { id: 'other' } });
  expect(read('removed')).toEqual(read());
});

it('keeps workers visible without leaking a supervisor or request from another subscription', () => {
  const accounts = ['leader', 'worker'].map(id => ({ ...office.accounts[0], id }));
  const agents = [
    at(main, { id: 'a', account: 'leader', status: 'waiting' }),
    at(main, { id: 'b', account: 'worker', kind: 'sub', parentId: 'a', status: 'waiting' }),
  ];
  const snapshot = { ...office, agents, accounts };
  const reading = readChatWindow(snapshot, '', now, [], 'worker');
  expect(reading.projects[0].nodes).toMatchObject([{ agent: { id: 'b' }, subs: [] }]);
  expect(reading.attention.map(agent => agent.id)).toEqual(['b']);
  expect(readChatWindow(snapshot, '', now, ['worker'], 'worker').attention).toEqual([]);
  expect(readChatWindow(snapshot, '', now, [], 'leader').projects[0].nodes).toMatchObject([{ agent: { id: 'a' }, subs: [] }]);
  expect(readChatWindow(snapshot).projects[0].nodes).toMatchObject([{ agent: { id: 'a' }, subs: [{ id: 'b' }] }]);
});

it('names subscriptions by engine and plan, adding the account only when an engine has two', () => {
  const base = office.accounts[0];
  const account = (id: string, provider: AccountInfo['provider'], extra: Partial<AccountInfo> = {}): AccountInfo =>
    ({ ...base, id, provider, name: id, plan: undefined, usage: undefined, ...extra });
  const rows = readSubscriptions([
    account('ardosia', 'codex', { plan: 'Pro', usage: { fiveHour: { utilization: 36.4 }, source: 'codex', fetchedAt: now } }),
    account('lioz', 'claude', { plan: 'Max', usage: { sevenDay: { utilization: 52 }, source: 'statusline', fetchedAt: now } }),
    account('trabalho', 'claude'),
  ]);
  expect(rows.map(row => row.label)).toEqual(['Codex · Pro', 'Claude Code · lioz · Max', 'Claude Code · trabalho']);
  expect(rows[0]).toMatchObject({ used: 36, window: 'fiveHour' });
  expect(rows[1]).toMatchObject({ used: 52, window: 'sevenDay' });
  expect(rows[2].used).toBeUndefined();
});

it('opens the requested session, else the oldest waiting one, else the latest main session', () => {
  const older = at(main, { id: 'older', status: 'waiting', statusSince: now - 9_000 });
  const newer = at(main, { id: 'newer', status: 'waiting', statusSince: now - 1_000 });
  const busy = at(main, { id: 'busy', status: 'working', lastEventAt: now });
  expect(initialChatAgent([busy, newer, older], 'busy')).toBe('busy');
  expect(initialChatAgent([busy, newer, older], 'gone')).toBe('older');
  expect(initialChatAgent([at(busy, { id: 'stale', lastEventAt: now - 60_000 }), busy])).toBe('busy');
  expect(initialChatAgent([])).toBeUndefined();
});

it('reports arrivals and new requests only after a first reading', () => {
  const first = new Map<string, AgentInfo['status']>();
  expect(chatWindowChanges(first, office.agents)).toEqual({ alerted: [], arrived: [] });
  const before = new Map(office.agents.map(agent => [agent.id, agent.status] as const));
  before.set(main.id, 'working');
  const next = [...office.agents.map(agent => agent.id === main.id ? at(agent, { status: 'waiting' }) : agent), at(main, { id: 'arrived' })];
  expect(chatWindowChanges(before, next)).toEqual({ alerted: [main.id], arrived: ['arrived'] });
});
