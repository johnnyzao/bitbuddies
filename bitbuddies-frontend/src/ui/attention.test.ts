import { expect, it, vi } from 'vitest';
import type { AgentInfo } from '../../../shared/types';
import { attentionQueue } from './attention';
import { initialChatAgent } from './chat-window-model';
import { waitingTarget } from './counter-focus';
import { nextReceptionDecision } from './reception-notebook-model';
import { focusNextRequest } from './request-queue';
import type { UiContext } from './context';

const a = { id: 'a', name: 'A', account: 'one', status: 'waiting', statusSince: 10 } as AgentInfo;
const b = { ...a, id: 'b', account: 'two', statusSince: 20, permission: { id: 'b1', createdAt: 20, expiresAt: 100 } } as AgentInfo;
const c = { ...a, id: 'c', status: 'shell' } as AgentInfo;

it('separates cards, waiting sessions and processes in every office density', () => {
  for (const n of [3, 12, 40]) {
    const agents = [a, b, ...Array.from({ length: n - 2 }, (_, index) => ({ ...c, id: String(index) }))];
    expect(attentionQueue(agents, 50, [])).toEqual({ requests: [b], sessions: [a] });
    expect(waitingTarget(agents, undefined, 50)).toEqual({ id: 'b', permission: true });
    expect(nextReceptionDecision(agents, 50, [])).toEqual({ agent: a, route: 'session' });
    expect(initialChatAgent(agents, undefined, 50, ['one'])).toBe('b');
    expect(attentionQueue(agents, 100, ['one'])).toEqual({ requests: [], sessions: [b] });
    expect(attentionQueue(agents, 50, ['two'])).toEqual({ requests: [], sessions: [a] });
    expect(attentionQueue(agents, 50, [], false)).toEqual({ requests: [], sessions: [a, b] });
  }
});

it('opens a waiting session after the last card, never routing a stale or visitor action', () => {
  const select = vi.fn(), announce = vi.fn();
  const store = { mock: true, replaying: false, connection: 'mock', liveSnapshot: { agents: [a, c] } };
  const ctx = { root: { hidden: false }, store, prefs: { hiddenAccounts: [] }, now: () => 50,
    selection: () => null, select, announce };
  const focus = (visit = false) => focusNextRequest({ ...ctx, visit: visit ? {} : undefined } as unknown as UiContext);
  focus();
  expect(select).toHaveBeenCalledWith({ type: 'agent', id: 'a' }, { focus: true });
  expect(announce.mock.calls[0][0]).toContain('A');
  focus(true);
  store.replaying = true;
  focus();
  store.replaying = false;
  store.mock = false;
  store.connection = 'closed';
  focus();
  expect(select).toHaveBeenCalledTimes(1);
  expect(new Set(announce.mock.calls.map(([text]) => text)).size).toBe(3);
});
