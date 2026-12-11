import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AccessInfo, OfficeSnapshot } from '../../../shared/types';
import { access, fallbackAccess, loadAccess, onAccessChange, onHost, ownerAccess, remoteLogout, setAccess } from './access';
import { mockOptionsFrom, OfficeStore, pageBuild, reconnectDelay } from './store';

const allowed: AccessInfo = {
  local: false, remote: true, permissions: true, terminal: false, messages: false, spawn: false,
};

function requestedRevision(rev: number, version = 'test-client'): OfficeSnapshot {
  return { rev, serverTime: rev * 250, rooms: [], agents: [], accounts: [],
    meta: { version, startedAt: 0, demo: false, sources: [] } };
}

class LocalEventStream extends EventTarget {
  readyState = 0;
  closed = false;
  close() { this.closed = true; }
  send(type: string, value: unknown) {
    this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(value) }));
  }
  interrupt(permanent: boolean) {
    this.readyState = permanent ? 2 : 0;
    this.dispatchEvent(new Event('error'));
  }
}

function connection() {
  const opened: LocalEventStream[] = [];
  const open = vi.fn(() => {
    const stream = new LocalEventStream();
    opened.push(stream);
    return stream;
  });
  return { store: new OfficeStore({ eventSource: open }), open, opened };
}

afterEach(() => {
  setAccess(null);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('browser access boundary', () => {
  it.each(['localhost', '[::1]', 'office.localhost', '127.53.20.88'])('recognizes %s as local without enabling spawn', host => {
    expect(fallbackAccess(host)).toEqual({ local: true, remote: false, terminal: true, permissions: true, messages: true, spawn: false });
  });

  it.each(['office.example.test', 'localhost.example.test', '128.0.0.1', ''])('gives %s no implicit capability', host => {
    expect(Object.values(fallbackAccess(host))).not.toContain(true);
  });

  it('updates access only for a valid new policy and retains it on a transient failure', async () => {
    const navigate = vi.fn();
    const notified = vi.fn();
    const stop = onAccessChange(notified);
    try {
      const read = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json(allowed))
        .mockResolvedValueOnce(Response.json({ ...allowed, terminal: null }))
        .mockResolvedValueOnce(Response.json({ ...allowed }))
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce(Response.json({ ...allowed, terminal: true }));
      for (let i = 0; i < 4; i++) expect(await loadAccess(read, navigate)).toEqual(allowed);
      expect((await loadAccess(read, navigate)).terminal).toBe(true);
      expect(notified).toHaveBeenCalledTimes(2);
      expect(read.mock.calls[0]).toEqual(['/api/access', expect.objectContaining({ credentials: 'same-origin', cache: 'no-store' })]);
      expect(navigate).not.toHaveBeenCalled();
    } finally { stop(); }
  });

  it('navigates on a missing login or successful logout, but not a failed logout', async () => {
    const navigate = vi.fn();
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    setAccess(allowed);
    await loadAccess(request, navigate);
    expect(access()).toEqual(allowed);
    expect(navigate.mock.calls).toEqual([['/circuit/login/']]);
    expect(await remoteLogout(request, navigate)).toBe(false);
    expect(navigate).toHaveBeenCalledTimes(1);
    expect(await remoteLogout(request, navigate)).toBe(true);
    expect(navigate).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[2]).toEqual(['/api/remote/logout', expect.objectContaining({ method: 'POST', body: '{}' })]);
  });
});

describe('office owner from another machine', () => {
  const remote: AccessInfo = { remote: true, local: false, permissions: true, messages: true, terminal: true, spawn: true };

  it('treats only a full-access remote session as the owner', () => {
    expect(ownerAccess({ ...remote, owner: true }, 'home.local')).toBe(true);
    expect(ownerAccess(remote, 'home.local')).toBe(false);
    expect(ownerAccess({ ...remote, owner: false }, 'localhost')).toBe(false);
  });

  it('keeps the owner on the host to loopback addresses', () => {
    expect(ownerAccess(fallbackAccess('localhost'), 'localhost')).toBe(true);
    expect(ownerAccess(fallbackAccess('192.168.1.20'), '192.168.1.20')).toBe(false);
  });

  it('places host actions only before a browser on the office machine', () => {
    expect(onHost(fallbackAccess('127.0.0.1'), '127.0.0.1')).toBe(true);
    expect(onHost({ ...remote, owner: true }, 'home.local')).toBe(false);
  });
});

describe('office event transport', () => {
  it('opens at most one stream and ignores packets from a retired connection', () => {
    const { store, open, opened } = connection();
    const heard = vi.fn();
    const unsubscribe = store.on('snapshot', heard);
    store.connect();
    store.connect();
    expect(open.mock.calls).toEqual([['/api/stream']]);
    opened[0].dispatchEvent(new Event('open'));
    opened[0].send('snapshot', requestedRevision(90));
    store.reconnectNow();
    expect(opened[0].closed).toBe(true);
    opened[0].send('snapshot', requestedRevision(91));
    opened[1].send('snapshot', requestedRevision(92));
    unsubscribe();
    opened[1].send('snapshot', requestedRevision(93));
    store.disconnect();
    expect(opened[1].closed).toBe(true);
    expect(heard.mock.calls.map(([frame]) => frame.rev)).toEqual([90, 92]);
  });

  it('waits for the browser first, then backs off on terminal failures and cancels after stopping', () => {
    vi.useFakeTimers();
    vi.setSystemTime(30_000);
    const { store, opened } = connection();
    store.connect();
    opened[0].interrupt(false);
    vi.advanceTimersByTime(60_000);
    expect(opened).toHaveLength(1);
    expect(store.nextRetryAt).toBeNull();
    for (let attempt = 0; attempt < 4; attempt++) {
      opened.at(-1)!.interrupt(true);
      const wait = reconnectDelay(attempt);
      expect(store.nextRetryAt).toBe(Date.now() + wait);
      vi.advanceTimersByTime(wait - 1);
      expect(opened).toHaveLength(attempt + 1);
      vi.advanceTimersByTime(1);
      expect(opened).toHaveLength(attempt + 2);
    }
    opened.at(-1)!.interrupt(true);
    expect(store.nextRetryAt).toBe(Date.now() + 30_000);
    store.disconnect();
    vi.advanceTimersByTime(60_000);
    expect(opened).toHaveLength(5);
  });

  it('keeps refreshing the live frame while a recording is displayed', () => {
    const { store, opened: streams } = connection();
    const visible: number[] = [];
    const stop = store.on('snapshot', ({ rev }) => visible.push(rev));
    store.connect();
    const [stream] = streams;
    stream.send('snapshot', requestedRevision(20));
    store.pushReplay(requestedRevision(40, 'timelapse'));
    stream.send('snapshot', requestedRevision(21));
    stream.send('snapshot', requestedRevision(22));
    expect(store.snapshot?.rev).toBe(40);
    expect(store.liveSnapshot?.rev).toBe(22);
    store.stopReplay();
    expect(visible).toEqual([20, 40, 22]);
    stop();
    store.disconnect();
  });

  it('ignores malformed JSON without dropping the next valid packet', () => {
    const { store, opened } = connection();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    store.connect();
    opened[0].dispatchEvent(new MessageEvent('snapshot', { data: '{' }));
    expect(store.snapshot).toBeNull();
    opened[0].send('snapshot', requestedRevision(23));
    expect(store.snapshot?.rev).toBe(23);
    expect(warn).toHaveBeenCalledOnce();
    store.disconnect();
  });

  it.each([
    ['', { speed: 1, sessions: 12 }],
    ['?speed=400&sessions=100&seed=2.7&noquota=1', { speed: 50, sessions: 40, seed: 2, codexNoQuota: true }],
    ['?speed=0&sessions=0&seed=-2', { speed: 1, sessions: 0 }],
    ['?speed=2.75&sessions=3.9', { speed: 2.75, sessions: 3 }],
  ])('normalizes the demonstration options from %s', (query, expected) => {
    expect(mockOptionsFrom(query)).toEqual(expected);
  });

  it('accepts build ids only from an emitted browser entry', () => {
    expect(pageBuild('https://office.example.test/bundle/main-R9_V7.js?next=1')).toBe('main-R9_V7');
    for (const url of ['main.js', 'https://office.example.test/bundle/app-R9_V7.js']) expect(pageBuild(url)).toBeUndefined();
  });
});
