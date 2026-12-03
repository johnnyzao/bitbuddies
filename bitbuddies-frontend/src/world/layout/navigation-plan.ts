import { FURNITURE } from '../../art/office-fixture-catalog';
import { BLOCKED, FREE, SEAT, type WalkGrid } from '../path/grid';
import type { AreaLayout, TileRect } from './types';

type Region = { bounds: TileRect; type: 'blocked' | 'open' | 'seat' };

export function* navigationOf(area: AreaLayout): Iterable<Region> {
  for (const bounds of area.walkable) yield { bounds, type: 'open' };
  for (const bounds of area.blocked ?? []) yield { bounds, type: 'blocked' };

  for (const placed of area.furniture) {
    const design = FURNITURE[placed.kind];
    if (design.mount !== 'floor') continue;
    const custom = placed.projectFurniture && 'w' in placed.projectFurniture ? placed.projectFurniture : null;
    const size = custom ?? design.footprint;
    const bounds = { x: placed.tx, y: placed.ty, w: size.w, h: size.h };
    if (custom !== null || design.blocks) yield { bounds, type: 'blocked' };
    else if (design.seat) yield { bounds, type: 'seat' };
  }
}

export function applyNavigation(grid: WalkGrid, plan: Iterable<Region>): void {
  for (const { bounds: { x, y, w, h }, type } of plan) {
    if (type !== 'seat') {
      grid.fill(x, y, w, h, type === 'open' ? FREE : BLOCKED);
      continue;
    }
    for (let row = y; row < y + h; row++) {
      for (let column = x; column < x + w; column++) {
        if (grid.get(column, row) === FREE) grid.set(column, row, SEAT);
      }
    }
  }
}

export function markPaths(grid: WalkGrid, paths: Iterable<TileRect>): void {
  for (const { x, y, w, h } of paths) grid.fill(x, y, w, h, FREE);
}
