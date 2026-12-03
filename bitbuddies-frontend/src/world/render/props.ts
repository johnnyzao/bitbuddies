// Accessories from the exterior, cars and light effects of the office.
import { bitbuddiesPixels } from '../../art/bitbuddies-icons';
import { parseColor } from '../../art/core/color';
import { ENTRANCE_SIGN } from '../layout/geometry';
import type { ExteriorProp } from '../layout/types';
import type { SignLightLevels } from './sign-light';
import { FOUNTAIN_FRAMES } from './patio-art';
import brand from '../../../../identity/assets/brand/bitbuddies/design.json';
import { paintFarolProp } from '../../../../identity/assets/workspace/concept/exterior/jardim.js';

export interface PropSprite {
  canvas: HTMLCanvasElement;
  ax: number;
  ay: number;
}

const cache = new Map<string, PropSprite>();

const signCycle = brand.frames.reduce((total, frame) => total + frame.durationMs, 0);
let motionPreference: MediaQueryList | undefined;

function reduceMotion(): boolean {
  motionPreference ??= window.matchMedia('(prefers-reduced-motion: reduce)');
  return motionPreference.matches;
}

function signFrame(): number {
  if (reduceMotion()) return 0;
  let time = performance.now() % signCycle;
  for (const [index, frame] of brand.frames.entries()) {
    if (time < frame.durationMs) return index;
    time -= frame.durationMs;
  }
  return 0;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const surface = Object.assign(document.createElement('canvas'), { width: w, height: h });
  const drawing = surface.getContext('2d');
  if (!drawing) throw new Error('BitBuddies needs a 2D context to draw office props.');
  return [surface, Object.assign(drawing, { imageSmoothingEnabled: false })];
}

function shadowEllipse(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, opacity = 0.22): void {
  const spans = new Path2D();
  for (let row = y - height; row <= y + height; row++) {
    const level = (row - y) / height;
    const inset = Math.round(width * Math.sqrt(Math.max(0, 1 - level ** 2)));
    if (inset > 0) spans.rect(x - inset, row, 2 * inset, 1);
  }
  ctx.fillStyle = 'rgba(28,36,52,' + opacity + ')';
  ctx.fill(spans);
}

function lampSprite(): PropSprite {
  const ax = 5, ay = 34;
  const [canvas, context] = makeCanvas(10, 36);
  const glass = ['...ddd....', '..dddddd..', '.dhhhhhd..', '.dHhhHhd..', '..ddddd...', '....Pd....'];
  const foot = ['...fPf....', '..fffff...'];
  const palette: Record<string, string> = { d: '#2e3648', P: '#4a5468', h: '#ffe9a8', H: '#fff6d6', f: '#3a4152' };
  shadowEllipse(context, ax, ay, 4, 1, 0.25);
  const stamp = (rows: readonly string[], y: number) => rows.forEach((row, i) => {
    for (let x = 0; x < row.length; x++) {
      const shade = palette[row[x]];
      if (!shade) continue;
      context.fillStyle = shade;
      context.fillRect(x, y + i, 1, 1);
    }
  });
  stamp([...glass, ...Array<string>(24).fill('....Pd....'), ...foot], 2);
  return { canvas, ax, ay };
}

type GardenProp = 'tree' | 'pine' | 'bush' | 'flowers' | 'hedge' | 'bench' | 'rock';

function gardenSprite(kind: GardenProp, seed: number): PropSprite {
  const tree = kind === 'tree' || kind === 'pine';
  const width = tree ? 64 : 44;
  const height = tree ? 60 : 25;
  const ax = width / 2;
  const ay = height - 5;
  const scale = tree ? 0.67 : 1;
  const [canvas, ctx] = makeCanvas(width, height);
  ctx.scale(scale, scale);
  paintFarolProp(ctx, kind, ax / scale, ay / scale, seed);
  return { canvas, ax, ay };
}

function totemSprite(): PropSprite {
  const [c, ctx] = makeCanvas(14, 34);
  shadowEllipse(ctx, 7, 32, 6, 1.5, 0.25);
  ctx.fillStyle = '#142330';
  ctx.fillRect(0, 2, 14, 30);
  ctx.fillStyle = '#21506c';
  ctx.fillRect(1, 3, 12, 28);
  ctx.fillStyle = '#ffd16d';
  for (const { x, y } of bitbuddiesPixels('agentes')) ctx.fillRect(x - 1, y + 5, 1, 1);
  ctx.fillRect(4, 24, 6, 1);
  // base
  ctx.fillStyle = '#8d96a3';
  ctx.fillRect(1, 31, 12, 2);
  return { canvas: c, ax: 7, ay: 32 };
}

// The reception keeps its small mixed-case plaque.
const SIGN_GLYPHS = {
  B: ['110', '101', '101', '110', '101', '101', '110'],
  i: ['1', '0', '1', '1', '1', '1', '1'],
  t: ['010', '010', '111', '010', '010', '010', '011'],
  u: ['000', '000', '101', '101', '101', '101', '011'],
  d: ['001', '001', '011', '101', '101', '101', '011'],
  e: ['000', '000', '010', '101', '111', '100', '011'],
  s: ['000', '000', '011', '100', '010', '001', '110'],
} as const;
const SIGN_LETTERS = [...'BitBuddies'] as (keyof typeof SIGN_GLYPHS)[];

function paintSignLetter(ctx: CanvasRenderingContext2D, index: number, left: number, top: number, scale: number): void {
  for (const char of SIGN_LETTERS.slice(0, index)) left += scale * (SIGN_GLYPHS[char][0].length + 1);
  SIGN_GLYPHS[SIGN_LETTERS[index]].forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] === '1') ctx.fillRect(left + scale * x, top + scale * y, scale, scale);
    }
  });
}

function paintBits(
  ctx: CanvasRenderingContext2D,
  rows: string[],
  left: number,
  top: number,
  colorAt = (tone: keyof typeof brand.palette, _column: number) => brand.palette[tone],
): void {
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const color = row[x] as keyof typeof brand.palette;
      if (color in brand.palette) {
        ctx.fillStyle = colorAt(color, x);
        ctx.fillRect(left + x, top + y, 1, 1);
      }
    }
  });
}

const receptionFrames = new Map<number, HTMLCanvasElement>();
export function receptionSign(): HTMLCanvasElement {
  const frame = signFrame();
  const canvas = receptionFrames.get(frame);
  if (canvas) return canvas;
  const [plate, ctx] = makeCanvas(58, 18);
  ctx.fillStyle = brand.palette.N;
  ctx.fillRect(0, 0, plate.width, plate.height);
  ctx.fillStyle = brand.palette.K;
  ctx.fillRect(0, 0, plate.width, 1);
  ctx.fillRect(0, plate.height - 1, plate.width, 1);
  paintBits(ctx, brand.frames[frame].rows16, 1, 1);
  ctx.fillStyle = brand.palette.W;
  for (const index of SIGN_LETTERS.keys()) paintSignLetter(ctx, index, 18, 5, 1);
  receptionFrames.set(frame, plate);
  return plate;
}

// Freestanding capitals drawn by Astra on a 2 px grid.
const HILL_GLYPHS = {
  B: '111110/111111/110011/110011/111110/110011/110011/111111/111110',
  I: '1111/1111/0110/0110/0110/0110/0110/1111/1111',
  T: '111111/111111/001100/001100/001100/001100/001100/001100/001100',
  U: '110011/110011/110011/110011/110011/110011/110011/111111/011110',
  D: '111100/111110/110011/110011/110011/110011/110011/111110/111100',
  E: '11111/11111/11000/11000/11110/11000/11000/11111/11111',
  S: '011110/111111/110000/110000/011110/000011/000011/111111/011110',
} as const;

const HILL_LETTERS = (['B', 'I', 'T', 'B', 'U', 'D', 'D', 'I', 'E', 'S'] as const).map((letter, i) => ({
  rows: HILL_GLYPHS[letter].split('/'),
  x: [27, 42, 52, 67, 81, 96, 110, 125, 135, 147][i],
  y: [15, 14, 13, 12, 11, 11, 12, 13, 14, 15][i],
}));
const SIGN_FIXTURES = [43, 91, 141] as const;
const SIGN_FIXTURE_Y = 40;
const SIGN_LETTER_CIRCUITS = [0, 0, 0, 1, 1, 1, 1, 2, 2, 2] as const;
const SIGN_LOGO = { x: 7, y: 14, rows: brand.frames[0].rows16 } as const;

function paintHillLetter(ctx: CanvasRenderingContext2D, letter: typeof HILL_LETTERS[number], offset = 0): void {
  letter.rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] === '1') ctx.fillRect(letter.x + 2 * x + offset, letter.y + 2 * y + offset, 2, 2);
    }
  });
}

function paintSignHill(ctx: CanvasRenderingContext2D): void {
  // Stepped ridge and low slopes using the garden's grass colors.
  for (const [y, left, right, shade] of [
    [10, 87, 101, '#a2b47a'], [11, 80, 107, '#a2b47a'], [12, 72, 113, '#a2b47a'],
    [13, 69, 118, '#a2b47a'], [14, 63, 123, '#a2b47a'], [15, 60, 127, '#9daf75'],
    [16, 56, 132, '#9daf75'], [17, 54, 135, '#9daf75'], [18, 50, 140, '#9daf75'],
    [19, 47, 143, '#9daf75'], [20, 43, 145, '#9daf75'], [21, 41, 148, '#9daf75'],
    [22, 39, 151, '#9daf75'], [23, 37, 151, '#9bac74'], [24, 35, 153, '#9bac74'],
    [25, 32, 155, '#9bac74'], [26, 28, 156, '#9bac74'], [27, 27, 156, '#9bac74'],
    [28, 25, 156, '#9bac74'], [29, 21, 156, '#9bac74'],
    [30, 18, 154, '#9bac74'], [31, 14, 158, '#97ab72'], [32, 12, 161, '#97ab72'],
    [33, 9, 163, '#8ba06b'], [34, 7, 165, '#869c67'], [35, 5, 166, '#829863'],
    [36, 4, 167, '#829863'], [37, 3, 167, '#879e69'], [38, 2, 168, '#879e69'],
    [39, 2, 168, '#8ba06b'], [40, 4, 165, '#8ba06b'], [41, 7, 162, '#8ba06b'],
    [42, 12, 157, '#8da36c'], [43, 17, 152, '#8da36c'], [44, 25, 143, '#8da36c'],
    [45, 37, 133, '#8da36c'],
  ] as const) {
    ctx.fillStyle = shade;
    ctx.fillRect(left, y, right - left, 1);
  }
  for (const [x, y, width, shade] of [
    [51, 22, 3, '#90a46c'], [74, 15, 3, '#adb980'], [89, 11, 4, '#a8b87d'],
    [105, 17, 2, '#879e69'], [124, 19, 4, '#a6b579'], [143, 24, 3, '#a6b579'],
    [13, 35, 4, '#a6b579'], [21, 33, 2, '#76905e'], [30, 36, 6, '#a6b579'],
    [49, 39, 4, '#778d5e'], [60, 33, 3, '#a6b579'], [75, 38, 7, '#789060'],
    [86, 35, 4, '#a6b579'], [101, 41, 6, '#778d5e'], [113, 35, 3, '#a6b579'],
    [123, 38, 5, '#a6b579'], [137, 35, 7, '#778d5e'], [150, 39, 4, '#a6b579'],
  ] as const) {
    ctx.fillStyle = shade;
    ctx.fillRect(x, y, width, 1);
    ctx.fillRect(x + 2, y - 1, 1, 1);
  }
}

function entranceSignSprite(): PropSprite {
  const { width, height, anchorY } = ENTRANCE_SIGN;
  const [canvas, ctx] = makeCanvas(width, height);
  paintSignHill(ctx);

  // The static 01 is mounted on its own low lioz plinth.
  ctx.fillStyle = '#a69c82';
  ctx.fillRect(7, 33, 15, 4);
  ctx.fillStyle = '#ded5ba';
  ctx.fillRect(8, 32, 13, 2);
  ctx.fillStyle = '#766f60';
  ctx.fillRect(9, 28, 11, 4);
  paintBits(ctx, SIGN_LOGO.rows, SIGN_LOGO.x, SIGN_LOGO.y);

  for (const letter of HILL_LETTERS) {
    // Separate steel posts, behind the bottom stroke rather than a shared rail.
    const foot = letter.y + letter.rows.length * 2;
    const row = letter.rows[letter.rows.length - 1];
    const first = row.indexOf('1') * 2 + 1;
    const last = row.lastIndexOf('1') * 2 + 1;
    const posts = last - first >= 6 ? [first, last] : [Math.floor((first + last) / 2)];
    for (const post of posts) {
      ctx.fillStyle = '#556557';
      ctx.fillRect(letter.x + post - 1, foot - 1, 2, 5);
      ctx.fillStyle = '#bac19c';
      ctx.fillRect(letter.x + post - 2, foot + 3, 4, 1);
    }
    ctx.fillStyle = '#657983';
    paintHillLetter(ctx, letter, 1);
    ctx.fillStyle = brand.palette.W;
    paintHillLetter(ctx, letter);
  }

  for (const x of SIGN_FIXTURES) {
    ctx.fillStyle = '#142330';
    ctx.fillRect(x - 2, SIGN_FIXTURE_Y, 5, 3);
    ctx.fillStyle = '#79694c';
    ctx.fillRect(x - 1, SIGN_FIXTURE_Y, 3, 1);
  }
  return { canvas, ax: width / 2, ay: anchorY };
}

/** The seat looks at the sidewalk. The backrest accompanies the north–south axis. */
function pathBenchSprite(): PropSprite {
  const [canvas, ctx] = makeCanvas(24, 40);
  ctx.fillStyle = 'rgba(45,61,46,0.25)';
  ctx.fillRect(7, 11, 12, 25);
  ctx.fillRect(9, 36, 8, 2);
  ctx.fillStyle = '#485a52';
  ctx.fillRect(6, 8, 3, 7);
  ctx.fillRect(14, 12, 3, 7);
  ctx.fillRect(6, 28, 3, 7);
  ctx.fillRect(14, 30, 3, 7);
  ctx.fillStyle = '#667369';
  ctx.fillRect(8, 31, 1, 4);
  ctx.fillRect(16, 32, 1, 4);

  ctx.fillStyle = '#504e43';
  ctx.fillRect(7, 8, 12, 24);
  ctx.fillRect(8, 7, 10, 1);
  ctx.fillRect(8, 32, 10, 1);
  ctx.fillStyle = '#aa7e53';
  ctx.fillRect(8, 9, 10, 22);
  ctx.fillStyle = '#bc9365';
  ctx.fillRect(11, 9, 2, 21);
  ctx.fillRect(15, 9, 2, 21);
  ctx.fillStyle = '#d4aa77';
  ctx.fillRect(17, 9, 1, 21);
  ctx.fillRect(8, 30, 10, 1);

  ctx.fillStyle = '#665c48';
  ctx.fillRect(5, 3, 5, 26);
  ctx.fillRect(6, 2, 3, 1);
  ctx.fillRect(6, 29, 3, 1);
  ctx.fillStyle = '#aa7e53';
  ctx.fillRect(6, 4, 2, 24);
  ctx.fillStyle = '#d0a26c';
  ctx.fillRect(8, 3, 1, 26);
  ctx.fillStyle = '#55645b';
  ctx.fillRect(9, 8, 3, 2);
  ctx.fillRect(9, 28, 3, 2);
  return { canvas, ax: 12, ay: 37 };
}

let signLightArt: ReturnType<typeof createSignLightArt> | undefined;

/** The light on the ground and the illuminated faces are drawn once, out of the animation cycle. */
function createSignLightArt() {
  const [spill, ground] = makeCanvas(54, 46);
  const glow = glowSprite('#ffc879', 64);
  ground.globalAlpha = 0.48;
  ground.drawImage(glow, 0, 0, 54, 41);
  ground.globalAlpha = 0.28;
  ground.drawImage(glow, 7, 30, 40, 16);

  const faces = SIGN_FIXTURES.map((x, circuit) => {
    const [canvas, ctx] = makeCanvas(ENTRANCE_SIGN.width, ENTRANCE_SIGN.height);
    ctx.fillStyle = '#ffe9ac';
    ctx.fillRect(x - 1, SIGN_FIXTURE_Y, 3, 1);
    ctx.globalAlpha = 0.87;
    ctx.fillStyle = '#fff0cb';
    for (const [index, target] of SIGN_LETTER_CIRCUITS.entries()) {
      if (target === circuit) paintHillLetter(ctx, HILL_LETTERS[index]);
    }
    return canvas;
  });

  const [logoSpill, logoGround] = makeCanvas(27, 24);
  logoGround.globalAlpha = 0.38;
  logoGround.drawImage(glowSprite(brand.palette.K, 32), 9, 0, 18, 24);
  logoGround.drawImage(glowSprite(brand.palette.M, 32), 0, 3, 21, 21);
  const [logoFace, logo] = makeCanvas(16, 16);
  logo.globalAlpha = 0.92;
  paintBits(logo, SIGN_LOGO.rows, 0, 0, (tone, column) => {
    // Keep the 1's inked face dark. Its blue rim carries the light.
    if (tone === 'K') return column < 8 ? '#80c6d9' : '#96acdf';
    return brand.palette[tone];
  });
  return { spill, faces, logoSpill, logoFace };
}

export function drawEntranceSignLights(ctx: CanvasRenderingContext2D, levels: SignLightLevels): void {
  const { x, y, width, anchorY } = ENTRANCE_SIGN;
  const left = x - width / 2;
  const top = y - anchorY;
  const { spill, faces, logoSpill, logoFace } = (signLightArt ??= createSignLightArt());
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < SIGN_FIXTURES.length; i++) {
    if (levels[i] < 0.005) continue;
    ctx.globalAlpha = levels[i];
    ctx.drawImage(spill, left + SIGN_FIXTURES[i] - spill.width / 2, top + 5);
  }
  // Both colors follow the left circuit's dusk ramp, without changing the other fixtures.
  if (levels[0] >= 0.005) {
    ctx.globalAlpha = levels[0];
    ctx.drawImage(logoSpill, left + 1, top + 10);
  }
  ctx.globalCompositeOperation = 'source-over';
  for (let i = 0; i < faces.length; i++) {
    if (levels[i] < 0.005) continue;
    ctx.globalAlpha = levels[i];
    ctx.drawImage(faces[i], left, top);
  }
  if (levels[0] >= 0.005) {
    ctx.globalAlpha = levels[0];
    ctx.drawImage(logoFace, left + SIGN_LOGO.x, top + SIGN_LOGO.y);
  }
  ctx.restore();
}

export function propSprite(prop: ExteriorProp, now?: number): PropSprite {
  let pose: number | undefined;
  if (prop.kind === 'fountain') {
    pose = now === undefined || reduceMotion() ? 0 : (Math.floor(now / 135) + prop.seed) % FOUNTAIN_FRAMES;
  }
  const key = prop.kind === 'lamp' || prop.kind === 'bench' || prop.kind === 'totem' || prop.kind === 'bitbuddies-sign'
    ? prop.kind
    : `${prop.kind}:${pose ?? prop.seed % 7}`;
  let s = cache.get(key);
  if (s) return s;
  switch (prop.kind) {
    case 'tree':
    case 'pine':
    case 'bush':
    case 'flowers':
    case 'hedge':
    case 'bench':
    case 'rock':
      s = gardenSprite(prop.kind, prop.seed % 7);
      break;
    case 'lamp':
      s = lampSprite();
      break;
    case 'totem':
      s = totemSprite();
      break;
    case 'bitbuddies-sign':
      s = entranceSignSprite();
      break;
    case 'bench-path':
      s = pathBenchSprite();
      break;
    default:
      // paving and other types designed by the renderer himself
      s = { canvas: makeCanvas(1, 1)[0], ax: 0, ay: 0 };
  }
  cache.set(key, s);
  return s;
}

/** Shadow of contact under the characters. */
export function shadowSprite(): PropSprite {
  return cachedProp('contact', 14, 6, context => shadowEllipse(context, 7, 3, 6, 2, 0.28));
}

function cachedProp(key: string, width: number, height: number, paint: (context: CanvasRenderingContext2D) => void): PropSprite {
  const existing = cache.get(key);
  if (existing) return existing;
  const [canvas, context] = makeCanvas(width, height);
  paint(context);
  const image = { canvas, ax: width / 2, ay: height / 2 };
  cache.set(key, image);
  return image;
}

export function glowSprite(color: string, size = 64): HTMLCanvasElement {
  return cachedProp(['light', color, size].join('/'), size, size, context => {
    const center = size / 2;
    const gradient = context.createRadialGradient(center, center, 0, center, center, center);
    const rgb = parseColor(color).slice(0, 3).join(',');
    for (const [stop, alpha] of [[0, 0.9], [0.4, 0.35], [1, 0]]) {
      gradient.addColorStop(stop, 'rgba(' + rgb + ',' + alpha + ')');
    }
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
  }).canvas;
}
