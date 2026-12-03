import { expect, it } from 'vitest';
import type { SpotDef } from '../layout/types';
import {
  canDismantle, chooseSeat, IDLE_WEIGHTS, idleSitMs, isLastInRoom, isLongIdle, lightLevel,
  modeFor, pickIdleActivity, screenModeFor, shouldRun,
} from './behavior';
import { Elevator } from './elevator';
import { SpotRegistry } from './spots';

it('projects work, approvals, delivery and departure into distinct office behavior', () => {
  expect(modeFor('offline', { kind: 'main' })).toBe('leave');
  expect(modeFor('working', { kind: 'sub', parentGone: true })).toBe('leave');
  expect(modeFor('done', { kind: 'sub', parentGone: false })).toBe('deliver');
  expect(modeFor('done', { kind: 'main' })).toBe('idle');
  expect(modeFor('idle', { kind: 'main' })).toBe('idle');
  expect(modeFor('waiting', { kind: 'sub' })).toBe('wait');
  expect(modeFor('working', { kind: 'main' })).toBe('work');
  expect([shouldRun(12, 'work'), shouldRun(15, 'work'), shouldRun(3, 'wait'), shouldRun(42, 'idle')]).toEqual([false, true, true, false]);
  expect(isLongIdle('working', 716, 601_010)).toBe(false);
  expect(isLongIdle('idle', 716, 600_716)).toBe(false);
  expect(isLongIdle('idle', 716, 600_717)).toBe(true);
});

it('renders a useful monitor theme for each work family', () => {
  const samples = [
    ['edit', 'code'], ['write', 'code'], ['test', 'terminal'], ['git', 'terminal'], ['web', 'browser'],
    ['search', 'search'], ['read', 'docs'], ['plan', 'tasks'], ['ask', 'chat'], ['error', 'alert'], [undefined, 'code'],
  ] as const;
  expect(samples.map(([activity]) => screenModeFor(activity))).toEqual(samples.map(([, screen]) => screen));
});

it('honors outing closures and keeps coffee the dominant indoor break before scaling by liveliness', () => {
  const available = { patio: false, bathroom: false, pingpong: false, talk: false };
  const bins = new Map<string, number>();
  for (let i = 0; i < 1_000; i++) {
    const activity = pickIdleActivity(() => (i + .5) / 1_000, available);
    expect(activity).not.toBeNull();
    expect(Object.keys(available)).not.toContain(activity);
    bins.set(activity!, 1 + (bins.get(activity!) ?? 0));
  }
  expect([...bins.keys()].sort((a, b) => bins.get(b)! - bins.get(a)!)[0]).toBe('coffee');
  const closed = Object.fromEntries(Object.keys(IDLE_WEIGHTS).map(activity => [activity, false]));
  expect(pickIdleActivity(() => .34, closed)).toBeNull();
  const modes = ['lively', 'normal', 'calm'] as const;
  for (const sample of [0, .12, .5, .998]) {
    const [active, ordinary, restful] = modes.map(mode => idleSitMs(() => sample, mode));
    expect(active).toBeLessThan(ordinary);
    expect(ordinary).toBeLessThan(restful);
    expect(active).toBeLessThan(10_000);
    expect(ordinary).toBeGreaterThanOrEqual(6_000);
    expect(ordinary).toBeLessThanOrEqual(20_000);
    expect(restful).toBeGreaterThanOrEqual(16_000);
  }
});

const spot = (id: string, kind: SpotDef['kind'], x: number, extra: Partial<SpotDef> = {}): SpotDef =>
  ({ id, kind, areaId: 'Print shop', tx: x, ty: 5, x: x * 16, y: 80, dir: 'down', ...extra });

it('reserves work places once, keeps unremoved claims and leaves only complete group bookings', () => {
  const desks = [
    spot('fallback', 'stand', 0), spot('guest-chair', 'stool', 1),
    spot('main-press', 'desk', 2, { rank: 6 }), spot('proof-table', 'desk', 3, { rank: 3 }),
  ];
  const places = new SpotRegistry();
  places.setSpots(desks);
  const seats = ['lead', 'assistant', 'trainee', 'visitor', 'extra'].map((guest, index) => {
    const seat = chooseSeat(desks, id => places.isFree(id), index === 0 ? 'main' : 'sub');
    if (seat) expect(places.reserve(seat.id, guest)).toBe(true);
    return seat?.id;
  });
  expect(seats).toEqual(['proof-table', 'main-press', 'guest-chair', 'fallback', undefined]);
  expect(places.reserve('main-press', 'lead')).toBe(false);
  places.release('main-press', 'lead');
  expect(places.ownerOf('main-press')).toBe('assistant');
  expect(places.setSpots(desks.slice(0, -1))).toEqual([{ spotId: 'proof-table', owner: 'lead' }]);
  expect(places.ownerOf('main-press')).toBe('assistant');
  expect(places.reserve('main-press', 'assistant')).toBe(true);

  const booths = [
    spot('counter-window', 'talk', 7, { group: 'counter' }),
    spot('counter-aisle', 'talk', 8, { group: 'counter' }),
    spot('spare', 'talk', 11, { group: 'unpaired' }),
  ];
  places.setSpots([...desks, ...booths]);
  expect(places.findFreeGroup('talk', { rng: () => .1 })?.map(row => row.id)).toEqual(['counter-window', 'counter-aisle']);
  places.reserve('counter-window', 'assistant');
  expect(places.findFreeGroup('talk')).toBeNull();
  expect(places.findFree('talk', { near: { tx: 7, ty: 5 } })?.id).toBe('counter-aisle');
  places.releaseAll('assistant');
  expect(places.ownerOf('main-press')).toBeUndefined();
  expect(places.ownerOf('counter-window')).toBeUndefined();
});

it('reclaims a room only once its last colleague leaves and the light fades', () => {
  const current = [{ id: 'rose', roomId: 'print', leaving: true }, { id: 'val', roomId: 'print', leaving: false },
    { id: 'lo', roomId: 'store', leaving: false }];
  expect(isLastInRoom('print', 'rose', current)).toBe(false);
  current[1].leaving = true;
  expect(isLastInRoom('print', 'rose', current)).toBe(true);
  const empty = { listed: false, occupants: 0, lightOn: false, dark: true, unlistedForMs: 1_800 };
  for (const obstacle of [{ listed: true }, { occupants: 1 }, { dark: false }, { lightOn: true }, { unlistedForMs: 1_799 }]) {
    expect(canDismantle({ ...empty, ...obstacle }, 1_800)).toBe(false);
  }
  expect(canDismantle(empty, 1_800)).toBe(true);
  expect(lightLevel(true, 115)).toBeLessThan(.5);
  expect(lightLevel(true, 1_700)).toBe(1);
  expect(lightLevel(false, 80)).toBeGreaterThan(.5);
  expect(lightLevel(false, 600)).toBe(0);
});

it('holds the lift for other riders and spaces successive arrivals', () => {
  const lift = new Elevator(1, 'cargo-lift');
  lift.request('proofrunner');
  lift.request('archivist');
  lift.update(.51, 960);
  expect(lift.isOpen).toBe(true);
  expect(lift.state).toBe(4);
  lift.release('proofrunner', 960);
  lift.update(.15, 1_620);
  expect(lift.isOpen).toBe(true);
  lift.release('archivist', 1_620);
  lift.update(.15, 2_269);
  expect(lift.isOpen).toBe(true);
  lift.update(.51, 2_271);
  expect(lift.state).toBe(0);
  expect(lift.reserveAppear(3_100)).toBe(3_100);
  expect(lift.reserveAppear(3_101)).toBeGreaterThan(3_500);
});
