// Building geometry: mapping of slots, columns and rectangles. Pure and testable.
import { BUILDING_H, COL_W, CORE_COLS, NORTH_Y, ROOM_H, SOUTH_Y, TILE } from '../constants';
import type { TileRect } from './types';

export type Side = 'north' | 'south';

export const RECEPTION_DOOR_CENTERS = [3, 6.5] as const;
export const RECEPTION_DOOR_TILES = RECEPTION_DOOR_CENTERS.map((cx) => Math.floor(cx - 0.5));
export const RECEPTION_DOOR_HALF_WIDTH = 0.75;
/** Local row of the painted door sill and the start of the reception floor. */
export const RECEPTION_DOOR_SILL = 2;
export const RECEPTION_LANDING = { x: -3, y: NORTH_Y - 3, w: 11, h: 3 } as const;
export const STREET_SIDEWALK_Y = BUILDING_H + 2;
export const RECEPTION_PATH = { x: RECEPTION_LANDING.x, y: NORTH_Y, w: 2, h: STREET_SIDEWALK_Y - NORTH_Y } as const;
export const ENTRANCE_SIGN = {
  x: (RECEPTION_PATH.x + 1.5) * TILE,
  y: RECEPTION_LANDING.y * TILE - 4,
  width: 168,
  height: 48,
  anchorY: 44,
} as const;

/** Column of the building (0 = core A) occupied by a design room slot. */
export function slotColumn(slot: number): number {
  return CORE_COLS + Math.floor(Math.max(0, slot) / 2);
}

/** The first southern project slot hosts the Intelligence room, so projects never receive it. */
export const INTELLIGENCE_SLOT = 1;

/** Slots held by a common room. They have no patio, shell or project room. */
export function isReservedSlot(slot: number): boolean {
  return slot === INTELLIGENCE_SLOT;
}

/** Slot par = north of the corridor; odd = south. */
export function slotSide(slot: number): Side {
  return Math.max(0, slot) % 2 === 0 ? 'north' : 'south';
}

/** Rectangle (tiles) of a room in a coluna/lado. */
export function cellRect(col: number, side: Side): TileRect {
  return { x: col * COL_W, y: side === 'north' ? NORTH_Y : SOUTH_Y, w: COL_W, h: ROOM_H };
}

export function slotRect(slot: number): TileRect {
  return cellRect(slotColumn(slot), slotSide(slot));
}

/** Slot corresponding to a coluna/lado project (inverse slotColumn/slotSide ). */
export function slotAt(col: number, side: Side): number {
  return (col - CORE_COLS) * 2 + (side === 'north' ? 0 : 1);
}

/** Total columns of the building for a set of slots in use (minimum: 1 project column). */
export function columnsFor(slots: Iterable<number>): number {
  let lastSlot = 0;
  for (const slot of slots) lastSlot = Math.max(lastSlot, slot);
  return slotColumn(lastSlot) + 1;
}

export function buildingRect(cols: number): TileRect {
  return { x: 0, y: 0, w: cols * COL_W, h: BUILDING_H };
}

export function rectPx(r: TileRect): { x: number; y: number; w: number; h: number } {
  return { x: r.x * TILE, y: r.y * TILE, w: r.w * TILE, h: r.h * TILE };
}

export function inRect(r: TileRect, tx: number, ty: number): boolean {
  return tx >= r.x && ty >= r.y && tx < r.x + r.w && ty < r.y + r.h;
}
