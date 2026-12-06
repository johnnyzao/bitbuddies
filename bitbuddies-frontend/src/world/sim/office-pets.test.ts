import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { officeArt } from '../../art/office-art';
import { DEFAULT_WORLD_OPTIONS } from '../api';
import { FOOT_DX, FOOT_DY, TILE } from '../constants';
import { assembleBuilding, type BuildingLayout } from '../layout/building';
import { LOUNGE_ID, RECEPTION_ID } from '../layout/core';
import { columnsFor, inRect } from '../layout/geometry';
import { layoutProjectRoom } from '../layout/room';
import type { AreaLayout } from '../layout/types';
import { FREE, WalkGrid } from '../path/grid';
import { officePetFrame, officePetWalkFrame, petClipDuration, PET_WALK_CYCLE_PX, type PetAction } from './office-pet-clips';
import { OfficePets } from './office-pets';
import { Sim } from './sim';

const start = Date.UTC(2026, 11, 6, 10);
const noAgents = new Map();
const cell = ({ x, y }: { x: number; y: number }) => [Math.floor(x / TILE), Math.floor(y / TILE)] as const;

it('keeps the approved Maya and Rybo atlases, including belly variant 5', () => {
  const expected = {
    maya: '236b8917c84c984c9f492a35a2c72a995dea23ec1fbbcc1e2841df7bd12f2002',
    rybo: '2290374b27430587c330390335da10a89a0f1f2f5af1432708ab0ec618382245',
  };
  for (const [pet, digest] of Object.entries(expected)) {
    const bytes = readFileSync(new URL(`../../art/pets/${pet}.png`, import.meta.url));
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([640, 448]);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(digest);
  }
});

it('runs both residents through floor-only walks and distinct rest spots in an empty office', () => {
  const office = assembleBuilding(4, [], 0, 27);
  const pets = new OfficePets(27);
  const actions = new Map<string, Set<PetAction>>();
  const seats = new Map<string, Set<string>>();
  for (let elapsed = 0; elapsed <= 300_000; elapsed += 200) {
    pets.update(office, noAgents, start + elapsed, .2);
    for (const pet of pets.all) {
      expect(office.grid.get(...cell(pet))).toBe(FREE);
      expect(pet.audience).toBeUndefined();
      if (!actions.has(pet.id)) actions.set(pet.id, new Set());
      if (!seats.has(pet.id)) seats.set(pet.id, new Set());
      actions.get(pet.id)!.add(pet.action);
      if (pet.action === 'sit') seats.get(pet.id)!.add(cell(pet).join(':'));
    }
  }
  expect([...actions.keys()]).toEqual(['maya', 'rybo']);
  for (const [id, seen] of actions) {
    expect(seen).toEqual(new Set(['idle', 'walk', 'sit', 'sleep']));
    expect(seats.get(id)!.size).toBeGreaterThan(1);
  }
});

it('gives each dog repeated stops in every room of a multi-project office', () => {
  const slots = [0, 2, 3, 4];
  const projects = slots.map(slot => layoutProjectRoom({ id: `project-${slot}`, slot, seed: 39 + slot }));
  const office = assembleBuilding(columnsFor(slots), projects, 0, 27);
  const rooms = [...office.core, ...projects];
  const pets = new OfficePets(27);
  const stops = new Map<string, number>();
  const walking = new Set<string>();
  const corridor = new Set<string>();
  for (let elapsed = 0; elapsed <= 1_200_000; elapsed += 200) {
    pets.update(office, noAgents, start + elapsed, .2);
    for (const pet of pets.all) {
      const position = cell(pet);
      if (inRect(office.corridor.rect, ...position)) corridor.add(pet.id);
      if (pet.action === 'walk') {
        walking.add(pet.id);
        continue;
      }
      if (!walking.delete(pet.id)) continue;
      const room = rooms.find(area => inRect(area.rect, ...position));
      if (!room) continue;
      const key = `${pet.id}/${room.id}`;
      stops.set(key, (stops.get(key) ?? 0) + 1);
    }
  }
  for (const { id } of pets.all) {
    expect(corridor.has(id)).toBe(true);
    for (const room of rooms) expect(stops.get(`${id}/${room.id}`) ?? 0, `${id}/${room.id}`).toBeGreaterThanOrEqual(2);
  }
});

it('skips a project until it opens and leaves when it is no longer available', () => {
  const sim = new Sim(officeArt, () => DEFAULT_WORLD_OPTIONS, null, { patioSeed: 27 });
  const info = { id: 'studio', name: 'Studio', slot: 0, path: '/test/studio', seed: 41, createdAt: start };
  sim.applySnapshot({ rev: 1, serverTime: start, rooms: [info], agents: [], accounts: [],
    meta: { demo: false, startedAt: start, version: 'test-fixture', sources: [] } }, start);
  const studio = sim.rooms.get(info.id)!;
  let now = start;
  const inStudio = (pet: Parameters<typeof cell>[0]) => inRect(studio.layout.rect, ...cell(pet));
  const step = () => sim.pets.update(sim.building, noAgents, now += 200, .2);

  studio.setPhase('building', now);
  for (let frame = 0; frame < 2_500; frame++) {
    step();
    expect(sim.pets.all.some(inStudio)).toBe(false);
  }

  studio.setPhase('ready', now);
  const deadline = now + 500_000;
  while (now < deadline && !sim.pets.all.some(pet => pet.action !== 'walk' && inStudio(pet))) step();
  const resident = sim.pets.all.find(pet => pet.action !== 'walk' && inStudio(pet));
  expect(resident).toBeDefined();

  studio.listed = false;
  const leaveBy = now + 60_000;
  while (now < leaveBy && sim.pets.all.some(inStudio)) step();
  expect(sim.pets.all.some(inStudio)).toBe(false);
  for (let frame = 0; frame < 2_500; frame++) {
    step();
    expect(sim.pets.all.some(inStudio)).toBe(false);
  }
});

function openOffice(): BuildingLayout {
  const area = (id: string, kind: AreaLayout['kind'], x: number, w: number): AreaLayout => ({
    id, kind, rect: { x, y: 0, w, h: 12 }, floors: [], rugs: [], walls: [], wallItems: [],
    furniture: [], spots: [], walkable: [],
  });
  const grid = new WalkGrid(22, 12);
  grid.fill(0, 0, 22, 12, FREE);
  return { cols: 2, rect: { x: 0, y: 0, w: 22, h: 12 }, grid, rooms: [], patios: [], spots: [],
    core: [area(RECEPTION_ID, 'reception', 0, 11), area(LOUNGE_ID, 'lounge', 11, 11)],
    corridor: area('hall', 'corridor', 0, 22) };
}

function resident(id: string, tx: number) {
  const ty = 5;
  return {
    id, tx, ty, x: tx * TILE + FOOT_DX, y: ty * TILE + FOOT_DY,
    mode: 'idle' as 'idle' | 'work', pose: 'sit' as const, held: 'none' as const,
    info: { status: 'idle' as 'idle' | 'working' },
    visible: true, inside: false, arriving: false, leaving: false, gone: false, hiddenUntil: 0, alpha: 1,
    gathering: null, missingSince: null,
  };
}

it('cycles spontaneous social clips with paused agents, and cancels when a participant resumes work', () => {
  const pets = new OfficePets(732);
  const office = openOffice();
  const actors = new Map([['alpha', resident('alpha', 7)], ['beta', resident('beta', 16)]]);
  const seen = new Set<PetAction>();
  const animationEnd = new Set<number>();
  let cancelled = false;
  for (let elapsed = 0; elapsed < 220_000; elapsed += 80) {
    const now = start + elapsed;
    pets.update(office, actors, now, .08);
    for (const pet of pets.all) {
      if (!pet.audience) continue;
      expect(pets.guestOf(pet.audience.id)).toBe(pet);
      expect(pet.audience.info.status).toBe('idle');
      seen.add(pet.action);
      if (pet.action !== 'food' || animationEnd.has(pet.since)) continue;
      animationEnd.add(pet.since);
      if (cancelled) continue;
      const actor = actors.get(pet.audience.id)!;
      const other = [...actors.values()].find(person => person !== actor)!;
      actor.info.status = 'working';
      pets.update(office, actors, now + 30, .03);
      expect(pets.guestOf(actor.id)).toBeUndefined();
      expect(pet.audience).toBeUndefined();
      expect(actor.pose).toBe('sit');
      expect(other.info.status).toBe('idle');
      cancelled = true;
    }
  }
  expect(cancelled).toBe(true);
  expect(seen).toEqual(new Set(['food', 'belly', 'bark']));
});

it('keeps the pets out of the roster and does not invent activity in a replay', () => {
  const live = new Sim(officeArt, () => DEFAULT_WORLD_OPTIONS, null);
  const replay = new Sim(officeArt, () => DEFAULT_WORLD_OPTIONS, null, { replay: true });
  live.update(.016, start);
  replay.update(.016, start);
  expect(live.pets.all.map(pet => pet.id)).toEqual(['maya', 'rybo']);
  expect([...live.people()]).toEqual([]);
  expect(replay.pets.all).toEqual([]);
});

it('holds the seated and asleep poses without standing up until the exit', () => {
  expect(officePetFrame('sit', 0, 7000)).toBe(0);
  for (let at = 375; at < 6675; at += 100) {
    expect([3, 4, 5]).toContain(officePetFrame('sit', at, 7000));
  }
  expect(officePetFrame('sit', 7000, 7000)).toBe(7);
  for (let at = 1040; at < 11_510; at += 100) {
    expect([4, 5, 6, 7]).toContain(officePetFrame('sleep', at, 12_000));
  }
  expect(officePetFrame('sleep', 12_000, 12_000)).toBe(0);
  expect(officePetFrame('belly', petClipDuration('belly'), petClipDuration('belly'))).toBe(7);
});

it('advances the walk by physical displacement, not time spent on a blocked or paused route', () => {
  const pets = new OfficePets(51);
  const layout = openOffice();
  pets.update(layout, noAgents, start, 0);
  pets.update(layout, noAgents, start + 2000, 0);
  const maya = pets.all[0];
  expect(maya.action).toBe('walk');
  const before = { x: maya.x, y: maya.y };
  pets.update(layout, noAgents, start + 2120, .12);
  const distance = Math.hypot(maya.x - before.x, maya.y - before.y);
  expect(maya.walkDistance).toBeCloseTo(distance);
  expect(officePetWalkFrame(distance)).not.toBe(0);
  const frame = officePetWalkFrame(maya.walkDistance);
  pets.update(layout, noAgents, start + 3200, 0);
  expect(officePetWalkFrame(maya.walkDistance)).toBe(frame);
  expect(officePetWalkFrame(distance + PET_WALK_CYCLE_PX)).toBe(frame);
});
