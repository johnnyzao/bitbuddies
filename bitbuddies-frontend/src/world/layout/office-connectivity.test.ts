import { expect, it } from 'vitest';
import { CORE_COLS } from '../constants';
import { assembleBuilding } from './building';
import { columnsFor, INTELLIGENCE_SLOT, RECEPTION_DOOR_TILES, slotAt, slotColumn, slotRect, slotSide } from './geometry';
import { layoutProjectRoom } from './room';

it.each([1, 2, 4, 8, 12])('keeps project rooms and free patios accessible at %s extra columns', extra => {
  const slots = Array.from({ length: extra }, (_, index) => {
    const side = index % 2 ? 'south' : 'north';
    const col = CORE_COLS + index;
    const slot = slotAt(col, side);
    expect(slotColumn(slot)).toBe(col);
    expect(slotSide(slot)).toBe(side);
    return slot;
  });
  const cols = columnsFor(slots);
  expect(cols).toBe(CORE_COLS + extra);
  const custom = slots.map((slot, index) => layoutProjectRoom({ id: `office-${slot}`, slot, seed: index * 17 + 65 }));
  const plan = assembleBuilding(cols, custom, 17, 105);
  const lobby = plan.spots.find(spot => spot.kind === 'elevator')!;
  const reachable = plan.grid.reachableFrom(lobby.tx, lobby.ty);
  expect(plan.spots.filter(spot => spot.kind === 'elevator')).toHaveLength(2);
  // Every project column keeps one free side, except the first, whose southern slot is the Intelligence room.
  expect(plan.patios).toHaveLength(extra - 1);
  expect(plan.patios.some(patio => patio.slot === INTELLIGENCE_SLOT)).toBe(false);
  expect(plan.grid.version).toBe(17);
  expect(new Set(plan.spots.map(spot => spot.id)).size).toBe(plan.spots.length);
  for (const spot of plan.spots) {
    expect(reachable[plan.grid.index(spot.tx, spot.ty)], spot.id).toBe(1);
  }
  for (const [i, area] of custom.entries()) {
    expect(area.rect).toEqual(slotRect(slots[i]));
    expect(area.door).toBeDefined();
    const door = area.door!;
    expect(reachable[plan.grid.index(door.x, door.y)]).toBe(1);
    expect(area.spots.some(spot => spot.kind === 'desk')).toBe(true);
  }
  expect(RECEPTION_DOOR_TILES.length).toBe(2);
});

it('gives both sides of each project column a different address and a usable doorway', () => {
  const count = 10;
  const slots = Array.from({ length: count }, (_, i) => CORE_COLS + i)
    .flatMap(col => ['north', 'south'].map(side => slotAt(col, side as 'north' | 'south')));
  const rooms = slots.map(slot => layoutProjectRoom({ slot, seed: slot * 219, id: `room:${slot}` }));
  const plan = assembleBuilding(columnsFor(slots), rooms);
  expect(plan.patios).toEqual([]);
  expect(plan.rooms.map(room => room.id)).toEqual(slots.map(slot => `room:${slot}`));
  for (const { door } of plan.rooms) {
    expect(door).toBeDefined();
    for (let x = door!.x; x < door!.x + door!.w; x++) expect(plan.grid.walkable(x, door!.y)).toBe(true);
  }
});
