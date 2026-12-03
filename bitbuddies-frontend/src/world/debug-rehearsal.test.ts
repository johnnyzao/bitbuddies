import { afterEach, expect, it, vi } from 'vitest';
import { officeArt } from '../art/office-art';
import { DemoSimulator } from '../../../shared/demo/simulator';
import { DEFAULT_WORLD_OPTIONS } from './api';
import { Camera } from './camera';
import { createDebug } from './debug';
import { RECEPTION_DOOR_TILES } from './layout/geometry';
import type { Renderer } from './render/renderer';
import { Sim } from './sim/sim';

const at = 1_800_000_000_000;
const options = () => ({ ...DEFAULT_WORLD_OPTIONS, liveliness: 'calm' as const });

function rehearsal() {
  const snapshot = new DemoSimulator({ seed: 3, sessions: 7 }, at).snapshot(at);
  const sim = new Sim(officeArt, options, null, { patioSeed: 39 });
  sim.applySnapshot(snapshot, at);
  const renderer = { hourOverride: null as number | null };
  const debug = createDebug(sim, renderer as Renderer, new Camera(), () => {});
  return { sim, snapshot, debug, renderer };
}

afterEach(() => vi.restoreAllMocks());

it('overlays a single shell timeline without editing the report or other jobs', () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(at + 12_000);
  const { sim, snapshot, debug } = rehearsal();
  const actor = snapshot.agents.find(report => report.status === 'idle')!;
  const original = structuredClone(snapshot);
  debug.setShells(actor.id, [{ label: 'One', ageSeconds: 30 }, { label: 'Two', ageSeconds: 18 }]);
  expect(clock).toHaveBeenCalledTimes(1);
  debug.ageShells(15);
  expect(sim.chars.get(actor.id)!.info.shells!.map(job => [job.label, job.startedAt]))
    .toEqual([['One', at - 918_000], ['Two', at - 906_000]]);
  const other = snapshot.agents.find(report => report.id !== actor.id && report.shells?.length)!;
  expect(sim.chars.get(other.id)!.info.shells).toEqual(other.shells);
  debug.finishShell(actor.id, 'failed');
  expect(sim.chars.get(actor.id)!.info).toMatchObject({
    status: 'shell', shells: [{ label: 'Two' }], activity: { tool: 'ShellDone', at: at + 12_000 },
  });
  expect(snapshot).toEqual(original);
  debug.reset();
  expect(sim.chars.get(actor.id)!.info).toEqual(actor);
});

it('binds lift commands to the original reception spots across a wider layout', () => {
  const { sim, debug } = rehearsal();
  const lifts = sim.elevators.slice();
  const names = ['core:recepcao#s1:elevator', 'core:recepcao#s3:elevator'];
  expect(lifts.map(lift => lift.spotId)).toEqual(names);
  expect(lifts.map(lift => sim.spots.get(lift.spotId)?.tx)).toEqual(RECEPTION_DOOR_TILES);
  lifts[0].request('lift-fixture');
  const width = sim.building.cols;
  vi.spyOn(Date, 'now').mockReturnValue(at + 1_000);
  for (let i = 0; i < 10; i++) debug.spawnSession({ project: `Expansion ${i}`, status: 'idle' });
  expect(sim.building.cols).toBeGreaterThan(width);
  expect(sim.elevators[0]).toBe(lifts[0]);
  expect(lifts[0].load).toBeGreaterThanOrEqual(1);
  expect(lifts.map(lift => sim.spots.get(lift.spotId)?.tx)).toEqual(RECEPTION_DOOR_TILES);
});

it('does not coerce duplicate IDs into partners or interrupt an elevator threshold', () => {
  const { sim } = rehearsal();
  const [host, partner, protectedActor] = Array.from(sim.chars.values()).filter(actor => actor.mode === 'idle');
  expect(protectedActor).toBeTruthy();
  const threshold = { t: 'elevIn', elev: 0, phase: 1 } as const;
  protectedActor.step = threshold;
  const leaveSeat = { t: 'exit' } as const;
  host.queue.push(leaveSeat);
  expect(sim.social.force('pingpong', at, [host.id, 'missing', host.id, protectedActor.id])).toBeNull();
  expect(host.queue).toContain(leaveSeat);
  const roster = sim.social.force('pingpong', at, [host.id, protectedActor.id, host.id, partner.id]);
  expect(roster).toEqual([host.info.name, partner.info.name]);
  expect(protectedActor.step).toBe(threshold);
});

it('keeps prop, gait, icon and caption on independent lifetimes', () => {
  const { sim } = rehearsal();
  const actor = sim.chars.values().next().value!;
  actor.setPose('walk');
  actor.animT = 340;
  actor.setPose('walk', 'coffee');
  expect([actor.animT, actor.held]).toEqual([340, 'coffee']);
  actor.showBubble('!', 'Check the room', 900, at);
  actor.setIcon('heart', 250, at + 50);
  actor.setPose('sit');
  expect([actor.animT, actor.held]).toEqual([0, 'none']);
  expect([actor.icon, actor.iconUntil, actor.bubbleText, actor.bubbleUntil])
    .toEqual(['heart', at + 300, 'Check the room', at + 900]);
  actor.setIcon(null, 0, at + 310);
  expect(actor.iconUntil).toBe(0);
  expect(actor.bubbleAt).toBe(at);
});
