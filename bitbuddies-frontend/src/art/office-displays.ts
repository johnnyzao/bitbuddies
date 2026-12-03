import type { Rect, ScreenMode } from './api';
import { mix } from './core/color';

const INK = '#151c1f', ICE = '#a9e9e9', FROST = '#f2fbff';
const MID = '#314b5d', PETROL = '#294353', STEEL = '#648696';
const GOLD = '#d7aa69', IVORY = '#e9dbc2', GREEN = '#76b399';
const TIMEOUT = 7_000, GOAL_PHASE = 0.8;
const PAIR = ['##.###', '##..#.', '##..#.'] as const;
const wrap = (value: number, step: number) => ((value % step) + step) % step;

function display(ctx: CanvasRenderingContext2D, r: Rect) {
  const left = Math.round(r.x), top = Math.round(r.y), width = Math.max(0, Math.round(r.w)), height = Math.max(0, Math.round(r.h));
  const put = (c: string, x: number, y: number, w = 1, h = 1) => {
    const x0 = Math.max(0, x), y0 = Math.max(0, y);
    const x1 = Math.min(width, x + w), y1 = Math.min(height, y + h);
    if (x1 <= x0 || y1 <= y0) return;
    ctx.fillStyle = c;
    ctx.fillRect(x0 + left, y0 + top, x1 - x0, y1 - y0);
  };
  return { w: width, h: height, put, fill: (c: string) => put(c, 0, 0, width, height) };
}
type Display = ReturnType<typeof display>;

function clockValue(t: number, seed: number, interval: number): number {
  return Math.floor(t / interval) + seed;
}

function pair(d: Display, x: number, y: number, highlight: string): void {
  for (const [dy, row] of PAIR.entries()) for (let dx = 0; dx < row.length; dx++) {
    if (row[dx] === '#') d.put(dx < 2 ? highlight : FROST, x + dx, y + dy);
  }
}

function bezel(d: Display, body: string, top = STEEL): void {
  d.fill(body);
  d.put(top, 0, 0, d.w, 1);
  d.put(INK, 0, d.h - 1, d.w, 1);
}

function editor(d: Display, shell: boolean, t: number, seed: number) {
  bezel(d, '#1b2933', MID);
  const step = clockValue(t, seed % 29, shell ? 240 : 530);
  const rows = Math.max(1, Math.floor((d.h - 2) / 2));
  const palette = shell ? [GREEN, '#8eb8ad', '#48796e'] : [ICE, '#ad9cd7', GOLD, '#8ab9d1'];
  for (let row = 0; row < rows; row++) {
    const indent = shell ? 2 : 2 + wrap(row + step, 3);
    const advance = wrap(Math.imul(row + step, 11), Math.max(3, d.w - indent - 2));
    d.put(palette[wrap(row + step, palette.length)], indent, 1 + row * 2, 1 + advance, 1);
    if (d.w > 10 && !shell) d.put('#576e81', d.w - 2, 1 + row * 2);
  }
  if (shell && wrap(step, 3) !== 1) d.put(FROST, Math.max(2, d.w - 4), d.h - 2);
}

function card(d: Display, mode: 'browser' | 'search' | 'docs' | 'tasks' | 'chat', t: number): void {
  const body = mode === 'chat' ? '#b5cddb' : '#d9e8ed';
  bezel(d, body, '#50768b');
  d.put(ICE, 1, 0);
  if (mode === 'browser') {
    d.put('#668ba1', 1, 2, Math.max(1, d.w - 2), 1);
    d.put('#6795ab', 1, 4, Math.floor(d.w / 2), Math.max(1, d.h - 6));
    d.put('#92adbc', Math.floor(d.w / 2) + 2, 4, Math.floor(d.w / 3), 1);
    return;
  }
  const slots = Math.max(1, Math.floor((d.h - 2) / 2));
  for (let row = 0; row < slots; row++) {
    const y = 2 + row * 2;
    if (mode === 'chat') {
      const wide = Math.max(2, d.w - 6 - (row & 1) * 2);
      const x = (row & 1) === 0 ? 2 : d.w - wide - 2;
      d.put(row & 1 ? '#4e8192' : '#ebf5f6', x, y, wide);
      d.put(row === slots - 1 && clockValue(t, 0, 450) % 2 ? ICE : '#6a95ad', x + 1, y);
    } else {
      const x = mode === 'docs' ? 2 : 4;
      if (mode !== 'docs') d.put(mode === 'tasks' && row > slots - 2 ? '#31816a' : '#4886a3', 1, y, 2, 1);
      d.put('#648596', x, y, Math.max(2, d.w - x - 2 - (row * 3) % 4));
    }
  }
}

/** Time, direction and goal phase are a contract with the office crowd, independent of the display drawing. */
export function officeFootballLance(t: number, seed: number) {
  const clock = (t + (seed % 997) * 13) / TIMEOUT;
  const lance = Math.floor(clock);
  const noise = Math.imul(seed | 0, 0x27d4eb2d) ^ Math.imul(lance | 0, 0x165667b1);
  const mixed = Math.imul(noise ^ (noise >>> 15), 0x85ebca6b);
  return { lance, progress: clock - lance, right: ((mixed ^ (mixed >>> 13)) & 1) !== 0, period: TIMEOUT, goalAt: GOAL_PHASE };
}

function match(d: Display, t: number, seed: number) {
  const { w, h, put } = d;
  const midfield = Math.floor(w / 2), middle = Math.floor(h / 2);
  const turn = officeFootballLance(t, seed);
  bezel(d, '#517b61', '#95b690');
  put('#6d9777', 1, 1, midfield - 1, h - 2);
  put('#c8e3cf', midfield, 1, 1, h - 2);
  put('#d2ede1', 0, middle - 2, 1, 4);
  put('#d2ede1', w - 1, middle - 2, 1, 4);
  for (let side = 0; side < 2; side++) for (let player = 0; player < 3; player++) {
    const base = side ? midfield + 3 : 2;
    const stride = wrap(clockValue(t, 7 * player + seed, 200), 3) - 1;
    const x = base + (player * 4 + stride) % Math.max(2, midfield - 4);
    const y = 2 + Math.floor((h - 3) * player / 3);
    put(side ? '#f0ce84' : '#234f74', x, y, 2, 2);
  }
  const progress = Math.min(1, turn.progress / GOAL_PHASE);
  const distance = Math.round((midfield - 1) * progress * progress * (3 - 2 * progress));
  const hit = turn.progress >= GOAL_PHASE;
  put(FROST, midfield + (turn.right ? distance : -distance), middle + (hit ? 0 : Math.round(Math.sin(progress * Math.PI * 2))), 1, 1);
  if (hit && clockValue(t, 0, 150) % 2) { put(GOLD, 0, 0, w); put(GOLD, 0, h - 1, w); }
}

function program(d: Display, t: number, seed: number): void {
  const channel = seed % 3;
  if (channel === 0) { match(d, t, seed); return; }
  bezel(d, channel === 1 ? '#c29c90' : '#59668e', channel === 1 ? IVORY : '#87a8c8');
  const half = Math.floor(d.w / 2), actorW = Math.max(2, Math.floor(d.w / 8));
  const ground = Math.max(2, d.h - 3), step = clockValue(t, seed, 550);
  for (let who = 0; who < 2; who++) {
    const at = (who ? half : 0) + Math.max(2, Math.floor(half / 2) - Math.floor(actorW / 2));
    const wiggle = channel === 2 ? wrap(step + who, 3) - 1 : 0;
    const color = who ? '#f1bf70' : '#baded0';
    d.put(who ? '#504056' : '#253d54', at + wiggle, ground - 4, actorW, 5);
    d.put(channel === 1 ? (who ? '#bd8a68' : '#e5c4a0') : color, at + wiggle + 1, ground - 3, Math.max(1, actorW - 1), 2);
    d.put(color, at + wiggle - 1, ground, actorW + 2, 2);
  }
  if (channel === 1 && wrap(step, 4) <= 1) {
    d.put('#a94264', half - 2, 2, 5, 1);
    d.put('#a94264', half - 1, 3, 3, 1);
    d.put('#a94264', half, 4);
  }
}

function arcade(d: Display, t: number, seed: number): void {
  bezel(d, '#2b3548', '#536c90');
  const midpoint = Math.floor(d.w / 2);
  const step = clockValue(t, seed, 90);
  if ((seed & 1) === 0) {
    const lane = Math.max(2, midpoint);
    for (let row = 1; row < d.h; row++) {
      if (wrap(row + step, 4) < 2) d.put('#95a5a2', midpoint, row);
    }
    for (let racer = 0; racer < 2; racer++) {
      const x = Math.floor(lane / 2) + racer * lane + wrap(step + 3 * racer, 3) - 1;
      d.put(racer ? '#7ec8d5' : '#e6a674', x, Math.max(2, d.h - 4), 2, 3);
    }
  } else {
    d.put('#728495', 0, d.h - 2, d.w);
    d.put('#a9d8bd', 1, 1, Math.max(1, midpoint - 3), 1);
    d.put('#d8a47a', midpoint + 2, 1, Math.max(1, midpoint - 3), 1);
    for (let actor = 0; actor < 2; actor++) {
      const x = midpoint + (actor ? 1 : -2) * (1 + wrap(step, 3));
      d.put(actor ? GOLD : ICE, x, Math.max(2, d.h - 5), 2, 3);
    }
  }
}

export function drawOfficeScreen(ctx: CanvasRenderingContext2D, rect: Rect, mode: ScreenMode, t: number, seed: number): void {
  const d = display(ctx, rect), s = seed >>> 0;
  if (!d.w || !d.h) return;
  switch (mode) {
    case 'show': program(d, t, s); break;
    case 'game': arcade(d, t, s); break;
    case 'code': editor(d, false, t, s); break;
    case 'terminal': editor(d, true, t, s); break;
    case 'browser': case 'docs': case 'search': case 'tasks': case 'chat': card(d, mode, t); break;
    case 'off':
      bezel(d, '#283d53', '#39536c');
      for (let y = 1; y < d.h - 1; y++) d.put('#37536a', d.w - 4 - y, y, 2);
      break;
    case 'alert': case 'progress': {
      bezel(d, PETROL);
      const theme = mode === 'alert' ? GOLD : ICE;
      const pulse = clockValue(t, s % 7, 180);
      const y = Math.max(1, Math.floor(d.h / 2) - 1);
      if (mode === 'alert') {
        d.put('#5f5248', 1, y, d.w - 2, 3);
        d.put(pulse % 4 ? theme : FROST, Math.floor(d.w / 2), y, 1, Math.min(3, d.h - y));
        d.put(theme, Math.floor(d.w / 2) - 3, y + 2);
      } else {
        d.put('#405d6a', 1, y, d.w - 2, 2);
        d.put(theme, 1, y + 1, Math.max(1, wrap(pulse, Math.max(2, d.w - 2))), 1);
      }
      break;
    }
    case 'idle': case 'standby': {
      bezel(d, mode === 'standby' ? '#2b5269' : '#36475f');
      const tick = clockValue(t, s % 37, 720);
      pair(d, Math.floor((d.w - 6) / 2), Math.floor((d.h - 3) / 2), tick % 4 === 2 ? FROST : ICE);
      break;
    }
  }
}

export function drawOfficeBoard(ctx: CanvasRenderingContext2D, rect: Rect, items: readonly { status: 'pending' | 'in_progress' | 'completed' }[], _time: number): void {
  const d = display(ctx, rect);
  d.fill('#e9e8d8');
  const strip = ['#b2c7d7', '#cfb588', '#9dbea4'];
  const counters = [0,0,0];
  const column = (index: number) => Math.floor(index * d.w / 3);
  for (let index = 0; index < 3; index++) {
    const x = column(index), w = column(index + 1) - x;
    d.put(strip[index], x + 1, 0, w - 2, 2);
    if (index) d.put('#b9bead', x, 0, 1, d.h);
  }
  for (const item of items) {
    const index = item.status === 'completed' ? 2 : item.status === 'in_progress' ? 1 : 0;
    const slot = counters[index]++;
    const x = column(index) + 2 + (slot & 1) * 5, y = 4 + Math.floor(slot / 2) * 4;
    if (x + 3 >= column(index + 1) || y + 2 >= d.h) continue;
    d.put(strip[index], x, y, 4, 3);
    d.put('#788c8d', x + 1, y + 1, 2);
  }
}

export function drawOfficeWindow(ctx: CanvasRenderingContext2D, rect: Rect, hour: number, t: number, seed: number): void {
  const d = display(ctx, rect);
  const phase = wrap(hour, 24);
  const sun = Math.max(0, Math.sin((phase - 6) * Math.PI / 12));
  const twilight = Math.max(0, 1 - Math.min(Math.abs(phase - 6), Math.abs(phase - 18)) / 2);
  const horizon = Math.floor(d.h * .65);
  const sky = mix('#293a5a', '#8abbd4', Math.min(1, sun * 1.3));
  const air = mix(sky, '#e1ae88', twilight * .7);
  for (let row = 0; row < horizon; row++) d.put(mix(sky, air, row / Math.max(1,horizon - 1)), 0, row, d.w);
  d.put(mix('#2b435a', '#558ba2', sun), 0, horizon, d.w, d.h - horizon);
  d.put(mix('#607787', '#bad8d8', sun), 0, horizon, d.w);
  for (let x = 1; x < d.w - 2; x += 7) d.put(mix('#456073', '#7daabc', sun), x + wrap(clockValue(t, seed % 11, 900), 3), horizon + 2, 2);
  const cape = Math.floor(d.w * .66);
  d.put(mix('#26364b', '#536f70', sun), cape, horizon - 1, d.w - cape, 2);
  d.put(mix('#738494', '#e4e6d9', sun), cape + 2, horizon - 5, 2, 4);
  d.put(sun ? IVORY : GOLD, cape + 2, horizon - 5, 2);
  if (sun < .15) {
    for (const [x,y] of [[3,2],[8,5],[14,2],[20,4]]) d.put('#c4d6e5', x, y);
    if (clockValue(t, seed, 600) % 7 < 2) d.put('#d9b670', cape - 2, horizon - 5, 4);
  } else {
    const cloud = wrap(clockValue(t, seed % 23, 1400), Math.max(8, d.w + 8)) - 4;
    d.put(mix(air, FROST, .45), cloud, 2, 7, 1);
    d.put(mix(air, FROST, .58), cloud + 2, 1, 4);
  }
}

export function drawOfficeClock(ctx: CanvasRenderingContext2D, rect: Rect, date: Date): void {
  const d = display(ctx, rect), center = [Math.floor(d.w / 2), Math.floor(d.h / 2)] as const;
  const scale = Math.min(d.w, d.h);
  const hand = (part: number, length: number, color: string) => {
    const angle = part * 2 * Math.PI - Math.PI / 2;
    const x = Math.round(Math.cos(angle) * scale * length), y = Math.round(Math.sin(angle) * scale * length);
    const samples = Math.max(Math.abs(x), Math.abs(y), 1);
    for (let i = 1; i <= samples; i++) d.put(color, center[0] + Math.round(i*x/samples), center[1] + Math.round(i*y/samples));
  };
  const second = date.getSeconds(), minute = date.getMinutes() + second / 60;
  hand((date.getHours() % 12 + minute / 60) / 12, 0.28, INK);
  hand(minute / 60, 0.39, MID);
  hand(second / 60, 0.37, '#a35f48');
  d.put('#a35f48', ...center);
}
