import { describe, expect, it } from 'vitest';
import type { AgentInfo, OfficeSnapshot } from '../../../shared/types';
import { decodePlant, executorSessionUrl, parseExecutorAction, projectPlant } from './executor-plant';

const office = 'https://office.example.test';
const laptop = 'https://laptop.example.test';
const agent = { id: 'same-local-id', roomId: 'room', sessionId: 'same-session', status: 'idle' } as AgentInfo;
const room = { id: 'room', name: 'Project', path: '/private', slot: 1, seed: 1, createdAt: 1 };
const frame = { agents: [agent], rooms: [room] } as OfficeSnapshot;
const row = { origin: laptop, name: 'Laptop', online: true, binding: 'e'.repeat(64), agents: [{ ...agent, kind: 'main' }], rooms: [room] };

describe('executor floor projection', () => {
  it('keeps identical local IDs separate without changing the action store', () => {
    const machines = decodePlant({ machines: [row] }, office);
    const composed = projectPlant(frame, machines)!;
    expect(composed.agents.map(item => item.id)).toEqual([agent.id, 'executor:' + JSON.stringify([laptop, agent.id])]);
    expect(composed.rooms.map(item => item.path)).toEqual(['/private', '']);
    expect(frame.agents).toEqual([agent]);
    const remote = { machine: machines[0], agent: machines[0].floor!.agents[0] };
    const url = new URL(executorSessionUrl(remote, 'terminal'));
    expect(url.origin).toBe(laptop);
    expect(url.searchParams.get('agent')).toBe(agent.id);
    expect(parseExecutorAction(url.searchParams)).toEqual({ action: 'terminal', session: agent.sessionId });
  });

  it('updates only the offline executor and drops machines removed from the inventory', () => {
    const previous = decodePlant({ machines: [row] }, office);
    const offline = decodePlant({ machines: [{ origin: laptop, name: 'Laptop', online: false }] }, office, previous);
    expect(projectPlant(frame, offline)?.agents.map(item => item.status)).toEqual(['idle', 'offline']);
    expect(projectPlant(frame, decodePlant({ machines: [] }, office, offline))).toBe(frame);
  });

  it('rejects duplicate, current, and malformed origins as well as an unbound action', () => {
    const extra = ['http://laptop.example.test', laptop + '/path', office, 'javascript:example()'];
    const machines = decodePlant({ machines: [row, row, ...extra.map(origin => ({ ...row, origin }))] }, office);
    expect(machines.map(machine => machine.origin)).toEqual([laptop]);
    expect(parseExecutorAction(new URLSearchParams({ 'executor-action': 'chat' }))).toBeUndefined();
  });
});
