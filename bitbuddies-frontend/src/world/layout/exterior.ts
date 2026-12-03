// Outside area: grass, trees, sidewalk and street; patio/garden in the slots without living room.
import type { WallStyle } from '../../art/api';
import { hash32 } from '../../../../shared/hash';
import { BUILDING_H, COL_W, CORE_COLS, CORRIDOR_Y, EXT_EAST, EXT_NORTH, EXT_SOUTH, EXT_WEST, SOUTH_Y, TILE } from '../constants';
import { cellRect, ENTRANCE_SIGN, RECEPTION_LANDING, RECEPTION_PATH, rectPx, slotAt, slotColumn, slotSide, STREET_SIDEWALK_Y } from './geometry';
import { layoutPatio, patioWalks, type PatioLayout } from './patios';
import type { ExteriorProp, FloorPatch, TileRect, WallItemPlacement, WallSegment } from './types';

export const EXTERIOR_WALL: WallStyle = { base: '#ded6c6', trim: '#94877a', pattern: 'marble', exterior: true };

export interface ExteriorLayout {
  /** Draw area limits (tiles). */
  bounds: TileRect;
  floors: FloorPatch[];
  props: ExteriorProp[];
  /** Street tracks (y in px) and direction (+ 1 = east, - 1 = west). */
  lanes: { y: number; dir: 1 | -1 }[];
  /** Central line of the street (px), for the dashed tracks. */
  streetY: number;
  streetH: number;
}

export interface ExteriorView {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Extend the same planting grid beyond the planned garden without moving its fixtures. */
export function extendExterior(layout: ExteriorLayout, view: ExteriorView): ExteriorLayout {
  const base = layout.bounds;
  const cell = 8;
  const size = cell * TILE;
  const x = Math.min(base.x, (Math.floor(view.x0 / size) - 1) * cell);
  const y = Math.min(base.y, (Math.floor(view.y0 / size) - 1) * cell);
  const right = Math.max(base.x + base.w, (Math.ceil(view.x1 / size) + 1) * cell);
  const bottom = Math.max(base.y + base.h, (Math.ceil(view.y1 / size) + 1) * cell);
  const bounds = { x, y, w: right - x, h: bottom - y };
  const props = layout.props.concat(Array.from(gardenBeds(bounds, (px, py) => !contains(base, px, py) &&
    (py < layout.streetY - 3 * TILE || py >= layout.streetY + layout.streetH + 5 * TILE))));

  const cadence = base.x + 4;
  const lampY = layout.streetY - TILE + 6;
  for (let tile = cadence + Math.ceil((x - cadence) / 10) * 10; tile < right; tile += 10) {
    if (!contains(base, tile * TILE, lampY)) props.push({ kind: 'lamp', x: tile * TILE, y: lampY, seed: tile });
  }
  return { ...layout, bounds, props };
}

/** Shutdown of the corridor and courtyard of a slot without room. */
export interface SlotShell {
  slot: number;
  rect: TileRect;
  walls: WallSegment[];
  windows: WallItemPlacement[];
  door?: WallItemPlacement;
  patio: PatioLayout;
}

const contains = ({ x, y, w, h }: TileRect, px: number, py: number) =>
  px >= x * TILE && px < (x + w) * TILE && py >= y * TILE && py < (y + h) * TILE;

const bedWidth = 6 * TILE;
const bedDepth = 5 * TILE;

/** Staggered planting beds. Each bed owns its seeds, independent of how wide the estate grows. */
function* gardenBeds(bounds: TileRect, allow: (x: number, y: number) => boolean): Iterable<ExteriorProp> {
  const left = bounds.x * TILE, right = (bounds.x + bounds.w) * TILE;
  const top = bounds.y * TILE, bottom = (bounds.y + bounds.h) * TILE;
  for (let row = Math.floor(top / bedDepth); row * bedDepth < bottom; row++) {
    const shift = row & 1 ? bedWidth / 2 : 0;
    for (let column = Math.floor((left - shift) / bedWidth); column * bedWidth + shift < right; column++) {
      const key = `farol-bed:${column}:${row}`;
      const seed = hash32(key) >>> 0;
      const x = column * bedWidth + shift + bedWidth / 3 + (seed & 31);
      const y = row * bedDepth + Math.floor(bedDepth / 3) + ((seed >>> 5) & 31);
      if (!contains(bounds, x, y) || !allow(x, y)) continue;
      const bed = (seed >>> 10) % 8;
      if (bed < 5) yield { kind: bed === 0 ? 'pine' : 'tree', x, y, seed };
      if (bed === 7) continue; // An open patch between the planted beds.
      const understoryX = x + (bed & 1 ? -20 : 22);
      const understoryY = y + 9;
      if (contains(bounds, understoryX, understoryY) && allow(understoryX, understoryY)) {
        yield { kind: bed < 4 ? 'bush' : 'flowers', x: understoryX, y: understoryY, seed: hash32(key + ':understory') >>> 0 };
      }
    }
  }
}

function* southernBorder(columns: number, bounds: TileRect): Iterable<ExteriorProp> {
  const width = columns * COL_W;
  const facadeY = (BUILDING_H + 1) * TILE + 10;
  // Leave the opening in the hedge while each corresponding patio is accessible.
  for (let bay = 0; bay * 2 < width; bay++) {
    const tile = bay * 2;
    const column = Math.floor(tile / COL_W);
    const inColumn = tile % COL_W;
    const opens = column >= CORE_COLS && (inColumn === 6 || inColumn === 8);
    const seed = hash32(`farol-border:${column}:${inColumn}`) >>> 0;
    const corner = inColumn === 0 || inColumn === COL_W - 2;
    yield { kind: !opens && (corner || inColumn === 4) ? 'flowers' : 'hedge',
      x: (tile + 1) * TILE, y: facadeY, seed, whenRoom: opens ? slotAt(column, 'south') : undefined };
  }
  const streetLine = (BUILDING_H + 3) * TILE;
  const furnishing = [
    { kind: 'lamp', first: bounds.x + 4, stop: bounds.x + bounds.w, anchorY: streetLine + 6 },
    { kind: 'bench', first: 3, stop: width, anchorY: streetLine + 11 },
  ] as const;
  for (const { kind, first, stop, anchorY } of furnishing) {
    for (let tile = first; tile < stop; tile += 10) yield { kind, x: tile * TILE, y: anchorY, seed: tile };
  }
}

export function layoutExterior(cols: number): ExteriorLayout {
  const w = cols * COL_W;
  const bounds: TileRect = { x: -EXT_WEST, y: -EXT_NORTH, w: w + EXT_WEST + EXT_EAST, h: BUILDING_H + EXT_NORTH + EXT_SOUTH };
  const px = (t: number) => t * TILE;
  const floors: FloorPatch[] = [];
  const props: ExteriorProp[] = [];


  floors.push({ kind: 'sidewalk', ...rectPx(RECEPTION_PATH), seed: 16 });
  floors.push({ kind: 'sidewalk', ...rectPx(RECEPTION_LANDING), seed: 15 });
  const walks = patioWalks(cols).map(rectPx);
  walks.forEach((walk, i) => floors.push({ kind: 'sidewalk', ...walk, seed: 17 + i }));

  const streetY = px(STREET_SIDEWALK_Y + 2);
  const streetH = px(5);
  props.push(...gardenBeds(bounds, (x, y) => {
    if (y < -TILE) return true;
    if (y >= streetY + streetH + 5 * TILE) return true;
    // Leave the built footprint and both street verges free of trees.
    return y < px(BUILDING_H) && (x < -3 * TILE || x >= px(w + 3));
  }));
  props.push(...southernBorder(cols, bounds));
  // Seats parallel to the sidewalk, seat facing the way.
  for (const [offset, row] of [[12, 3], [14, 12.5], [16, 18.75], [13, 25]]) {
    props.push({ kind: 'bench-path', x: px(RECEPTION_PATH.x) - offset, y: px(row), seed: 0 });
  }
  props.push({ kind: 'bitbuddies-sign', x: ENTRANCE_SIGN.x, y: ENTRANCE_SIGN.y, seed: 2 });

  return {
    bounds,
    floors,
    props: props.filter(({ kind, x, y }) => {
      // Street furniture must leave the junction to the east walk clear.
      const east = walks[1];
      if (kind === 'lamp' && Math.abs(y - (east.y + east.h)) < TILE * 2 &&
        x >= east.x - 12 && x <= east.x + east.w + 12) return false;
      if (kind !== 'tree' && kind !== 'pine' && kind !== 'bush' && (kind !== 'flowers' || y === px(BUILDING_H + 1) + 10)) return true;
      // Test the footprint and canopy, not just the sprite's anchor at its feet.
      if (walks.some((walk, i) => x + 24 > walk.x && x - 24 < walk.x + walk.w &&
        y >= walk.y - 4 && y - (kind === 'tree' || kind === 'pine' ? 48 : 16) < walk.y + walk.h + (i === 0 ? TILE : 0))) return false;
      // Leave the legible sign above the level, without hearts in front of the letters.
      if (y >= ENTRANCE_SIGN.y - 12 && y < 0 && Math.abs(x - ENTRANCE_SIGN.x) < ENTRANCE_SIGN.width / 2 + 12) return false;
      return y < px(RECEPTION_LANDING.y) - 4 || y >= 0 ||
        x < px(RECEPTION_LANDING.x) - 12 || x >= px(RECEPTION_LANDING.x + RECEPTION_LANDING.w) + 12;
    }),
    lanes: [
      { y: streetY + Math.round(streetH * 0.36), dir: 1 },
      { y: streetY + Math.round(streetH * 0.86), dir: -1 },
    ],
    streetY,
    streetH,
  };
}

/** Boundary walls of the corridor where a project slot can become a patio. */
export function slotShell(slot: number, lastColumn: boolean, seed = 0): SlotShell {
  const col = slotColumn(slot);
  const side = slotSide(slot);
  const rect = cellRect(col, side);
  const x = rect.x * TILE, w = COL_W * TILE;
  const patio = layoutPatio(slot, seed);
  const access = rectPx(patio.corridorAccess);
  const face = side === 'north';
  const y = (face ? CORRIDOR_Y - 2 : SOUTH_Y) * TILE;
  const walls: WallSegment[] = [{ kind: face ? 'face' : 'south', x, y, w, style: EXTERIOR_WALL,
    doorways: [{ x: access.x, w: access.w }] }];
  if (lastColumn) walls.push({ kind: 'cap', x: x + w - TILE / 2, y, w: TILE / 2,
    h: face ? 2 * TILE : TILE, style: EXTERIOR_WALL });
  const mount = (key: string, kind: WallItemPlacement['kind'], cx: number): WallItemPlacement => ({
    id: 'shell:' + slot + ':' + key, kind, cx, baseY: CORRIDOR_Y * TILE, on: 'face', order: 0,
  });
  const door = face ? mount('door', 'door_frame', access.x + access.w / 2) : undefined;
  const windows = face ? [3, 13].map((tile, index) => mount('window' + index, 'window', x + tile * TILE)) : [];
  return { slot, rect, walls, windows, patio, door };
}
