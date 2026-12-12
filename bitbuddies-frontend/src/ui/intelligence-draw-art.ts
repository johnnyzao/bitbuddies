import { bitbuddiesAppearance } from '../art/character/cast';
import { officeCharacterSprite } from '../art/office-portraits';
import type { IntelligenceCharacter } from '../../../shared/intelligence';
type Context = CanvasRenderingContext2D;
// Each window looks out on a single office skyline. All coordinates use the native pixel grid.
const ink = '#101c26',
  white = '#f2fbff';
const rect = (c: Context, col: string, x: number, y: number, w: number, h: number) => {
  c.fillStyle = col;
  c.fillRect(Math.round(x), Math.round(y), w, h);
};
const dice = (seed: number) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
export function skyline(w: number, h: number, count: number) {
  const bg = document.createElement('canvas');
  bg.width = count * w;
  bg.height = h;
  const c = bg.getContext('2d')!,
    W = bg.width,
    r = dice(142),
    floor = h - 17;
  const [sky, cloud, far, mid, near, lit, metal, tile] = [
    ['#1c2550', '#303771', '#514f9e', '#916cbd', '#f29aa6'],
    '#a788ca',
    '#655594',
    '#453d79',
    '#252c58',
    '#ffcd7d',
    '#424567',
    '#676b92',
  ] as const;
  const box = rect.bind(null, c);
  for (let y = 0; y < floor; y++) box(sky[Math.min(4, Math.floor((y / floor) * 5 + r() * 0.22))], 0, y, W, 1);
  for (let i = 0; i < W * 0.16; i++) {
    let x = Math.floor(r() * W),
      y = Math.floor(r() * floor * 0.58);
    box('#fffbd8', x, y, 1, 1);
    if (i % 11 === 0) {
      box(white, x - 1, y, 3, 1);
      box(white, x, y - 1, 1, 3);
    }
  }
  const sunX = Math.round(w * (Math.max(0, count - 2) + 0.85)),
    sunY = Math.floor(floor * 0.27),
    rad = Math.min(12, Math.floor(w * 0.12));
  for (let y = -rad; y <= rad; y++) {
    let span = Math.round(Math.sqrt(rad * rad - y * y));
    box('#fff4cf', sunX - span, sunY + y, span * 2 + 1, 1);
    if (y < rad - 3) {
      let cut = Math.round(Math.sqrt(rad * rad - (y + 3) ** 2));
      box(sky[1], sunX + 4 - cut, sunY + y, cut + span - 3, 1);
    }
  }
  for (let i = 0; i < 17; i++) {
    let x = Math.floor(r() * W),
      y = Math.floor((0.12 + r() * 0.4) * floor);
    for (let j = 0; j < 4; j++) box(cloud, x + j * 6, y - Math.floor(r() * 4), 5 + Math.floor(r() * 13), 2);
    box(cloud, x - 6, y + 2, 24, 1);
  }
  for (let [k, col] of [far, mid, near].entries()) {
    for (let x = -3; x < W;) {
      const size = 6 + Math.floor(r() * 12),
        y = Math.floor(floor * (0.55 + 0.13 * k - r() * 0.25));
      box(col, x, y, size, floor - y);
      box(col, x + 2, y - 2, 4, 2);
      if (r() < 0.3) {
        box(col, x + 4, y - 8, 1, 7);
        box(lit, x + 4, y - 9, 1, 1);
      }
      for (let j = x + 2; j < x + size - 1; j += 4)
        for (let t = y + 3; t < floor; t += 5) if (r() < 0.38) box(r() < 0.45 ? lit : '#bbdae350', j, t, 2, 2);
      x += size + 1;
    }
  }
  // Sill, steel uprights and a tiled floor run behind all five seats.
  box(ink, 0, floor - 7, W, 7);
  box(metal, 0, floor - 6, W, 2);
  box(tile, 0, floor - 7, W, 1);
  box(metal, 0, floor, W, 17);
  box(tile, 0, floor + 2, W, 4);
  box(tile, 0, floor + 8, W, 6);
  for (let i = 0; i <= W; i += 18) box(metal, i, floor, 1, 16);
  for (let i = 0; i < count; i++) {
    const x = i * w;
    for (let edge of [x, x + w - 3]) {
      box(ink, edge, 0, 3, floor);
      box(metal, edge + 1, 0, 1, floor - 7);
    }
    box(ink, x, 0, w, 5);
    box(metal, x, 1, w, 2);
    box(ink, x + w * 0.24, 4, Math.floor(w * 0.52), 3);
    box('#c6ffff', x + w * 0.27, 5, Math.floor(w * 0.46), 1);
    for (let j = 0; j < 3; j++) {
      box(near, x + 5 + j * 3, floor - 3, 2, 3);
      box(j === i % 3 ? lit : tile, x + 5 + j * 3, floor - 3, 1, 1);
    }
    // Potted plants by the outside edges.
    if (i === 0 || i === count - 1) {
      const a = i === 0 ? x + 7 : x + w - 10;
      for (let j = 0; j < 10; j++) {
        let dx = Math.round(r() * 8 - 4);
        box('#23414a', a + dx, floor - 4 - j, 2, j + 3);
        box(j % 2 ? '#68bb91' : '#438d7f', a + dx - 1, floor - 7 - j, 3, 5);
      }
      box(ink, a - 4, floor - 5, 10, 7);
      box('#bb7864', a - 3, floor - 4, 8, 5);
      box('#ffbf8e', a - 4, floor - 5, 9, 2);
    }
  }
  return bg;
}
export function drawStar(c: Context, charge: number) {
  c.clearRect(0, 0, 38, 32);
  const b = rect.bind(null, c);
  const disc = (x: number, y: number, r: number, col: string) => {
    for (let j = -r; j <= r; j++) {
      let d = Math.round(Math.sqrt(r * r - j * j));
      b(col, x - d, y + j, 2 * d + 1, 1);
    }
  };
  disc(18, 16, 14, ink);
  disc(18, 16, 12, '#7e5187');
  disc(18, 16, 10, '#302f54');
  for (let i = 0; i < 12; i++) {
    let a = (i * Math.PI) / 6 + charge * 4;
    b(i % 3 ? '#bd8aad' : white, 17 + 11 * Math.sin(a), 15 + 11 * Math.cos(a), 2, 2);
  }
  for (let j = -8; j <= 8; j++) {
    const w = 1 + Math.round(7 * (1 - Math.abs(j) / 8) ** 2);
    b('#ffcd57', 18 - w, 16 + j, w * 2, 1);
  }
  b(white, 17, 11, 2, 9);
  b(white, 14, 15, 8, 2);
}
export interface ReelFrame {
  pos: number;
  strike: number;
  energy: number;
  wait: number;
  elapsed: number;
  dim: boolean;
  held: boolean;
}
// A strip reuses each cast member over many frames. Rasterize each appearance once.
const portraits = new WeakMap<IntelligenceCharacter, CanvasImageSource>();
export function paintWindow(
  c: Context,
  bg: HTMLCanvasElement,
  i: number,
  frames: IntelligenceCharacter[],
  state: ReelFrame,
) {
  let w = c.canvas.width,
    h = c.canvas.height;
  c.imageSmoothingEnabled = false;
  c.drawImage(bg, i * w, 0, w, h, 0, 0, w, h);
  const b = rect.bind(null, c),
    { pos, strike, energy, wait, elapsed, dim, held } = state;
  const scale = Math.max(1, Math.min(3, Math.floor(w / 26), Math.floor((h - 12) / 32)));
  const x = Math.floor((w - 24 * scale) / 2),
    bottom = h - 10;
  if (energy > 0) {
    c.globalAlpha = energy * 0.48;
    b(ink, 0, 0, w, h);
    c.globalAlpha = 1;
    for (let j = 0; j < 13; j++) {
      const u = (j * 31 + 1) % w,
        y = (j * 17 + Math.floor(elapsed * 0.24)) % h;
      b(j % 2 ? '#c5ffff99' : '#fff7c699', u, y, j % 3 ? 1 : 2, Math.round((6 + (j % 7)) * energy));
    }
  }
  if (wait > 0) {
    c.globalAlpha = wait * 0.45;
    b('#e7abff', 0, 0, w, h);
    c.globalAlpha = 1;
  }
  if (strike > 0) {
    c.globalAlpha = strike * 0.5;
    b('#ffcd72', 0, 0, w, h);
    c.globalAlpha = 1;
  }
  if (energy < 0.7) {
    b('#08111f60', x + 2 * scale, bottom - 3, 20 * scale, 4);
    b('#0915258c', x + 5 * scale, bottom - 2, 14 * scale, 3);
  }
  const center = Math.round(pos);
  for (let j = center - 1; j <= center + 1; j++) {
    const person = frames[j];
    if (!person) continue;
    const dy = (pos - j) * h,
      y = Math.round(bottom - 32 * scale + dy);
    if (y >= h || y + 34 * scale <= 0) continue;
    let img = portraits.get(person);
    if (!img) {
      img = officeCharacterSprite({
        appearance: bitbuddiesAppearance(person.seed, { look: person.look }),
        dir: 'down',
        pose: 'stand',
        frame: 0,
      }).canvas;
      portraits.set(person, img);
    }
    c.drawImage(img, x, y, 24 * scale, 34 * scale);
  }
  if (dim) {
    b('#10172e66', 0, 0, w, h);
  }
  if (strike > 0 || wait > 0 || held) {
    const col = held ? '#ffda88' : '#ffed93';
    c.globalAlpha = held ? 1 : Math.max(strike, wait);
    for (let a of [0, w - 2]) {
      b(col, a, 0, 2, h);
      b(col, a ? w - 7 : 0, 1, 7, 2);
      b(col, a ? w - 7 : 0, h - 4, 7, 2);
    }
    c.globalAlpha = 1;
  }
  if (strike > 0) {
    const t = 1 - strike;
    for (let k = 0; k < 14; k++) {
      const dir = k % 2 ? -1 : 1,
        xx = Math.floor(w / 2 + dir * (w * (0.18 + (k % 4) * 0.06) + t * 7)),
        yy = Math.floor(h * (0.8 - (k % 7) * 0.09) - t * 23 + 22 * t * t);
      const col = k % 3 ? '#fff4aa' : white,
        s = Math.ceil(strike * (k % 3 ? 2 : 4));
      b(col, xx - s, yy, s * 2 + 1, 1);
      b(col, xx, yy - s, 1, s * 2 + 1);
    }
  }
}
