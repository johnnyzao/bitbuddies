import { officeFurniture, planningComputer } from '../../../identity/assets/workspace/concept/catalogo/mobiliario-astra-escritorio.js';
import { commonFurniture } from '../../../identity/assets/workspace/concept/catalogo/mobiliario-astra-comum.js';
import type { FurnitureKind, FurnitureSprites, Rect, Sprite } from './api';
import { drawIntelligenceCubeOnTable, INTELLIGENCE_CUBE_HEADROOM } from './intelligence-cube';
import { FURNITURE } from './office-fixture-catalog';

type Footprint = readonly [width: number, height: number, bottom: number];
type Drawing = { width: number; height: number; paint(ctx: CanvasRenderingContext2D, x: number, y: number, variant?: string, state?: number, seed?: number): void };

// These are the fit boxes of the office layout, not sprite pixels. Keeping the same
// boxes preserves the wall anchor, collision grid and drawing order of saved offices.
const FOOTPRINT: Record<FurnitureKind, Footprint> = {
  desk: [34,35,1], desk_back: [34,25,1], office_chair: [14,14,1], office_chair_front: [16,25,1],
  bookshelf: [34,40,2], filing_cabinet: [16,25,1], printer: [18,29,1], trash_bin: [12,13,1],
  plant_small: [21,23,1], plant_tall: [28,41,1], glass_partition: [16,35,1], binder_shelf: [18,40,2],
  meeting_table: [50,38,1], stool: [12,15,1], floor_lamp: [14,41,0], water_cooler: [15,37,1],
  charging_station: [28,16,1], whiteboard: [47,23,-5], window: [32,24,-4], clock: [16,15,-14],
  poster: [15,19,-10], painting: [29,20,-8], tv: [33,21,-7], light_switch: [7,9,-11], elevator: [34,30,1],
  door_frame: [38,32,1], sign: [45,14,-15], mirror: [15,17,-12], shelf_wall: [32,25,-4],
  counter: [16,21,1], counter_sink: [16,25,1], coffee_machine: [16,35,1], microwave: [16,29,1],
  fridge: [18,41,1], vending_machine: [18,41,1], cafe_table: [16,18,1], cafe_chair: [12,24,1],
  sofa: [50,29,1], armchair: [18,28,1], coffee_table: [32,16,0], pingpong_table: [50,40,0],
  beanbag: [16,14,0], arcade: [16,40,1], toilet_stall: [34,56,1], sink: [18,24,1],
  reception_desk: [52,33,1], bench: [34,24,1],
};
const DETAILS: Partial<Record<FurnitureKind, number>> = {
  desk: 6, desk_back: 4, bookshelf: 4, binder_shelf: 4, meeting_table: 2, shelf_wall: 3,
  painting: 2, coffee_table: 2, plant_small: 3, plant_tall: 3,
};
const TALL_PLANT: Record<string, readonly Footprint[]> = {
  ficus: [[18,35,1], [19,35,1], [19,36,1]],
  bonsai: [[18,32,1], [19,31,1], [18,31,1]],
  monstera: [[27,40,1], [27,40,1], [27,40,1]],
};
const FIT: Partial<Record<FurnitureKind, Record<string, Footprint>>> = {
  plant_small: { succulent: [13,15,1], flower: [15,18,1] },
  glass_partition: { v: [10,32,0], end: [10,36,1] },
  meeting_table: { oak: [48,37,1], planning: [48,37,1] }, whiteboard: { meeting: [86,24,-1], projection: [90,29,1] },
  cafe_chair: { up: [12,15,1] }, sofa: { up: [50,25,1] }, armchair: { up: [18,24,1] },
};

export function officeFurnitureFit(kind: FurnitureKind, option?: string, state?: number, seed?: number) {
  const definition = FURNITURE[kind];
  const index = Math.max(0, definition.variants?.indexOf(option ?? '') ?? 0);
  const variant = definition.variants?.[index];
  const count = DETAILS[kind] ?? 1;
  const value = Number.isFinite(seed) ? Math.floor(seed!) : 0;
  const detail = (value % count + count) % count;
  const stateCount = (variant && definition.variantStates?.[variant]) || definition.states || 1;
  const phase = Math.max(0, Math.min(stateCount - 1, Number.isFinite(state) ? Math.floor(state!) : 0));
  const footprint = (kind === 'plant_tall' ? TALL_PLANT[variant ?? '']?.[detail] : FIT[kind]?.[variant ?? '']) ?? FOOTPRINT[kind];
  return { variant, detail, phase, footprint };
}

const drawings: Partial<Record<FurnitureKind, Drawing>> = { ...officeFurniture, ...commonFurniture };
const windows: Partial<Record<FurnitureKind, Record<string, Rect>>> = {
  arcade: { screen: { x: 7, y: 10, w: 15, h: 8 } },
  whiteboard: { board: { x: 5, y: 5, w: 53, h: 17 }, frame: { x: 0, y: 0, w: 64, h: 27 } },
  window: { glass: { x: 12, y: 4, w: 33, h: 19 } },
  clock: { face: { x: 5, y: 4, w: 12, h: 12 } },
  tv: { tv: { x: 3, y: 3, w: 39, h: 15 } },
  mirror: { glass: { x: 5, y: 6, w: 16, h: 18 } },
  sign: { sign: { x: 19, y: 4, w: 35, h: 8 } },
  painting: { art: { x: 3, y: 3, w: 38, h: 18 } },
  floor_lamp: { glow: { x: 8, y: 2, w: 7, h: 8 } },
  vending_machine: { glow: { x: 5, y: 8, w: 19, h: 22 } },
};
// The open book in the second branch of the original meeting-table drawing.
const meetingBook = { x: 23, y: 2, w: 37, h: 17 };
const monitorAt = [21,18,25,16,23,25];
const cache = new Map<string, FurnitureSprites>();

function layer(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  return [canvas, ctx];
}

function glassOrDial(ctx: CanvasRenderingContext2D, kind: FurnitureKind): void {
  if (kind === 'window') {
    for (const x of [12,30]) { ctx.clearRect(x, 4, 15, 7); ctx.clearRect(x, 14, 15, 9); }
  } else if (kind === 'clock') {
    ctx.fillStyle = '#e9dbc2';
    for (let dy = -6; dy <= 6; dy++) {
      const span = Math.floor(Math.sqrt(36 - dy * dy));
      ctx.fillRect(11 - span, 10 + dy, 1 + span * 2, 1);
    }
  }
}

function foreground(kind: FurnitureKind, variant: string | undefined, phase: number): readonly Rect[] {
  if (kind === 'office_chair') return [{ x: 2, y: 7, w: 18, h: 9 }];
  if (kind === 'cafe_chair' && variant === 'up') return [{ x: 3, y: 5, w: 16, h: 11 }];
  if (kind === 'sofa' && variant === 'up') return [{ x: 1, y: 13, w: 70, h: 13 }];
  if (kind === 'armchair' && variant === 'up') return [{ x: 1, y: 13, w: 30, h: 15 }];
  if (kind === 'toilet_stall') return phase
    ? [{ x: 4, y: 12, w: 35, h: 30 }]
    : [{ x: 4, y: 8, w: 10, h: 32 }, { x: 38, y: 21, w: 5, h: 22 }];
  return [];
}

function fitSpecial(kind: FurnitureKind): Sprite {
  const screen = kind === 'whiteboard';
  const [canvas, ctx] = layer(screen ? 90 : 28, screen ? 29 : 16);
  const paint = (color: string, x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = color; ctx.fillRect(x,y,w,h);
  };
  if (screen) {
    paint('#151c1f60', 3, 2, 87, 27);
    paint('#465660', 0, 0, 88, 27);
    paint('#81959d', 1, 0, 84, 1);
    paint('#202c32', 1, 2, 86, 24);
    paint('#101b22', 4, 3, 80, 22);
    paint('#182b37', 5, 5, 78, 1);
    paint('#344858', 4, 26, 78, 1);
    paint('#a9e9e9', 81, 26, 2, 1);
    return { canvas, ax: 44, ay: 28, rects: {
      frame: { x: 0, y: 0, w: 88, h: 28 }, screen: { x: 5, y: 5, w: 78, h: 19 }, tv: { x: 4, y: 3, w: 80, h: 22 },
    } };
  }
  paint('#151c1f60', 1, 12, 26, 4);
  paint('#344e44', 0, 2, 28, 12);
  paint('#71816b', 1, 1, 26, 10);
  paint('#93a38c', 2, 1, 23, 1);
  paint('#30493f', 3, 3, 22, 6);
  for (const x of [5,8,11]) paint('#a9e9e9', x, 5, 2, 2);
  paint('#caa768', 21, 5, 2, 2);
  paint('#293c35', 1, 12, 26, 2);
  return { canvas, ax: 14, ay: 15 };
}

function draw(kind: FurnitureKind, fit: ReturnType<typeof officeFurnitureFit>): FurnitureSprites {
  const { variant, detail, phase, footprint: [widthLimit,heightLimit,bottom] } = fit;
  if (kind === 'charging_station' || (kind === 'whiteboard' && variant === 'projection')) return { base: fitSpecial(kind) };
  const drawing = drawings[kind]!;
  const scale = Math.min(1, widthLimit / drawing.width, heightLimit / drawing.height);
  const width = Math.max(1, Math.round(drawing.width * scale));
  const height = Math.max(1, Math.round(drawing.height * scale));
  const [native, painter] = layer(drawing.width, drawing.height);
  drawing.paint(painter, 0, 0, kind === 'reception_desk' ? 'notebook' : variant, phase, detail);
  glassOrDial(painter, kind);
  const intelligence = kind === 'meeting_table' && variant === 'intelligence';
  const planning = kind === 'meeting_table' && variant === 'planning';
  const headroom = planning ? 13 : intelligence ? INTELLIGENCE_CUBE_HEADROOM : 0;
  const [canvas, ctx] = layer(width, height + headroom);
  ctx.drawImage(native, 0, headroom, width, height);
  const ax = Math.floor(width / 2), ay = height + headroom - bottom;
  if (planning) {
    const left = ax - 11; // Centre the monitor on its stand, with the mouse to its right.
    planningComputer.paint(ctx, left, 0, undefined, 0, 0);
    const terminal = { x: left, y: 0, w: planningComputer.width, h: planningComputer.height };
    const screen = { x: left + 3, y: 2, w: 16, h: 7 };
    return { base: { canvas, ax, ay, rects: { terminal, screen } } };
  }
  const x = (n: number) => Math.round(n * width / drawing.width);
  const y = (n: number) => Math.round(n * height / drawing.height);
  const transform = (r: Rect): Rect => ({ x: x(r.x), y: y(r.y), w: Math.max(1, x(r.x + r.w) - x(r.x)), h: Math.max(1, y(r.y + r.h) - y(r.y)) });
  const areas = kind === 'desk' ? { screen: { x: monitorAt[detail] + 3, y: 2, w: 16, h: 7 } }
    : kind === 'meeting_table' && detail === 0 ? { book: meetingBook } : windows[kind];
  const rects = intelligence ? { terminal: drawIntelligenceCubeOnTable(ctx, ax, phase) }
    : areas && Object.fromEntries(Object.entries(areas).map(([id, r]) => [id, transform(r)]));
  const base = { canvas, ax, ay, rects };
  const mask = foreground(kind, variant, phase);
  if (!mask.length) return { base };
  const [front, cover] = layer(width, height);
  for (const section of mask.map(transform)) cover.fillRect(section.x, section.y, section.w, section.h);
  cover.globalCompositeOperation = 'source-in';
  cover.drawImage(canvas, 0, 0);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(front, 0, 0);
  return { base, front: { canvas: front, ax, ay } };
}

export function officeFurnitureSprites(kind: FurnitureKind, variant?: string, state?: number, options?: { seed?: number }): FurnitureSprites {
  const fit = officeFurnitureFit(kind, variant, state, options?.seed);
  const key = `${kind}:${fit.variant ?? ''}:${fit.phase}:${fit.detail}`;
  const fromCache = cache.get(key);
  if (fromCache) return fromCache;
  const sprites = draw(kind, fit);
  cache.set(key, sprites);
  return sprites;
}
