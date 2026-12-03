import { expect, it } from 'vitest';
import { DemoSimulator } from '../../../../shared/demo/simulator';
import type { OfficeSnapshot } from '../../../../shared/types';
import { officeArt } from '../../art/office-art';
import { DEFAULT_WORLD_OPTIONS } from '../api';
import { Sim } from './sim';

const start = Date.UTC(2026, 8, 29, 13, 30);

function prepare(seed: number) {
  return new Sim(officeArt, () => ({ ...DEFAULT_WORLD_OPTIONS, liveliness: 'lively' }), null, { patioSeed: seed });
}

function observable(office: Sim) {
  return Array.from(office.chars, ([id, person]) => [id, person.x, person.y, person.dir, person.pose]);
}

it.each([128, 371, 592])('keeps actors and furniture consistent during a deterministic office rehearsal (%s)', seed => {
  const demo = new DemoSimulator({ seed, sessions: 10, idPrefix: 'demo:' }, start);
  const first = prepare(seed), second = prepare(seed);
  const observed = new Set<string>();
  let samplesWithMovement = 0;
  let previous = '';
  for (let frame = 0; frame <= 1_800; frame++) {
    const now = start + frame * 100;
    if (frame % 10 === 0) {
      demo.tick(now);
      const snap = demo.snapshot(now);
      first.applySnapshot(snap, now);
      second.applySnapshot(snap, now);
    }
    first.update(100, now);
    second.update(100, now);
    if (frame % 17 !== 0) continue;
    const scene = observable(first);
    expect(scene).toEqual(observable(second));
    expect(scene.every(([, x, y]) => Number.isFinite(x) && Number.isFinite(y))).toBe(true);
    const fingerprint = JSON.stringify(scene);
    samplesWithMovement += Number(fingerprint !== previous);
    previous = fingerprint;
    for (const id of first.chars.keys()) observed.add(id);
  }
  expect(samplesWithMovement).toBeGreaterThan(70);
  expect(observed.size).toBeGreaterThanOrEqual(10);
  expect(first.rooms.size).toBeGreaterThan(0);
});

it('reconciles an approval, work resumption and removal without leaving a stale agent or room', () => {
  const base = new DemoSimulator({ seed: 56, sessions: 4, idPrefix: 'demo:' }, start).snapshot(start);
  const agent = base.agents.find(actor => actor.kind === 'main')!;
  const follow = (current: OfficeSnapshot['agents'][number]['status'], at: number): OfficeSnapshot => ({
    ...base, serverTime: at, rev: at, agents: [{ ...agent, status: current, statusSince: at,
      ...(current === 'waiting' && { waitingFor: 'Review operation' }) }],
  });
  const office = prepare(53);
  office.applySnapshot(follow('working', start), start);
  expect(office.person(agent.id)).toBeDefined();
  const step = (a: number, b: number) => {
    for (let elapsed = a; elapsed <= b; elapsed += 100) office.update(100, start + elapsed);
  };
  office.applySnapshot(follow('waiting', start + 2_000), start + 2_000);
  step(2_000, 20_000);
  expect(office.person(agent.id)?.info.status).toBe('waiting');
  office.applySnapshot(follow('working', start + 21_000), start + 21_000);
  step(21_000, 35_000);
  expect(office.person(agent.id)?.info.status).toBe('working');
  const removal = start + 36_000;
  const empty = { ...base, serverTime: removal, rev: removal, agents: [], rooms: [] };
  office.applySnapshot(empty, removal);
  office.applySnapshot({ ...empty, serverTime: removal + 8_000, rev: removal + 8_000 }, removal + 8_000);
  step(44_000, 150_000);
  expect(office.person(agent.id)).toBeUndefined();
  expect(office.rooms.size).toBe(0);
});
