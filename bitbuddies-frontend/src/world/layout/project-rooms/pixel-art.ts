// Original room artwork rendered on the existing building grid.
// Approved references are identity/docs/design/ESCRITORIO.md and identity/assets/workspace/concept/catalogo/.
import type { FurnitureSprites, Rect } from '../../../art/api';
import { mix } from '../../../art/core/color';
import type { AreaLayout } from '../types';
import { HEIGHT, TILE, WIDTH, families, type Chair, type Piece, type Rug, type Side } from './rooms';
import type { Finish } from './finishes';

type Theme = (typeof families)[number]['theme'];
type Canvas = CanvasRenderingContext2D;

const ink = '#373934';
const paper = '#ede0b7';
const gold = '#e6b369';
const greens = ['#456247', '#638357', '#83a068', '#adc08a'];
const metals = ['#343f44', '#5a6c70', '#9caa9a'];
const stone = ['#c5b7a3', '#d2c4ac', '#bfb099', '#aa9e8d'];

function box(ctx: Canvas, color: string, x: number, y: number, w: number, h: number): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function line(ctx: Canvas, color: string, x: number, y: number, endX: number, endY: number): void {
  const dx = Math.abs(endX - x);
  const dy = -Math.abs(endY - y);
  const sx = x < endX ? 1 : -1;
  const sy = y < endY ? 1 : -1;
  let error = dx + dy;
  while (true) {
    box(ctx, color, x, y, 1, 1);
    if (x === endX && y === endY) return;
    const scan = error * 2;
    if (scan >= dy) { error += dy; x += sx; }
    if (scan <= dx) { error += dx; y += sy; }
  }
}

function noise(x: number, y: number, seed: number): number {
  return ((Math.imul(x + 131, 0x85ebca6b) ^ Math.imul(y + 17, 0xc2b2ae35) ^ Math.imul(seed + 47, 0x9e3779b1)) >>> 5) & 255;
}

function finishFloor(ctx: Canvas, finish: Finish, version: number): void {
  const { floor: colors, accent } = finish.theme;
  const pattern = finish.surface;
  const tileWidth = pattern === 'boards' ? 36 : pattern === 'stone' ? 24 : pattern === 'tiles' ? 12 : 16;
  const tileHeight = pattern === 'boards' ? 6 : pattern === 'stone' || pattern === 'tiles' ? 12 : 16;
  for (let y = 24, row = 0; y < HEIGHT; y += tileHeight, row++) {
    const offset = pattern === 'boards' ? (row % 4) * 9 : pattern === 'stone' ? (row % 2) * 12 : 0;
    for (let x = -offset, column = 0; x < WIDTH; x += tileWidth, column++) {
      const shade = noise(x, y, version);
      box(ctx, colors[shade % 3], x + 1, y + 1, tileWidth - 1, tileHeight - 1);
      box(ctx, '#fff3d923', x + 1, y + 1, tileWidth - 2, 1);
      if (pattern === 'basket') {
        const horizontal = (row + column) % 2 === 0;
        for (let line = 4; line < 16; line += 4) {
          box(ctx, colors[3], horizontal ? x + 1 : x + line, horizontal ? y + line : y + 1, horizontal ? 15 : 1, horizontal ? 1 : 15);
          box(ctx, '#fff3d930', horizontal ? x + 1 : x + line + 1, horizontal ? y + line + 1 : y + 1, horizontal ? 15 : 1, horizontal ? 1 : 15);
        }
      } else if (pattern === 'rosettes') {
        box(ctx, colors[3], x + 1, y + 1, 2, 2);
        box(ctx, colors[3], x + 14, y + 14, 2, 2);
        box(ctx, accent + '9c', x + 7, y + 5, 3, 7);
        box(ctx, accent + '9c', x + 5, y + 7, 7, 3);
        box(ctx, '#f7e3b093', x + 8, y + 8, 1, 1);
      } else {
        const streak = pattern === 'boards' ? 8 + shade % 5 : 2 + shade % 3;
        box(ctx, colors[3] + '68', x + 2 + shade % 3, y + 3 + shade % 2, streak, 1);
        if (pattern === 'tiles') box(ctx, '#fae8c637', x + 7, y + 7, 2, 2);
      }
    }
  }
}

function floor(ctx: Canvas, family: number, version: number, side: Side, finish: Finish): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, WIDTH, HEIGHT);
  ctx.clip();
  const { floor: colors } = finish.theme;
  box(ctx, colors[3], 0, 0, WIDTH, HEIGHT);
  if (finish.surface !== 'original') {
    finishFloor(ctx, finish, version);
  } else if (family === 0) {
    for (let y = 24; y < 190; y += 7) {
      for (let x = -44 + (y % 4) * 11; x < WIDTH; x += 44) {
        const n = noise(x, y, version);
        box(ctx, colors[n % 3], x + 1, y, 43, 6);
        box(ctx, '#ffffff16', x + 1, y, 42, 1);
        box(ctx, '#81593c40', x + n % 23 + 2, y + 3 + n % 2, 8 + n % 12, 1);
        if (n % 5 === 1) box(ctx, '#9e7856', x + 27, y + 4, 3, 1);
      }
    }
  } else if (family === 2) {
    box(ctx, colors[0], 0, 0, WIDTH, HEIGHT);
    for (let x = -16; x < WIDTH; x += 16) {
      for (let y = 25; y < 199; y += 8) {
        for (let sx = 0; sx < 16; sx++) {
          const dy = sx < 8 ? sx : 15 - sx;
          box(ctx, colors[noise(x, y, 1) % 3], x + sx, y + dy, 1, 7);
          box(ctx, colors[3], x + sx, y + dy + 7, 1, 1);
        }
        box(ctx, '#eed3a727', x + 4, y + 5, 1, 5);
      }
    }
  } else {
    const row = family === 1 ? 12 : 16;
    for (let y = 24; y < HEIGHT; y += row) {
      const step = family === 1 ? 20 : 16;
      for (let x = family === 1 ? -10 * (Math.floor(y / row) % 2) : 0; x < WIDTH; x += step) {
        const n = noise(x, y, version);
        box(ctx, colors[n % 3], x + 1, y + 1, step - 1, row - 1);
        box(ctx, '#ffffff1a', x + 1, y + 1, step - 2, 1);
        box(ctx, '#ffffff22', x + 3 + n % 5, y + 4 + n % 5, 2, 1);
        if (family === 3 && n % 7 === 0) box(ctx, '#e8e4d666', x + 7, y + 6, 2, 2);
      }
    }
    if (family === 3) {
      for (let y = 64; y < 160; y += 12) {
        for (let x = 70; x < 186; x += 16) {
          const n = noise(x, y, 2);
          box(ctx, stone[(x >> 4) % 2 ^ (y >> 2) % 2], x, y, Math.min(16, 186 - x), 11);
          box(ctx, '#ffffff22', x + n % 10, y + n % 7 + 2, 3, 1);
        }
      }
      box(ctx, '#697f69', 69, 64, 1, 96);
      box(ctx, '#697f69', 186, 64, 1, 96);
      box(ctx, '#697f69', 69, 159, 118, 1);
    }
  }
  const y = side === 'north' ? 176 : 0;
  const depth = side === 'north' ? 16 : 34;
  box(ctx, stone[3], 112, y, 32, depth);
  box(ctx, stone[1], 113, y + 1, 30, depth - 3);
  box(ctx, '#eee0c8', 113, y + 1, 30, 1);
  box(ctx, '#a08e78', 113, y + depth - 3, 30, 1);
  ctx.restore();
}

function tileBand(ctx: Canvas, family: number, x: number, end: number, theme: Theme): void {
  const ceramic = family === 0 || family === 3;
  box(ctx, theme.trim, x, 20, end - x, 10);
  box(ctx, '#ffffff53', x, 20, end - x, 1);
  for (let col = x; col < end - 2; col += 8) {
    box(ctx, '#25435738', col, 21, 1, 8);
    if (ceramic) {
      const center = col + 4;
      box(ctx, theme.accent, center, 22, 1, 5);
      box(ctx, theme.accent, center - 2, 24, 5, 1);
      box(ctx, '#faf1d9', center, 24, 1, 1);
      box(ctx, theme.accent, col + 1, 28, 2, 1);
    } else {
      box(ctx, '#fff3d736', col + 2, 22, 2, 1);
      box(ctx, '#58362c26', col + 3, 26, 2, 1);
    }
  }
  box(ctx, theme.dark, x, 30, end - x, 2);
  box(ctx, '#3c312b23', x, 32, end - x, 2);
}

function roomWindow(ctx: Canvas, family: number, x: number, w: number, night: number, theme: Theme): void {
  const y = 5;
  const h = 22;
  box(ctx, '#302d2944', x + 2, y + 2, w, h + 1);
  box(ctx, theme.dark, x, y, w, h);
  box(ctx, mix(family === 3 ? '#c8ded5' : '#9fc4d0', '#273d57', night), x + 2, y + 2, w - 4, h - 4);
  if (family === 0) {
    box(ctx, mix('#72a6ba', '#254a61', night), x + 2, y + 12, w - 4, 8);
    box(ctx, mix('#6e9397', '#254753', night), x + 4, y + 16, Math.min(15, w - 8), 4);
    const tower = x + Math.floor(w * .61);
    box(ctx, mix('#f5ead5', '#cad1cf', night), tower, y + 6, 2, 11);
    box(ctx, mix('#a76552', '#f6cc69', night), tower - 1, y + 5, 4, 2);
    if (night > .5) box(ctx, '#f6cc6990', x + 3, y + 6, tower - x - 4, 1);
    box(ctx, '#bfd4d480', x + 4, y + 14, Math.min(14, w - 8), 1);
  } else {
    for (let i = 3; i < w - 3; i += 4) {
      const peak = 7 + noise(i, x, family) % 8;
      box(ctx, mix('#8ca897', '#3d5d55', night), x + i, y + peak, 3, 20 - peak);
      box(ctx, mix('#b1c9ad', '#567767', night), x + i, y + peak, 2, 2);
    }
  }
  const mullions = family === 3 ? 5 : 3;
  for (let i = 1; i < mullions; i++) box(ctx, theme.dark, x + Math.round(i * w / mullions), y + 2, 2, h - 4);
  box(ctx, theme.dark, x + 2, y + 10, w - 4, 2);
  box(ctx, family === 3 ? '#95aa90' : '#a9afb1', x, y, w, 1);
  box(ctx, family === 3 ? '#b1be9e' : '#d1b987', x - 2, y + h - 2, w + 4, 2);
  if (family === 0) {
    for (const shutter of [x - 6, x + w + 1]) {
      box(ctx, theme.dark, shutter, y + 1, 5, h - 2);
      for (let j = 3; j < h - 1; j += 3) box(ctx, theme.accent, shutter + 1, y + j, 3, 1);
    }
  }
}

function wallPanel(ctx: Canvas, family: number, x: number, width: number, version: number, theme: Theme): void {
  box(ctx, '#48392b44', x + 2, 8, width, 18);
  box(ctx, theme.wood[2], x, 6, width, 18);
  box(ctx, family === 1 ? '#b6956d' : '#ba966d', x + 2, 8, width - 4, 14);
  if (family === 1) {
    for (let yy = 10; yy < 22; yy += 4) {
      for (let xx = x + 4; xx < x + width - 3; xx += 4) box(ctx, '#8c6b4d', xx, yy, 1, 1);
    }
    for (let i = 0; i < Math.floor(width / 7) - 1; i++) {
      const tx = x + 5 + i * 7;
      const ty = 9 + (i % 3) * 2;
      box(ctx, metals[0], tx, ty, 2, 6);
      box(ctx, i % 2 ? '#874a39' : metals[2], tx - 1, ty + 5, 4, 2);
      if (i % 2 === 0) box(ctx, metals[0], tx - 1, ty, 4, 2);
    }
  } else {
    for (let i = 0; i < Math.floor(width / 16); i++) {
      const tx = x + 4 + i * 16;
      const ty = 9 + (i + version) % 3;
      box(ctx, i % 2 ? '#bfc3a0' : paper, tx, ty, 10, 10);
      box(ctx, theme.accent, tx + 4, ty, 1, 1);
      box(ctx, '#8a806b', tx + 2, ty + 3, 5, 1);
      box(ctx, '#a29578', tx + 2, ty + 5, 6, 1);
      box(ctx, '#a29578', tx + 2, ty + 7, 3, 1);
    }
  }
}

function walls(ctx: Canvas, family: number, version: number, side: Side, theme: Theme): void {
  const rear = side === 'south' ? [[0, 112], [144, 256]] : [[0, 256]];
  const front = side === 'north' ? [[0, 112], [144, 256]] : [[0, 256]];
  for (const [x, end] of rear) {
    box(ctx, theme.wall, x, 0, end - x, 30);
    box(ctx, '#fff7de50', x, 6, end - x, 1);
    for (let col = x + 8; col < end - 3; col += 17) {
      const y = 8 + noise(col, version, 0) % 12;
      box(ctx, '#a88e6930', col, y, 3, 1);
    }
    tileBand(ctx, family, x, end, theme);
    box(ctx, theme.dark, x, 0, end - x, 4);
    box(ctx, '#ffffff30', x, 0, end - x, 1);
  }
  if (family === 1) wallPanel(ctx, family, 16, 83, version, theme);
  if (family === 2) wallPanel(ctx, family, 17, side === 'south' ? 88 : 105, version, theme);
  for (const [x, end] of front) {
    box(ctx, '#322f302c', x, 174, end - x, 4);
    box(ctx, theme.dark, x, 176, end - x, 16);
    box(ctx, '#ffffff30', x + 1, 177, end - x - 2, 1);
    box(ctx, theme.wall, x + 1, 183, end - x - 2, 8);
    box(ctx, '#342d2855', x + 1, 190, end - x - 2, 2);
  }
  for (const x of [0, 248]) {
    box(ctx, theme.dark, x, 0, 8, 177);
    box(ctx, '#ffffff25', x + 2, 2, 1, 174);
    box(ctx, '#28232324', x + (x ? -3 : 8), 34, 3, 142);
  }
  for (const x of [110, 144]) {
    const y = side === 'south' ? 4 : 177;
    box(ctx, theme.dark, x, y, 2, side === 'south' ? 29 : 14);
    box(ctx, '#ffffff40', x, y, 1, side === 'south' ? 28 : 12);
  }
}

function rug(ctx: Canvas, value: Rug, theme: Theme, version: number): void {
  const x = Math.round(value.x * TILE);
  const y = Math.round(value.y * TILE);
  const w = Math.round(value.w * TILE);
  const h = Math.round(value.h * TILE);
  box(ctx, '#54362543', x + 1, y + 2, w, h);
  box(ctx, theme.dark, x, y, w, h);
  box(ctx, theme.textile, x + 1, y + 1, w - 2, h - 2);
  for (let ty = y + 3; ty < y + h - 2; ty += 3) {
    for (let tx = x + 3 + ty % 2; tx < x + w - 2; tx += 4) box(ctx, '#ffffff17', tx, ty, 2, 1);
  }
  const border = version === 1 ? gold : '#e5d7b278';
  box(ctx, border, x + 3, y + 3, w - 6, 1);
  box(ctx, border, x + 3, y + h - 4, w - 6, 1);
  box(ctx, border, x + 3, y + 3, 1, h - 6);
  box(ctx, border, x + w - 4, y + 3, 1, h - 6);
  if (value.motif !== 'edge') {
    for (let sx = x + 8; sx < x + w - 8; sx += 9) {
      const sy = y + h - 8;
      line(ctx, border, sx, sy, sx + 2, sy - 2);
      line(ctx, border, sx + 2, sy - 2, sx + 4, sy);
      if (value.motif === 'leaf') line(ctx, border, sx + 2, sy - 4, sx + 2, sy + 1);
    }
  }
}

type ProjectRoom = NonNullable<AreaLayout['projectRoom']>;

export function paintProjectFloor(ctx: Canvas, project: ProjectRoom, side: Side, x: number, y: number): void {
  const { configuration: { family, version }, finish } = project;
  ctx.save();
  ctx.translate(x, y);
  floor(ctx, family, version, side, finish);
  for (const mat of project.rugs) rug(ctx, mat, finish.theme, version);
  ctx.restore();
}

export function paintProjectWalls(ctx: Canvas, project: ProjectRoom, side: Side, x: number, y: number): void {
  const { configuration: { family, version }, finish } = project;
  ctx.save();
  ctx.translate(x, y);
  walls(ctx, family, version, side, finish.theme);
  ctx.restore();
}

export function paintProjectWindow(ctx: Canvas, window: NonNullable<AreaLayout['wallItems'][number]['projectWindow']>, cx: number, baseY: number, night: number): void {
  ctx.save();
  ctx.translate(Math.round(cx - window.width / 2), baseY - 2 * TILE);
  roomWindow(ctx, window.family, 0, window.width, night, window.finish.theme);
  ctx.restore();
}

function shadow(ctx: Canvas, x: number, y: number, w: number): void {
  box(ctx, '#342d2832', x + 1, y - 2, w + 2, 5);
  box(ctx, '#342d282b', x + 3, y + 3, w - 3, 1);
}

function timber(ctx: Canvas, theme: Theme, x: number, y: number, w: number, depth: number, trestle = true): void {
  const [top, face, edge] = theme.wood;
  shadow(ctx, x, y + depth + 5, w);
  const leg = y + depth + 8;
  for (const lx of [x + 4, x + w - 7]) {
    box(ctx, edge, lx, y + depth, 3, 8);
    box(ctx, face, lx, y + depth, 1, 7);
    if (trestle) {
      line(ctx, edge, lx + 1, leg - 6, lx - 3, leg);
      line(ctx, edge, lx + 1, leg - 6, lx + 4, leg);
      box(ctx, edge, lx - 3, leg, 8, 1);
    }
  }
  box(ctx, edge, x, y, w, depth + 4);
  box(ctx, face, x + 1, y + depth - 1, w - 2, 4);
  box(ctx, top, x + 1, y + 1, w - 2, depth - 1);
  box(ctx, '#f3d9ac94', x + 2, y + 1, w - 4, 1);
  for (let i = 5; i < w - 8; i += 13) {
    const grain = 3 + noise(i, depth, 8) % 5;
    box(ctx, '#794a3027', x + i, y + grain, 6, 1);
  }
}

function monitor(ctx: Canvas, x: number, y: number, code: number, compact: boolean): void {
  const w = compact ? 11 : 15;
  const h = compact ? 8 : 10;
  box(ctx, '#493a3147', x - 2, y + h + 4, w + 5, 2);
  box(ctx, metals[0], x + Math.floor(w / 2) - 1, y + h, 3, 3);
  box(ctx, metals[0], x + 2, y + h + 2, w - 4, 1);
  box(ctx, ink, x, y, w, h);
  box(ctx, metals[1], x + 1, y + 1, w - 2, h - 2);
  box(ctx, ['#253c4a', '#2b4946', '#344451'][code % 3], x + 2, y + 2, w - 4, h - 4);
  box(ctx, ['#8bbcc2', '#a8bb8d', '#a4a6ce'][code % 3], x + 3, y + 3, w - 7, 1);
  box(ctx, '#829f9f', x + 3, y + 5, 4, 1);
  box(ctx, '#e7dabd', x + 1, y + h + 4, w - 2, 2);
  box(ctx, '#887a65', x + 1, y + h + 6, w - 2, 1);
  box(ctx, paper, x + w + 1, y + h + 4, 2, 2);
}

function sheet(ctx: Canvas, x: number, y: number, w: number, h: number, blue = false): void {
  box(ctx, '#513a3357', x + 1, y + 1, w, h);
  box(ctx, blue ? '#a8bdc2' : '#e8ddae', x, y, w, h);
  box(ctx, blue ? '#56788a' : '#a79975', x + 2, y + 2, w - 4, 1);
  box(ctx, blue ? '#718fa5' : '#b3a17a', x + 2, y + 4, Math.max(2, w - 7), 1);
  if (h > 7) box(ctx, blue ? '#718fa5' : '#b3a17a', x + 4, y + 6, w - 7, 1);
}

function foliage(ctx: Canvas, x: number, y: number, seed: number, tall = false): void {
  for (let i = 0; i < (tall ? 8 : 6); i++) {
    const n = noise(i, seed, 3);
    const dx = (i % 2 ? 1 : -1) * (2 + n % (tall ? 7 : 5));
    const dy = (tall ? 5 : 3) + n % (tall ? 12 : 7);
    line(ctx, greens[0], x, y, x + dx, y - dy);
    box(ctx, greens[1 + n % 2], x + dx - 2, y - dy - 1, 5, 3);
    box(ctx, greens[3], x + dx - 1, y - dy - 1, 3, 1);
  }
}

function plant(ctx: Canvas, x: number, y: number, detail: number): void {
  shadow(ctx, x - 5, y, 11);
  box(ctx, '#674438', x - 4, y - 8, 9, 9);
  box(ctx, detail % 2 ? '#a65c44' : '#b98a5b', x - 3, y - 7, 7, 7);
  box(ctx, '#d6a77a', x - 4, y - 8, 9, 2);
  box(ctx, '#685745', x - 2, y - 8, 5, 1);
  foliage(ctx, x, y - 8, detail + 4, detail % 3 !== 2);
}

function bench(ctx: Canvas, theme: Theme, x: number, y: number, w: number): void {
  shadow(ctx, x, y, w);
  box(ctx, theme.wood[2], x + 2, y - 4, w - 4, 6);
  box(ctx, theme.wood[1], x, y - 11, w, 10);
  box(ctx, theme.dark, x + 3, y - 13, w - 6, 10);
  box(ctx, theme.textile, x + 4, y - 11, w - 8, 7);
  box(ctx, '#dde1b958', x + 4, y - 10, w - 8, 1);
  for (let i = x + 15; i < x + w - 4; i += 14) box(ctx, '#36473360', i, y - 10, 1, 6);
  box(ctx, theme.wood[0], x, y - 10, 3, 1);
  box(ctx, theme.wood[0], x + w - 3, y - 10, 3, 1);
}

function storage(ctx: Canvas, piece: Piece, theme: Theme, x: number, y: number, w: number, seed: number): void {
  const books = piece.kind === 'bookcase';
  const h = books ? 26 : 17;
  const top = y - h;
  const [light, face, edge] = theme.wood;
  const binding = ['#8b5748', '#78846b', '#a79b72', '#5f8291', '#bc8955'];
  shadow(ctx, x, y, w);
  box(ctx, edge, x, top, w, h + 1);
  box(ctx, face, x + 1, top + 1, w - 2, h - 1);
  box(ctx, light, x + 1, top + 1, w - 2, 4);
  box(ctx, '#f1dda566', x + 2, top + 1, w - 4, 1);
  if (books) {
    for (const row of [6, 16]) {
      box(ctx, '#503d34', x + 3, top + row, w - 6, 8);
      for (let i = 4; i < w - 5; i += 4) {
        const n = noise(i, row, seed);
        const bookHeight = 4 + n % 4;
        if (n % 11 === 0) continue;
        box(ctx, binding[n % binding.length], x + i, top + row + 8 - bookHeight, 3, bookHeight);
        box(ctx, '#efe0b676', x + i, top + row + 9 - bookHeight, 2, 1);
      }
      box(ctx, light, x + 2, top + row + 8, w - 4, 1);
    }
  } else {
    const columns = Math.max(1, Math.round(w / 17));
    for (let j = 0; j < columns; j++) {
      const dx = x + 3 + Math.floor(j * (w - 5) / columns);
      const size = Math.floor((w - 5) / columns) - 1;
      for (const dy of [5, 11]) {
        box(ctx, edge, dx, top + dy, size, 5);
        box(ctx, face, dx + 1, top + dy + 1, size - 2, 3);
        box(ctx, gold, dx + Math.floor(size / 2) - 1, top + dy + 2, 3, 1);
      }
    }
    if (w > 30) sheet(ctx, x + 5, top - 4, 10, 5, seed % 2 === 0);
  }
}

function monitorCenters(piece: Piece): number[] {
  if (piece.kind === 'deskLeft' || piece.kind === 'deskRight') return [Math.floor(piece.w * TILE / 2)];
  if (piece.kind !== 'deskRow' && piece.kind !== 'workbench') return [];
  return piece.w === 4 ? [8, 56] : [8, 40, 72];
}

function paintPiece(ctx: Canvas, piece: Piece, theme: Theme, version: number): void {
  const x = piece.x * TILE + 1;
  const y = (piece.y + piece.h) * TILE - 3;
  const w = piece.w * TILE - 3;
  const detail = piece.detail ?? version;
  switch (piece.kind) {
    case 'deskRow':
    case 'deskLeft':
    case 'deskRight':
    case 'workbench': {
      const row = piece.kind === 'deskRow' || piece.kind === 'workbench';
      timber(ctx, theme, x, y - 15, w, 11);
      if (piece.kind === 'workbench') {
        box(ctx, '#6d7164', x + 3, y - 12, w - 7, 3);
        box(ctx, '#b5a679', x + 3, y - 12, w - 7, 1);
      }
      const centers = monitorCenters(piece);
      centers.forEach((middle, index) => {
        const cx = piece.x * TILE + middle;
        monitor(ctx, cx - 6, y - 22, detail + index, true);
        if (row && index < centers.length - 1) {
          if (piece.kind === 'workbench') {
            const tx = cx + 12;
            box(ctx, '#515953', tx, y - 10, 6, 2);
            box(ctx, '#b45d40', tx + 3, y - 10, 4, 1);
            box(ctx, '#ded5ba', tx + 9, y - 13, 3, 5);
          } else {
            sheet(ctx, cx + 11, y - 12, 7, 5, (detail + index) % 2 === 0);
          }
        }
      });
      if (!row) {
        const left = piece.kind === 'deskLeft';
        box(ctx, theme.wood[2], x + (left ? 2 : w - 7), y - 7, 5, 7);
        box(ctx, gold, x + (left ? 3 : w - 6), y - 5, 3, 1);
      }
      break;
    }
    case 'review':
    case 'drafting':
      timber(ctx, theme, x + 1, y - 14, w - 2, 12);
      if (piece.kind === 'drafting') {
        box(ctx, '#74867a', x + 6, y - 13, w - 14, 8);
        box(ctx, '#a1aa87', x + 7, y - 12, w - 16, 1);
        const modelX = x + Math.floor(w * .33);
        const rulerX = x + w - 15;
        box(ctx, '#c2a678', modelX, y - 11, 12, 7);
        box(ctx, '#dcd0ac', modelX + 2, y - 13, 7, 5);
        box(ctx, '#694c36', rulerX, y - 9, 8, 1);
        box(ctx, gold, rulerX + 1, y - 10, 6, 1);
      } else {
        sheet(ctx, x + 8, y - 11, 16, 8, detail % 2 === 1);
        sheet(ctx, x + w - 24, y - 12, 13, 8, detail % 2 === 0);
        if (detail === 1) box(ctx, '#3d6678', x + 28, y - 12, 3, 6);
      }
      break;
    case 'cabinet':
    case 'bookcase':
    case 'case':
      storage(ctx, piece, theme, x, y, w, detail);
      break;
    case 'bench':
      bench(ctx, theme, x, y, w);
      break;
    case 'plant':
      plant(ctx, x + 7, y, detail);
      break;
    case 'planter': {
      const rim = y - 9 - (piece.h - 1) * 7;
      shadow(ctx, x, y, w);
      box(ctx, '#6a6b55', x, rim, w, y - rim + 1);
      box(ctx, '#b2ad89', x + 1, rim + 2, w - 2, y - rim - 2);
      box(ctx, '#778369', x + 1, y - 3, w - 2, 2);
      box(ctx, '#d6ca9d', x, rim, w, 3);
      box(ctx, '#5d5541', x + 3, rim + 1, w - 6, 6);
      for (let i = 7; i < w - 4; i += 8) foliage(ctx, x + i, rim + 5, detail * 3 + i, i % 3 === 0);
      box(ctx, '#d6ca9d', x + 1, rim + 7, w - 2, 1);
      for (let i = 4; i < w - 2; i += 10) box(ctx, '#8c9176', x + i, rim + 9, 1, Math.max(1, y - rim - 12));
      break;
    }
    case 'lamp':
      shadow(ctx, x + 3, y, 9);
      box(ctx, theme.dark, x + 5, y - 1, 7, 2);
      box(ctx, '#67533b', x + 8, y - 19, 2, 19);
      box(ctx, '#ac8c55', x + 9, y - 18, 1, 16);
      box(ctx, '#9d7550', x + 4, y - 24, 10, 7);
      box(ctx, '#dfc58e', x + 5, y - 23, 8, 5);
      box(ctx, '#f7d48e', x + 4, y - 18, 10, 2);
      break;
    case 'glass':
      shadow(ctx, x, y, w);
      box(ctx, '#526957', x, y - 18, w, 18);
      box(ctx, '#a7cdd0a8', x + 1, y - 17, w - 2, 15);
      for (let i = 4; i < w - 1; i += 4) box(ctx, '#e8eee190', x + i, y - 17, 1, 14);
      box(ctx, '#dae2c4', x + 1, y - 18, w - 2, 1);
      box(ctx, '#73917d', x + 2, y - 2, w - 4, 1);
      break;
  }
}

function paintChair(ctx: Canvas, seat: Chair, theme: Theme, front = false): void {
  const x = seat.x * TILE + 8;
  const y = seat.y * TILE + 13;
  if (seat.kind === 'stool') {
    shadow(ctx, x - 4, y, 8);
    box(ctx, theme.wood[2], x - 4, y - 3, 2, 4);
    box(ctx, theme.wood[2], x + 2, y - 3, 2, 4);
    box(ctx, theme.wood[1], x - 5, y - 6, 10, 4);
    box(ctx, theme.wood[0], x - 4, y - 6, 8, 2);
    return;
  }
  if (front) {
    box(ctx, theme.dark, x - 7, y - 3, 14, 4);
    box(ctx, theme.accent, x - 6, y - 3, 12, 1);
    return;
  }
  shadow(ctx, x - 5, y, 10);
  box(ctx, theme.wood[2], x - 6, y - 2, 2, 4);
  box(ctx, theme.wood[2], x + 4, y - 2, 2, 4);
  box(ctx, theme.dark, x - 6, y - 8, 12, 7);
  box(ctx, theme.textile, x - 5, y - 7, 10, 5);
  const backX = seat.facing === 'left' ? x + 4 : x - 6;
  if (seat.facing !== 'up') {
    box(ctx, theme.dark, backX, y - 11, 3, 11);
    box(ctx, theme.accent, backX + 1, y - 10, 1, 7);
  }
}

export function projectFurnitureArt(piece: Piece | Chair, project: ProjectRoom): { sprites: FurnitureSprites; screens: Rect[] } {
  const { finish: { theme }, configuration: { version } } = project;
  const chair = !('w' in piece);
  const w = chair ? 1 : piece.w;
  const h = chair ? 1 : piece.h;
  const padX = 12;
  const padY = 28;
  const ax = padX + w * TILE / 2;
  const ay = padY + h * TILE;
  function draw(front: boolean) {
    const canvas = document.createElement('canvas');
    canvas.width = w * TILE + padX * 2;
    canvas.height = ay + 8;
    const ctx = canvas.getContext('2d')!;
    ctx.translate(padX - piece.x * TILE, padY - piece.y * TILE);
    if (chair) paintChair(ctx, piece, theme, front);
    else paintPiece(ctx, piece, theme, version);
    return { canvas, ax, ay };
  }
  const base = draw(false);
  const front = chair && piece.kind === 'chair' && piece.facing === 'up' ? draw(true) : undefined;
  const screens = chair ? [] : monitorCenters(piece).map(x => ({ x: padX + x - 4, y: ay - 23, w: 7, h: 4 }));
  return { sprites: { base, front }, screens };
}
