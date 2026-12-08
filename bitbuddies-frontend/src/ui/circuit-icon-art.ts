/**
 * Circuit status icons approved on 2026-12-07, documented in identity/icones/circuito/index.html.
 *
 * Drawn by Claude Opus 5.5 with pixel-character-art (rest pose, silhouette, colour groups, gaps between
 * pieces) and pixel-sprite-animation (frames built on the rest pose with a fixed anchor), from the motifs
 * of the inventory in identity/icones/estados-circuito.html. Grids: 16 × 16 px for the activity line and
 * the six states, 12 × 12 px for presence. Frame 0 is the rest pose; each phase lasts 380 ms.
 */
type Ramp = string | readonly [string, string, string];
type Point = [number, number];
type Points = readonly (readonly number[])[];
const xy = (pt: readonly number[]): Point => [pt[0] ?? 0, pt[1] ?? 0];
export interface IconDef { frames: number; alpha?: number; draw(p: Painter, f: number): void }

const INK = '#151c1f';
const SLATE = '#4b6071';
const DEEP = '#34576a';
const LIGHT = '#f2fbff';
// Ramps [light, base, shadow]. Base and shadow come from the BitBuddies palette (Dia/Noite states,
// focus, structure, portrait); the light tones are mixes towards #f2fbff.
const R: Record<string, readonly [string, string, string]> = {
  ice: ['#f2fbff', '#a9e9e9', '#5d97a6'],
  glass: ['#f2fbff', '#d4f4f4', '#a9e9e9'],
  green: ['#c6ecd1', '#8dd1a1', '#4d9465'],
  amber: ['#f9dcae', '#efb769', '#bd792b'],
  red: ['#f9c9c9', '#f19595', '#c6595b'],
  slate: ['#dfe6f0', '#a8b8ce', '#687eaa'],
  paper: ['#f2fbff', '#f2fbff', '#cfdee5'],
  steel: ['#a8b8ce', '#687eaa', '#4b6071'],
};
const LIT: Record<string, readonly [string, string, string]> = {
  green: ['#f2fbff', '#c6ecd1', '#8dd1a1'],
  amber: ['#fff3dc', '#f9dcae', '#efb769'],
  red: ['#fde6e6', '#f9c9c9', '#f19595'],
};

export class Painter {
  readonly cells: number[];
  readonly parts: { ramp: Ramp; seam: boolean }[] = [];
  readonly flats: [number, number, string][] = [];
  constructor(readonly n: number) { this.cells = new Array(n * n).fill(-1); }
  part(ramp: Ramp, seam = true): number { this.parts.push({ ramp, seam }); return this.parts.length - 1; }
  set(id: number, x: number, y: number): void {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= this.n || y >= this.n) return;
    this.cells[y * this.n + x] = id;
  }
  at(x: number, y: number): number { return x < 0 || y < 0 || x >= this.n || y >= this.n ? -1 : this.cells[y * this.n + x]; }
  rect(id: number, x: number, y: number, w: number, h: number): void { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(id, i, j); }
  rrect(id: number, x: number, y: number, w: number, h: number): void {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      if ((i === x || i === x + w - 1) && (j === y || j === y + h - 1)) continue;
      this.set(id, i, j);
    }
  }
  disc(id: number, cx: number, cy: number, r: number): void {
    for (let y = 0; y < this.n; y++) for (let x = 0; x < this.n; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r * r) this.set(id, x, y);
    }
  }
  poly(id: number, list: Points): void {
    const pts = list.map(xy);
    for (let y = 0; y < this.n; y++) for (let x = 0; x < this.n; x++) {
      const px = x + 0.5, py = y + 0.5;
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i], [xj, yj] = pts[j];
        if ((yi > py) !== (yj > py) && px < (xj - xi) * (py - yi) / (yj - yi) + xi) inside = !inside;
      }
      if (inside) this.set(id, x, y);
    }
  }
  line(id: number, x0: number, y0: number, x1: number, y1: number, t = 1): void {
    const steps = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2) || 1;
    for (let s = 0; s <= steps; s++) {
      const x = Math.floor(x0 + (x1 - x0) * s / steps), y = Math.floor(y0 + (y1 - y0) * s / steps);
      for (let j = 0; j < t; j++) for (let i = 0; i < t; i++) this.set(id, x + i, y + j);
    }
  }
  region(id: number, test: (u: number, v: number) => boolean): void { for (let y = 0; y < this.n; y++) for (let x = 0; x < this.n; x++) if (test(x - y, x + y)) this.set(id, x, y); }
  mask(id: number, x: number, y: number, rows: string[]): void { rows.forEach((row, j) => [...row].forEach((c, i) => { if (c === '#') this.set(id, x + i, y + j); })); }
  flat(color: string, x: number, y: number): void { this.flats.push([Math.floor(x), Math.floor(y), color]); }
  dots(color: string, list: Points): void { for (const pt of list) this.flat(color, ...xy(pt)); }
  flatLine(color: string, x0: number, y0: number, x1: number, y1: number): void {
    const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) || 0;
    for (let s = 0; s <= steps; s++) {
      this.flat(color, Math.round(x0 + (x1 - x0) * s / (steps || 1)), Math.round(y0 + (y1 - y0) * s / (steps || 1)));
    }
  }
  render(): (string | null)[] {
    const n = this.n, out: (string | null)[] = new Array(n * n).fill(null), seam = new Set<number>();
    const N4 = [[0, -1], [-1, 0], [1, 0], [0, 1]];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const a = this.at(x, y);
      if (a < 0 || !this.parts[a].seam) continue;
      for (const [dx, dy] of N4) {
        const b = this.at(x + dx, y + dy);
        if (b >= 0 && b < a) seam.add((y + dy) * n + x + dx);
      }
    }
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const k = y * n + x, a = this.cells[k];
      if (a < 0) { if (N4.some(([dx, dy]) => this.at(x + dx, y + dy) >= 0)) out[k] = INK; continue; }
      if (seam.has(k)) { out[k] = INK; continue; }
      const ramp = this.parts[a].ramp;
      if (typeof ramp === 'string') { out[k] = ramp; continue; }
      const same = (i: number, j: number) => this.at(i, j) === a && !seam.has(j * n + i);
      const lit = !same(x, y - 1) || !same(x - 1, y);
      const dark = !same(x, y + 1) || !same(x + 1, y);
      out[k] = lit && !dark ? ramp[0] : dark && !lit ? ramp[2] : ramp[1];
    }
    for (const [x, y, c] of this.flats) if (x >= 0 && y >= 0 && x < n && y < n) out[y * n + x] = c;
    return out;
  }
}

// Shared pieces
function pencil(p: Painter, tx: number, ty: number): void {
  const wood = p.part(R.amber);
  p.line(wood, tx + 1, ty - 2, tx + 5, ty - 6, 2);
  const ferrule = p.part(R.steel);
  p.line(ferrule, tx + 6, ty - 7, tx + 6, ty - 7, 2);
  const eraser = p.part(R.red);
  p.line(eraser, tx + 7, ty - 8, tx + 8, ty - 9, 2);
  const tip = p.part(R.paper, false);
  p.rect(tip, tx, ty - 1, 2, 1);
  p.set(tip, tx, ty);
  p.flat(INK, tx, ty);
}
function lockBody(p: Painter): void {
  const body = p.part(R.amber);
  p.rrect(body, 2, 7, 12, 8);
  p.dots(INK, [[7, 9], [8, 9], [7, 10], [8, 10], [7, 11], [8, 11], [7, 12], [8, 12]]);
  p.dots('#bd792b', [[3, 13], [12, 13]]);
}
function shackle(p: Painter, lift: number, open: boolean): void {
  const s = p.part(R.slate);
  const top = 2 - lift;
  p.rect(s, 5, top, 6, 2);
  p.rect(s, 4, top + 1, 2, 5 + lift);
  p.rect(s, 10, top + 1, 2, open ? 2 : 5 + lift);
}

export const activity: Record<string, IconDef> = {
  prompt: { frames: 4, draw(p: Painter, f: number) {
    const b = p.part(R.ice);
    p.rrect(b, 1, 2, 14, 8); p.rect(b, 3, 10, 2, 1); p.rect(b, 3, 11, 1, 1);
    p.flatLine(DEEP, 4, 5, 11, 5);
    p.flatLine(DEEP, 4, 7, 4 + [0, 2, 4, 6][f], 7);
  } },
  respond: { frames: 4, draw(p: Painter, f: number) {
    const tx = [3, 4, 5, 6][f];
    for (let x = 1; x < tx; x++) p.flat(DEEP, x, x % 3 === 1 ? 12 : 13);
    pencil(p, tx, 12);
  } },
  read: { frames: 4, draw(p: Painter, f: number) {
    const cover = p.part(R.steel); p.rrect(cover, 1, 10, 14, 3);
    const left = p.part(R.paper); p.rect(left, 1, 3, 6, 8);
    const right = p.part(R.paper); p.rect(right, 9, 3, 6, 8);
    const spine = p.part(R.slate); p.rect(spine, 7, 4, 2, 8);
    [[2, 5, 5], [2, 7, 5], [2, 9, 4], [10, 5, 13], [10, 7, 13], [10, 9, 12]]
      .forEach(([x0, y, x1], i) => p.flatLine(i === [0, 1, 3, 4][f] ? '#5d97a6' : SLATE, x0, y, x1, y));
  } },
  edit: { frames: 4, draw(p: Painter, f: number) {
    const sheet = p.part(R.paper); p.rect(sheet, 2, 1, 9, 13);
    p.flatLine(SLATE, 4, 3, 8, 3); p.flatLine(SLATE, 4, 5, 7, 5); p.flatLine(SLATE, 4, 7, 8, 7);
    p.flatLine(DEEP, 4, 10, 4 + [0, 1, 2, 3][f], 10);
    pencil(p, 6 + [0, 1, 2, 2][f], 11 - [0, 0, 0, 1][f]);
  } },
  search: { frames: 4, draw(p: Painter, f: number) {
    const handle = p.part(R.amber); p.line(handle, 9.5, 9.5, 12.5, 12.5, 2);
    const rim = p.part(R.steel); p.disc(rim, 6.5, 6.5, 5.2);
    const glass = p.part(R.glass); p.disc(glass, 6.5, 6.5, 3.4);
    p.dots(LIGHT, [[[4, 6], [5, 5], [6, 4]], [[5, 7], [6, 6], [7, 5]], [[6, 8], [7, 7], [8, 6]], []][f]);
    p.dots(LIGHT, [[4, 4]]);
  } },
  delegate: { frames: 4, draw(p: Painter, f: number) {
    const backBody = p.part(R.ice); p.rrect(backBody, 7, 9, 8, 5);
    const backHead = p.part(R.ice); p.disc(backHead, 11, 5.5, 2.3);
    const frontBody = p.part(R.green); p.rrect(frontBody, 1, 10, 9, 5);
    const frontHead = p.part(R.green); p.disc(frontHead, 5.5, 6.5, 2.4);
    const pos = [null, [2, 0], [6, 0], [10, 0]][f];
    if (pos) { const t = p.part(R.amber); p.rect(t, pos[0], pos[1], 2, 2); }
  } },
  ask: { frames: 4, draw(p: Painter, f: number) {
    const q = p.part(R.amber);
    p.mask(q, 4, 1, ['.#####.', '##...##', '##...##', '.....##', '....##.', '...##..', '...##..']);
    const dot = p.part(R.amber); p.rect(dot, 7, 11 - [0, 1, 0, 0][f], 2, 2);
  } },
  run: { frames: 3, draw(p: Painter, f: number) {
    const g = p.part(R.slate); p.disc(g, 7.5, 7.5, 4.6);
    for (let k = 0; k < 8; k++) {
      const a = (k * 45 + f * 15) * Math.PI / 180;
      p.disc(g, 7.5 + Math.cos(a) * 5.4, 7.5 + Math.sin(a) * 5.4, 1.5);
    }
    p.disc(-1, 7.5, 7.5, 1.6);
  } },
  other: { frames: 4, draw(p: Painter, f: number) {
    const w = p.part(R.steel);
    p.mask(w, 2, 1, [
      '.........#..#.',
      '........##.##.',
      '........#####.',
      '.......####...',
      '......###.....',
      '.....###......',
      '....###.......',
      '...###........',
      '..###.........',
      '.###..........',
      '####..........',
      '###...........',
    ]);
    const g = [[[11, 3], [12, 3]], [[8, 6], [9, 5]], [[6, 8], [7, 7]], [[4, 10], [5, 9]]][f];
    p.dots(LIGHT, g);
  } },
  cmdDone: { frames: 4, draw(p: Painter, f: number) {
    const b = p.part(R.green); p.rrect(b, 2, 2, 12, 12);
    const pts = [[4, 8], [5, 9], [6, 10], [7, 9], [8, 8], [9, 7], [10, 6], [11, 5]];
    for (const [x, y] of pts.slice(0, [8, 3, 6, 8][f])) { p.flat(LIGHT, x, y); p.flat(LIGHT, x, y - 1); }
  } },
  cmdFail: { frames: 4, draw(p: Painter, f: number) {
    const dx = [0, -1, 1, 0][f];
    const b = p.part(R.red); p.rrect(b, 2 + dx, 2, 12, 12);
    for (let i = 0; i < 6; i++) {
      p.flat(LIGHT, 5 + i + dx, 5 + i); p.flat(LIGHT, 5 + i + dx, 4 + i);
      p.flat(LIGHT, 10 - i + dx, 5 + i); p.flat(LIGHT, 10 - i + dx, 4 + i);
    }
  } },
  cmdStop: { frames: 4, draw(p: Painter, f: number) {
    const o = p.part(f === 1 || f === 2 ? LIT.red : R.red);
    const pts = [];
    for (let k = 0; k < 8; k++) { const a = (22.5 + k * 45) * Math.PI / 180; pts.push([7.5 + Math.cos(a) * 7, 7.5 + Math.sin(a) * 7]); }
    p.poly(o, pts);
    for (let x = 4; x <= 11; x++) { p.flat(LIGHT, x, 7); p.flat(LIGHT, x, 8); }
  } },
  approvalAsk: { frames: 4, draw(p: Painter, f: number) {
    shackle(p, 0, false); lockBody(p);
    const key = p.part(R.steel);
    p.rect(key, 10, 10, 3, 1);
    if (f % 2 === 0) p.disc(key, 13.5, 10.5, 1.5); else p.rect(key, 13, 9, 1, 3);
  } },
  approved: { frames: 4, draw(p: Painter, f: number) {
    // Rest pose is the open lock; the cycle replays the shackle lifting.
    const lift = [2, 0, 1, 2][f];
    shackle(p, lift, lift > 0); lockBody(p);
    if (f === 0 || f === 3) p.dots('#4d9465', [[14, 3], [13, 1]]);
  } },
  refused: { frames: 4, draw(p: Painter, f: number) {
    // Rest pose is the closed lock; the cycle replays the shackle snapping down.
    const lift = [0, 2, 0, 0][f];
    shackle(p, lift, lift > 0); lockBody(p);
    if (f === 2) p.dots('#c6595b', [[0, 9], [15, 9], [0, 11], [15, 11]]);
  } },
  celebrate: { frames: 4, draw(p: Painter, f: number) {
    const cone = p.part(R.amber); p.poly(cone, [[1, 15], [4, 6], [10, 12]]);
    const rim = p.part(R.red); p.line(rim, 4, 6.5, 9.5, 12, 1);
    p.flatLine('#bd792b', 3, 11, 6, 13);
    const colors = ['#4d9465', '#c6595b', '#5d97a6', '#efb769', '#687eaa', '#8dd1a1'];
    const dirs = [[0.6, -1.6], [1.4, -1.2], [1.8, -0.3], [0.2, -2.1], [1.6, -2], [2, -1]];
    const s = [1.4, 2.6, 3.6, 4.4][f];
    dirs.forEach(([dx, dy], i) => {
      if (f === 3 && i % 2) return;
      const x = 7.5 + dx * s, y = 8.5 + dy * s;
      p.flat(colors[i], x, y);
      if (f < 2) p.flat(colors[i], x + 1, y);
    });
  } },
  push: { frames: 4, draw(p: Painter, f: number) {
    // Upright rocket: reads better than the emoji's diagonal at 16 px. It lifts 1 px while the flame flickers.
    const up = f === 1 || f === 2 ? 1 : 0;
    const flame = p.part(f % 2 ? R.amber : LIT.amber);
    p.mask(flame, 6, 12 - up, f % 2 ? ['####', '.##.', '.##.'] : ['####', '.##.']);
    const finL = p.part(R.red); p.mask(finL, 3, 8 - up, ['.##', '###', '###', '##.']);
    const finR = p.part(R.red); p.mask(finR, 10, 8 - up, ['##.', '###', '###', '.##']);
    const body = p.part(R.paper); p.rect(body, 6, 4 - up, 4, 8);
    const nose = p.part(R.red); p.mask(nose, 6, 1 - up, ['.##.', '####', '####']);
    const win = p.part(R.ice, false); p.rect(win, 7, 6 - up, 2, 2);
  } },
  ciFail: { frames: 4, draw(p: Painter, f: number) {
    const lit = f === 1 || f === 3;
    const dome = p.part(lit ? LIT.red : R.red);
    p.disc(dome, 7.5, 8.5, 4.2); p.rect(dome, 4, 8, 8, 4);
    const base = p.part(R.steel); p.rrect(base, 2, 12, 12, 3);
    p.dots(LIGHT, [[5, 7], [5, 8], [6, 6]]);
    const ray = '#c6595b';
    const left = [[1, 8], [2, 8], [1, 4], [2, 5]], right = [[13, 8], [14, 8], [14, 4], [13, 5]], top = [[7, 1], [8, 1], [7, 2], [8, 2]];
    if (f > 0) p.dots(lit ? '#f19595' : ray, [left, top, right][f - 1]);
    if (lit) p.dots('#f19595', f === 1 ? right : left);
  } },
  // Chat tool families approved on 2026-12-08 (preview chat-tool-icons), drawn with the same Painter.
  // Globe: the two meridians travel east one pixel per phase, so five phases make a seamless turn.
  web: { frames: 5, draw(p: Painter, f: number) {
    const g = p.part(R.ice); p.disc(g, 7.5, 7.5, 6.3);
    const inside = (x: number, y: number) => p.at(x, y) === g;
    for (let x = 0; x < 16; x++) {
      if (inside(x, 7)) p.flat(DEEP, x, 7);
      if (inside(x, 4) && inside(x, 3)) p.flat('#5d97a6', x, 4);
      if (inside(x, 10) && inside(x, 11)) p.flat('#5d97a6', x, 10);
    }
    for (const k of [0, 1]) {
      const x = 3 + ((k * 5 + f) % 10);
      for (let y = 0; y < 16; y++) if (inside(x, y) && inside(x, y - 1) && inside(x, y + 1)) p.flat(DEEP, x, y);
    }
    p.dots(LIGHT, [[4, 3], [3, 4]]);
  } },
  // Browser window: title bar with three lights; the page lines load in again on each cycle.
  browser: { frames: 4, draw(p: Painter, f: number) {
    const win = p.part(R.paper); p.rrect(win, 1, 2, 14, 12);
    const bar = p.part(R.steel); p.rect(bar, 1, 2, 14, 3); p.set(-1, 1, 2); p.set(-1, 14, 2);
    p.dots('#f19595', [[3, 3]]); p.dots('#efb769', [[5, 3]]); p.dots('#8dd1a1', [[7, 3]]);
    const lines: [number, number, number][] = [[3, 7, 12], [3, 9, 10], [3, 11, 11]];
    lines.slice(0, [3, 1, 2, 3][f]).forEach(([x0, y, x1], i) => p.flatLine(i ? SLATE : DEEP, x0, y, x1, y));
  } },
  // Clipboard checklist: the ticks are filled in one by one and the last item stays open.
  plan: { frames: 4, draw(p: Painter, f: number) {
    const board = p.part(R.amber); p.rrect(board, 2, 2, 12, 13);
    const sheet = p.part(R.paper); p.rect(sheet, 4, 4, 8, 10);
    const clip = p.part(R.steel); p.rrect(clip, 5, 1, 6, 3);
    const done = [2, 0, 1, 2][f];
    [6, 9, 12].forEach((y, i) => {
      if (i < done) p.dots('#4d9465', [[5, y], [6, y - 1]]);
      else p.dots('#a8b8ce', [[5, y], [6, y]]);
      p.flatLine(SLATE, 8, y, 10, y);
    });
  } },
  // Connector plug for MCP tools: the status light blinks and a spark jumps between the prongs.
  mcp: { frames: 4, draw(p: Painter, f: number) {
    const cable = p.part(R.amber); p.rect(cable, 7, 11, 2, 4);
    const left = p.part(R.steel); p.rect(left, 5, 1, 2, 4);
    const right = p.part(R.steel); p.rect(right, 9, 1, 2, 4);
    const body = p.part(R.slate); p.rrect(body, 3, 5, 10, 7);
    p.dots(['#4d9465', '#c6ecd1', '#8dd1a1', '#4d9465'][f], [[7, 8], [8, 8]]);
    if (f === 1) p.dots('#efb769', [[7, 2], [8, 3]]);
    if (f === 2) p.dots('#efb769', [[8, 2], [7, 3]]);
  } },
  // Skill scroll: rolled ends, a short recipe and a spark that swells and fades.
  skill: { frames: 4, draw(p: Painter, f: number) {
    const sheet = p.part(R.paper); p.rect(sheet, 3, 3, 10, 9);
    const top = p.part(R.amber); p.rrect(top, 2, 1, 12, 3);
    const bottom = p.part(R.amber); p.rrect(bottom, 2, 11, 12, 3);
    p.flatLine(SLATE, 5, 6, 8, 6); p.flatLine(SLATE, 5, 8, 7, 8);
    const size = [1, 0, 2, 1][f];
    const arm: Point[] = [];
    for (let d = 1; d <= size; d++) arm.push([10 + d, 7], [10 - d, 7], [10, 7 + d], [10, 7 - d]);
    p.dots('#efb769', arm);
    p.dots(size > 0 ? LIGHT : '#efb769', [[10, 7]]);
  } },
  // Envelope between agents: it hops and leaves two speed lines behind.
  message: { frames: 4, draw(p: Painter, f: number) {
    const dy = [0, -1, 0, 0][f];
    const env = p.part(R.paper); p.rect(env, 3, 4 + dy, 12, 9);
    p.flatLine(SLATE, 4, 5 + dy, 8, 9 + dy); p.flatLine(SLATE, 13, 5 + dy, 9, 9 + dy);
    p.flatLine('#cfdee5', 4, 11 + dy, 6, 9 + dy); p.flatLine('#cfdee5', 13, 11 + dy, 11, 9 + dy);
    if (f === 1) p.dots(DEEP, [[0, 6], [1, 6]]);
    if (f === 2) p.dots(DEEP, [[0, 9], [1, 9], [1, 6]]);
  } },
  // The approved ellipsis stays still so it does not suggest ongoing work.
  blank: { frames: 1, draw(p: Painter) {
    const dots = p.part(R.slate);
    for (const x of [2, 7, 12]) p.rect(dots, x, 7, 2, 2);
  } },
};

export const states: Record<string, IconDef> = {
  lamp: { frames: 5, draw(p: Painter, f: number) {
    // Desk lamp, as in the approved set: shade on top, stem, base. The bulb lights and the cone glows.
    const glow = f >= 1 && f <= 3;
    const base = p.part(R.steel); p.rrect(base, 3, 13, 10, 2);
    const stem = p.part(R.steel); p.rect(stem, 7, 8, 2, 5);
    const shade = p.part(glow ? LIT.green : R.green);
    p.poly(shade, [[6, 1], [10, 1], [12.6, 6.4], [3.4, 6.4]]);
    const bulb = p.part(glow ? LIT.amber : R.amber, false);
    p.rect(bulb, 6, 6, 4, 1);
    if (glow) {
      const c = f === 2 ? 'rgba(239,183,105,.9)' : 'rgba(239,183,105,.5)';
      p.dots(c, [[3, 8], [4, 8], [11, 8], [12, 8], [2, 10], [3, 10], [12, 10], [13, 10]]);
    }
  } },
  hourglass: { frames: 5, draw(p: Painter, f: number) {
    const glass = p.part(R.glass);
    p.mask(glass, 4, 3, ['########', '.######.', '..####..', '...##...', '...##...', '..####..', '.######.', '########']);
    const capTop = p.part(R.steel); p.rrect(capTop, 2, 1, 12, 2);
    const capBottom = p.part(R.steel); p.rrect(capBottom, 2, 11, 12, 2);
    const inGlass = (x: number, y: number) => p.at(x, y) === glass;
    const top = [3, 2, 2, 1, 0][f], bottom = [0, 1, 1, 2, 3][f];
    for (let k = 0; k < top; k++) for (let x = 4; x < 12; x++) if (inGlass(x, 6 - k)) p.flat(k ? '#efb769' : '#bd792b', x, 6 - k);
    for (let k = 0; k < bottom; k++) for (let x = 4; x < 12; x++) {
      if (inGlass(x, 10 - k) && Math.abs(x + 0.5 - 8) < 4 - k) p.flat(k ? '#efb769' : '#bd792b', x, 10 - k);
    }
    if (f > 0 && f < 4) p.dots('#efb769', [[7, 7], [8, 8 + (f % 2)]]);
    p.dots(LIGHT, [[5, 4]]);
  } },
  review: { frames: 5, draw(p: Painter, f: number) {
    // Balloon with a question mark, as in the approved set; a glint crosses it.
    const b = p.part(R.slate);
    p.rrect(b, 1, 1, 14, 10); p.rect(b, 10, 11, 2, 1); p.rect(b, 11, 12, 1, 1);
    p.dots(INK, [[6, 3], [7, 3], [8, 3], [9, 3], [5, 4], [10, 4], [9, 5], [8, 6], [7, 6], [7, 7], [7, 9]]);
    p.dots(INK, [[6, 4], [8, 7], [8, 9]]);
    const g = [null, 2, 5, 8, 11][f];
    if (g !== null) p.dots(LIGHT, [[g + 1, 2], [g + 2, 2], [g, 3]]);
  } },
  seal: { frames: 5, draw(p: Painter, f: number) {
    const s = p.part(R.green); p.disc(s, 7.5, 7.5, 5.3);
    for (let k = 0; k < 8; k++) {
      const a = (22.5 + k * 45) * Math.PI / 180;
      p.disc(s, 7.5 + Math.cos(a) * 5.4, 7.5 + Math.sin(a) * 5.4, 1.7);
    }
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const d = Math.hypot(x + 0.5 - 7.5, y + 0.5 - 7.5);
      if (d > 3.4 && d <= 4.3) p.flat('#4d9465', x, y);
    }
    const band = [null, 3, 7, 11, 15][f];
    if (band !== null) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      if ((x + y === band || x + y === band + 1) && p.at(x, y) === s) p.flat(LIGHT, x, y);
    }
    p.dots(LIGHT, [[5, 7], [5, 8], [6, 8], [6, 9], [7, 9], [7, 10], [8, 9], [8, 8], [9, 8], [9, 7], [10, 7], [10, 6], [10, 5]]);
  } },
  blocked: { frames: 5, draw(p: Painter, f: number) {
    const t = p.part(f === 1 || f === 2 ? LIT.red : R.red);
    p.poly(t, [[7.5, 0.6], [15, 14.2], [0, 14.2]]);
    p.dots(INK, [[7, 5], [8, 5], [7, 6], [8, 6], [7, 7], [8, 7], [7, 8], [8, 8], [7, 10], [8, 10], [7, 11], [8, 11]]);
  } },
  cup: { frames: 5, draw(p: Painter, f: number) {
    const saucer = p.part(R.steel); p.rrect(saucer, 1, 13, 14, 2);
    const handle = p.part(R.amber); p.mask(handle, 11, 8, ['##.', '..#', '..#', '##.']);
    const body = p.part(R.amber); p.rrect(body, 3, 7, 8, 6);
    p.flatLine('#bd792b', 4, 7, 9, 7);
    const steam = (x: number, y: number): Point[] => [[x, y], [x + 1, y - 1], [x, y - 2]];
    for (const [x, y] of [...steam(5, 5 - (f % 3)), ...steam(8, 6 - ((f + 1) % 3))]) {
      if (y >= 0 && y < 6) p.flat(f === 4 ? '#cfdee5' : LIGHT, x, y);
    }
  } },
};

// Presence (12 × 12): the lamp keeps the size of today's square plus its glow.
export const presence: Record<string, IconDef> = {
  working: { frames: 1, draw(p: Painter) { const l = p.part(R.green); p.rrect(l, 2, 2, 8, 8); } },
  waiting: { frames: 4, draw(p: Painter, f: number) {
    const on = f === 1 || f === 2;
    const l = p.part(on ? LIT.amber : R.amber); p.rrect(l, 2, 2, 8, 8);
    if (on) {
      const c = f === 1 ? 'rgba(239,183,105,.55)' : 'rgba(239,183,105,.95)';
      for (let i = 2; i <= 9; i++) { p.flat(c, i, 0); p.flat(c, i, 11); p.flat(c, 0, i); p.flat(c, 11, i); }
    }
  } },
  shell: { frames: 4, draw(p: Painter, f: number) {
    const g = p.part(R.glass); p.mask(g, 3, 3, ['######', '.####.', '..##..', '..##..', '.####.', '######']);
    const cap = p.part(R.ice); p.rect(cap, 2, 2, 8, 1);
    const cap2 = p.part(R.ice); p.rect(cap2, 2, 9, 8, 1);
    const sand = '#5d97a6';
    const rows = [[[3, 4], []], [[4], [8]], [[], [8, 7]], [[], [8, 7]]][f];
    for (const y of [...rows[0], ...rows[1]]) for (let x = 3; x < 9; x++) if (p.at(x, y) === g) p.flat(sand, x, y);
    if (f === 1 || f === 2) p.flat(sand, 5 + (f % 2), 6);
  } },
  idle: { frames: 1, draw(p: Painter) { const l = p.part(R.slate); p.rrect(l, 2, 2, 8, 8); } },
  done: { frames: 1, draw(p: Painter) {
    const l = p.part(R.ice); p.rrect(l, 2, 2, 8, 8);
    p.dots(DEEP, [[4, 6], [5, 7], [6, 6], [7, 5], [8, 4]]);
  } },
  offline: { frames: 1, alpha: 0.6, draw(p: Painter) { const l = p.part(R.slate); p.rrect(l, 3, 3, 6, 6); } },
};
