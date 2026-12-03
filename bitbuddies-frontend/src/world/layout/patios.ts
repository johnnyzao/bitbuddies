import { mulberry32 } from '../../../../shared/hash';
import { BUILDING_H, COL_W, DOOR_W, DOOR_X, ROOM_H, TILE } from '../constants';
import { RECEPTION_LANDING, rectPx, slotRect, slotSide, STREET_SIDEWALK_Y } from './geometry';
import type { TileRect } from './types';
import type { StorageLike } from '../social/wallet';

export const PATIO_KINDS = ['vineyard', 'chess', 'koi', 'observatory', 'pottery'] as const;
export type PatioKind = (typeof PATIO_KINDS)[number];

export const PATIO_WIDTH = COL_W * TILE;
export const PATIO_HEIGHT = 10 * TILE;

export interface PatioLayout {
  id: string;
  slot: number;
  kind: PatioKind;
  /** Artwork origin (native pixels). */
  x: number;
  y: number;
  /** The short spur is only visible while this slot is a patio. */
  entrance: ReturnType<typeof rectPx>;
  /** Tile coordinates of the door and landing on the corridor side. */
  corridorAccess: TileRect;
}

const PATH_WIDTH = 2;
const NORTH_WALK_Y = -3;
const NORTH_WALK_END = NORTH_WALK_Y + PATH_WIDTH;
const EAST_WALK_OFFSET = 2;
const PATIO_SEED_KEY = 'bitbuddies:patio-seed';
let ephemeralPatioSeed: number | undefined;

/** Hold the draw across reloads, recording playback and changes to rooms. */
export function officePatioSeed(storage: StorageLike | null): number {
  try {
    const stored = storage?.getItem(PATIO_SEED_KEY);
    const seed = stored == null ? NaN : Number(stored);
    if (Number.isInteger(seed) && seed > 0 && seed <= 0xffffffff) return seed;
  } catch { /* Storage is optional. */ }
  const seed = ephemeralPatioSeed ??= 1 + Math.floor(Math.random() * 0xffffffff);
  try { storage?.setItem(PATIO_SEED_KEY, String(seed)); } catch { /* Use the page seed. */ }
  return seed;
}

function patioKind(slot: number, seed: number): PatioKind {
  if (!seed) return PATIO_KINDS[slot % PATIO_KINDS.length]; // fixed reference order for the mock and catalogue
  const bag: PatioKind[] = [...PATIO_KINDS];
  const index = slot % bag.length;
  const random = mulberry32(seed ^ Math.imul(Math.floor(slot / bag.length) + 1, 0x9e3779b1));
  for (let i = bag.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [bag[i], bag[j]] = [bag[j], bag[i]];
  }
  return bag[index];
}

/** Fixed public circuit connecting the reception landing back to the street sidewalk. */
export function patioWalks(cols: number): TileRect[] {
  const start = RECEPTION_LANDING.x + RECEPTION_LANDING.w;
  const east = cols * COL_W + EAST_WALK_OFFSET;
  return [
    { x: start, y: NORTH_WALK_Y, w: east + PATH_WIDTH - start, h: PATH_WIDTH },
    { x: east, y: NORTH_WALK_END, w: PATH_WIDTH, h: STREET_SIDEWALK_Y - NORTH_WALK_END },
  ];
}

/** North plots connect to the reception walk, south plots to the street sidewalk. */
export function layoutPatio(slot: number, seed = 0): PatioLayout {
  const north = slotSide(slot) === 'north';
  const rect = slotRect(slot);
  const x = rect.x + DOOR_X;
  const landingDepth = ROOM_H - PATIO_HEIGHT / TILE;
  return {
    id: `patio:${slot}`,
    slot,
    kind: patioKind(slot, seed),
    x: rect.x * TILE,
    y: (north ? rect.y : rect.y + landingDepth) * TILE,
    entrance: rectPx(north
      ? { x, y: NORTH_WALK_END, w: PATH_WIDTH, h: rect.y - NORTH_WALK_END }
      : { x, y: BUILDING_H, w: PATH_WIDTH, h: STREET_SIDEWALK_Y - BUILDING_H }),
    corridorAccess: { x, y: north ? rect.y + PATIO_HEIGHT / TILE : rect.y, w: DOOR_W, h: landingDepth },
  };
}
