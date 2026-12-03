import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sameDockLane } from './dock-drag';
import { moveAgent, moveRoom, orderAgents, orderRooms, reorderDock } from './dock-order';

const sessionKey = 'bitbuddies.tabs.order';
const roomKey = 'bitbuddies.rooms.order';
const id = (value: string) => value;
const data = new Map<string, string>();

beforeEach(() => {
  data.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('Dock order', () => {
  it('keeps hidden projects remembered and appends unsorted rooms stably', () => {
    data.set(roomKey, JSON.stringify(['hidden', 'a', 'b', 'c']));
    expect(moveRoom(['a', 'b', 'c'], 'c', 'a', false)).toBe(true);
    expect(JSON.parse(data.get(roomKey)!)).toEqual(['c', 'a', 'b', 'hidden']);
    expect(orderRooms(['new/2', 'new/1', 'hidden', 'b', 'a', 'c'], id)).toEqual(['c', 'a', 'b', 'hidden', 'new/2', 'new/1']);
    expect(moveRoom(['a', 'b'], 'unknown', 'b', false)).toBe(false);
  });

  it('uses the live agent IDs for movement and shared session IDs for restored tabs', () => {
    const agents = [{ id: 'a', session: 's1' }, { id: 'b', session: 's2' }, { id: 'c', session: 's3' }];
    const session = (a: typeof agents[number]) => a.session;
    expect(moveAgent('/project', agents, a => a.id, session, 'a', 'c', true)).toBe(true);
    const reconnected = agents.map(a => ({ ...a, id: 'new-' + a.id }));
    expect(orderAgents('/project', reconnected, session).map(a => a.id)).toEqual(['new-b', 'new-c', 'new-a']);
    expect(JSON.parse(data.get(sessionKey)!)).toEqual({ '/project': ['s2', 's3', 's1'] });
  });

  it('handles invalid and unusual persisted keys without exposing prototypes', () => {
    data.set(sessionKey, '{"__proto__":["q",8,"a"],"constructor":false}');
    expect(orderAgents('__proto__', ['a', 'q'], id)).toEqual(['q', 'a']);
    expect(moveAgent('constructor', ['x', 'y'], id, id, 'x', 'y', true)).toBe(true);
    expect(JSON.parse(data.get(sessionKey)!)).toEqual(JSON.parse('{"__proto__":["q","a"],"constructor":["y","x"]}'));
    data.set(roomKey, '[broken');
    expect(orderRooms(['z', 'f'], id)).toEqual(['z', 'f']);
  });

  it('remembers only the last 50 projects touched', () => {
    for (let n = 0; n < 52; n++) expect(moveAgent('/' + n, ['a', 'b'], id, id, 'a', 'b', true)).toBe(true);
    const keys = Object.keys(JSON.parse(data.get(sessionKey)!));
    expect(keys).toHaveLength(50);
    expect(keys[0]).toBe('/2');
    expect(keys.at(-1)).toBe('/51');
  });

  it('keeps room drags separate from person drags and refuses cross-room movement', () => {
    const room = (id: string) => ({ kind: 'room' as const, id });
    const agent = (id: string, room: string) => ({ kind: 'agent' as const, id, room });
    expect(sameDockLane(room('/x'), room('/y'))).toBe(true);
    expect(sameDockLane(room('/x'), agent('a', '/x'))).toBe(false);
    expect(sameDockLane(agent('a', '/x'), agent('b', '/y'))).toBe(false);
    expect(sameDockLane(agent('a', '/x'), agent('b', '/x'))).toBe(true);
    expect(sameDockLane(agent('a', '/x'), agent('a', '/x'))).toBe(false);
    expect(reorderDock(['x'], id, 'x', 'x', false)).toBeUndefined();
  });
});
