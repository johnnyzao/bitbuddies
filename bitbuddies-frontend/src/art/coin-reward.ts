import { drawPixelCoin } from './coin';

const ink = '#253443', fold = '#98764e', linen = '#f7dfaa', light = '#ffefd0', mid = '#d8ac75';
const vermilion = '#bb5f46', blue = '#517b85';
const wax: Readonly<Record<string, string>> = { s: '#733e37', h: '#ffd17c', r: '#cf6e49' };
const glyphs: Readonly<Record<string, readonly string[]>> = {
  '+': ['.....', '..x..', '..x..', 'xxxxx', '..x..', '..x..', '.....'],
  '0': ['.xxx.', 'x...x', 'x...x', 'x...x', 'x...x', 'x...x', '.xxx.'],
  '1': ['..x..', '.xx..', '..x..', '..x..', '..x..', '..x..', '.xxx.'],
  '2': ['.xxx.', 'x...x', '....x', '...x.', '..x..', '.x...', 'xxxxx'],
  '3': ['xxxx.', '....x', '....x', '.xxx.', '....x', '....x', 'xxxx.'],
  '4': ['...x.', '..xx.', '.x.x.', 'x..x.', 'xxxxx', '...x.', '...x.'],
  '5': ['xxxxx', 'x....', 'x....', 'xxxx.', '....x', '....x', 'xxxx.'],
  '6': ['.xxx.', 'x....', 'x....', 'xxxx.', 'x...x', 'x...x', '.xxx.'],
  '7': ['xxxxx', '....x', '...x.', '...x.', '..x..', '..x..', '..x..'],
  '8': ['.xxx.', 'x...x', 'x...x', '.xxx.', 'x...x', 'x...x', '.xxx.'],
  '9': ['.xxx.', 'x...x', 'x...x', '.xxxx', '....x', '....x', '.xxx.'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.....', '..x..'],
  e: ['.....', '.....', '.xxx.', 'x...x', 'xxxxx', 'x....', '.xxx.'],
};

// Approved proposal ‘Tons envelope’. Instante, centre, half width, height, tilt and tip of the flap.
const envelopePoses = [
  [0, 0, 4, 7, 5, 0, 3], [60, 0, 2, 9, 9, 0, 5], [110, 0, 0, 10, 11, 0, 6],
  [180, -1, 1, 10, 10, -1, 6], [240, -1, 2, 11, 8, -1, 5],
  [300, 1, 2, 11, 8, 1, 5], [360, 0, 1, 10, 10, 1, 5],
  [400, 0, -1, 9, 12, 0, 1], [440, 0, -1, 9, 12, 0, -5],
  [480, 0, 0, 10, 11, 0, -9], [540, 0, 1, 10, 10, 0, -7],
  [600, 0, 0, 10, 11, 0, -8], [780, 0, 0, 10, 11, 0, -8],
  [860, 0, 1, 9, 9, 0, -6], [920, 0, 2, 8, 7, 0, -3], [980, 0, 3, 5, 4, 0, -1],
] as const;
const sealFlight = [[380, 2, 2], [400, 5, -1], [440, 8, -3], [480, 11, -3], [520, 12, -2], [560, 13, 0]] as const;
const coinFlight = [
  [540, 0, 1], [560, 0, -2], [580, 0, -5], [600, -1, -8], [620, -2, -12],
  [640, -3, -15], [660, -4, -17], [680, -5, -18], [720, -6, -17],
  [760, -7, -16], [800, -7, -15],
] as const;

function poseAt<T extends readonly [number, ...number[]]>(poses: readonly T[], time: number): T {
  let pose = poses[0];
  for (const candidate of poses) {
    if (candidate[0] > time) break;
    pose = candidate;
  }
  return pose;
}

export function coinRewardFrame(elapsed: number) {
  const time = Math.max(0, Math.floor(elapsed / 20) * 20);
  const fade = Math.max(0, Math.min(1, (1900 - time) / 180));
  const paper = time < 920 ? 1 : time < 980 ? 0.75 : time < 1040 ? 0.45 : 0;
  return { time, paper, coin: time >= 540 ? fade : 0, value: time >= 740 ? fade : 0 };
}

/** Entire magnification close to the previous scale of effect. */
export function coinRewardScale(zoom: number): number {
  return Math.min(4, Math.max(1, Math.round(zoom * 0.72)));
}

export function coinRewardBounds(value: string, scale: number) {
  return { left: 17 * scale, right: Math.max(17, 5 + value.length * 6) * scale, above: 26 * scale, below: 8 * scale };
}

interface EnvelopePose {
  x: number;
  halfWidth: number;
  height: number;
  tip: number;
  top: number;
  tilt: number;
}

function rect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function sprite(ctx: CanvasRenderingContext2D, rows: readonly string[], x: number, y: number, palette: Readonly<Record<string, string>>): void {
  rows.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) {
      const color = palette[row[dx]];
      if (color) rect(ctx, x + dx, y + dy, 1, 1, color);
    }
  });
}

function drawAmount(ctx: CanvasRenderingContext2D, value: string, x: number, y: number): void {
  for (const outline of [true, false]) {
    for (let i = 0; i < value.length; i++) {
      const rows = glyphs[value[i]];
      if (!rows) continue;
      const color = outline ? ink : i === 0 ? '#ffd16d' : '#fff2d2';
      const inset = outline ? 1 : 0;
      const size = outline ? 3 : 1;
      rows.forEach((row, dy) => {
        for (let dx = 0; dx < row.length; dx++) {
          if (row[dx] === 'x') rect(ctx, x + i * 6 + dx - inset, y + dy - inset, size, size, color);
        }
      });
    }
  }
}

function shear(pose: EnvelopePose, row: number): number {
  return Math.round(pose.tilt * row / pose.height);
}

function drawBack(ctx: CanvasRenderingContext2D, pose: EnvelopePose): void {
  const { x, halfWidth: w, height: h, top } = pose;
  for (let j = 0; j < h; j++) {
    const inset = j === 0 || j === h - 1 ? 1 : 0;
    const dx = shear(pose, j);
    rect(ctx, x - w + inset + dx, top + j, 2 * w + 1 - 2 * inset, 1, ink);
    if (j > 0 && j < h - 1) rect(ctx, x - w + 1 + dx, top + j, 2 * w - 1, 1, '#8f7158');
  }
  rect(ctx, x - w + 2, top + 1, 2 * w - 3, 1, '#c79561');
}

function drawFlap(ctx: CanvasRenderingContext2D, { x, halfWidth: w, top, tip }: EnvelopePose): void {
  const direction = Math.sign(tip) || 1;
  const height = Math.max(1, Math.abs(tip));
  for (let j = 0; j <= height; j++) {
    const rowWidth = Math.round((w - 1) * (1 - j / height));
    const y = top + j * direction;
    rect(ctx, x - rowWidth, y, 2 * rowWidth + 1, 1, ink);
    if (rowWidth > 0 && j < height) {
      const color = tip < 0 ? (j < 2 ? mid : '#ddbd88') : (j < 2 ? light : linen);
      rect(ctx, x - rowWidth + 1, y, rowWidth * 2 - 1, 1, color);
    }
  }
  if (tip < 0) rect(ctx, x - w + 2, top, 2 * w - 3, 1, fold);
}

function drawPocket(ctx: CanvasRenderingContext2D, pose: EnvelopePose): void {
  const { x, halfWidth: w, height: h, top } = pose;
  for (let j = 2; j < h - 1; j++) {
    const dx = shear(pose, j);
    const left = x - w + 1 + dx, right = x + w - 1 + dx;
    const depth = Math.round((j - 1) * (w - 1) / Math.max(1, h - 4));
    const side = Math.min(w, depth + 2);
    rect(ctx, left, top + j, side, 1, mid);
    rect(ctx, right - side + 1, top + j, side, 1, linen);
    if (side < w) {
      rect(ctx, left + side - 1, top + j, 1, 1, fold);
      rect(ctx, right - side + 1, top + j, 1, 1, fold);
    }
  }
  const bottom = top + h - 2;
  rect(ctx, x - w + 2 + shear(pose, h - 2), bottom, 2 * w - 3, 1, '#ebc98e');
  if (w > 7 && h > 6) {
    const edge = x - w + 2 + shear(pose, h - 3);
    rect(ctx, edge, bottom - 1, 2, 1, blue);
    rect(ctx, edge + 3, bottom - 1, 2, 1, vermilion);
    rect(ctx, x + w - 5 + shear(pose, h - 3), bottom - 1, 2, 1, blue);
  }
}

function drawSeal(ctx: CanvasRenderingContext2D, { x, top, tip }: EnvelopePose, time: number): void {
  if (time < 380) {
    sprite(ctx, ['.ss.', 'shrs', 'srrs', '.ss.'], x - 2, top + tip - 2, wax);
  } else if (time < 600) {
    const [, dx, dy] = poseAt(sealFlight, time);
    sprite(ctx, time < 480 ? ['.s.', 'hrs', '.s.'] : ['hr'], x + dx, top + dy, wax);
  }
}

function drawFlecks(ctx: CanvasRenderingContext2D, time: number): void {
  if (time < 440 || time >= 740) return;
  const phase = Math.floor((time - 440) / 60);
  if (phase < 3) {
    rect(ctx, -11 - phase, -6 - phase, 2, 1, phase === 0 ? light : ink);
    rect(ctx, 10 + phase, -5 + phase, 2, 1, phase === 0 ? light : fold);
  }
  if (phase === 1 || phase === 2) {
    rect(ctx, -11 - phase, -7 - phase, 1, 1, '#e3a545');
    rect(ctx, 14, -4, 1, 1, vermilion);
  }
  if (phase === 3 || phase === 4) rect(ctx, 14, phase - 5, 1, 1, fold);
}

export function drawCoinReward(
  ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, text: string, elapsed: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.imageSmoothingEnabled = false;
  const frame = coinRewardFrame(elapsed);
  const { time } = frame;
  const [, center, dy, halfWidth, height, tilt, tip] = poseAt(envelopePoses, time);
  const pose = { x: center, halfWidth, height, tilt, tip, top: dy - Math.floor(height / 2) };
  if (frame.paper) {
    ctx.globalAlpha = frame.paper;
    drawBack(ctx, pose);
    if (tip < 0) drawFlap(ctx, pose);
  }
  if (frame.coin) {
    const [, coinX, coinY] = poseAt(coinFlight, time);
    ctx.save();
    ctx.globalAlpha = frame.coin;
    if (time < 640) {
      ctx.beginPath();
      ctx.rect(-22, -40, 44, 40 + pose.top + 3);
      ctx.clip();
    }
    drawPixelCoin(ctx, coinX - 7, coinY - 7);
    ctx.restore();
  }
  if (frame.paper) {
    ctx.globalAlpha = frame.paper;
    drawPocket(ctx, pose);
    if (tip >= 0) drawFlap(ctx, pose);
    drawSeal(ctx, pose, time);
    drawFlecks(ctx, time);
  }
  if (frame.value) {
    ctx.globalAlpha = frame.value;
    drawAmount(ctx, text, time < 780 ? 5 : time < 820 ? 4 : 3, time < 780 ? -15 : time < 820 ? -19 : -18);
  }
  ctx.restore();
}
