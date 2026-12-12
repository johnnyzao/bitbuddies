import { afterEach, expect, it, vi } from 'vitest';
import { DecisionReceipts } from './decision-receipts';
import { OfficeStore } from './store';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const owner = { id: 'a', sessionId: 'original' };

const outcomes = ['completed', 'received', 'elsewhere', 'expired', 'closed', 'unavailable'] as const;
const failures = ['offline', 404, 409, 502, 504] as const;
it.each(failures.flatMap(fault => outcomes.map(result => ({ fault, result }))))(
  'reconciles POST $fault with $result without resending the decision',
  async ({ fault, result }) => {
    vi.useFakeTimers();
    const stream = Object.assign(new EventTarget(), { readyState: 1, close: vi.fn() });
    const store = new OfficeStore({ eventSource: () => stream });
    const request = 'synthetic-' + fault + '-' + result;
    let reads = 0, posts = 0;
    const fetcher = vi.fn(async (path: string, init: RequestInit) => {
      if (init.method === 'POST') {
        posts++;
        if (fault === 'offline') throw new TypeError('connection lost');
        return Response.json({}, { status: fault });
      }
      if (++reads === 1) throw new TypeError('interrupted receipt');
      return Response.json({ status: result === 'unavailable' ? 'working' : result });
    });
    vi.stubGlobal('fetch', fetcher);
    try {
      store.connect();
      stream.dispatchEvent(new Event('open'));
      const agent = { ...owner, status: 'waiting', permission: { id: request, provider: 'codex' } };
      stream.dispatchEvent(new MessageEvent('snapshot', { data: JSON.stringify({
        rev: 1, serverTime: Date.now(), agents: [agent], accounts: [], rooms: [], meta: { startedAt: 1 },
      }) }));
      expect(await store.decidePermission(request, { behavior: 'allow' })).toBeTruthy();
      await vi.advanceTimersByTimeAsync(0);
      expect(store.receipts.forAgent(owner)?.state).toBe('unknown');
      await vi.advanceTimersByTimeAsync(120_000);
      expect(store.receipts.forAgent(owner)?.state).toBe(result === 'unavailable' ? 'unknown' : result);
      expect(posts).toBe(1);
      expect(reads).toBe(result === 'unavailable' ? 9 : 2);
      expect(fetcher.mock.calls.every(([path, init]) => path === '/api/permissions/' + request +
        (init.method === 'POST' ? '/decision' : '/receipt'))).toBe(true);
    } finally { store.disconnect(); }
  },
);

it('only confirms a matching receipt, never a status change or a previous session', async () => {
  vi.useFakeTimers();
  const read = vi.fn().mockResolvedValueOnce('working').mockResolvedValueOnce('completed');
  const book = new DecisionReceipts(vi.fn(), read);
  const finish = book.begin(owner, 'r', 'deny');
  expect(book.forAgent(owner)).toBeUndefined();
  finish('confirming');
  await vi.advanceTimersByTimeAsync(0);
  expect(book.forAgent(owner)?.state).toBe('confirming');
  expect(book.forAgent({ ...owner, sessionId: 'other' })).toBeUndefined();
  await vi.advanceTimersByTimeAsync(1000);
  expect(book.forAgent(owner)?.state).toBe('completed');
  expect(read).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(180000);
  expect(book.forAgent(owner)).toBeUndefined();
});

it('ignores a delayed response for an older operation and stops after disconnect', async () => {
  vi.useFakeTimers();
  const read = vi.fn().mockResolvedValue('completed');
  const book = new DecisionReceipts(vi.fn(), read);
  const old = book.begin(owner, 'old', 'allow');
  book.begin(owner, 'new', 'deny')('received');
  old('confirming');
  expect(book.forAgent(owner)?.request).toBe('new');
  expect(read).not.toHaveBeenCalled();
  book.begin(owner, 'last', 'answer')('unknown');
  book.clear();
  await vi.runAllTimersAsync();
  expect(book.forAgent(owner)).toBeUndefined();
});

it('reconciles an ambiguous result with reads only and never repeats the decision', async () => {
  vi.useFakeTimers();
  const read = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue('elsewhere');
  const book = new DecisionReceipts(vi.fn(), read);
  book.begin(owner, 'r', 'allow')('unknown');
  await vi.advanceTimersByTimeAsync(1000);
  expect(book.forAgent(owner)?.state).toBe('elsewhere');
  expect(read.mock.calls).toEqual([['r'], ['r']]);
});

it('keeps the guided demo local and rejects duplicate decisions for the same card', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(1800000000000);
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const store = new OfficeStore({ mock: true, search: '?mock=1&sessions=5&seed=9' });
  try {
    store.connect();
    const hidden = store.snapshot!.agents.map(agent => agent.account);
    expect(store.simulateRequest('permission', hidden)).toBeUndefined();
    const id = store.simulateRequest('permission')!;
    const agent = store.agent(id)!;
    const request = agent.permission!.id;
    const decision = { behavior: 'deny', message: 'Keep the previous setting.' } as const;
    expect(await store.decidePermission(request, decision)).toBeUndefined();
    expect(store.agent(id)?.permission).toBeUndefined();
    expect(store.receipts.forAgent(agent)?.state).toBe('simulated');
    expect(await store.decidePermission(request, decision)).toBeTruthy();
    expect(fetcher).not.toHaveBeenCalled();
  } finally { store.disconnect(); }
});
