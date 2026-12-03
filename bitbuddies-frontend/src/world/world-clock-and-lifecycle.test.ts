import { afterEach, expect, it, vi } from 'vitest';
import type { AgentInfo, OfficeSnapshot } from '../../../shared/types';
import { OfficeStore } from '../net/store';
import { createWorld } from './index';
import { animScale, snapshotAtWorldTime } from './playback';
import { Overlay } from './render/overlay';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('slows fast replay gestures without moving them when playback is paused', () => {
  for (const speed of [0, -3, Number.NaN, Infinity]) expect(animScale(speed)).toBe(0);
  expect([1, 25, 100, 400, 900, 12_000].map(animScale)).toEqual([1, 4, 8, 15, 16, 16]);
});

it('preserves elapsed ages on a scene clock ahead of or behind the stored frame', () => {
  const agent: AgentInfo = {
    id: 'typesetter', kind: 'main', roomId: 'press-room', name: 'Inez', look: 'f', role: 'Lead',
    sessionId: 'synthetic-shift', account: 'workshop', status: 'shell', seed: 78,
    startedAt: 700, lastEventAt: 1_900, statusSince: 2_400, recent: [], tasks: [],
    stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
    activity: { id: 'proof', kind: 'read', icon: '', text: 'Proof read', at: 1_900 },
    shells: [{ id: 'press-job', label: 'Typesetting', kind: 'shell', background: true, startedAt: 2_250 }],
  };
  const frame: OfficeSnapshot = {
    rev: 18, serverTime: 3_000, rooms: [], agents: [agent], accounts: [],
    meta: { demo: false, startedAt: 700, sources: [], version: 'test-fixture' },
  };
  const unchanged = structuredClone(frame);

  for (const sceneClock of [325, 14_500]) {
    const moved = snapshotAtWorldTime(frame, sceneClock);
    const [visible] = moved.agents;
    expect(moved.serverTime).toBe(sceneClock);
    expect(sceneClock - visible.statusSince).toBe(600);
    expect(sceneClock - visible.shells![0].startedAt).toBe(750);
    expect([visible.startedAt, visible.lastEventAt, visible.activity?.at]).toEqual([700, 1_900, 1_900]);
  }
  expect(frame).toEqual(unchanged);
  expect(snapshotAtWorldTime(frame, 3_000)).toBe(frame);
});

it('lets only the currently mounted world respond to font loads', () => {
  const fonts = new EventTarget();
  const document = Object.assign(new EventTarget(), { fonts });
  const canvas = Object.assign(new EventTarget(), {
    ownerDocument: document, clientWidth: 960, clientHeight: 540, width: 0, height: 0,
    style: {}, getContext: () => ({}),
  }) as unknown as HTMLCanvasElement;
  const invalidate = vi.spyOn(Overlay.prototype, 'resetCaches');
  vi.stubGlobal('document', document);
  vi.stubGlobal('window', new EventTarget());
  vi.stubGlobal('Image', class { src = ''; });
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 11));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
  const office = new OfficeStore();

  for (const mount of [1, 2, 3]) {
    const world = createWorld(canvas, office);
    try {
      fonts.dispatchEvent(new Event('loadingdone'));
      expect(invalidate).toHaveBeenCalledTimes(mount);
    } finally { world.destroy(); }
    fonts.dispatchEvent(new Event('loadingdone'));
    expect(invalidate).toHaveBeenCalledTimes(mount);
  }
  office.disconnect();
});
