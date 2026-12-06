import { describe, expect, it } from 'vitest';
import { visitToOfficeSnapshot } from './circuit-visit';

describe('visitToOfficeSnapshot', () => {
  it('maps rooms and visual agent metadata without private fields', () => {
    const { snapshot, agentsById } = visitToOfficeSnapshot({
      officeId: 'boreal',
      officeName: 'Boreal',
      visitorName: 'Aurora',
      interior: {
        rooms: [{ name: 'BitBuddies', slot: 3, seed: 9001 }],
        agents: [{
          room: 0,
          name: 'Brígida',
          status: 'working',
          kind: 'main',
          provider: 'claude',
          look: 'f',
          seed: 77,
          appearanceSeed: 88,
          parts: { hairStyle: 'bob', top: '#1234ab' },
          activityKind: 'edit',
        }],
      },
    }, 123456);

    expect(snapshot.rooms).toEqual([{
      id: 'visit:boreal:room:0',
      name: 'BitBuddies',
      path: '',
      slot: 3,
      seed: 9001,
      createdAt: 123456,
    }]);
    expect(snapshot.agents).toHaveLength(1);
    const agent = snapshot.agents[0];
    expect(agent.roomId).toBe('visit:boreal:room:0');
    expect(agent.name).toBe('Brígida');
    expect(agent.status).toBe('working');
    expect(agent.provider).toBe('claude');
    expect(agent.look).toBe('f');
    expect(agent.seed).toBe(77);
    expect(agent.appearanceSeed).toBe(88);
    expect(agent.parts).toEqual({ hairStyle: 'bob', top: '#1234ab' });
    expect(agent.activity?.kind).toBe('edit');
    expect(agent.recent).toEqual([]);
    expect(agent.tasks).toEqual([]);
    expect(agent.account).toBe('');
    expect(agentsById.get(agent.id)).toEqual({
      id: agent.id,
      name: 'Brígida',
      status: 'working',
      provider: 'claude',
      roomId: 'visit:boreal:room:0',
      roomName: 'BitBuddies',
      activityKind: 'edit',
    });
  });

  it('produces stable synthetic ids for duplicate names across polls', () => {
    const input = {
      officeId: 'boreal',
      officeName: 'Boreal',
      visitorName: 'Aurora',
      interior: {
        rooms: [{ name: 'App' }],
        agents: [
          { room: 0, name: 'Helper', status: 'working' as const },
          { room: 0, name: 'Helper', status: 'idle' as const },
        ],
      },
    };
    const first = visitToOfficeSnapshot(input, 100);
    const second = visitToOfficeSnapshot(input, 200);
    expect(first.snapshot.agents.map(a => a.id)).toEqual(second.snapshot.agents.map(a => a.id));
    expect(new Set(first.snapshot.agents.map(a => a.id)).size).toBe(2);
  });
});
