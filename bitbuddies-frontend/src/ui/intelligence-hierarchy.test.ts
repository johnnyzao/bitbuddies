import { expect, it } from 'vitest';
import { DemoSimulator } from '../../../shared/demo/simulator';
import type { IntelligenceRun } from '../../../shared/intelligence';
import { readChatWindow } from './chat-window-model';
import { dockView } from './dock-view';
import { teamOffice, teamSeat } from './intelligence-hierarchy';

const now = Date.UTC(2026, 11, 12);
const snapshot = new DemoSimulator({ seed: 412, sessions: 6 }, now).snapshot(now);
const agent = snapshot.agents.find(actor => actor.kind === 'main')!;
const room = snapshot.rooms.find(item => item.id === agent.roomId)!;
const office = { ...snapshot, rooms: [room], agents: [
  { ...agent, id: 'a', status: 'idle' as const }, { ...agent, id: 'b' },
  { ...agent, id: 'c', kind: 'sub' as const, parentId: 'a' },
] };
const run: IntelligenceRun = {
  id: 'team', project: room.name, busy: true, failed: false, revision: 1, events: [], leader: 1,
  members: [
    { seat: 0, agentId: 'a', engine: 'codex', phase: 'working', character: { name: 'Iris', look: 'f', seed: 11 } },
    { seat: 1, agentId: 'b', engine: 'claude', phase: 'ready', character: { name: 'Rui', look: 'm', seed: 14 } },
  ],
};

it('uses the drawn identities and hierarchy in both lists without reparenting a real engine session', () => {
  const view = teamOffice(office, run)!;
  const dock = dockView(view, '', [], () => false).groups[0];
  const project = readChatWindow(view).projects[0];
  for (const list of [dock, project]) {
    expect(list.nodes).toHaveLength(1);
    expect(list.nodes[0].agent).toMatchObject({ name: 'Rui', id: 'b', provider: 'claude' });
    expect(list.nodes[0].subs.map(actor => actor.id)).toEqual(['a', 'c']);
    expect(list.nodes[0].subs[0]).toMatchObject({ kind: 'main', name: 'Iris', provider: 'codex' });
  }
  expect(office.agents[0].name).toBe(agent.name);
  expect(readChatWindow(view, 'Iris').projects[0].nodes[0].agent.id).toBe('b');
  expect(teamOffice(office, null)).toBe(office);
});

it('lists pending seats once and follows a successor without attaching the previous session', () => {
  const pending = { ...run, members: run.members.map(actor => ({ ...actor, agentId: null })) };
  const forming = readChatWindow(teamOffice({ ...office, rooms: [], agents: [] }, pending)).projects[0];
  expect(forming.nodes[0].subs).toHaveLength(1);
  expect(teamSeat(forming.nodes[0].subs[0])?.pending).toBe(true);
  const next = { ...run, members: [run.members[0], { ...run.members[1], agentId: 'new' }] };
  const view = teamOffice(office, next)!;
  const nodes = readChatWindow(view).projects[0].nodes;
  expect(nodes.find(node => node.agent.id === 'new')?.subs.map(person => person.id)).toEqual(['a', 'c']);
  expect(teamSeat(view.agents.find(person => person.id === 'b')!)).toBeUndefined();
});
