import { describe, expect, it } from 'vitest';
import type { Activity, AgentInfo, DeliveryInfo, FeedItem, RoomInfo } from '../../../shared/types';
import { HandoffConsultations, handoffDecisions, handoffProjects } from './shift-handoff-model';

const room: RoomInfo = { id: 'opaque-room', name: 'Quinas', path: 'C:\\Projects\\quinas', slot: 0, seed: 1, createdAt: 1 };
const actor = (partial: Partial<AgentInfo> = {}): AgentInfo => ({
  id: 'codex:abc', kind: 'main', roomId: room.id, name: 'Codex', look: 'm', role: '', sessionId: 'abc', account: 'dev',
  status: 'idle', recent: [], tasks: [], startedAt: 5, lastEventAt: 0, statusSince: 5,
  stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 }, seed: 1, ...partial,
});
const row = (at: number, kind: Activity['kind'] = 'done', who = actor()): FeedItem => ({
  id: `${at}`, agentId: who.id, agentName: who.name, roomId: room.id, roomName: 'Quinas', account: who.account,
  activity: { id: `${at}`, at, kind, icon: '', text: 'Recorded event' },
});
const delivery = (partial: Partial<DeliveryInfo> = {}): DeliveryInfo => ({
  id: 'delivery', account: 'dev', agentId: 'codex:abc', sessionId: 'abc', headline: 'A review', text: '', request: '',
  project: 'c:/projects/QUINAS/', startedAt: 10, finishedAt: 17, tools: 0, edited: 0, attachments: [], ...partial,
});
const ticket = { id: 'p', createdAt: 5, expiresAt: 30, tool: 'Bash', title: '', text: '', icon: '' };

describe('shift handoff', () => {
  it('stores the last consultation per account filter and does not move it backwards across tabs', () => {
    const data = new Map<string, string>();
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => { data.set(key, value); } };
    const first = new HandoffConsultations(storage);
    const other = new HandoffConsultations(storage);
    expect(first.window(100_000_000, ['b', 'c'])).toEqual({ first: true, from: 13_600_000, to: 100_000_000 });
    first.consult(100_000_000, ['b', 'c']);
    other.consult(97_000_000, ['c', 'b']);
    expect(other.window(103_000_000, ['c', 'b'])).toEqual({ first: false, from: 100_000_000, to: 103_000_000 });
    expect(other.window(103_000_000, ['c']).first).toBe(true);
  });

  it('keeps the consultation in memory when the browser denies storage', () => {
    const storage = { getItem: () => { throw Error('unavailable'); }, setItem: () => { throw Error('unavailable'); } };
    const consult = new HandoffConsultations(storage);
    consult.consult(100, []);
    expect(consult.window(120, [])).toEqual({ from: 100, to: 120, first: false });
  });

  it('uses the exact window, the latest useful event per session, and the account filter', () => {
    const visible = actor();
    const hidden = actor({ id: 'other', account: 'hidden' });
    const groups = handoffProjects({ snapshot: { rooms: [room], agents: [visible, hidden] },
      from: 10, to: 20, feed: [row(10), row(18), row(19, 'think'), row(21), row(20, 'done', hidden)], deliveries: [], hidden: ['hidden'] });
    expect(groups.map(group => [group.name, group.rows.map(item => item.at)])).toEqual([['Quinas', [18]]]);
  });

  it('groups a delivery with its project without swallowing events newer than the delivery', () => {
    const other = actor({ id: 'claude:other', sessionId: 'other', account: 'dev' });
    const base = { snapshot: { rooms: [room], agents: [actor(), other] }, from: 10, to: 20, hidden: [], deliveries: [delivery()] };
    expect(handoffProjects({ ...base, feed: [row(16), row(19, 'test', other)] })[0].rows.map(item => item.kind)).toEqual(['activity', 'delivery']);
    expect(handoffProjects({ ...base, feed: [row(18)] })[0].rows.map(item => item.kind)).toEqual(['activity', 'delivery']);
    expect(handoffProjects({ ...base, feed: [row(16)], hidden: ['dev'] })).toEqual([]);
  });

  it('keeps older pending requests, routes expired requests to the session only if it is still waiting, and excludes closed sessions', () => {
    const pending = actor({ permission: ticket });
    const done = actor({ id: 'done', permission: ticket, status: 'done' });
    const sorted = [done, actor({ id: 'waiting', permission: { ...ticket, expiresAt: 25 }, status: 'waiting' }), pending];
    expect(handoffDecisions(sorted, 25, []).map(({ agent, route }) => [agent.id, route])).toEqual([['waiting', 'session'], [pending.id, 'request']]);
    expect(handoffDecisions(sorted, 30, []).map(({ agent }) => agent.id)).toEqual(['waiting']);
    expect(handoffDecisions(sorted, 21, ['dev'])).toEqual([]);
  });
});
