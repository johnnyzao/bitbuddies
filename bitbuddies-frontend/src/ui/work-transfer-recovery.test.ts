import { afterEach, expect, it, vi } from 'vitest';
import type { AgentInfo, Provider } from '../../../shared/types';
import { setAccess } from '../net/access';
import type { UiContext } from './context';
import { recoverTransfer } from './work-transfer-launch';
import { transferExcerpt } from './work-transfer-model';

afterEach(() => { vi.unstubAllGlobals(); setAccess(null); });

function office(provider: Provider) {
  setAccess({ remote: true, owner: true, terminal: true, local: false, permissions: true, messages: true, spawn: true });
  const source = { provider, id: 'source', account: 'one', sessionId: 'original', kind: 'main', roomId: 'app', status: 'working' } as AgentInfo;
  const target = { ...source, id: 'destination', account: 'two', sessionId: 'new', claudeJobId: 'job' };
  const agents = [source, { ...source, id: 'decoy', sessionId: 'nearby' }, target];
  const snapshot = { agents, meta: { startedAt: 12 }, rooms: [{ id: 'app', path: '/projects/app' }] };
  const ctx = { store: { connection: 'open', snapshot, liveSnapshot: snapshot,
    room: (id: string) => snapshot.rooms.find(item => item.id === id) },
    prefs: { hiddenAccounts: [] as string[] }, agent: (id: string) => agents.find(agent => agent.id === id), invalidate: vi.fn() };
  return { ctx: ctx as unknown as UiContext, source, target, agents, hidden: ctx.prefs.hiddenAccounts };
}

it.each(['codex', 'claude', 'antigravity'] as const)('recovers %s by launch identity with a single read and no prompt', async provider => {
  const { ctx, target, source } = office(provider);
  const body = provider === 'codex' ? { ready: true, root: '/projects', tabs: [
    { id: 'other', project: 'app', thread: 'nearby' }, { id: 'launch', project: 'app', thread: 'new' },
  ] } : { id: 'launch', status: 'opened', how: 'cli', jobId: 'job', agentId: 'destination' };
  const read = vi.fn(async (_url: string, _init: RequestInit) => Response.json(body));
  vi.stubGlobal('fetch', read);
  expect(await recoverTransfer(ctx, source, { started: 12, launch: 'launch' })).toBe(target);
  expect(read).toHaveBeenCalledTimes(1);
  const [, init] = read.mock.calls[0];
  expect(init.method ?? 'GET').toBe('GET');
  expect(init.body).toBeUndefined();
});

it('refuses guesses after restart, ambiguous claims, account hiding, project changes and loss of access', async () => {
  const { ctx, target, source, agents, hidden } = office('claude');
  const read = vi.fn();
  vi.stubGlobal('fetch', read);
  const confirmed = { started: 12, target: { session: 'new', account: 'two' } };
  expect(await recoverTransfer(ctx, source, { started: 11, launch: 'launch' })).toBeUndefined();
  expect(await recoverTransfer(ctx, source, { started: 12 })).toBeUndefined();
  expect(await recoverTransfer(ctx, source, confirmed)).toBe(target);
  agents.push({ ...target, id: 'another' });
  expect(await recoverTransfer(ctx, source, confirmed)).toBeUndefined();
  agents.pop();
  hidden.push('two');
  expect(await recoverTransfer(ctx, source, confirmed)).toBeUndefined();
  hidden.pop();
  target.roomId = 'different';
  expect(await recoverTransfer(ctx, source, confirmed)).toBeUndefined();
  target.roomId = 'app';
  setAccess({ remote: true, local: false, terminal: true, spawn: true, messages: false, permissions: false });
  expect(await recoverTransfer(ctx, source, confirmed)).toBeUndefined();
  expect(read).not.toHaveBeenCalled();
});

it('does not pair a new request with an earlier turn’s answer', () => {
  expect(transferExcerpt([{ id: 'a', at: 1, kind: 'assistant', text: 'Old' },
    { id: 'b', at: 2, kind: 'user', text: 'Next task' }])).toEqual({ request: 'Next task', reply: undefined });
});
