import type { Doorway, FloorKind, WallStyle } from './api';
import { mix } from './core/color';

type Context = CanvasRenderingContext2D;
type Span = readonly [from: number, to: number];
type FloorOptions = { seed: number; tint?: string; tint2?: string };

const INK = '#151c1f';
const LIGHT = '#f2fbff';
const PINE = ['#b28a60', '#bd986f', '#c69f75', '#ba9167', '#b48c6a'];
const TILE = 16;
const mod = (value: number, size: number) => (value % size + size) % size;
function detail(seed: number, x: number, y: number): number {
  let k = (seed ^ Math.imul(x + 17, 0x7feb352d) ^ Math.imul(y - 31, 0x846ca68b)) | 0;
  k = Math.imul(k ^ (k >>> 16), 0x45d9f3b);
  return (k ^ (k >>> 13)) >>> 0;
}

function fill(ctx: Context, color: string, x: number, y: number, w: number, h: number): void {
  if (w <= 0 || h <= 0) return;
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function clipped(ctx: Context, x: number, y: number, w: number, h: number, draw: () => void): void {
  if (w <= 0 || h <= 0) return;
  ctx.save();
  try {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    draw();
  } finally { ctx.restore(); }
}

function lattice(x: number, y: number, w: number, h: number, pitchX: number, pitchY: number, visit: (col: number, row: number) => void): void {
  const endY = Math.ceil((y + h) / pitchY), endX = Math.ceil((x + w) / pitchX);
  for (let row = Math.floor(y / pitchY); row < endY; row++) {
    for (let col = Math.floor(x / pitchX); col < endX; col++) visit(col, row);
  }
}

export function drawOfficeFloor(ctx: Context, kind: FloorKind, x: number, y: number, w: number, h: number, opts: FloorOptions): void {
  clipped(ctx, x, y, w, h, () => {
    const seed = opts.seed;
    if (kind === 'wood') {
      // Reclaimed pine from the approved interior. Long staggered boards and quiet knots.
      const pitch = 32;
      for (let row = Math.floor(y / 8); row < Math.ceil((y + h) / 8); row++) {
        const shift = mod(row * 11, pitch);
        for (let col = Math.floor((x - shift) / pitch); col < Math.ceil((x + w - shift) / pitch); col++) {
          const sx = col * pitch + shift, sy = row * 8;
          const grain = detail(seed, col, row);
          const tone = opts.tint ?? PINE[grain % PINE.length];
          fill(ctx, tone, sx, sy, pitch, 8);
          fill(ctx, mix(tone, LIGHT, 0.13), sx + 1, sy, pitch - 1, 1);
          fill(ctx, mix(tone, INK, 0.16), sx, sy + 7, pitch, 1);
          fill(ctx, mix(tone, INK, 0.11), sx, sy + 1, 1, 6);
          const mark = sx + 5 + ((grain >>> 9) % 17);
          fill(ctx, mix(tone, INK, 0.09), mark, sy + 2 + grain % 4, 3 + grain % 4, 1);
        }
      }
      return;
    }
    if (kind === 'carpet') {
      const base = opts.tint ?? '#596f81';
      const thread = opts.tint2 ?? mix(base, LIGHT, 0.15);
      fill(ctx, base, x, y, w, h);
      const shade = mix(base, thread, 0.57);
      lattice(x, y, w, h, 8, 8, (col, row) => {
        const weave = detail(seed, col, row);
        const px = col * 8 + 1 + (weave & 1), py = row * 8 + 1 + (weave >>> 2 & 1);
        for (let i = 0; i < 3; i++) fill(ctx, shade, px + i * 2, py + 2 * i, 1 + (i & 1), 1);
      });
      return;
    }
    if (kind === 'tile_check' || kind === 'tile_white' || kind === 'marble' || kind === 'sidewalk') {
      const pitch = kind === 'tile_check' ? 8 : kind === 'marble' ? 24 : TILE;
      const pal = kind === 'tile_check' ? ['#d6ded7', '#91a896'] : kind === 'tile_white' ? ['#e1e9e9', '#d5dfdf'] :
        kind === 'marble' ? ['#e3dbca', '#d2c7af'] : ['#c5c6b8', '#babcad'];
      lattice(x, y, w, h, pitch, pitch, (col, row) => {
        const tone = opts.tint ?? pal[mod(col + row, 2)];
        const sx = col * pitch, sy = row * pitch;
        fill(ctx, tone, sx, sy, pitch, pitch);
        fill(ctx, mix(tone, INK, 0.15), sx, sy + pitch - 1, pitch, 1);
        fill(ctx, mix(tone, INK, 0.10), sx + pitch - 1, sy, 1, pitch);
        fill(ctx, mix(tone, LIGHT, 0.19), sx + 1, sy + 1, pitch - 3, 1);
        if (kind === 'marble') {
          const vein = detail(seed, col, row) % 7;
          for (let i = 0; i < 6; i++) fill(ctx, mix(tone, INK, 0.08), sx + 3 + i * 2, sy + 3 + vein + Math.floor(i / 2), 2, 1);
        }
      });
      return;
    }
    const base = opts.tint ?? (kind === 'grass' ? '#778c65' : kind === 'street' ? '#596467' : '#a9aaa0');
    fill(ctx, base, x, y, w, h);
    const mark = opts.tint2 ?? mix(base, kind === 'grass' ? '#415c48' : INK, 0.14);
    lattice(x, y, w, h, TILE, TILE, (col, row) => {
      const d = detail(seed, col, row);
      fill(ctx, mark, col * TILE + (d & 12), row * TILE + (d >>> 9 & 13), kind === 'grass' ? 2 : 1, 1);
    });
  });
}

export function drawOfficeRug(ctx: Context, x: number, y: number, w: number, h: number, color: string, seed: number): void {
  const left = Math.round(x), top = Math.round(y), width = Math.max(4, Math.round(w)), height = Math.max(4, Math.round(h));
  fill(ctx, mix(color, INK, 0.35), left + 1, top, width - 2, height);
  fill(ctx, mix(color, INK, 0.35), left, top + 1, width, height - 2);
  fill(ctx, mix(color, LIGHT, 0.12), left + 2, top + 2, width - 4, height - 4);
  fill(ctx, color, left + 3, top + 3, width - 6, height - 6);
  const fibers = mix(color, LIGHT, 0.15);
  for (let ry = 4; ry < height - 4; ry += 3) {
    const offset = detail(seed, 0, ry) % 4;
    for (let rx = 4 + offset; rx < width - 4; rx += 7) fill(ctx, fibers, left + rx, top + ry, 1, 1);
  }
}

export function officeWallSpans(x: number, width: number, openings: readonly Doorway[] = []): Span[] {
  const edge = x + width;
  const gaps: Span[] = openings.map(({ x: at, w }) => [Math.max(x, at), Math.min(edge, at + w)] as const)
    .filter(([a,b]) => a < b).sort(([a],[b]) => a - b);
  const walls: Span[] = [];
  let cursor = x;
  for (const [a,b] of gaps) {
    if (a > cursor) walls.push([cursor, a]);
    cursor = Math.max(cursor, b);
  }
  if (cursor < edge) walls.push([cursor, edge]);
  return walls;
}

function cap(style: WallStyle): string {
  return mix(style.trim ?? style.base, INK, style.exterior ? .44 : .57);
}

export function drawOfficeWallTop(ctx: Context, x: number, y: number, w: number, h: number, style: WallStyle): void {
  const color = cap(style);
  fill(ctx, color, x, y, w, h);
  if (h >= 2) fill(ctx, mix(color, LIGHT, .19), x, y, w, 1);
  if (h >= 3) fill(ctx, mix(color, INK, .28), x, y + h - 1, w, 1);
}

function facade(ctx: Context, from: number, to: number, y: number, h: number, style: WallStyle): void {
  const width = to - from, faceY = y + 4;
  const trim = style.trim ?? mix(style.base, INK, 0.31);
  clipped(ctx, from, y, width, h, () => {
    fill(ctx, style.base, from, y, width, h);
    const lower = y + h - 3;
    const begin = Math.floor(from / 8) * 8;
    const grout = mix(style.base, INK, .12);
    for (let col = begin; col < to; col += 8) {
      if (style.pattern === 'tiles') {
        fill(ctx, mix(style.base, LIGHT, .16), col, lower - 8, 8, 8);
        fill(ctx, grout, col, lower - 8, 1, 8);
        fill(ctx, trim, col + 3, lower - 6, 2, 1);
        fill(ctx, trim, col + 4, lower - 5, 1, 3);
      } else if (style.pattern === 'brick') {
        fill(ctx, grout, col + (mod(col, 16) ? 4 : 0), faceY + 1, 1, 4);
        fill(ctx, grout, col, faceY + 5, 8, 1);
        fill(ctx, grout, col, faceY + 12, 8, 1);
        fill(ctx, grout, col + 1, faceY + 6, 1, 6);
      } else if (style.pattern === 'wood_panel') {
        fill(ctx, mix(style.base, trim, .28), col, faceY + 2, 8, h - 9);
        fill(ctx, grout, col, faceY + 2, 1, h - 9);
        fill(ctx, mix(style.base, LIGHT, .22), col + 1, faceY + 3, 1, h - 11);
      } else if (style.pattern === 'stripes' || style.pattern === 'glass') {
        fill(ctx, mix(style.base, trim, style.pattern === 'glass' ? .35 : .19), col, faceY, 2, h - 6);
        if (style.pattern === 'glass') fill(ctx, mix(style.base, LIGHT, .48), col + 2, faceY + 3, 2, 1);
      } else if (style.pattern === 'marble') {
        fill(ctx, mix(style.base, trim, .18), col + 2, faceY + mod(col, 11), 4, 1);
        fill(ctx, mix(style.base, LIGHT, .2), col + 3, faceY + mod(col, 11) + 1, 3, 1);
      }
    }
    fill(ctx, trim, from, lower, width, 3);
    fill(ctx, mix(trim, LIGHT, .19), from, lower, width, 1);
    drawOfficeWallTop(ctx, from, y, width, 4, style);
  });
}

function walls(ctx: Context, x: number, y: number, w: number, height: number, style: WallStyle, opts: { doorways?: Doorway[] }): void {
  for (const [from,to] of officeWallSpans(x, w, opts.doorways)) {
    facade(ctx, from, to, y, height, style);
    if (from > x) fill(ctx, mix(style.base, LIGHT, .21), from, y + 4, 1, height - 7);
    if (to < x + w) fill(ctx, mix(style.base, INK, .22), to - 1, y + 4, 1, height - 7);
  }
}

export function drawOfficeWallFace(ctx: Context, x: number, y: number, w: number, style: WallStyle, opts: { doorways?: Doorway[] } = {}): void {
  walls(ctx, x, y, w, TILE * 2, style, opts);
}

export function drawOfficeSouthWall(ctx: Context, x: number, y: number, w: number, style: WallStyle, opts: { doorways?: Doorway[] } = {}): void {
  walls(ctx, x, y, w, TILE, style, opts);
}
