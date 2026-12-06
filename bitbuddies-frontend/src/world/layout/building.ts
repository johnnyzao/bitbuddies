// Building assembly: core + corridor + design rooms -> walkability grid and spots.
import { COL_W, CORE_COLS, TILE } from '../constants';
import { WalkGrid } from '../path/grid';
import { layoutCafe, layoutLounge, layoutReception, layoutRestroom } from './core';
import { layoutCorridor } from './corridor';
import { buildingRect, isReservedSlot, RECEPTION_LANDING, RECEPTION_PATH, slotAt, STREET_SIDEWALK_Y } from './geometry';
import { layoutIntelligence } from './intelligence';
import { layoutPlanning, layoutReview } from './meeting';
import { applyNavigation, markPaths, navigationOf } from './navigation-plan';
import { layoutPatio, patioWalks, type PatioLayout } from './patios';
import { patioSpots, patioWalkable } from './patio-activities';
import type { AreaLayout, SpotDef, TileRect } from './types';

export interface BuildingLayout {
  cols: number;
  rect: TileRect;
  core: AreaLayout[];
  corridor: AreaLayout;
  rooms: AreaLayout[];
  patios: PatioLayout[];
  grid: WalkGrid;
  spots: SpotDef[];
}

let coreCache: AreaLayout[] | null = null;

/** Fixed core areas (calculated once). */
export function coreAreas(): AreaLayout[] {
  return (coreCache ??= [layoutReception(), layoutRestroom(), layoutCafe(), layoutLounge(), layoutReview(), layoutPlanning(), layoutIntelligence()]);
}

/** Mark on the grid the walkable cells of an area, the locks and the seats. */
export function paintArea(grid: WalkGrid, area: AreaLayout): void {
  applyNavigation(grid, navigationOf(area));
}

export function buildWalkGrid(cols: number, areas: readonly AreaLayout[], version = 0, patios: readonly PatioLayout[] = []): WalkGrid {
  const walks = patioWalks(cols);
  const width = walks[1].x + walks[1].w - RECEPTION_PATH.x;
  const grid = new WalkGrid(width, STREET_SIDEWALK_Y + 2 - RECEPTION_LANDING.y, version, RECEPTION_PATH.x, RECEPTION_LANDING.y);
  for (const a of areas) paintArea(grid, a);
  markPaths(grid, [
    { ...RECEPTION_PATH, h: RECEPTION_PATH.h + 2 }, RECEPTION_LANDING,
    { x: RECEPTION_PATH.x, y: STREET_SIDEWALK_Y, w: width, h: 2 }, ...walks,
  ]);
  for (const patio of patios) {
    const { x, y, w, h } = patio.entrance;
    markPaths(grid, [patio.corridorAccess, { x: x / TILE, y: y / TILE, w: w / TILE, h: h / TILE }, ...patioWalkable(patio)]);
  }
  return grid;
}

export function assembleBuilding(cols: number, rooms: readonly AreaLayout[], version = 0, patioSeed = 0): BuildingLayout {
  const core = coreAreas();
  const corridor = layoutCorridor(cols);
  const all = [...core, corridor, ...rooms];
  const occupied = new Set(rooms.map(({ rect }) => slotAt(rect.x / COL_W, rect.y === 0 ? 'north' : 'south')));
  const patios: PatioLayout[] = [];
  for (let col = CORE_COLS; col < cols; col++) for (const side of ['north', 'south'] as const) {
    const slot = slotAt(col, side);
    if (!occupied.has(slot) && !isReservedSlot(slot)) patios.push(layoutPatio(slot, patioSeed));
  }
  const grid = buildWalkGrid(cols, all, version, patios);
  const spots: SpotDef[] = patios.flatMap(patioSpots);
  for (const a of all) spots.push(...a.spots);
  return { cols, rect: buildingRect(cols), core, corridor, rooms: [...rooms], patios, grid, spots };
}
