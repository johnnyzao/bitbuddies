import { expect, it } from 'vitest';
import { DemoSimulator } from '../../../shared/demo/simulator';
import type { AgentInfo, ShellJob } from '../../../shared/types';
import { dockRoomPresence, dockView, toggleDockAccount } from './dock-view';
import { activityFallback, aggregateTasks, computeCounters, groupRooms, mergeHistory, roleLabel, shortcutHint, sortByUrgency, waitingAgents } from './model';
import { shellDoneKind, shellLine, shellStage, shellWaitIn, shellWaitingAgents } from './shell-presentation';

const now = 312_500;
const roster = new DemoSimulator({ seed: 791, sessions: 8 }, now).snapshot(now);
const original = roster.agents[0];
const account = roster.accounts[0];
const room = { ...roster.rooms[0], id: 'public-studio', name: 'Évora Studio', path: '/fixtures/ethnography', slot: 2 };
const actor = (id: string, patch: Partial<AgentInfo> = {}): AgentInfo => ({
  ...original, id, sessionId: 'desk-' + id, roomId: room.id, account: account.id, name: id, kind: 'main', tasks: [],
  status: 'idle', statusSince: now, shells: [], ...patch,
});
const job = (id: string, age: number, patch: Partial<ShellJob> = {}): ShellJob =>
  ({ id, label: id, startedAt: now - age, background: true, kind: 'shell', ...patch });

it('keeps parent context for a matching subagent and exposes the same projection to drag ordering', () => {
  const lead = actor('Editor');
  const delegate = actor('Beatriz', { parentId: lead.id, kind: 'sub', role: 'Cartógrafa' });
  const detached = actor('Proofreader', { parentId: 'already-gone', kind: 'sub' });
  const off = actor('Archivist', { status: 'offline' });
  const other = { ...room, id: 'lobby', slot: 0 };
  const office = { ...roster, rooms: [room, other], agents: [lead, delegate, detached, off] };
  expect(groupRooms(office).map(group => group.room.id)).toEqual([other.id, room.id]);
  expect(groupRooms(office)[1].nodes.map(node => node.agent.id)).toContain(detached.id);
  const dock = dockView(office, 'cartografa ethnography', [], () => false);
  expect(dock.groups.map(group => group.room.id)).toEqual([room.id]);
  expect(dock.groups[0].nodes.map(node => [node.agent.id, node.subs.map(sub => sub.id)])).toEqual([[lead.id, [delegate.id]]]);
  expect(dock.arranging.get(room.id)?.map(node => node.agent.id)).toEqual([lead.id]);
  expect(dockRoomPresence(dock.groups[0])).toBe(3);
  expect(dockView(office, 'Editor', [], () => false).groups[0].nodes[0].subs).toEqual([delegate]);
  expect(dockView(office, 'Missing phrase', [], () => false).empty?.kind).toBe('search');
  expect(dockView(office, '', [account.id], () => false).empty?.kind).toBe('accounts');
  expect(dockView(null, '', [], () => true).empty).toBeNull();
  expect(dockView(null, '', [], () => false).empty?.kind).toBe('sessions');
  expect(toggleDockAccount(toggleDockAccount(['other'], account.id), account.id)).toEqual(['other']);
});

it('uses the shell age rather than an older monitor and counts a delegated wait exactly once', () => {
  const leader = actor('Desk leader', { status: 'shell', statusSince: now - 80_000 });
  const monitor = job('Journal stream', 73_000, { kind: 'monitor' });
  const proof = job('Proof the copy deck', 62_000);
  const child = actor('Proof desk', { parentId: leader.id, kind: 'sub', status: 'shell', shells: [monitor, proof] });
  const worker = actor('Index', { status: 'working', shells: [job('Format', 13_000, { background: false }), job('Run', 101, { background: false })] });
  const waiting = [actor('Late', { status: 'waiting', statusSince: now - 2 }), actor('Earlier', { status: 'waiting', statusSince: now - 9 })];
  const agents = [worker, child, leader, ...waiting];
  expect(shellWaitIn(leader, agents, now)).toMatchObject({ since: proof.startedAt, main: proof });
  expect(shellWaitingAgents(agents, now).map(row => row.id)).toEqual([leader.id, worker.id]);
  expect(computeCounters({ rooms: [room], agents }, now)).toMatchObject({ agents: 5, working: 0, waiting: 2, subagents: 1, shells: 3 });
  expect(waitingAgents(agents).map(row => row.id)).toEqual(['Earlier', 'Late']);
  expect(sortByUrgency([worker, waiting[0], leader]).map(row => row.status)).toEqual(['waiting', 'shell', 'working']);
  expect(groupRooms({ ...roster, rooms: [room], agents }, { query: 'proof copy deck', hiddenAccounts: new Set() })[0].matches).toBe(1);
});

it('pins only real linked sessions under the Dot without duplicating them in project groups', () => {
  const requestId = 'dot_1234567890abcdef12345678';
  const origin = { requestId, name: 'Salazar' };
  const lead = actor('Editor', { dot: origin });
  const child = actor('Beatriz', { parentId: lead.id, kind: 'sub' });
  const lookalike = actor('Other editor', { dot: origin });
  const ordinary = actor('Local work');
  const office = { ...roster, rooms: [room], agents: [lead, child, lookalike, ordinary] };
  const dot = { name: 'Salazar', linkedAt: now - 500, requests: [
    { requestId, dot: 'Salazar', sessionId: lead.sessionId, status: 'working', createdAt: now },
  ] };
  const dock = dockView(office, '', [], () => false, dot);
  expect(dock.dotNodes).toEqual([{ agent: lead, subs: [child], subTotal: 1, project: room.name }]);
  expect(dock.groups[0].nodes.map(node => node.agent.id)).toEqual([ordinary.id, lookalike.id]);
  expect(dockRoomPresence(dock.groups[0])).toBe(2);
  expect(dockView(office, 'Beatriz', [], () => false, dot).dotNodes).toHaveLength(1);
  expect(dockView(office, '', [account.id], () => false, dot).dotNodes).toEqual([]);
  expect(dockView(office, '', [], () => false).dotNodes).toEqual([]);
});

it('keeps two Dot requests at the same level with their own subagent branches', () => {
  const firstTicket = 'dot_1234567890abcdef12345678';
  const secondTicket = 'dot_1234567890abcdef12345679';
  const name = 'Salazar';
  const first = actor('Editor', { dot: { requestId: firstTicket, name }, startedAt: now - 100 });
  const second = actor('Reviewer', { dot: { requestId: secondTicket, name }, startedAt: now - 200 });
  const child = (id: string, parentId: string) => actor(id, { parentId, kind: 'sub' });
  const draft = child('Draft', first.id);
  const verify = child('Verify', first.id);
  const proof = child('Proof', second.id);
  const local = actor('Local work');
  const dot = { name, linkedAt: now - 500, requests: [
    { requestId: firstTicket, dot: name, sessionId: first.sessionId, status: 'working' as const, createdAt: now },
    { requestId: secondTicket, dot: name, sessionId: second.sessionId, status: 'working' as const, createdAt: now },
  ] };
  const office = { ...roster, rooms: [room], agents: [second, verify, proof, first, draft, local] };
  const view = dockView(office, '', [], () => false, dot);
  expect(view.dotNodes.map(({ agent, subs }) => [agent.id, subs.map(sub => sub.id).sort()])).toEqual([
    [first.id, [draft.id, verify.id]], [second.id, [proof.id]],
  ]);
  expect(view.groups[0].nodes.map(node => node.agent.id)).toEqual([local.id]);
  expect(dockView(office, 'Proof', [], () => false, dot).dotNodes.map(node => node.agent.id)).toEqual([second.id]);
});

it('keeps replay history behind the seek point and keeps captions useful without optional details', () => {
  const historical = [{ id: 'old', at: 100 }, { id: 'fork', at: 120 }, { id: 'unseen', at: 160 }];
  expect(mergeHistory(historical, [{ id: 'fork', at: 140 }, { id: 'future', at: 170 }], 200, 150))
    .toEqual([{ id: 'old', at: 100 }, { id: 'fork', at: 140 }]);
  expect(aggregateTasks([
    { tasks: [{ id: 'a', title: 'Print', status: 'completed' }, { id: 'b', title: 'Drop off', status: 'pending' }] },
    { tasks: [{ id: 'c', title: 'Review', status: 'in_progress' }] },
  ])).toEqual({ total: 3, completed: 1, inProgress: 1 });
  expect(activityFallback({ status: 'waiting', waitingFor: 'review the agenda' })).toContain('review the agenda');
  expect(activityFallback({ status: 'working' })).toMatch(/Working/);
  expect(roleLabel({ kind: 'sub', role: '' })).toBe('Subagent');
  expect(shortcutHint([{ short: 'P' }, { short: '?' }, { short: 'S2' }])).toMatch(/p.*s2/);
  expect(shellLine({ jobs: [], since: now + 16, foreground: true }, now)).toMatchObject({ label: 'Command still running', time: '0:00' });
  expect([179_999, 180_000, 600_000, 1_500_000].map(age => shellStage(age).stage)).toEqual(['popcorn', 'spin', 'cobweb', 'nap']);
  expect([undefined, { tool: 'ShellDone' }, { tool: 'ShellDone', error: true }].map(shellDoneKind)).toEqual([null, 'ok', 'fail']);
});
