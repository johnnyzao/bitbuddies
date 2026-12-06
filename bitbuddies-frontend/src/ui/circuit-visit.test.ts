import { describe, expect, it, vi } from 'vitest';
import { VisitStore, type CircuitVisitState } from './circuit-visit-store';

const office = { officeId: 'boreal', officeName: 'Boreal', visitorName: 'Aurora' };
const room = { name: 'BitBuddies', slot: 3, seed: 9001 };
const agent = {
  room: 0, name: 'Helper', status: 'working', kind: 'main', provider: 'codex',
  look: 'f', seed: 77, appearanceSeed: 88, activityKind: 'edit',
} as const;
const frame = (agents: NonNullable<CircuitVisitState['interior']>['agents'] = [agent]): CircuitVisitState => ({
  ...office, interior: { rooms: [room], agents },
});

describe('Circuit visit store', () => {
  it('only adapts display fields and exposes no local API methods', () => {
    const store = new VisitStore();
    const publicRoom = { ...room, path: 'PRIVATE_PATH' };
    const publicAgent = {
      ...agent, id: 'PRIVATE_AGENT', sessionId: 'PRIVATE_SESSION', account: 'PRIVATE_ACCOUNT',
      recent: [{ text: 'PRIVATE_TRANSCRIPT' }], activity: { kind: 'edit', text: 'PRIVATE_DIFF' },
      shell: { command: 'PRIVATE_COMMAND' }, parts: { hairStyle: 'bob', top: '#1234AB' } as const,
    };
    store.update({ ...office, interior: { rooms: [publicRoom], agents: [publicAgent] } }, 100);

    const snapshot = store.snapshot!;
    const projected = snapshot.agents[0];
    expect(store.connection).toBe('open');
    expect(snapshot.rooms[0]).toMatchObject({ name: room.name, path: '', slot: 3, seed: 9001 });
    expect(snapshot.accounts).toEqual([]);
    expect(snapshot.meta).not.toHaveProperty('terminal');
    expect(store.agent(projected.id)).toBe(projected);
    expect(projected).toMatchObject({ name: 'Helper', provider: 'codex', look: 'f', appearanceSeed: 88, account: '', tasks: [] });
    expect(projected.parts).toEqual({ hairStyle: 'bob', top: '#1234ab' });
    expect(JSON.stringify({ snapshot, feed: store.feed })).not.toContain('PRIVATE_');
    for (const method of ['connect', 'agentHistory', 'sendMessage', 'decidePermission', 'saveCharacter']) {
      expect(method in store).toBe(false);
    }
  });

  it('uses the same event in the feed and drawer without duplicating stable polls', () => {
    const store = new VisitStore();
    const onFeed = vi.fn();
    const off = store.on('feed', onFeed);
    store.update(frame(), 100);
    const first = store.snapshot!.agents[0];
    store.update(frame(), 200);
    expect(store.feed).toHaveLength(1);
    expect(store.agent(first.id)?.statusSince).toBe(100);
    expect(store.agent(first.id)?.activity).toBe(first.activity);
    expect(onFeed).toHaveBeenCalledTimes(1);

    store.update(frame([{ ...agent, status: 'shell', activityKind: 'run' }]), 300);
    expect(store.agent(first.id)?.recent).toEqual(store.feed.map(item => item.activity));
    expect(store.agent(first.id)?.statusSince).toBe(300);
    expect(store.feed.map(item => [item.activity.kind, item.activity.at])).toEqual([['edit', 100], ['run', 300]]);
    expect(store.feed.every(({ activity }) => !activity.detail && !activity.tool)).toBe(true);

    off();
    store.update(frame([{ ...agent, activityKind: 'read' }]), 400);
    expect(onFeed).toHaveBeenCalledTimes(2);
  });

  it('keeps projected identities stable across polls, duplicate names, and rooms shifting indices', () => {
    const store = new VisitStore();
    const agents = [agent, agent, { ...agent, name: 'Another helper' }];
    store.update(frame(agents), 100);
    const ids = store.snapshot!.agents.map(a => a.id);
    expect(new Set(ids).size).toBe(3);
    store.update({ ...office, interior: { rooms: [{ name: 'Other', slot: 2 }, room], agents: agents.map(a => ({ ...a, room: 1 })) } }, 200);
    expect(store.snapshot!.agents.map(a => a.id)).toEqual(ids);
    expect(store.feed).toHaveLength(3);
  });

  it('retains the received feed but not live actors when the host becomes unavailable', () => {
    const store = new VisitStore();
    store.update(frame(), 100);
    store.update({ ...office, interior: { rooms: [room] } }, 200);
    expect(store.connection).toBe('closed');
    expect(store.snapshot!.rooms).toHaveLength(1);
    expect(store.snapshot!.agents).toEqual([]);
    expect(store.feed).toHaveLength(1);
    expect(new VisitStore().feed).toEqual([]);
  });
});
