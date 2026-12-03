import { TILE } from '../../art/api';
import { hash32 } from '../../../../shared/hash';
import type { TileRect } from '../layout/types';
import { buildAnim } from './anim';
import { mixRgb, WHITE, type Ambient } from './daylight';
import type { AreaVis } from './scene';

export interface View {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface ActorPosition {
  tx: number;
  ty: number;
  gone: boolean;
  inside: boolean;
}

const sensors = new Set(['cafe', 'lounge', 'restroom']);
const isSensed = (area: AreaVis): boolean => !area.room && sensors.has(area.layout.kind);

function contains(rect: TileRect, point: ActorPosition): boolean {
  const dx = point.tx - rect.x;
  const dy = point.ty - rect.y;
  return dx >= 0 && dx < rect.w && dy >= 0 && dy < rect.h;
}

/** Re-sample presence on the simulation clock, then ease the sensors every frame. */
export class OfficeLightSensors {
  private sampleAfter = 250;
  private readonly readings = new Map<string, { target: number; level: number }>();

  update(areas: Iterable<AreaVis>, actors: Iterable<ActorPosition>, now: number, dt: number): void {
    if (now >= this.sampleAfter) {
      this.sampleAfter = now + 250;
      const active = [...actors].filter(actor => !actor.gone && !actor.inside);
      for (const area of areas) {
        if (!isSensed(area)) continue;
        const target = active.some(actor => contains(area.layout.rect, actor)) ? 1 : 0;
        const reading = this.readings.get(area.id);
        if (reading) reading.target = target;
        else this.readings.set(area.id, { target, level: target });
      }
    }

    const fraction = Math.min(1, dt * 3.5);
    for (const reading of this.readings.values()) {
      const delta = reading.target - reading.level;
      reading.level = Math.abs(delta) < 0.02 ? reading.target : reading.level + delta * fraction;
    }
  }

  at(id: string): number {
    return this.readings.get(id)?.level ?? 0;
  }
}

export function roomFloorCoverage(room: NonNullable<AreaVis['room']>, now: number): number {
  switch (room.phase) {
    case 'building':
    case 'dismantling':
      return buildAnim(room.phase, room.progress(now)).floor;
    default:
      return 1;
  }
}

const wakeThresholds = [0.20, 0.32, 0.44, 0.52];
export function ceilingIntensity(areaId: string, night: number): number {
  const threshold = wakeThresholds[hash32(areaId) & 3];
  if (night <= threshold) return 0;
  const t = (night - threshold) / (1 - threshold);
  return t ** 2 * (3 - 2 * t);
}

export function readFloorLight(area: AreaVis, sensor: OfficeLightSensors, ambient: Ambient, now: number) {
  const { room, id, layout } = area;
  const hasSensor = isSensed(area);
  const corridor = layout.kind === 'corridor';
  const level = room ? room.light(now) : hasSensor ? sensor.at(id) : 1;
  const coverage = room ? roomFloorCoverage(room, now) : 1;
  const corridorTint = mixRgb(ambient.inside, ambient.dim, 0.18);
  const shade = room ? mixRgb(WHITE, ambient.inside, level)
    : corridor ? corridorTint : mixRgb(ambient.dim, ambient.inside, level);
  const ceiling = ceilingIntensity(id, ambient.night);
  const spill = room ? level * coverage : hasSensor ? 0.4 + level * 0.6 : 1;
  return {
    area, level, coverage, spill,
    tint: coverage < 1 ? mixRgb(ambient.outside, shade, coverage) : shade,
    vignette: corridor && !room ? 0 : level * coverage * (corridor ? ambient.night : ceiling),
    lamps: room ? (room.lightOn && spill >= 0.3 ? ceiling * spill : 0) : ceiling,
  };
}

export type FloorLight = ReturnType<typeof readFloorLight>;

export const SHADE_CELL = 2;
export function fieldBounds(tiles: TileRect): View {
  return {
    x0: tiles.x * TILE,
    y0: tiles.y * TILE,
    x1: (tiles.x * TILE) + Math.ceil(tiles.w * TILE / SHADE_CELL) * SHADE_CELL,
    y1: (tiles.y * TILE) + Math.ceil(tiles.h * TILE / SHADE_CELL) * SHADE_CELL,
  };
}

/** Subdivide only the visible strips not covered by the shade canvas. */
export function exteriorBands(view: View, bounds: View): View[] {
  const gutter = 2;
  const { x0, x1, y0, y1 } = view;
  const left = x0 - gutter;
  const right = x1 + gutter;
  const top = Math.max(y0 - gutter, bounds.y0);
  const bottom = Math.min(y1 + gutter, bounds.y1);
  const bands: View[] = [];
  if (y0 < bounds.y0) bands.push({ x0: left, x1: right, y0: y0 - gutter, y1: bounds.y0 });
  if (y1 > bounds.y1) bands.push({ x0: left, x1: right, y0: bounds.y1, y1: y1 + gutter });
  if (top < bottom) {
    if (x0 < bounds.x0) bands.push({ x0: left, x1: bounds.x0, y0: top, y1: bottom });
    if (x1 > bounds.x1) bands.push({ x0: bounds.x1, x1: right, y0: top, y1: bottom });
  }
  return bands;
}
