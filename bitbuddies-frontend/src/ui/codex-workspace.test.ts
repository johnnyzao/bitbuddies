import { afterEach, expect, it, vi } from 'vitest';
import type { AgentInfo } from '../../../shared/types';
import type { UiContext } from './context';
import { CodexWorkspace } from './codex-workspace';

afterEach(() => vi.unstubAllGlobals());

it('keeps new chat available after a failed turn leaves the office', () => {
  const workspace = new CodexWorkspace({ store: { snapshot: { agents: [], rooms: [] } } } as unknown as UiContext);
  const failed = {
    id: 'existing', project: 'Work', thread: 'thread', status: 'idle' as const, error: 'Interrupted',
    revision: 3, attachmentIds: [], intervention: null,
  };
  workspace.data = { ready: true, root: '/projects', projects: ['Work'], attachments: true, tabs: [failed] };
  expect(workspace.failedStart('Work')).toBeUndefined();
  workspace.data.tabs.push({ ...failed, id: 'unstarted', thread: null });
  expect(workspace.failedStart('Work')?.id).toBe('unstarted');
  expect(workspace.failedStart('Work', new Set(['unstarted']))).toBeUndefined();
  expect(workspace.data.tabs.some(tab => tab.id === 'unstarted')).toBe(true);
  expect(workspace.failedStart('Other')).toBeUndefined();
});

it('fetches messages only when the selected conversation revision changes', async () => {
  const agent = {
    id: 'agent', kind: 'main', provider: 'codex', status: 'idle', sessionId: 'session', roomId: 'room',
  } as AgentInfo;
  const invalidate = vi.fn();
  const workspace = new CodexWorkspace({
    invalidate,
    store: { mock: false, replaying: false, snapshot: { agents: [agent], rooms: [{ id: 'room', path: '/projects/Work' }] } },
  } as unknown as UiContext);
  let poll!: () => void;
  vi.stubGlobal('location', new URL('http://localhost/'));
  vi.stubGlobal('window', { setInterval: (callback: () => void) => { poll = callback; return 1; } });
  let revision = 1;
  const fetch = vi.fn(async (path: string) => {
    if (path.endsWith('/overview')) return Response.json({
      ready: true, root: '/projects', projects: ['Work'],
      tabs: [{ id: 'tab', project: 'Work', thread: agent.sessionId, revision, attachmentIds: [] }],
    });
    return Response.json({ revision, messages: [{ text: String(revision) }] });
  });
  vi.stubGlobal('fetch', fetch);

  workspace.track(true, undefined);
  await vi.waitFor(() => expect(workspace.ready).toBe(true));
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/bitbuddies/codex/overview']);
  workspace.track(true, agent);
  await vi.waitFor(() => expect(workspace.tabFor(agent)?.messages[0]?.text).toBe('1'));
  invalidate.mockClear();
  poll();
  await vi.waitFor(() => expect(invalidate).toHaveBeenCalled());
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/overview'))).toHaveLength(3);
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/conversation'))).toHaveLength(1);
  revision += 1;
  poll();
  await vi.waitFor(() => expect(workspace.tabFor(agent)?.messages[0]?.text).toBe('2'));
  expect(fetch.mock.calls.filter(([url]) => url.endsWith('/conversation'))).toHaveLength(2);
});
