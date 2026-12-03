import { expect, it } from 'vitest';
import { FURNITURE } from '../../art/office-fixture-catalog';
import { BUILDING_H, COL_W, CORE_COLS, CORRIDOR_Y, SOUTH_Y, TILE } from '../constants';
import { assembleBuilding, buildWalkGrid, coreAreas } from './building';
import { LOUNGE_ID, RECEPTION_ID } from './core';
import { layoutExterior, slotShell } from './exterior';
import { columnsFor, ENTRANCE_SIGN, RECEPTION_DOOR_TILES, RECEPTION_LANDING, RECEPTION_PATH, rectPx, slotRect, STREET_SIDEWALK_Y } from './geometry';
import { PLANNING_ID, REVIEW_ID } from './meeting';
import { patioSpots } from './patio-activities';
import { layoutPatio, officePatioSeed, patioWalks, PATIO_HEIGHT, PATIO_KINDS, PATIO_WIDTH } from './patios';
import { combinationsPerSide, projectRoomConfiguration } from './project-rooms/room-configurations';
import { layoutProjectRoom } from './room';
import type { AreaLayout, TileRect } from './types';

const intersects = (a: TileRect, b: TileRect) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const encloses = (outer: TileRect, inner: TileRect) =>
  outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.w >= inner.x + inner.w && outer.y + outer.h >= inner.y + inner.h;

function project(slot: number, seed: number) {
  return layoutProjectRoom({ id: 'exhibit-' + seed, slot, seed });
}

it('keeps the correct building width with sparse reports and leaves the corridor between opposed project rooms', () => {
  expect(columnsFor([])).toBe(CORE_COLS + 1);
  expect(columnsFor([14, 2, 1])).toBe(CORE_COLS + 8);
  for (let column = 0; column < 16; column++) {
    const n = slotRect(2 * column), s = slotRect(2 * column + 1);
    expect([n.x, s.x]).toEqual(Array(2).fill((CORE_COLS + column) * COL_W));
    expect(n.y + n.h).toBe(CORRIDOR_Y);
    expect(s.y).toBe(SOUTH_Y);
    expect(s.y + s.h).toBe(BUILDING_H);
    expect(intersects(n, s)).toBe(false);
  }
});

it('links the street through both painted doors while preserving the entrance furnishings', () => {
  const office = assembleBuilding(columnsFor([]), []);
  const outside = layoutExterior(office.cols);
  const reception = office.core.find(area => area.id === RECEPTION_ID)!;
  const reachable = office.grid.reachableFrom(RECEPTION_PATH.x, STREET_SIDEWALK_Y);
  const access = (x: number, y: number) => reachable[office.grid.index(x, y)] === 1;
  expect(outside.floors).toEqual(expect.arrayContaining([
    expect.objectContaining(rectPx(RECEPTION_LANDING)), expect.objectContaining(rectPx(RECEPTION_PATH)),
  ]));
  for (const x of RECEPTION_DOOR_TILES) {
    for (let y = RECEPTION_LANDING.y; y <= reception.rect.y + 1; y++) expect(access(x, y)).toBe(true);
    const center = (x + .5) * TILE;
    const opening = reception.walls.find(wall => wall.kind === 'face')?.doorways?.find(door => door.x <= center && center <= door.x + door.w);
    expect(opening).toBeDefined();
  }
  expect(office.grid.walkable(4, reception.rect.y)).toBe(false);
  expect(office.grid.walkable(0, reception.rect.y + 5)).toBe(false);
  expect(office.grid.walkable(0, CORRIDOR_Y + 2)).toBe(false);
  const sign = outside.props.find(prop => prop.kind === 'bitbuddies-sign');
  expect(sign).toMatchObject({ x: ENTRANCE_SIGN.x, y: ENTRANCE_SIGN.y });
  expect(sign!.y).toBeLessThan(RECEPTION_LANDING.y * TILE);
  const seats = outside.props.filter(prop => prop.kind === 'bench-path');
  expect(seats).toHaveLength(4);
  const aisle = rectPx(RECEPTION_PATH);
  for (const bench of seats) expect(bench.x + 8 <= aisle.x && bench.y >= aisle.y && bench.y < aisle.y + aisle.h).toBe(true);
});

it('opens both common meeting rooms in an empty office and keeps the corridor amenities balanced', () => {
  const office = assembleBuilding(columnsFor([10]), []);
  const find = (id: string) => office.core.find(area => area.id === id)!;
  const review = find(REVIEW_ID), plan = find(PLANNING_ID), lounge = find(LOUNGE_ID);
  expect(review.rect.y).toBe(0);
  expect(plan.rect.y).toBe(SOUTH_Y);
  expect(review.furniture.filter(piece => piece.kind === 'bench')).toHaveLength(2);
  const surface = (floor: AreaLayout['floors'][number]) => [floor.kind, floor.tint, floor.tint2];
  for (const [area, purpose] of [[review, 'projection'], [plan, 'meeting']] as const) {
    expect(area.rect.x + area.rect.w).toBe(slotRect(0).x);
    expect(area.floors).toHaveLength(1);
    expect(area.floors[0]).toMatchObject(rectPx(area.rect));
    expect(surface(area.floors[0])).toEqual(surface(lounge.floors[0]));
    expect(area.furniture.filter(piece => piece.kind === 'floor_lamp')).toHaveLength(2);
    const { x, y, w } = area.door!;
    const reach = office.grid.reachableFrom(x, CORRIDOR_Y + 2);
    expect(reach[office.grid.index(x, y)]).toBe(1);
    expect(reach[office.grid.index(x, area.rect.y + 3)]).toBe(1);
    const panel = area.wallItems.find(piece => piece.kind === 'whiteboard')!;
    expect(panel.variant).toBe(purpose);
    if (purpose === 'meeting') expect(panel.cx - 42).toBeGreaterThanOrEqual((x + w) * TILE);
  }
  const furniture = office.corridor.furniture;
  expect(furniture.filter(piece => piece.kind === 'water_cooler').length).toBeGreaterThanOrEqual(Math.ceil((office.cols - 2) / 2));
  expect(furniture.filter(piece => piece.kind === 'bench').length).toBeGreaterThanOrEqual(Math.floor((office.cols - 2) / 2));
  expect(furniture.filter(piece => piece.kind === 'plant_tall' || piece.kind === 'plant_small').length).toBeLessThanOrEqual(office.cols * 2);
  const groups = new Map<string, number>();
  for (const spot of office.spots) {
    if (!spot.group || (spot.kind !== 'talk' && spot.kind !== 'pingpong')) continue;
    groups.set(spot.group, 1 + (groups.get(spot.group) ?? 0));
  }
  expect(groups.size).toBeGreaterThan(1);
  expect([...groups.values()].every(count => count === 2)).toBe(true);
});

it('keeps furniture in its area, blocking footprints apart and wall decor clear', () => {
  const rooms = Array.from({ length: 10 }, (_, i) => project(i, 358 + 31 * i));
  const office = assembleBuilding(columnsFor([9]), rooms);
  const high = new Set(['plant_tall', 'bookshelf', 'binder_shelf', 'fridge', 'vending_machine', 'arcade', 'water_cooler', 'floor_lamp', 'toilet_stall']);
  const decorative = new Set(['painting', 'poster', 'window', 'tv', 'whiteboard', 'sign', 'clock', 'mirror', 'door_frame']);
  for (const area of [...office.core, office.corridor, ...rooms]) {
    const solids: TileRect[] = [];
    for (const fixture of area.furniture) {
      const shape = FURNITURE[fixture.kind];
      expect(shape.mount).toBe('floor');
      const footprint = { x: fixture.tx, y: fixture.ty, ...shape.footprint };
      expect(encloses(area.rect, footprint), fixture.id).toBe(true);
      if (shape.blocks) {
        expect(solids.some(other => intersects(other, footprint)), fixture.id).toBe(false);
        solids.push(footprint);
      }
    }
    for (const hanging of area.wallItems) {
      expect(FURNITURE[hanging.kind].mount).toBe('wall');
      if (hanging.on !== 'face' || !decorative.has(hanging.kind)) continue;
      const half = TILE * FURNITURE[hanging.kind].footprint.w / 2 - 2;
      for (const fixture of area.furniture) {
        if (!high.has(fixture.kind) || fixture.ty * TILE !== hanging.baseY) continue;
        const left = fixture.tx * TILE + (fixture.dx ?? 0);
        const right = left + FURNITURE[fixture.kind].footprint.w * TILE;
        expect(right <= hanging.cx - half || left >= hanging.cx + half, fixture.id + ' / ' + hanging.id).toBe(true);
      }
    }
  }
  expect(coreAreas().find(area => area.kind === 'restroom')?.wallItems.map(piece => piece.kind)).toContain('door_frame');
  for (const room of rooms) {
    const wallKinds = room.wallItems.map(piece => piece.kind);
    expect(wallKinds).toEqual(expect.arrayContaining(['whiteboard', 'light_switch']));
    expect(wallKinds).not.toContain('sign');
    expect(room.spots.filter(spot => spot.kind === 'switch')).toHaveLength(1);
    expect(room.spots.filter(spot => spot.kind === 'stand').length).toBeGreaterThanOrEqual(3);
    if (room.side === 'south') expect(room.door?.h).toBe(2);
  }
});

it('keeps every configuration accessible on both sides without duplicating a room plan', () => {
  const compositions = new Set<string>();
  for (let seed = 0; seed < combinationsPerSide; seed++) {
    const n = project(2, seed);
    const s = project(5, seed);
    expect(n.projectRoom?.configuration).toEqual(projectRoomConfiguration(seed));
    expect(s.projectRoom).toEqual(n.projectRoom);
    const definition = n.projectRoom!;
    const pieces = n.furniture.flatMap(({ projectFurniture: item }) => item && 'w' in item ? [item] : []);
    compositions.add(JSON.stringify([definition.finish.theme, pieces.map(item => [item.kind, item.x, item.y, item.w, item.h]).sort()]));
    for (const [slot, area] of [[2, n], [5, s]] as const) {
      const door = area.door!;
      expect(door.y).toBe(slot === 2 ? area.rect.y + area.rect.h - 1 : area.rect.y);
      const grid = buildWalkGrid(columnsFor([slot]), [area]);
      const access = grid.reachableFrom(door.x, door.y);
      const deskIds = new Set(area.furniture.map(piece => piece.id));
      const desks = area.spots.filter(spot => spot.kind === 'desk');
      expect(new Set(desks.map(spot => spot.rank))).toEqual(new Set([0, 1, 2, 3, 4, 5]));
      expect(desks.every(spot => deskIds.has(spot.deskId!))).toBe(true);
      expect(area.spots.filter(spot => spot.kind === 'stool')).toHaveLength(4);
      const footprint: TileRect[] = [];
      const freePlacement = { x: area.rect.x + 1, y: area.rect.y + 2, w: area.rect.w - 2, h: area.rect.h - 3 };
      for (const piece of area.furniture) {
        const part = piece.projectFurniture!;
        const box = { x: piece.tx, y: piece.ty, ...('w' in part ? { w: part.w, h: part.h } : FURNITURE[piece.kind].footprint) };
        if (!encloses(freePlacement, box) || footprint.some(other => intersects(box, other))) throw new Error('Colliding layout: ' + piece.id + ' at ' + slot);
        footprint.push(box);
      }
      if (area.spots.some(spot => !access[grid.index(spot.tx, spot.ty)])) throw new Error('Unreachable office spot: ' + area.id + ' at ' + slot);
    }
  }
  expect(compositions.size).toBe(2_400);
});

it('retains the patio bag across expansion and connects each plot to both its outer and inner path', () => {
  const remembered = new Map<string, string>();
  const storage = { getItem: (key: string) => remembered.get(key) ?? null, setItem: (key: string, value: string) => { remembered.set(key, value); } };
  const seed = officePatioSeed(storage);
  expect(seed).toBeGreaterThan(0);
  expect(officePatioSeed(storage)).toBe(seed);
  expect([...remembered.values()]).toEqual([String(seed)]);
  const variants = (start: number, plan: number) => Array.from({ length: 5 }, (_, i) => layoutPatio(start + i, plan).kind);
  for (const first of [0, 5, 10]) {
    expect(variants(first, 0)).toEqual([...PATIO_KINDS]);
    expect(new Set(variants(first, 312))).toEqual(new Set(PATIO_KINDS));
  }
  expect(variants(5, 312)).not.toEqual(variants(5, 893));
  for (const slot of [0, 1]) expect(new Set(Array.from({ length: 60 }, (_, i) => layoutPatio(slot, i + 21).kind))).toEqual(new Set(PATIO_KINDS));

  const cols = columnsFor([13]);
  const open = assembleBuilding(cols, [], 74, 312);
  const expanded = assembleBuilding(cols + 1, [], 75, 312);
  const converted = assembleBuilding(cols, [project(2, 18), project(9, 29)], 75, 312);
  expect(converted.patios.map(patio => patio.id)).not.toContain('patio:2');
  expect(converted.spots.map(spot => spot.areaId)).not.toContain('patio:9');
  expect(expanded.patios.slice(0, open.patios.length)).toEqual(open.patios);

  const [north, east] = patioWalks(cols).map(rectPx);
  const exterior = layoutExterior(cols);
  expect(exterior.bounds.x).toBeLessThan(0);
  expect(exterior.bounds.x + exterior.bounds.w).toBeGreaterThan(cols * COL_W);
  expect(north.x).toBe((RECEPTION_LANDING.x + RECEPTION_LANDING.w) * TILE);
  expect(north.y).toBe(RECEPTION_LANDING.y * TILE);
  expect(north.y + north.h).toBe(east.y);
  expect(east.y + east.h).toBe(STREET_SIDEWALK_Y * TILE);
  for (const patio of open.patios) {
    const { entrance, corridorAccess, slot } = patio;
    const northSide = slot % 2 === 0;
    const shell = slotShell(slot, false, 312);
    expect(shell.patio).toEqual(patio);
    expect(slotShell(slot, true, 312).patio).toEqual(patio);
    expect(shell.walls[0]).toMatchObject({ doorways: [{ x: corridorAccess.x * TILE, w: corridorAccess.w * TILE }] });
    expect(entrance.w).toBe(2 * TILE);
    expect(entrance.x - patio.x).toBe((PATIO_WIDTH - entrance.w) / 2);
    if (northSide) {
      expect(shell.door?.kind).toBe('door_frame');
      expect(entrance.y).toBe(north.y + north.h);
      expect(entrance.y + entrance.h).toBe(patio.y);
    } else {
      expect(entrance.y).toBe(patio.y + PATIO_HEIGHT);
      expect(entrance.y + entrance.h).toBe(STREET_SIDEWALK_Y * TILE);
      const furniture = exterior.props.filter(prop => prop.x >= entrance.x && prop.x <= entrance.x + entrance.w &&
        prop.y >= entrance.y && prop.y < entrance.y + entrance.h);
      expect(furniture.map(prop => prop.whenRoom)).toEqual([slot, slot]);
    }
    for (const [x, y] of [[corridorAccess.x, northSide ? CORRIDOR_Y : SOUTH_Y - 1], [entrance.x / TILE, entrance.y / TILE]]) {
      const reachable = open.grid.reachableFrom(x, y);
      for (const seat of patioSpots(patio)) expect(reachable[open.grid.index(seat.tx, seat.ty)]).toBe(1);
    }
  }
});
