import { afterEach, expect, it, vi } from 'vitest';
import type { FeedItem, Notice, OfficeSnapshot } from '../../../shared/types';
import { OfficeStore } from './store';

class BrowserStream extends EventTarget {
  readyState = 0;
  close = vi.fn();
  packet(type: string, value: unknown) {
    this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(value) }));
  }
  fail() {
    this.readyState = 2;
    this.dispatchEvent(new Event('error'));
  }
}

function session(entryUrl?: string) {
  const sources: BrowserStream[] = [];
  const store = new OfficeStore({ entryUrl, eventSource: () => {
    const source = new BrowserStream();
    sources.push(source);
    return source;
  } });
  store.connect();
  return { store, sources };
}

function frame(rev: number, build?: string): OfficeSnapshot {
  return { rev, serverTime: 71_000, agents: [], accounts: [], rooms: [],
    meta: { startedAt: 400, version: '2.7.1', sources: [], demo: false, build } };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('cancels the old retry on manual or online recovery and removes the online subscription on disconnect', () => {
  vi.useFakeTimers();
  const network = new EventTarget();
  const add = vi.fn(network.addEventListener.bind(network));
  const remove = vi.fn(network.removeEventListener.bind(network));
  vi.stubGlobal('addEventListener', add);
  vi.stubGlobal('removeEventListener', remove);
  const { store, sources } = session();
  sources[0].fail();
  expect(store.connection).toBe('closed');
  expect(store.nextRetryAt).not.toBeNull();
  store.reconnectNow();
  expect(sources).toHaveLength(2);
  expect(store.nextRetryAt).toBeNull();
  vi.advanceTimersByTime(35_000);
  expect(sources).toHaveLength(2);
  sources[1].fail();
  network.dispatchEvent(new Event('online'));
  expect(sources).toHaveLength(3);
  sources[2].dispatchEvent(new Event('open'));
  expect(store.connection).toBe('open');
  sources[2].fail();
  expect(store.nextRetryAt).toBe(Date.now() + 2_000);
  store.disconnect();
  expect(remove.mock.calls).toEqual(add.mock.calls);
  network.dispatchEvent(new Event('online'));
  vi.advanceTimersByTime(35_000);
  expect(sources).toHaveLength(3);
  store.connect();
  store.connect();
  expect(add).toHaveBeenCalledTimes(2);
  store.disconnect();
});

it('backs off at the expected elapsed intervals and restarts the delay after the stream opens', () => {
  vi.useFakeTimers();
  vi.setSystemTime(130_000);
  const { store, sources } = session();
  const waits = [2_000, 4_000, 8_000, 16_000, 30_000, 30_000];
  for (const [failures, wait] of waits.entries()) {
    sources.at(-1)!.fail();
    expect(store.nextRetryAt).toBe(Date.now() + wait);
    vi.advanceTimersByTime(wait - 1);
    expect(sources).toHaveLength(failures + 1);
    vi.advanceTimersByTime(1);
    expect(sources).toHaveLength(failures + 2);
  }
  sources.at(-1)!.dispatchEvent(new Event('open'));
  sources.at(-1)!.fail();
  expect(store.nextRetryAt).toBe(Date.now() + 2_000);
  store.disconnect();
});

it('delivers notices independently and de-duplicates the same journal row across packets', () => {
  const { store, sources: [stream] } = session();
  const journal = vi.fn();
  const banner = vi.fn();
  store.on('feed', journal);
  store.on('notice', banner);
  const activity = { id: 'check-2', kind: 'other', text: 'Proofread the agenda', at: 44, icon: '…' } as const;
  const entry: FeedItem = { id: 'page-38', agentId: 'desk-37', roomId: 'studio', account: 'fixture',
    agentName: 'Sol', roomName: 'Studio', activity };
  const notice: Notice = { id: 'message-8', level: 'info', text: 'Studio', at: 44 };
  stream.packet('feed', [entry, entry]);
  stream.packet('notice', notice);
  stream.packet('feed', [entry]);
  expect(journal.mock.calls).toEqual([[[entry]]]);
  expect(banner.mock.calls).toEqual([[notice]]);
  expect(store.feed).toEqual([entry]);
  store.disconnect();
});

it('announces the first build mismatch only when the page itself has an emitted build id', () => {
  for (const [url, expected] of [
    ['https://office.example.test/bundle/main-River.js', [{ current: 'main-River', build: 'main-Elm' }]],
    ['https://office.example.test/src/main.ts', []],
  ] as const) {
    const { store, sources: [stream] } = session(url);
    const updates = vi.fn();
    store.on('update', updates);
    for (const [i, build] of [undefined, 'main-River', 'main-Elm', 'main-Ash'].entries()) {
      stream.packet('snapshot', frame(i + 1, build));
    }
    expect(updates.mock.calls.flat()).toEqual(expected);
    store.disconnect();
  }
});

it('advances the resumed live clock by elapsed local time without carrying over the replay clock', () => {
  vi.useFakeTimers();
  vi.setSystemTime(510_000);
  const { store, sources: [stream] } = session();
  stream.packet('snapshot', frame(1));
  store.pushReplay({ ...frame(7), serverTime: 410 });
  vi.advanceTimersByTime(3_100);
  expect(store.snapshot?.serverTime).toBe(410);
  stream.packet('snapshot', { ...frame(2), serverTime: 74_100 });
  vi.advanceTimersByTime(800);
  store.stopReplay();
  expect([store.snapshot?.rev, store.snapshot?.serverTime]).toEqual([2, 74_900]);
  store.disconnect();
});

it('starts either kind of demonstration request immediately without a network connection', () => {
  vi.useFakeTimers();
  const wantFetch = vi.fn();
  vi.stubGlobal('fetch', wantFetch);
  const store = new OfficeStore({ mock: true, search: '?sessions=9&seed=306' });
  store.connect();
  for (const kind of ['permission', 'question'] as const) {
    const id = store.simulateRequest(kind);
    expect(id).toBeTruthy();
    const actor = store.snapshot?.agents.find(row => row.id === id);
    expect(actor?.status).toBe('waiting');
    expect(Boolean(actor?.permission?.questions?.length)).toBe(kind === 'question');
  }
  expect(wantFetch).not.toHaveBeenCalled();
  store.disconnect();
});

it('sends an encoded character target with the JSON contract and leaves rehearsal untouched', async () => {
  const http = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(Response.json({ error: 'The studio is read only' }, { status: 403 }))
    .mockRejectedValueOnce(new Error('synthetic disconnect'));
  vi.stubGlobal('fetch', http);
  const store = new OfficeStore();
  const id = 'desk:qa/07';
  const character = { name: 'Ivo', seed: 78, parts: { top: '#435678' } };
  expect(await store.saveCharacter(id, character)).toBeUndefined();
  expect(await store.saveCharacter(id, character)).toBe('The studio is read only');
  expect(await store.resetCharacter(id)).toMatch(/connection/i);
  const requests = http.mock.calls.map(([url, init]) => [url, init?.method, JSON.parse(String(init?.body))]);
  const path = '/api/agents/desk%3Aqa%2F07/character';
  expect(requests).toEqual([[path, 'PUT', character], [path, 'PUT', character], [path, 'DELETE', {}]]);
  const mock = new OfficeStore({ mock: true });
  expect(await mock.resetCharacter(id)).toMatch(/live office/i);
  expect(http).toHaveBeenCalledTimes(3);
});
