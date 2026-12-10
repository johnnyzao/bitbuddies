import {
  BRAND_FRAME_DURATIONS,
  CIRCUIT_H,
  CIRCUIT_HOUSES,
  CIRCUIT_W,
  ELEVATOR_X,
  ENGINE_PORTRAITS,
  FLOOR_BASE_Y,
  OFFICE_FLOORS,
  REACTION_SPRITES,
  WORLD_H,
  WORLD_W,
} from './data.js';

const CHAR_W = 24;
const CHAR_H = 34;
const FOOT_X = 12;
const FOOT_Y = 31;

// ---------- Color & Low-level Pixel Helpers ----------

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function mixColor(hexA, hexB, t) {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const k = Math.max(0, Math.min(1, t));
  const r = Math.round(r1 + (r2 - r1) * k);
  const g = Math.round(g1 + (g2 - g1) * k);
  const b = Math.round(b1 + (b2 - b1) * k);
  return `rgb(${r},${g},${b})`;
}

function box(ctx, color, x, y, w, h) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function dot(ctx, color, x, y) {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), 1, 1);
}

function contactShadow(ctx, x, y, w, h = 2) {
  ctx.fillStyle = 'rgba(21, 28, 31, 0.36)';
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

export function drawPixelMatrix(ctx, rows, palette, x, y, scale = 1) {
  const sx = Math.round(x);
  const sy = Math.round(y);
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (ch === '.' || !palette[ch]) continue;
      ctx.fillStyle = palette[ch];
      ctx.fillRect(sx + c * scale, sy + r * scale, scale, scale);
    }
  }
}

// 3x5 Pixel Bitmap Micro-Font for signs & crisp pixel plaques
const MICRO_FONT = {
  A: ['010', '101', '111', '101', '101'],
  B: ['110', '101', '110', '101', '110'],
  C: ['011', '100', '100', '100', '011'],
  D: ['110', '101', '101', '101', '110'],
  E: ['111', '100', '110', '100', '111'],
  F: ['111', '100', '110', '100', '100'],
  G: ['011', '100', '101', '101', '011'],
  H: ['101', '101', '111', '101', '101'],
  I: ['111', '010', '010', '010', '111'],
  J: ['001', '001', '001', '101', '010'],
  K: ['101', '101', '110', '101', '101'],
  L: ['100', '100', '100', '100', '111'],
  M: ['101', '111', '111', '101', '101'],
  N: ['101', '111', '111', '111', '101'],
  O: ['010', '101', '101', '101', '010'],
  P: ['110', '101', '110', '100', '100'],
  Q: ['010', '101', '101', '111', '011'],
  R: ['110', '101', '110', '101', '101'],
  S: ['011', '100', '010', '001', '110'],
  T: ['111', '010', '010', '010', '010'],
  U: ['101', '101', '101', '101', '111'],
  V: ['101', '101', '101', '101', '010'],
  W: ['101', '101', '111', '111', '101'],
  X: ['101', '101', '010', '101', '101'],
  Y: ['101', '101', '010', '010', '010'],
  Z: ['111', '001', '010', '100', '111'],
  0: ['111', '101', '101', '101', '111'],
  1: ['010', '110', '010', '010', '111'],
  2: ['110', '001', '010', '100', '111'],
  3: ['110', '001', '010', '001', '110'],
  4: ['101', '101', '111', '001', '001'],
  5: ['111', '100', '110', '001', '110'],
  '?': ['110', '001', '010', '000', '010'],
  '/': ['001', '001', '010', '100', '100'],
  '~': ['000', '101', '010', '000', '000'],
  '>': ['100', '010', '001', '010', '100'],
  '-': ['000', '000', '111', '000', '000'],
  ' ': ['00', '00', '00', '00', '00'],
};

function drawMicroText(ctx, text, x, y, color, scale = 1, charGap = 1) {
  ctx.fillStyle = color;
  let cx = Math.round(x);
  const cy = Math.round(y);
  for (const ch of text.toUpperCase()) {
    const glyph = MICRO_FONT[ch] || MICRO_FONT[' '];
    const gw = glyph[0].length;
    for (let r = 0; r < glyph.length; r++) {
      for (let c = 0; c < gw; c++) {
        if (glyph[r][c] === '1') {
          ctx.fillRect(cx + c * scale, cy + r * scale, scale, scale);
        }
      }
    }
    cx += (gw + charGap) * scale;
  }
}

// ---------- Approved Hover Ring (hover-ring.ts) ----------

const HOVER_BACK = [
  [-12, 0, 1], [-11, -1, 2], [-9, -2, 2], [-7, -3, 3], [-4, -4, 9],
  [5, -3, 3], [8, -2, 2], [10, -1, 2], [12, 0, 1],
];
const HOVER_FRONT = [
  [-12, 1, 1], [-11, 2, 3], [-8, 3, 4], [-4, 4, 10], [6, 3, 2],
];
const HOVER_BACK_FOAM = [[7, -3, 2], [9, -2, 2]];
const HOVER_FRONT_FOAM = [[-11, 1, 3], [-8, 2, 2]];

export function drawHoverRing(ctx, x, y, elapsedMs, night, foreground) {
  const base = night ? '#28536f' : '#21506c';
  const foam = night ? '#a9defe' : '#d1e0e7';
  const rx = Math.round(x);
  const ry = Math.round(y);
  const stroke = (runs, color) => {
    ctx.fillStyle = color;
    for (const [dx, dy, width] of runs) {
      ctx.fillRect(rx + dx, ry + dy, width, 1);
    }
  };
  if (!foreground) {
    stroke(HOVER_BACK, base);
    stroke(HOVER_BACK_FOAM, foam);
    return;
  }
  stroke(HOVER_FRONT, base);
  stroke(HOVER_FRONT_FOAM, foam);
  if (elapsedMs >= 60) {
    box(ctx, base, rx + 8, ry + 2, 3, 1);
    box(ctx, foam, rx + 8, ry + 1, 3, 1);
  }
  if (elapsedMs >= 120) {
    box(ctx, base, rx + 11, ry + 1, 2, 1);
    box(ctx, foam, rx + 11, ry, 2, 1);
  }
}

// ---------- Approved Duas Velas Latinas (portuguese.js + rings.js) ----------

const TURN_MS = 2400;
const FULL_TURN = Math.PI * 2;
const SAIL_POSES = {
  full: [
    '.........b..',
    '.......vav..',
    '.....vvpls..',
    '...vbllcms..',
    '.vvllcpmms..',
    'vslpcmmmss..',
    '.ssmcdmss...',
    '..sssssa....',
    '......vv....',
  ],
  quarter: [
    '.......b..',
    '.....vav..',
    '....vpls..',
    '..vvpcms..',
    '.vllcmss..',
    'vsmcddss..',
    '..ssssv...',
    '.....vv...',
  ],
  edge: [
    '...b.',
    '..va.',
    '..vs.',
    '.vps.',
    '.vms.',
    'vcs..',
    '.vs..',
    '.v...',
  ],
};
const SAIL_LINEN = {
  front: { v: '#65472e', s: '#4a5860', d: '#a48564', m: '#e1c6a0', l: '#fff3d7', b: '#997449', a: '#be9566', c: '#b9956e', p: '#fff9e8' },
  back: { v: '#48372b', s: '#34434e', d: '#7d746a', m: '#aabec5', l: '#e0e5db', b: '#7b6552', a: '#99806a', c: '#88989d', p: '#e8efec' },
};

function pointOnOrbit(turn, rx = 18, ry = 6) {
  const theta = turn * FULL_TURN;
  return { x: Math.round(Math.cos(theta) * rx), y: Math.round(Math.sin(theta) * ry) };
}

function ellipsePixels(rx, ry) {
  const map = new Map();
  for (let i = 0; i < 360; i++) {
    const turn = i / 360;
    const p = pointOnOrbit(turn, rx, ry);
    const key = `${p.x},${p.y}`;
    if (!map.has(key)) map.set(key, { ...p, turn });
  }
  return [...map.values()];
}

const RETURN_PATH = ellipsePixels(18, 6);

function modTurn(t) {
  return ((t % 1) + 1) % 1;
}

export function drawSailsSelection(ctx, cx, cy, timeMs, night, foreground) {
  const phase = (timeMs % TURN_MS) / TURN_MS + 0.13;
  const wakeColors = night
    ? ['#698491', '#7aa7b7', '#adcdd3', '#e1eee5']
    : ['#929181', '#737e76', '#4f717a', '#315563'];
  const sailColors = night
    ? ['#718893', '#91a7b0', '#bbcdc9', '#e8dfc1']
    : ['#8a8172', '#736b5d', '#625848', '#4a4035'];

  const rx = Math.round(cx);
  const ry = Math.round(cy);

  const drawWake = (baseTurn) => {
    for (let i = 17; i >= 0; i--) {
      if (i >= 10 && i % 3 !== 1) continue;
      const lag = 0.035 + 0.008 * i;
      const spread = 0.6 + 0.17 * i;
      const tone = Math.max(0, 2 - Math.floor(i / 5));
      const p = pointOnOrbit(baseTurn - lag, 18 + spread, 6 + spread * 0.65);
      const isFront = p.y > 0;
      if (isFront === foreground) {
        dot(ctx, wakeColors[tone], rx + p.x, ry + p.y);
      }
    }
    for (const pt of RETURN_PATH) {
      const dist = modTurn(baseTurn - pt.turn);
      if (dist < 0.22) {
        const isFront = pt.y > 0;
        if (isFront === foreground) {
          const idx = Math.min(3, Math.floor(4 * (1 - dist / 0.22)));
          dot(ctx, sailColors[idx], rx + pt.x, ry + pt.y);
        }
      }
    }
  };

  const drawSail = (baseTurn) => {
    const depth = Math.sin(baseTurn * FULL_TURN);
    const isFront = depth > 0;
    if (isFront !== foreground) return;
    const profile = Math.abs(depth);
    const cloth = Math.abs(Math.sin((baseTurn - 0.022) * FULL_TURN));
    const pose = profile < 0.24 ? 'edge' : cloth < 0.72 ? 'quarter' : 'full';
    const rows = SAIL_POSES[pose];
    const pal = isFront ? SAIL_LINEN.front : SAIL_LINEN.back;
    const center = Math.floor(rows[0].length / 2);
    const pos = pointOnOrbit(baseTurn, 18, 6);
    const mirror = isFront ? -1 : 1;
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        const mark = rows[r][c];
        if (!pal[mark]) continue;
        const dx = mirror * (c - center);
        const dy = r - rows.length + 1;
        dot(ctx, pal[mark], rx + pos.x + dx, ry + pos.y + dy);
      }
    }
  };

  drawWake(phase);
  drawWake(phase + 0.5);
  drawSail(phase);
  drawSail(phase + 0.5);
}

// ---------- Approved Pulso 01 Transition (circuit-transition.ts) ----------

const PULSE_W = 320;
const PULSE_H = 180;
const PULSE_BAND = 12;
const PULSE_STAGGER = [0, 8, 24, 16, 36, 44, 28, 12, 4, 20, 32, 16, 4, 12, 20];
export const CIRCUIT_PULSE_MS = 620;

function paintCircuitPulse(g, progress, direction, revealing) {
  g.clearRect(0, 0, PULSE_W, PULSE_H);
  const ink = '#151c1f';
  const ice = '#a9e9e9';
  if (progress <= 0 || progress >= 1) {
    if (revealing === (progress <= 0)) {
      g.fillStyle = ink;
      g.fillRect(0, 0, PULSE_W, PULSE_H);
    }
    return;
  }
  g.save();
  if (direction === 'out') {
    g.translate(PULSE_W, 0);
    g.scale(-1, 1);
  }
  const eased = progress * progress * (3 - 2 * progress);
  for (let i = 0; i < PULSE_STAGGER.length; i++) {
    const offset = PULSE_STAGGER[i];
    const y = i * PULSE_BAND;
    const x = Math.floor((eased * (PULSE_W + 60) - 48 + offset) / 4) * 4;
    const split = Math.max(0, Math.min(PULSE_W, x));
    g.fillStyle = ink;
    if (revealing) g.fillRect(split, y, PULSE_W - split, PULSE_BAND);
    else g.fillRect(0, y, split, PULSE_BAND);
    if (x > 0 && x < PULSE_W) {
      g.fillStyle = i % 4 === 1 ? ice : '#5c8088';
      g.fillRect(x - 4, y, 4, PULSE_BAND);
      if (i % 3 === 1) {
        g.fillStyle = '#a9e9e9a6';
        g.fillRect(x + 5, y + 3, 5, 2);
      }
      if (i % 4 === 0) {
        g.fillStyle = '#557981';
        g.fillRect(x - 13, y + 7, 5, 2);
      }
    }
  }
  g.restore();
}

export function runCircuitPulse(direction, swapCallback, hostEl = null) {
  const targetHost = hostEl || document.body;
  targetHost.querySelectorAll(':scope > .circuit-pulse-canvas').forEach((el) => el.remove());

  const canvas = document.createElement('canvas');
  canvas.className = 'circuit-pulse-canvas';
  canvas.width = PULSE_W;
  canvas.height = PULSE_H;
  const g = canvas.getContext('2d');
  if (!g) {
    swapCallback();
    return Promise.resolve();
  }
  Object.assign(canvas.style, {
    position: hostEl ? 'absolute' : 'fixed',
    inset: '0',
    width: '100%',
    height: '100%',
    zIndex: '60',
    imageRendering: 'pixelated',
    pointerEvents: 'none',
  });
  targetHost.append(canvas);
  const half = CIRCUIT_PULSE_MS / 2;

  return new Promise((resolve) => {
    let start = -1;
    let covered = false;
    let swapped = false;
    let raf = 0;
    const tick = (now) => {
      if (!canvas.isConnected) {
        cancelAnimationFrame(raf);
        resolve();
        return;
      }
      if (covered && !swapped) {
        swapped = true;
        swapCallback();
        start = performance.now();
        raf = requestAnimationFrame(tick);
        return;
      }
      if (start < 0) start = now;
      const progress = Math.max(0, (now - start) / half);
      paintCircuitPulse(g, progress, direction, swapped);
      if (progress >= 1) {
        if (swapped) {
          cancelAnimationFrame(raf);
          canvas.remove();
          resolve();
          return;
        }
        covered = true;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  });
}

// ---------- Reusable Animated Engine & Cast Portrait Helpers ----------

export function drawAgentCastPortrait(ctx, castAtlas, castIndex, dx = 0, dy = 0, scale = 2, frameCol = 0, dirRow = 0) {
  if (!castAtlas) return;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(
    castAtlas,
    frameCol * CHAR_W,
    (castIndex * 4 + dirRow) * CHAR_H,
    CHAR_W,
    CHAR_H,
    dx,
    dy,
    CHAR_W * scale,
    CHAR_H * scale,
  );
}

const ANTIGRAVITY_GLINT = [
  [5, 1], [4, 2], [3, 4], [2, 6], [1, 8],
];

export function drawAnimatedEngineEmblem(ctx, engineId, timeMs, dx = 0, dy = 0, scale = 1) {
  ctx.imageSmoothingEnabled = false;
  if (engineId === 'codex') {
    const art = ENGINE_PORTRAITS.codex;
    const frame = Math.floor(timeMs / 220) % art.cursorFrames.length;
    const rows = art.rows.map((r) => r.replaceAll('c', art.cursorFrames[frame]));
    drawPixelMatrix(ctx, rows, art.palette, dx, dy, scale);
  } else if (engineId === 'claude') {
    const art = ENGINE_PORTRAITS.claude;
    const frame = Math.floor(timeMs / 260) % art.eyelids.length;
    const [a, b, k] = art.eyelids[frame];
    const rows = art.rows.map((r) => r.replaceAll('a', a).replaceAll('b', b).replaceAll('k', k));
    drawPixelMatrix(ctx, rows, art.palette, dx, dy, scale);
  } else if (engineId === 'antigravity') {
    const art = ENGINE_PORTRAITS.antigravity;
    const s = scale * 2;
    drawPixelMatrix(ctx, art.rows, art.palette, dx, dy, s);
    const pulse = Math.floor(timeMs / 220) % 9;
    if (pulse < ANTIGRAVITY_GLINT.length) {
      const [gx, gy] = ANTIGRAVITY_GLINT[pulse];
      box(ctx, '#a9e9e9', dx + gx * s, dy + gy * s, s, s);
    }
  }
}

// ---------- Visitor Sprite Atlas (exact 24x34 proportions of cast.png) ----------

const LIFT_A = [0, 0, 0, 0, 0, -1, -2, -1];
const LIFT_B = [0, -1, -2, -1, 0, 0, 0, 0];
const STRIDE = [-3, -2, 0, 2, 3, 2, 0, -2];

export function createVisitorAtlas() {
  const sheet = document.createElement('canvas');
  sheet.width = CHAR_W * 10;
  sheet.height = CHAR_H * 4;
  const ctx = sheet.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const INK = '#151c1f';
  const SOLE = '#0d1418';
  const HAIR = '#2b3844';
  const SHINE = '#5d748d';
  const SKIN = '#d59974';
  const SKIN_L = '#efc09b';
  const SKIN_S = '#a56b53';
  const COAT = '#25333d';
  const COAT_L = '#4b6071';
  const COAT_S = '#18222a';
  const ICE = '#a9e9e9';
  const ICE_S = '#57929c';
  const TROUSERS = '#2e404e';

  const poly = (c, pts, col) => {
    c.fillStyle = col;
    c.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? c.moveTo(x, y) : c.lineTo(x, y)));
    c.closePath();
    c.fill();
  };

  const drawFrame = (dir, walk, blink) => {
    const cell = document.createElement('canvas');
    cell.width = CHAR_W;
    cell.height = CHAR_H;
    const c = cell.getContext('2d');
    c.imageSmoothingEnabled = false;

    const side = dir === 1;
    const back = dir === 2;
    const moving = walk !== null;
    const yA = moving ? LIFT_A[walk] : 0;
    const yB = moving ? LIFT_B[walk] : 0;
    const bob = moving && (walk === 2 || walk === 6) ? -1 : 0;

    const urect = (x0, y0, x1, y1, col) => {
      c.fillStyle = col;
      c.fillRect(x0, y0 + bob, x1 - x0 + 1, y1 - y0 + 1);
    };

    const leg = (start, end, lift, far = false) => {
      const toe = side ? end - 1 : end;
      poly(c, [[start - 2, 22 + bob], [start + 2, 22 + bob], [end + 2, 29 + lift], [toe + 2, 30 + lift], [toe - 2, 30 + lift], [end - 2, 28 + lift]], INK);
      poly(c, [[start - 1, 24 + bob], [start + 1, 24 + bob], [end + 1, 28 + lift], [end - 1, 28 + lift]], far ? COAT_S : TROUSERS);
      c.fillStyle = far ? COAT_S : '#4b6071';
      c.fillRect(toe - 1, 29 + lift, 3, 1);
      c.fillStyle = SOLE;
      c.fillRect(toe - 2, 30 + lift, 5, 1);
    };

    if (side) {
      const stride = moving ? STRIDE[walk] : 0;
      leg(13, 13 - stride, yA, true);
      leg(11, 11 + stride, yB, false);
    } else {
      leg(9, moving && (walk === 0 || walk === 1) ? 8 : 9, yA, false);
      leg(14, moving && (walk === 4 || walk === 5) ? 15 : 14, yB, false);
    }

    // Torso & Ice Scarf
    poly(c, [[8, 15 + bob], [16, 15 + bob], [18, 18 + bob], [18, 23 + bob], [16, 26 + bob], [8, 26 + bob], [6, 23 + bob], [6, 18 + bob]], INK);
    poly(c, [[8, 16 + bob], [15, 16 + bob], [17, 18 + bob], [17, 23 + bob], [15, 25 + bob], [9, 25 + bob], [7, 23 + bob], [7, 18 + bob]], COAT_S);
    poly(c, [[8, 17 + bob], [15, 17 + bob], [16, 19 + bob], [15, 23 + bob], [9, 23 + bob], [8, 21 + bob]], COAT);
    urect(9, 16, 14, 17, ICE);
    urect(10, 17, 13, 17, ICE_S);

    if (side) {
      const shift = moving && walk >= 4 ? -1 : 0;
      poly(c, [[10, 17 + bob], [13, 17 + bob], [14 + shift, 21 + bob], [13 + shift, 24 + bob], [10 + shift, 24 + bob], [9, 21 + bob]], INK);
      urect(10, 18, 12, 21, COAT_L);
      urect(11 + shift, 22, 12 + shift, 23, SKIN);
      urect(8, 16, 12, 17, ICE);
    } else {
      for (const [x, phase] of [[5, yB], [17, yA]]) {
        const delta = phase < 0 ? -1 : 0;
        poly(c, [[x + 1, 17 + bob], [x + 2, 18 + bob], [x + 2, 23 + delta + bob], [x, 24 + delta + bob], [x - 1, 22 + delta + bob], [x - 1, 19 + bob]], INK);
        urect(x, 19, x + 1, 21 + delta, COAT);
        urect(x, 22 + delta, x + 1, 23 + delta, back ? SKIN_S : SKIN);
      }
      if (!back) {
        urect(11, 18, 12, 21, ICE);
        urect(13, 21, 14, 22, ICE_S);
      }
    }

    // Head
    if (side) {
      poly(c, [[7, 5 + bob], [10, 3 + bob], [16, 4 + bob], [19, 7 + bob], [19, 12 + bob], [16, 16 + bob], [9, 16 + bob], [7, 14 + bob], [5, 12 + bob], [6, 8 + bob]], INK);
      poly(c, [[7, 8 + bob], [9, 6 + bob], [15, 6 + bob], [17, 9 + bob], [17, 13 + bob], [15, 15 + bob], [9, 15 + bob], [7, 13 + bob], [6, 12 + bob]], SKIN);
      urect(7, 10, 9, 11, SKIN_L);
      urect(9, 14, 14, 14, SKIN_S);
      poly(c, [[8, 5 + bob], [11, 4 + bob], [16, 5 + bob], [18, 8 + bob], [18, 12 + bob], [15, 14 + bob], [14, 11 + bob], [12, 8 + bob], [8, 8 + bob]], HAIR);
      urect(10, 5, 15, 5, SHINE);
      urect(8, blink ? 11 : 10, 9, blink ? 11 : 10, INK);
      urect(6, 7, 15, 7, ICE);
      urect(5, 8, 9, 8, ICE_S);
    } else {
      poly(c, [[7, 5 + bob], [10, 3 + bob], [14, 3 + bob], [17, 5 + bob], [18, 7 + bob], [18, 10 + bob], [19, 11 + bob], [18, 14 + bob], [15, 16 + bob], [9, 16 + bob], [6, 14 + bob], [5, 11 + bob], [6, 10 + bob], [6, 7 + bob]], INK);
      if (back) {
        poly(c, [[7, 7 + bob], [10, 4 + bob], [14, 4 + bob], [17, 7 + bob], [17, 13 + bob], [15, 15 + bob], [9, 15 + bob], [7, 13 + bob]], HAIR);
        urect(9, 5, 13, 5, SHINE);
      } else {
        poly(c, [[7, 8 + bob], [10, 6 + bob], [14, 6 + bob], [17, 8 + bob], [17, 12 + bob], [16, 14 + bob], [14, 15 + bob], [10, 15 + bob], [7, 13 + bob]], SKIN);
        urect(9, 8, 14, 9, SKIN_L);
        urect(10, 14, 14, 14, SKIN_S);
        for (const ex of [9, 14]) {
          urect(ex, blink ? 11 : 10, ex + 1, blink ? 11 : 10, INK);
        }
        poly(c, [[7, 7 + bob], [9, 5 + bob], [12, 4 + bob], [15, 4 + bob], [17, 6 + bob], [17, 9 + bob], [15, 8 + bob], [12, 7 + bob], [10, 8 + bob], [8, 10 + bob], [7, 10 + bob]], HAIR);
        urect(10, 5, 13, 5, SHINE);
      }
      urect(8, 5, 16, 6, ICE);
      urect(7, 7, 17, 7, ICE_S);
    }
    return cell;
  };

  for (let dir = 0; dir < 4; dir++) {
    for (let col = 0; col < 10; col++) {
      const walk = col < 2 ? null : col - 2;
      const blink = col === 1;
      if (dir === 3) {
        const src = drawFrame(1, walk, blink);
        ctx.save();
        ctx.translate(col * CHAR_W + CHAR_W, dir * CHAR_H);
        ctx.scale(-1, 1);
        ctx.drawImage(src, 0, 0);
        ctx.restore();
      } else {
        const src = drawFrame(dir, walk, blink);
        ctx.drawImage(src, col * CHAR_W, dir * CHAR_H);
      }
    }
  }
  return sheet;
}

const DIR_INDEX = { sul: 0, oeste: 1, norte: 2, este: 3 };

function drawCharacterSprite(ctx, sheet, rowBase, dir, frameCol, footX, footY) {
  const row = rowBase + (DIR_INDEX[dir] ?? 0);
  ctx.drawImage(
    sheet,
    frameCol * CHAR_W,
    row * CHAR_H,
    CHAR_W,
    CHAR_H,
    Math.round(footX - FOOT_X),
    Math.round(footY - FOOT_Y),
    CHAR_W,
    CHAR_H,
  );
}

// ---------- Sign Light Flicker (sign-light.ts) ----------

function getSignFlickerLevels(timeMs, night) {
  if (night < 0.35) return [0.3, 0.3, 0.3];
  const cycle = timeMs % 24000;
  let mid = 1;
  let right = 1;
  if (cycle > 21800 && cycle < 22900) {
    const f = cycle - 21800;
    mid = f > 80 && f < 220 ? 0.22 : f > 360 && f < 520 ? 0.1 : 0.85;
    right = f > 270 && f < 540 ? 0.42 : 0.92;
  }
  return [1, mid, right];
}

// ---------- Infinite Edge-to-Edge Sky, Stars, Moon, Clouds & Atlantic Coast ----------

function cellHash(gx, gy) {
  let h = (gx * 374761393 + gy * 668265263) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function drawSkyAndHorizon(ctx, bounds, horizonY, seaY, timeMs, night, opts = {}) {
  const left = Math.floor(bounds.left);
  const right = Math.ceil(bounds.right);
  const top = Math.floor(Math.min(0, bounds.top));
  const skyW = right - left;

  // Stepped atmospheric pixel bands extending all the way up to bounds.top
  const skyCols = [
    mixColor('#7eb0c8', '#0c141c', night),
    mixColor('#96c1d6', '#131f2b', night),
    mixColor('#b3d3e2', '#1b2b39', night),
    mixColor('#d0e2ea', '#253747', night),
  ];

  const bandSpan = Math.max(120, horizonY);
  const b0End = Math.round(horizonY * 0.28);
  const b1End = Math.round(horizonY * 0.56);
  const b2End = Math.round(horizonY * 0.82);

  box(ctx, skyCols[0], left, top, skyW, Math.max(1, b0End - top));
  box(ctx, skyCols[1], left, b0End, skyW, b1End - b0End);
  box(ctx, skyCols[2], left, b1End, skyW, b2End - b1End);
  box(ctx, skyCols[3], left, b2End, skyW, horizonY - b2End);

  // Subtle pixel-dithered band borders for genuine hand-placed sky transitions
  for (const [by, cUpper, cLower] of [
    [b0End, skyCols[0], skyCols[1]],
    [b1End, skyCols[1], skyCols[2]],
    [b2End, skyCols[2], skyCols[3]],
  ]) {
    if (by > top + 2 && by < horizonY - 4) {
      for (let sx = left - (left & 3); sx < right; sx += 4) {
        dot(ctx, cLower, sx, by - 1);
        dot(ctx, cUpper, sx + 2, by);
      }
    }
  }
  void bandSpan;

  // Night starfield tiled deterministically across entire visible viewport
  if (night > 0.18) {
    const cellW = 28;
    const cellH = 24;
    const gx0 = Math.floor(left / cellW);
    const gx1 = Math.ceil(right / cellW);
    const gy0 = Math.floor(top / cellH);
    const gy1 = Math.ceil((seaY - 12) / cellH);
    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const h = cellHash(gx, gy);
        if ((h & 3) === 0) continue; // ~75% cells have a star
        const sx = gx * cellW + 3 + (h % (cellW - 6));
        const sy = gy * cellH + 3 + ((h >> 6) % (cellH - 6));
        if (sy >= seaY - 10) continue;
        const twinkle = ((Math.floor(timeMs / 480) + (h % 7)) % 5) === 0;
        const col = twinkle ? '#a9e9e9' : ((h & 8) ? '#fff5e8' : '#cfe2ee');
        dot(ctx, col, sx, sy);
        if ((h & 31) === 1 && sy < seaY - 36 && twinkle) {
          dot(ctx, '#687eaa', sx - 1, sy);
          dot(ctx, '#687eaa', sx + 1, sy);
          dot(ctx, '#687eaa', sx, sy - 1);
          dot(ctx, '#687eaa', sx, sy + 1);
        }
      }
    }

    // Crescent Moon
    const mx = opts.moonX ?? 452;
    const my = opts.moonY ?? 26;
    if (mx + 12 >= left && mx - 4 <= right) {
      box(ctx, '#f2ecd2', mx, my, 9, 9);
      box(ctx, '#f2ecd2', mx - 1, my + 2, 11, 5);
      box(ctx, '#fff9e8', mx + 1, my + 1, 5, 5);
      box(ctx, skyCols[0], mx + 4, my - 1, 7, 7);
      dot(ctx, '#a9e9e9', mx - 3, my + 4);
    }
  }

  // Fluffy layered pixel clouds scrolling endlessly across left..right
  if (night < 0.88) {
    const cloudCol = mixColor('#f2fbff', '#3b5064', night);
    const cloudTop = mixColor('#ffffff', '#4e677d', night);
    const cloudShade = mixColor('#c7dae4', '#283948', night);
    const cloudPeriod = 540;
    const templates = [
      { off: 26, y: 24, w: 34, speed: 0.0042 },
      { off: 196, y: 16, w: 44, speed: 0.0031 },
      { off: 368, y: 34, w: 30, speed: 0.0051 },
    ];
    const pStart = Math.floor((left - 90) / cloudPeriod);
    const pEnd = Math.ceil((right + 90) / cloudPeriod);
    for (let p = pStart; p <= pEnd; p++) {
      for (const cl of templates) {
        const drift = (timeMs * cl.speed) % cloudPeriod;
        const cx = Math.floor(p * cloudPeriod + ((cl.off + drift) % cloudPeriod));
        if (cx + cl.w < left || cx > right) continue;
        box(ctx, cloudShade, cx, cl.y + 4, cl.w, 4);
        box(ctx, cloudCol, cx + 3, cl.y + 1, cl.w - 6, 5);
        box(ctx, cloudTop, cx + 8, cl.y - 3, cl.w - 16, 4);
        box(ctx, cloudTop, cx + 12, cl.y - 5, cl.w - 24, 2);
      }
    }
  }

  // Distant Atlantic Ocean & waves across left..right
  if (seaY < horizonY) {
    const seaH = horizonY - seaY;
    const seaFar = mixColor('#4a7b92', '#0d1b26', night);
    const seaMid = mixColor('#5d8fa4', '#132635', night);
    const seaLit = mixColor('#8ebacb', '#214155', night);
    const moonGlint = mixColor('#f2fbff', '#a9e9e9', night);

    box(ctx, seaFar, left, seaY, skyW, Math.min(5, seaH));
    box(ctx, seaMid, left, seaY + 5, skyW, Math.max(0, seaH - 5));
    box(ctx, seaLit, left, seaY, skyW, 1);

    // Animated wave glints tiled along view width
    const waveStep = 28;
    const wxStart = Math.floor(left / waveStep) * waveStep;
    for (let wx = wxStart; wx <= right + waveStep; wx += waveStep) {
      const idx = Math.floor(wx / waveStep);
      const shift = Math.floor((timeMs * 0.014 + idx * 7) % waveStep);
      const wy = seaY + 4 + (Math.abs(idx) % 4) * 5;
      if (wy < horizonY - 2) {
        box(ctx, (Math.abs(idx) % 5 === 0 && night > 0.35) ? moonGlint : seaLit, wx + shift - 12, wy, 7, 1);
      }
    }
  }

  // Animated seagulls across full width
  if (night < 0.75) {
    const gullPeriod = 380;
    const gullCol = mixColor('#293843', '#7f98b8', night);
    const pStart = Math.floor((left - 40) / gullPeriod);
    const pEnd = Math.ceil((right + 40) / gullPeriod);
    for (let p = pStart; p <= pEnd; p++) {
      for (let b = 0; b < 2; b++) {
        const bx = Math.floor(p * gullPeriod + ((b * 185 + timeMs * (0.011 + b * 0.003)) % gullPeriod));
        const by = 42 + b * 14 + (Math.abs(p) % 2) * 6;
        if (bx < left - 6 || bx > right + 6 || by > seaY - 12) continue;
        const wing = Math.floor(timeMs / (320 + b * 70)) % 2;
        dot(ctx, gullCol, bx, by);
        dot(ctx, gullCol, bx - 2, by - wing);
        dot(ctx, gullCol, bx + 2, by - wing);
      }
    }
  }
}

// ---------- Exterior Portuguese Townhouses, Trees, Lamps, Cliff Lighthouse & Calcada ----------

function drawStreetTree(ctx, x, groundY, night, variant = 0) {
  const trunk = mixColor('#6f4f38', '#2f221b', night);
  const trunkHi = mixColor('#896141', '#423026', night);
  const leafDark = mixColor('#3c5b43', '#1c3024', night);
  const leafMid = mixColor('#5b8356', '#2b4a36', night);
  const leafHi = mixColor('#85b574', '#467454', night);

  contactShadow(ctx, x - 6, groundY - 1, 13, 2);
  box(ctx, trunk, x - 2, groundY - 18, 4, 18);
  box(ctx, trunkHi, x - 1, groundY - 18, 1, 17);
  const crownY = groundY - (variant % 2 === 0 ? 34 : 30);
  box(ctx, leafDark, x - 11, crownY + 4, 22, 14);
  box(ctx, leafDark, x - 8, crownY, 16, 18);
  box(ctx, leafMid, x - 9, crownY + 2, 18, 12);
  box(ctx, leafMid, x - 6, crownY - 2, 12, 12);
  box(ctx, leafHi, x - 7, crownY, 10, 6);
  box(ctx, leafHi, x - 4, crownY - 3, 7, 4);
}

function drawStreetLamp(ctx, x, groundY, night) {
  const iron = mixColor('#293843', '#12181d', night);
  const ironHi = mixColor('#4b6071', '#25333d', night);
  contactShadow(ctx, x - 4, groundY - 1, 9, 2);
  box(ctx, iron, x - 2, groundY - 8, 5, 8);
  box(ctx, iron, x - 1, groundY - 46, 3, 38);
  box(ctx, ironHi, x, groundY - 45, 1, 36);
  box(ctx, iron, x - 4, groundY - 48, 9, 3);
  box(ctx, iron, x - 3, groundY - 56, 7, 2);
  box(ctx, iron, x - 4, groundY - 54, 9, 7);
  const lanternCol = night > 0.28 ? '#ffd16d' : '#dce8ed';
  box(ctx, lanternCol, x - 2, groundY - 53, 5, 5);
  if (night > 0.28) {
    dot(ctx, '#fff9e8', x, groundY - 51);
    ctx.fillStyle = 'rgba(255, 209, 109, 0.14)';
    ctx.fillRect(x - 14, groundY - 58, 29, 20);
    ctx.fillStyle = 'rgba(255, 209, 109, 0.06)';
    ctx.beginPath();
    ctx.moveTo(x - 4, groundY - 47);
    ctx.lineTo(x + 5, groundY - 47);
    ctx.lineTo(x + 20, groundY);
    ctx.lineTo(x - 19, groundY);
    ctx.closePath();
    ctx.fill();
  }
}

function drawNeighborHouse(ctx, hx, groundY, hw, hh, styleIdx, night) {
  const palettes = [
    { wall: ['#d7d1c4', '#222f3a'], trim: ['#9db0bc', '#162028'], roof: ['#a85f4a', '#3f2626'] },
    { wall: ['#ccb188', '#282c34'], trim: ['#e2d8c7', '#1a232b'], roof: ['#8d4c3b', '#362122'] },
    { wall: ['#b4cad6', '#1f2c38'], trim: ['#e5eff4', '#16222c'], roof: ['#9a5846', '#3a2425'] },
    { wall: ['#d6aea2', '#2b2833'], trim: ['#ece5dc', '#182028'], roof: ['#7f4438', '#311f21'] },
  ];
  const pal = palettes[Math.abs(styleIdx) % palettes.length];
  const wallCol = mixColor(pal.wall[0], pal.wall[1], night);
  const trimCol = mixColor(pal.trim[0], pal.trim[1], night);
  const roofCol = mixColor(pal.roof[0], pal.roof[1], night);
  const roofDark = mixColor('#693a2f', '#241618', night);
  const shutterCol = mixColor('#3b5d6c', '#182530', night);

  const hy = groundY - hh;
  contactShadow(ctx, hx - 2, groundY - 1, hw + 4, 2);

  // Pitched Portuguese roof + chimney
  box(ctx, roofDark, hx - 2, hy + 6, hw + 4, 4);
  box(ctx, roofCol, hx + 1, hy + 2, hw - 2, 5);
  box(ctx, roofDark, hx + 6, hy, hw - 12, 3);
  for (let tx = hx; tx < hx + hw; tx += 5) {
    dot(ctx, roofDark, tx, hy + 5);
    dot(ctx, roofCol, tx + 2, hy + 7);
  }
  const chimX = hx + 8 + (Math.abs(styleIdx) % 2) * (hw - 20);
  box(ctx, trimCol, chimX, hy - 7, 7, 9);
  box(ctx, roofCol, chimX - 1, hy - 9, 9, 2);

  // Facade + azulejo base
  box(ctx, trimCol, hx, hy + 10, hw, hh - 10);
  box(ctx, wallCol, hx + 2, hy + 12, hw - 4, hh - 14);
  box(ctx, mixColor('#95b2c2', '#1c2b38', night), hx + 2, groundY - 18, hw - 4, 16);
  box(ctx, trimCol, hx + 2, groundY - 19, hw - 4, 1);

  // Shuttered windows (some warmly lit at night, some dark)
  const cols = hw >= 48 ? 2 : 1;
  const rows = hh >= 112 ? 2 : 1;
  for (let r = 0; r < rows; r++) {
    const wy = hy + 20 + r * 32;
    for (let c = 0; c < cols; c++) {
      const wx = cols === 1 ? hx + Math.floor(hw / 2) - 6 : hx + 8 + c * (hw - 28);
      const isLit = ((Math.abs(styleIdx) + r * 2 + c) % 3) !== 0;
      const paneCol = night > 0.3
        ? (isLit ? '#ffd16d' : '#1b2833')
        : '#658fa3';
      box(ctx, shutterCol, wx - 2, wy, 2, 16);
      box(ctx, shutterCol, wx + 12, wy, 2, 16);
      box(ctx, '#151c1f', wx, wy, 12, 16);
      box(ctx, paneCol, wx + 1, wy + 1, 10, 14);
      box(ctx, trimCol, wx + 5, wy + 1, 2, 14);
      box(ctx, trimCol, wx + 1, wy + 7, 10, 2);
      if (night > 0.3 && isLit) {
        ctx.fillStyle = 'rgba(255, 209, 109, 0.10)';
        ctx.fillRect(wx - 3, wy - 2, 18, 20);
      }
      // Small wrought-iron balcony rail on upper floor
      if (r === 0 && hh >= 100) {
        box(ctx, '#151c1f', wx - 2, wy + 15, 16, 4);
        box(ctx, trimCol, wx - 1, wy + 16, 14, 1);
      }
    }
  }

  // Ground door
  const dx = hx + Math.floor(hw / 2) - 7;
  box(ctx, trimCol, dx - 2, groundY - 26, 18, 26);
  box(ctx, '#151c1f', dx, groundY - 24, 14, 24);
  box(ctx, mixColor('#7a533d', '#33241d', night), dx + 1, groundY - 23, 12, 23);
  box(ctx, night > 0.3 ? '#ffd16d' : '#a8d2e2', dx + 3, groundY - 20, 8, 6);
}

function drawLighthouseCliff(ctx, cliffX, seaY, groundY, timeMs, night) {
  const cliffMain = mixColor('#617178', '#17212a', night);
  const cliffDark = mixColor('#445259', '#0e161d', night);
  const cliffTop = mixColor('#798a8f', '#22303c', night);

  // Rocky stepped headland dropping into sea
  box(ctx, cliffDark, cliffX, seaY + 2, 58, groundY - seaY - 2);
  box(ctx, cliffMain, cliffX + 4, seaY - 8, 48, groundY - seaY + 6);
  box(ctx, cliffTop, cliffX + 10, seaY - 14, 34, 10);
  box(ctx, cliffDark, cliffX + 8, seaY - 4, 12, 16);
  box(ctx, cliffDark, cliffX + 36, seaY - 2, 10, 14);

  // Classic Portuguese white-and-crimson lighthouse
  const lhX = cliffX + 24;
  const lhBaseY = seaY - 14;
  const whiteCol = mixColor('#f2fbff', '#9eb1be', night);
  const shadeCol = mixColor('#c2d3dc', '#6c7e8c', night);

  box(ctx, whiteCol, lhX - 5, lhBaseY - 26, 10, 26);
  box(ctx, shadeCol, lhX + 2, lhBaseY - 26, 3, 26);
  box(ctx, '#c6595b', lhX - 5, lhBaseY - 18, 10, 5);
  box(ctx, '#151c1f', lhX - 7, lhBaseY - 28, 14, 3);
  box(ctx, '#293843', lhX - 4, lhBaseY - 34, 8, 6);
  box(ctx, '#c6595b', lhX - 5, lhBaseY - 36, 10, 2);
  dot(ctx, '#c6595b', lhX, lhBaseY - 37);

  const beamOn = night > 0.25 || (Math.floor(timeMs / 900) % 2 === 0);
  if (beamOn) {
    box(ctx, '#ffd16d', lhX - 2, lhBaseY - 33, 5, 4);
    dot(ctx, '#fff9e8', lhX, lhBaseY - 32);
    if (night > 0.25) {
      const sweep = Math.sin(timeMs * 0.0014);
      const dir = sweep >= 0 ? -1 : 1;
      const spread = 0.45 + 0.55 * Math.abs(sweep);
      const reach = Math.round(74 * spread);
      ctx.fillStyle = 'rgba(255, 209, 109, 0.16)';
      ctx.beginPath();
      ctx.moveTo(lhX, lhBaseY - 31);
      ctx.lineTo(lhX + dir * reach, lhBaseY - 46);
      ctx.lineTo(lhX + dir * (reach + 10), lhBaseY - 14);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function drawCalcadaPortuguesa(ctx, bounds, groundY, night) {
  const left = Math.floor(bounds.left);
  const right = Math.ceil(bounds.right);
  const bottom = Math.ceil(Math.max(WORLD_H, bounds.bottom));
  const w = right - left;
  const h = Math.max(48, bottom - groundY);

  const curbTop = mixColor('#dce5ea', '#384a57', night);
  const curbEdge = mixColor('#4b6071', '#151c1f', night);
  const stoneLight = mixColor('#cdd7dd', '#26333e', night);
  const stoneMid = mixColor('#b4c1ca', '#1e2a33', night);
  const stoneDark = mixColor('#7b8c98', '#151d24', night);

  box(ctx, stoneLight, left, groundY, w, h);
  box(ctx, curbTop, left, groundY, w, 3);
  box(ctx, curbEdge, left, groundY + 3, w, 2);

  // Subtle paving stone grid + Mar Largo cobblestone wave bands across entire width & height
  const stepX = 12;
  const x0 = Math.floor(left / stepX) * stepX;
  for (let py = groundY + 7; py < groundY + h; py += 6) {
    box(ctx, stoneMid, left, py, w, 1);
  }
  for (let x = x0; x < right + stepX; x += stepX) {
    const wave = Math.round(Math.sin(x * 0.12) * 3);
    box(ctx, stoneDark, x, groundY + 13 + wave, 7, 3);
    box(ctx, stoneDark, x + 6, groundY + 25 + wave, 7, 3);
    if (h > 44) {
      box(ctx, stoneDark, x + 2, groundY + 37 + wave, 7, 3);
    }
    if (h > 64) {
      box(ctx, stoneDark, x + 7, groundY + 49 + wave, 7, 3);
    }
  }
}

function drawOfficeExterior(ctx, bounds, bLeft, bWidth, groundY, seaY, timeMs, night) {
  const bRight = bLeft + bWidth;
  const left = Math.floor(bounds.left);
  const right = Math.ceil(bounds.right);

  // Coastal seawall behind sidewalk on left & right of building
  const wallStone = mixColor('#95a5af', '#202b34', night);
  const wallCap = mixColor('#c2cfd6', '#334452', night);
  if (left < bLeft) {
    box(ctx, wallStone, left, groundY - 22, bLeft - left, 22);
    box(ctx, wallCap, left, groundY - 24, bLeft - left, 3);
  }
  if (right > bRight) {
    box(ctx, wallStone, bRight, groundY - 22, right - bRight, 22);
    box(ctx, wallCap, bRight, groundY - 24, right - bRight, 3);
  }

  // Right headland + lighthouse (visible right beside the building in overview!)
  const cliffX = bRight + 16; // 436..494
  if (cliffX <= right + 40 && cliffX + 60 >= left - 40) {
    drawLighthouseCliff(ctx, cliffX, seaY, groundY, timeMs, night);
  }

  // Neighboring Portuguese townhouses extending endlessly leftwards (x < bLeft - 6)
  const houseWidths = [46, 42, 50, 44];
  const houseHeights = [108, 128, 96, 118];
  let lx = bLeft - 6;
  let lIdx = 0;
  while (lx > left - 70) {
    const hw = houseWidths[lIdx % houseWidths.length];
    const hh = houseHeights[lIdx % houseHeights.length];
    const hx = lx - hw;
    if (hx + hw >= left - 20 && hx <= right + 20) {
      drawNeighborHouse(ctx, hx, groundY, hw, hh, lIdx, night);
    }
    lx = hx - (lIdx % 3 === 1 ? 14 : 4); // occasional narrow alley showing Atlantic ocean
    lIdx++;
  }

  // Neighboring Portuguese townhouses extending rightwards beyond the lighthouse cliff (x > cliffX + 62)
  let rx = cliffX + 62;
  let rIdx = 2;
  while (rx < right + 70) {
    const hw = houseWidths[rIdx % houseWidths.length];
    const hh = houseHeights[rIdx % houseHeights.length];
    if (rx + hw >= left - 20 && rx <= right + 20) {
      drawNeighborHouse(ctx, rx, groundY, hw, hh, rIdx, night);
    }
    rx += hw + (rIdx % 2 === 0 ? 12 : 4);
    rIdx++;
  }

  // Street trees & iron streetlamps along the sidewalk (left & right)
  const treePositions = [];
  for (let tx = bLeft - 24; tx > left - 50; tx -= 96) treePositions.push(tx);
  for (let tx = bRight + 80; tx < right + 50; tx += 96) treePositions.push(tx);
  treePositions.forEach((tx, idx) => drawStreetTree(ctx, tx, groundY, night, idx));

  // Entrance stoop outside Floor 1 Circuit portal door
  box(ctx, mixColor('#8997a1', '#263440', night), bRight, groundY - 4, 16, 4);
  box(ctx, mixColor('#d4dbdf', '#3b4d58', night), bRight, groundY - 5, 14, 1);

  for (let lampX = bLeft - 12; lampX > left - 40; lampX -= 112) {
    drawStreetLamp(ctx, lampX, groundY, night);
  }
  for (let lampX = bRight + 14; lampX < right + 40; lampX += 112) {
    drawStreetLamp(ctx, lampX, groundY, night);
  }
}

// ---------- Cutaway Interior Architectural Helpers ----------

function drawAzulejoWainscot(ctx, x, y, w, h, night) {
  const tileBg = mixColor('#e5eff4', '#263846', night);
  const grout = mixColor('#afc5d2', '#1c2a35', night);
  const motif = mixColor('#5885a2', '#4c6e8f', night);
  const centerDot = mixColor('#95bfd4', '#7ea3c4', night);

  box(ctx, tileBg, x, y, w, h);
  for (let ty = y; ty < y + h; ty += 9) {
    box(ctx, grout, x, ty, w, 1);
  }
  for (let tx = x; tx < x + w; tx += 9) {
    box(ctx, grout, tx, y, 1, h);
    for (let ty = y; ty < y + h - 4; ty += 9) {
      dot(ctx, motif, tx + 4, ty + 2);
      dot(ctx, motif, tx + 3, ty + 3);
      dot(ctx, motif, tx + 5, ty + 3);
      dot(ctx, motif, tx + 4, ty + 4);
      dot(ctx, centerDot, tx + 4, ty + 3);
    }
  }
}

function drawPineFloorboards(ctx, x, y, w, h, night) {
  const base = mixColor('#b8895f', '#4e3c35', night);
  const plankLight = mixColor('#cca077', '#614a40', night);
  const joint = mixColor('#896141', '#2f2320', night);
  const knot = mixColor('#996f4b', '#3a2c26', night);

  box(ctx, base, x, y, w, h);
  for (let py = 0; py < h; py += 4) {
    box(ctx, joint, x, y + py, w, 1);
    box(ctx, plankLight, x, y + py + 1, w, 1);
    const offset = (py * 7) % 24;
    for (let px = x + offset; px < x + w; px += 28) {
      box(ctx, joint, px, y + py, 1, 4);
      if (px + 11 < x + w) dot(ctx, knot, px + 10, y + py + 2);
    }
  }
}

function drawWindow(ctx, x, y, w, h, night, timeMs, panoramic = false) {
  const frame = mixColor('#34576a', '#151c1f', night);
  const wood = mixColor('#5c7282', '#384c5c', night);
  const sill = mixColor('#8ba1b0', '#4b6071', night);
  const skyTop = mixColor('#8abfd4', '#13202e', night);
  const skyBot = mixColor('#cbe3ec', '#283649', night);

  box(ctx, frame, x, y, w, h);
  box(ctx, wood, x + 1, y + 1, w - 2, h - 2);
  box(ctx, skyTop, x + 3, y + 3, w - 6, Math.floor((h - 6) * 0.55));
  box(ctx, skyBot, x + 3, y + 3 + Math.floor((h - 6) * 0.55), w - 6, Math.ceil((h - 6) * 0.45));

  if (night > 0.35) {
    dot(ctx, '#a9e9e9', x + 8, y + 8);
    dot(ctx, '#f2fbff', x + w - 11, y + 12);
    if (panoramic) {
      dot(ctx, '#fff5e8', x + 28, y + 7);
      dot(ctx, '#a9e9e9', x + 56, y + 10);
      dot(ctx, '#f2fbff', x + w - 34, y + 7);
      // Tiny crescent moon in Miradouro panoramic window
      box(ctx, '#f2ecd2', x + Math.floor(w * 0.52), y + 6, 5, 5);
      box(ctx, skyTop, x + Math.floor(w * 0.52) + 2, y + 5, 4, 4);
    }
  } else {
    const cx = x + 6 + (Math.floor(timeMs * 0.003) % Math.max(4, w - 18));
    box(ctx, '#f2fbff', cx, y + 9, 8, 3);
    if (panoramic) {
      box(ctx, '#f2fbff', x + w - 34, y + 12, 12, 3);
    }
  }

  // Distant coastal rooftops silhouette inside window
  if (panoramic) {
    const roofSil = mixColor('#7a95a6', '#1e2736', night);
    const winDot = night > 0.35 ? '#ffd16d' : '#9eb8c7';
    for (let rx = x + 5; rx < x + w - 12; rx += 16) {
      const rh = 7 + ((rx * 3) % 6);
      box(ctx, roofSil, rx, y + h - 3 - rh, 12, rh);
      box(ctx, roofSil, rx + 2, y + h - 5 - rh, 8, 2);
      if (night > 0.35) dot(ctx, winDot, rx + 4, y + h - 6);
    }
  }

  // Glass highlight glint & timber mullions
  dot(ctx, 'rgba(242, 251, 255, 0.35)', x + 5, y + 6);
  dot(ctx, 'rgba(242, 251, 255, 0.25)', x + 6, y + 7);

  if (panoramic) {
    box(ctx, wood, x + Math.floor(w * 0.33), y + 2, 2, h - 4);
    box(ctx, wood, x + Math.floor(w * 0.67), y + 2, 2, h - 4);
  } else {
    box(ctx, wood, x + Math.floor(w / 2) - 1, y + 2, 2, h - 4);
    box(ctx, wood, x + 2, y + Math.floor(h / 2), w - 4, 2);
  }

  // Outer stone/wood window sill
  box(ctx, sill, x - 1, y + h - 1, w + 2, 2);

  if (night < 0.45) {
    ctx.fillStyle = `rgba(242, 251, 255, ${(0.18 * (1 - night * 2)).toFixed(2)})`;
    ctx.beginPath();
    ctx.moveTo(x + 3, y + h);
    ctx.lineTo(x + w - 3, y + h);
    ctx.lineTo(x + w + 14, y + h + 26);
    ctx.lineTo(x + 16, y + h + 26);
    ctx.closePath();
    ctx.fill();
  }
}

function drawPendantLamp(ctx, lx, ceilY, night, spread = 20) {
  box(ctx, '#151c1f', lx, ceilY + 2, 1, 11);
  box(ctx, '#3b4d58', lx - 5, ceilY + 13, 11, 3);
  box(ctx, '#687eaa', lx - 4, ceilY + 14, 9, 1);
  box(ctx, night > 0.25 ? '#ffd16d' : '#f2fbff', lx - 2, ceilY + 16, 5, 2);
  if (night > 0.25) {
    ctx.fillStyle = 'rgba(255, 209, 109, 0.08)';
    ctx.beginPath();
    ctx.moveTo(lx - 4, ceilY + 17);
    ctx.lineTo(lx + 5, ceilY + 17);
    ctx.lineTo(lx + spread, ceilY + 62);
    ctx.lineTo(lx - spread, ceilY + 62);
    ctx.closePath();
    ctx.fill();
  }
}

function drawErgonomicChair(ctx, cx, floorY, night) {
  const frame = mixColor('#293843', '#121920', night);
  const cushion = mixColor('#34576a', '#1e3342', night);
  const cushionHi = mixColor('#4b6071', '#2c4a5e', night);
  contactShadow(ctx, cx - 7, floorY - 1, 14, 2);
  box(ctx, frame, cx - 5, floorY - 2, 10, 2);
  box(ctx, frame, cx - 1, floorY - 8, 2, 6);
  box(ctx, frame, cx - 6, floorY - 10, 12, 3);
  box(ctx, cushionHi, cx - 5, floorY - 11, 10, 2);
  box(ctx, frame, cx - 5, floorY - 24, 10, 14);
  box(ctx, cushion, cx - 4, floorY - 23, 8, 12);
  box(ctx, cushionHi, cx - 3, floorY - 22, 6, 3);
}

function drawDeskAndMonitor(ctx, x, floorY, night, timeMs, accentHex, portraitType) {
  // Ergonomic chair behind/beside left side of desk
  drawErgonomicChair(ctx, x - 9, floorY, night);

  const deskWood = mixColor('#9c6e49', '#543c32', night);
  const deskTop = mixColor('#c4986e', '#6f5042', night);
  const leg = mixColor('#293843', '#151c1f', night);

  // Contact shadows under legs & cable loop
  contactShadow(ctx, x - 20, floorY - 1, 6, 2);
  contactShadow(ctx, x + 15, floorY - 1, 6, 2);
  box(ctx, leg, x - 19, floorY - 14, 3, 14);
  box(ctx, leg, x + 16, floorY - 14, 3, 14);
  box(ctx, '#3b4d58', x - 16, floorY - 6, 32, 1);

  // Trestle desk surface
  box(ctx, deskWood, x - 21, floorY - 15, 42, 3);
  box(ctx, deskTop, x - 22, floorY - 17, 44, 2);

  // Keyboard & mouse on desk
  box(ctx, '#293843', x - 10, floorY - 18, 13, 2);
  box(ctx, '#4b6071', x - 9, floorY - 18, 10, 1);
  dot(ctx, '#a9e9e9', x + 5, floorY - 18);

  // Primary wide monitor
  box(ctx, '#151c1f', x - 16, floorY - 34, 22, 15);
  box(ctx, '#25333d', x - 15, floorY - 33, 20, 12);
  box(ctx, '#4b6071', x - 7, floorY - 19, 4, 2);
  const phase = Math.floor(timeMs / 240);
  for (let line = 0; line < 4; line++) {
    const lw = 5 + ((phase + line * 3) % 11);
    box(ctx, line === 1 ? accentHex : '#8dd1a1', x - 13, floorY - 31 + line * 2, lw, 1);
  }
  if ((Math.floor(timeMs / 400) % 2) === 0) {
    dot(ctx, '#f2fbff', x - 13 + ((phase * 2) % 8), floorY - 23);
  }

  // Secondary vertical/side monitor
  box(ctx, '#151c1f', x + 7, floorY - 33, 11, 14);
  box(ctx, '#21303a', x + 8, floorY - 32, 9, 11);
  box(ctx, '#4b6071', x + 11, floorY - 19, 3, 2);
  if (portraitType === 'codex') {
    box(ctx, '#657bfa', x + 9, floorY - 30, 6, 1);
    box(ctx, '#a9e9e9', x + 9, floorY - 28, 4, 1);
    box(ctx, '#8dd1a1', x + 9, floorY - 25, 7, 1);
  } else if (portraitType === 'claude') {
    box(ctx, '#dc906a', x + 9, floorY - 30, 5, 4);
    box(ctx, '#efb769', x + 9, floorY - 24, 7, 2);
  } else {
    box(ctx, '#8dd1a1', x + 9, floorY - 30, 7, 2);
    box(ctx, '#a9e9e9', x + 9, floorY - 26, 5, 2);
  }

  if (night > 0.25) {
    ctx.fillStyle = 'rgba(169, 233, 233, 0.13)';
    ctx.fillRect(x - 19, floorY - 37, 39, 22);
  }

  // Steaming coffee mug on desk edge
  box(ctx, '#f2fbff', x - 20, floorY - 21, 4, 4);
  box(ctx, '#bd792b', x - 19, floorY - 20, 2, 1);
  const steamTick = Math.floor(timeMs / 350) % 3;
  dot(ctx, '#cfdee5', x - 19 + (steamTick % 2), floorY - 23 - steamTick);

  // Distinct tiny prop per desk
  if (portraitType === 'codex') {
    box(ctx, '#657bfa', x + 15, floorY - 19, 5, 2);
    box(ctx, '#f2fbff', x + 15, floorY - 21, 5, 2);
  } else if (portraitType === 'claude') {
    box(ctx, '#b86545', x + 16, floorY - 20, 4, 3);
    box(ctx, '#8dd1a1', x + 16, floorY - 22, 4, 2);
  } else {
    box(ctx, '#293843', x + 16, floorY - 20, 4, 3);
    box(ctx, '#a9e9e9', x + 15, floorY - 20, 1, 2);
  }

  // Animated Engine Emblem Framed Plaque mounted cleanly on wall above desk
  const frameBorder = portraitType === 'codex'
    ? '#657bfa'
    : portraitType === 'claude'
      ? '#dc906a'
      : '#a9e9e9';
  box(ctx, '#151c1f', x - 15, floorY - 64, 30, 28);
  box(ctx, frameBorder, x - 14, floorY - 63, 28, 26);
  box(ctx, '#1b262f', x - 13, floorY - 62, 26, 24);
  drawAnimatedEngineEmblem(ctx, portraitType, timeMs, x - 12, floorY - 62, 1);
}

function drawPottedFern(ctx, x, floorY, night) {
  const pot = mixColor('#b86545', '#6e3d2b', night);
  const rim = mixColor('#d47f59', '#8a503a', night);
  const darkLeaf = mixColor('#456247', '#2b4734', night);
  const midLeaf = mixColor('#638357', '#426b4e', night);
  const lightLeaf = mixColor('#8dd1a1', '#659c74', night);

  contactShadow(ctx, x - 6, floorY - 1, 12, 2);
  box(ctx, pot, x - 4, floorY - 7, 8, 7);
  box(ctx, rim, x - 5, floorY - 8, 10, 2);
  box(ctx, darkLeaf, x - 6, floorY - 14, 12, 6);
  box(ctx, midLeaf, x - 5, floorY - 16, 10, 5);
  box(ctx, lightLeaf, x - 3, floorY - 18, 6, 3);
  dot(ctx, lightLeaf, x - 7, floorY - 13);
  dot(ctx, lightLeaf, x + 6, floorY - 13);
}

// ---------- Building Scene Renderer ----------

export function renderBuildingFrame(ctx, state, assets, viewBounds = null) {
  const { timeMs, night, agents, visitor, elevator, selectedId, hoveredId, nearStationId } = state;
  const bounds = viewBounds || { left: 0, right: WORLD_W, top: 0, bottom: WORLD_H };

  const bLeft = 50;
  const bWidth = 370;
  const groundY = FLOOR_BASE_Y[1];
  const basementY = FLOOR_BASE_Y[0];
  const seaY = groundY - 98;

  // 1. Infinite Sky, Stars, Moon, Clouds & Distant Ocean
  drawSkyAndHorizon(ctx, bounds, groundY, seaY, timeMs, night, { moonX: 454, moonY: 28 });

  // 2. Continuous Exterior Neighborhood, Coastal Cliff Lighthouse, Lamps & Calcada Portuguesa
  drawOfficeExterior(ctx, bounds, bLeft, bWidth, groundY, seaY, timeMs, night);
  drawCalcadaPortuguesa(ctx, bounds, groundY, night);

  // The promenade ends at the soil line. Keep the basement cutaway inside the foundation.
  const soilY = groundY + 18;
  const soilBottom = Math.max(WORLD_H, bounds.bottom);
  const soilWidth = bounds.right - bounds.left;
  box(ctx, mixColor('#776460', '#211e23', night), bounds.left, soilY, soilWidth, soilBottom - soilY);
  box(ctx, mixColor('#a28b77', '#383039', night), bounds.left, soilY, soilWidth, 3);
  for (let y = soilY + 11; y < soilBottom; y += 14) {
    for (let x = Math.floor(bounds.left / 23) * 23; x < bounds.right; x += 23) {
      const offset = (y + Math.abs(x * 3)) % 13;
      box(ctx, mixColor('#968276', '#302832', night), x + offset, y, 4 + offset % 5, 2);
    }
  }
  box(ctx, mixColor('#4b515d', '#161a23', night), bLeft, soilY, bWidth, basementY - soilY + 18);

  // 3. Building Shell, Masonry Quoins, Roof Tiles, Chimney Smoke, Antenna & BITBUDDIES Sign
  const wallTint = mixColor('#d9e4ea', '#25333d', night);
  const wallTrim = mixColor('#4b6071', '#151c1f', night);
  const slabColor = mixColor('#3b4d58', '#1a242c', night);

  box(ctx, wallTrim, bLeft, 44, bWidth, groundY - 44);
  box(ctx, wallTint, bLeft + 4, 48, bWidth - 8, groundY - 50);

  // Outer downspouts & stone corner quoins
  const quoinCol = mixColor('#687eaa', '#293843', night);
  for (let qy = 54; qy < groundY - 12; qy += 18) {
    box(ctx, quoinCol, bLeft, qy, 3, 9);
    box(ctx, quoinCol, bLeft + bWidth - 3, qy + 6, 3, 9);
  }
  box(ctx, mixColor('#293843', '#0d1418', night), bLeft + 2, 50, 2, groundY - 50);

  // Chimney with animated pixel smoke puffs (left slope)
  const brickCol = mixColor('#9c5a46', '#462a2a', night);
  const brickCap = mixColor('#7a4538', '#2f1d1f', night);
  box(ctx, brickCol, 94, 14, 14, 18);
  box(ctx, brickCap, 92, 12, 18, 3);
  for (let p = 0; p < 3; p++) {
    const cycle = ((timeMs * 0.001 + p * 0.33) % 1);
    const sx = 100 + Math.round(cycle * 9 + Math.sin(cycle * 6) * 2);
    const sy = Math.round(9 - cycle * 14);
    const sz = cycle < 0.4 ? 3 : cycle < 0.75 ? 4 : 2;
    ctx.fillStyle = night > 0.3 ? 'rgba(207, 222, 229, 0.32)' : 'rgba(242, 251, 255, 0.55)';
    ctx.fillRect(sx, sy, sz, sz - 1);
  }

  // Right rooftop telemetry antenna with blinking beacon
  box(ctx, '#293843', 376, 6, 2, 22);
  box(ctx, '#4b6071', 371, 11, 12, 1);
  box(ctx, '#4b6071', 373, 15, 8, 1);
  const beaconOn = (Math.floor(timeMs / 550) % 2) === 0;
  dot(ctx, beaconOn ? '#a9e9e9' : '#3b4d58', 376, 5);

  // Portuguese layered terracotta roof with individual tile clusters
  const roofDark = mixColor('#7a4538', '#331e20', night);
  const roofMid = mixColor('#a5604d', '#4c2f2d', night);
  const roofLight = mixColor('#c47558', '#633c39', night);
  box(ctx, roofDark, bLeft - 8, 42, bWidth + 16, 8);
  box(ctx, roofMid, bLeft + 8, 32, bWidth - 16, 11);
  box(ctx, roofLight, bLeft + 26, 24, bWidth - 52, 9);
  box(ctx, '#151c1f', bLeft + 44, 21, bWidth - 88, 3);
  box(ctx, roofDark, bLeft + 44, 22, bWidth - 88, 2);

  for (let tx = bLeft - 4; tx < bLeft + bWidth + 4; tx += 8) {
    box(ctx, roofLight, tx, 43, 5, 2);
    dot(ctx, '#151c1f', tx + 5, 45);
    if (tx >= bLeft + 10 && tx < bLeft + bWidth - 14) {
      box(ctx, roofLight, tx + 2, 34, 5, 2);
      dot(ctx, roofDark, tx + 7, 36);
    }
    if (tx >= bLeft + 28 && tx < bLeft + bWidth - 32) {
      box(ctx, roofDark, tx + 3, 27, 4, 2);
    }
  }

  // Luminous BITBUDDIES Rooftop Marquee Sign (centered over building x=235)
  const [l0, l1, l2] = getSignFlickerLevels(timeMs, night);
  const signW = 114;
  const signX = 178;
  const signY = 2;
  const signH = 20;
  box(ctx, '#151c1f', signX + 12, signY + signH, 3, 3);
  box(ctx, '#151c1f', signX + signW - 15, signY + signH, 3, 3);
  if (night > 0.3) {
    ctx.fillStyle = 'rgba(169, 233, 233, 0.14)';
    ctx.fillRect(signX - 6, signY - 3, signW + 12, signH + 6);
  }
  box(ctx, '#151c1f', signX, signY, signW, signH);
  box(ctx, '#25333d', signX + 2, signY + 2, signW - 4, signH - 4);
  const bulbCol = (lvl, ice = false) => mixColor('#2d3e4a', ice ? '#a9e9e9' : '#f2fbff', lvl);
  for (let bx = 0; bx < signW - 8; bx += 6) {
    const lvl = bx < 36 ? l0 : bx < 72 ? l1 : l2;
    box(ctx, bulbCol(lvl, bx % 12 === 0), signX + 4 + bx, signY + 2, 3, 1);
    box(ctx, bulbCol(lvl, bx % 12 !== 0), signX + 4 + bx, signY + 17, 3, 1);
  }
  // Micro '01' badge + crisp 2x pixel 'BITBUDDIES' lettering
  drawMicroText(ctx, '01', signX + 8, signY + 5, bulbCol(l0, true), 2, 1);
  drawMicroText(ctx, 'BIT', signX + 28, signY + 5, bulbCol(l0, false), 2, 1);
  drawMicroText(ctx, 'BUD', signX + 52, signY + 5, bulbCol(l1, true), 2, 1);
  drawMicroText(ctx, 'DIES', signX + 76, signY + 5, bulbCol(l2, false), 2, 1);

  // 4. Floor Shells, Azulejos, Baseboards, Floorboards & Strategically Placed Windows
  const floors = OFFICE_FLOORS;
  for (const fl of floors) {
    const fy = FLOOR_BASE_Y[fl];
    const ceilY = fy - 102;
    const roomTint = fl === 0 ? mixColor('#a6b0bd', '#26303b', night)
      : fl === 4 ? mixColor('#cfe0e8', '#202d38', night) : wallTint;
    box(ctx, roomTint, bLeft + 4, ceilY, bWidth - 8, 96);

    // Subtle ceiling drop shadow
    ctx.fillStyle = 'rgba(21, 28, 31, 0.22)';
    ctx.fillRect(bLeft + 4, ceilY, bWidth - 8, 3);

    if (fl === 0) {
      const mortar = mixColor('#8394a3', '#1c2730', night);
      for (let y = ceilY + 8, row = 0; y < fy - 4; y += 11, row++) {
        box(ctx, mortar, bLeft + 4, y, bWidth - 8, 1);
        for (let x = bLeft + 16 + (row % 2) * 12; x < bLeft + bWidth - 4; x += 24) {
          box(ctx, mortar, x, y, 1, 11);
        }
      }
    } else if (fl <= 3) {
      drawAzulejoWainscot(ctx, bLeft + 4, fy - 28, bWidth - 8, 24, night);
      box(ctx, mixColor('#5a4136', '#211917', night), bLeft + 4, fy - 6, bWidth - 8, 2); // wood baseboard
    } else {
      const beam = mixColor('#896141', '#2f2320', night);
      for (let rx = bLeft + 18; rx < bLeft + bWidth - 18; rx += 64) {
        box(ctx, beam, rx, ceilY, 4, 96);
      }
      drawAzulejoWainscot(ctx, bLeft + 4, fy - 18, bWidth - 8, 14, night);
      box(ctx, mixColor('#5a4136', '#211917', night), bLeft + 4, fy - 6, bWidth - 8, 2);
    }

    // Per-floor windows positioned cleanly in gaps between wall fixtures & emblems
    if (fl === 4) {
      drawWindow(ctx, 194, fy - 86, 138, 52, night, timeMs, true);
    } else if (fl === 3) {
      drawWindow(ctx, 122, fy - 78, 30, 40, night, timeMs);
      drawWindow(ctx, 292, fy - 78, 30, 40, night, timeMs + 1400);
      drawWindow(ctx, 386, fy - 78, 26, 40, night, timeMs + 2800);
    } else if (fl === 2) {
      drawWindow(ctx, 158, fy - 78, 40, 42, night, timeMs + 600);
      drawWindow(ctx, 304, fy - 78, 38, 42, night, timeMs + 2000);
    } else if (fl === 1) {
      drawWindow(ctx, 226, fy - 78, 52, 42, night, timeMs + 900);
    }

    // Hanging pendant lamps centered over activity areas
    const lampXs = fl === 3 ? [175, 269, 365] : fl === 4 ? [160, 266] : [182, 314];
    for (const lx of lampXs) {
      drawPendantLamp(ctx, lx, ceilY, night, fl === 3 ? 22 : 20);
    }

    drawPineFloorboards(ctx, bLeft + 4, fy - 4, bWidth - 8, 8, night);
    box(ctx, slabColor, bLeft, fy + 4, bWidth, 14);
    box(ctx, '#151c1f', bLeft, fy + 4, bWidth, 2);

    // Crisp floor plaque beside elevator shaft (P4..P0)
    box(ctx, '#151c1f', 97, fy - 52, 13, 9);
    box(ctx, '#293843', 98, fy - 51, 11, 7);
    drawMicroText(ctx, `P${fl}`, 99, fy - 50, '#a9e9e9', 1, 1);
  }

  // --- PISO 4 (y = 148): Miradouro · Turno da Noite + Oscilloscope + Sala de Revisão CRT + Quadro da Sala de Planeamento ---
  {
    const fy = FLOOR_BASE_Y[4];

    // Animated 01 BitBuddies Showcase Pedestal
    contactShadow(ctx, 105, fy - 1, 38, 2);
    box(ctx, '#3b4d58', 106, fy - 6, 36, 6);
    box(ctx, '#a9e9e9', 108, fy - 7, 32, 1);
    if (assets.brandFrames) {
      let acc = 0;
      const t = timeMs % 3120;
      let fIdx = 0;
      for (let i = 0; i < BRAND_FRAME_DURATIONS.length; i++) {
        acc += BRAND_FRAME_DURATIONS[i];
        if (t < acc) { fIdx = i; break; }
      }
      ctx.drawImage(assets.brandFrames, fIdx * 32, 0, 32, 32, 108, 110, 32, 32);
    }

    // Electronics workbench with CRT Oscilloscope, Architect Lamp & Glowing Test PCB
    contactShadow(ctx, 145, fy - 1, 68, 2);
    box(ctx, '#293843', 146, fy - 16, 3, 16);
    box(ctx, '#293843', 208, fy - 16, 3, 16);
    box(ctx, '#4b6071', 149, fy - 7, 59, 3);
    box(ctx, '#bd792b', 154, fy - 11, 10, 4); // component box
    box(ctx, '#34576a', 167, fy - 11, 12, 4);
    box(ctx, '#896141', 144, fy - 18, 68, 3);
    box(ctx, '#a57750', 144, fy - 19, 68, 1);

    // Oscilloscope CRT
    box(ctx, '#151c1f', 148, fy - 34, 24, 15);
    box(ctx, '#25333d', 150, fy - 32, 20, 11);
    for (let sx = 0; sx < 18; sx++) {
      const sy = Math.round(Math.sin(sx * 0.55 + timeMs * 0.008) * 3);
      dot(ctx, '#a9e9e9', 151 + sx, fy - 27 + sy);
    }
    dot(ctx, '#8dd1a1', 168, fy - 21);
    dot(ctx, '#ffd16d', 165, fy - 21);

    // Architect articulated desk lamp + test PCB sparks (homage to turno-da-noite)
    box(ctx, '#293843', 178, fy - 21, 5, 2);
    box(ctx, '#4b6071', 179, fy - 31, 2, 10);
    box(ctx, '#4b6071', 180, fy - 32, 8, 2);
    box(ctx, '#ffd16d', 186, fy - 30, 4, 2);
    box(ctx, '#2b5248', 188, fy - 22, 16, 3);
    box(ctx, '#8dd1a1', 191, fy - 23, 10, 1);
    const sparkBeat = Math.floor(timeMs / 240) % 4;
    if (sparkBeat < 3) {
      dot(ctx, '#ffd16d', 194 + sparkBeat, fy - 26 - sparkBeat);
      dot(ctx, '#fff5e8', 197 - sparkBeat, fy - 28);
    }

    // Woven geometric pixel rug
    box(ctx, '#4b6071', 222, fy - 3, 82, 3);
    box(ctx, '#bd792b', 226, fy - 2, 74, 1);
    for (let rx = 230; rx < 296; rx += 8) {
      dot(ctx, '#a9e9e9', rx, fy - 2);
    }

    // Sala de Revisão CRT Workstation + Mini PC Tower (x = 238..302)
    contactShadow(ctx, 239, fy - 1, 50, 2);
    box(ctx, '#5a4136', 240, fy - 15, 46, 15);
    box(ctx, '#896141', 238, fy - 17, 50, 3);
    box(ctx, '#a57750', 238, fy - 17, 50, 1);

    // CRT Monitor Stand & Housing (Sala de Revisão: Antes / Depois + Nova Entrega)
    box(ctx, '#293843', 259, fy - 19, 6, 2);
    box(ctx, '#151c1f', 246, fy - 37, 32, 19);
    box(ctx, '#4b6071', 247, fy - 36, 30, 1);
    box(ctx, '#293843', 247, fy - 35, 30, 16);
    box(ctx, '#142330', 249, fy - 34, 26, 13);

    // Mini Antes / Depois split screen inside CRT
    box(ctx, '#1d3140', 250, fy - 33, 11, 11);
    box(ctx, '#687eaa', 251, fy - 32, 9, 2);
    box(ctx, '#4b6071', 251, fy - 29, 7, 2);
    box(ctx, '#efb769', 251, fy - 25, 5, 2);

    box(ctx, '#91b3c1', 262, fy - 33, 1, 11); // split divider

    box(ctx, '#203a49', 264, fy - 33, 10, 11);
    box(ctx, '#a9e9e9', 265, fy - 32, 8, 2);
    box(ctx, '#8dd1a1', 265, fy - 29, 8, 3);
    box(ctx, '#f2fbff', 265, fy - 25, 6, 2);

    // Subtle CRT scanline sweep
    const crtScan = Math.floor(timeMs / 280) % 5;
    ctx.fillStyle = 'rgba(169, 233, 233, 0.16)';
    ctx.fillRect(249, fy - 33 + crtScan * 2, 26, 1);

    // Bezel status LED & New Delivery badge on top-right corner
    const reviewed = Boolean(state.reviewMarked);
    dot(ctx, reviewed ? '#8dd1a1' : '#d78a56', 274, fy - 19);
    const badgePulse = (Math.floor(timeMs / 420) % 2) === 0;
    box(ctx, '#151c1f', 273, fy - 40, 7, 7);
    if (reviewed) {
      box(ctx, '#2b5248', 274, fy - 39, 5, 5);
      box(ctx, '#8dd1a1', 275, fy - 37, 3, 2);
      dot(ctx, '#f2fbff', 277, fy - 38);
    } else {
      box(ctx, badgePulse ? '#ffd16d' : '#a9e9e9', 274, fy - 39, 5, 5);
      dot(ctx, '#151c1f', 276, fy - 38);
      dot(ctx, '#151c1f', 276, fy - 37);
      dot(ctx, '#151c1f', 276, fy - 35);
      if (night > 0.25 && badgePulse) {
        ctx.fillStyle = 'rgba(255, 209, 109, 0.22)';
        ctx.fillRect(271, fy - 42, 11, 11);
      }
    }

    if (night > 0.25) {
      ctx.fillStyle = 'rgba(169, 233, 233, 0.10)';
      ctx.fillRect(246, fy - 37, 32, 20);
    }

    box(ctx, '#f2fbff', 281, fy - 21, 4, 4); // coffee mug
    // Mini PC Tower on floor
    contactShadow(ctx, 290, fy - 1, 12, 2);
    box(ctx, '#151c1f', 291, fy - 15, 10, 15);
    box(ctx, '#293843', 292, fy - 14, 8, 13);
    dot(ctx, reviewed ? '#8dd1a1' : '#a9e9e9', 294, fy - 12);

    // Tall Bookshelf / Component Rack (x = 308..334)
    contactShadow(ctx, 307, fy - 1, 28, 2);
    box(ctx, '#5a4136', 308, fy - 42, 26, 42);
    box(ctx, '#3b2b25', 310, fy - 40, 22, 38);
    for (const sy of [fy - 32, fy - 20, fy - 9]) {
      box(ctx, '#896141', 310, sy, 22, 2);
    }
    // Pixel books & boxes on shelves
    box(ctx, '#c6595b', 312, fy - 39, 3, 7);
    box(ctx, '#a9e9e9', 315, fy - 38, 3, 6);
    box(ctx, '#ffd16d', 319, fy - 39, 4, 7);
    box(ctx, '#687eaa', 325, fy - 37, 4, 5);
    box(ctx, '#8dd1a1', 312, fy - 27, 5, 7);
    box(ctx, '#bd792b', 320, fy - 26, 9, 6);
    box(ctx, '#4b6071', 313, fy - 16, 15, 7);

    // Quadro da Sala de Planeamento (right solid wall x = 342..394, sticky notes organized by sections)
    box(ctx, '#151c1f', 342, fy - 62, 52, 36);
    box(ctx, '#345b73', 343, fy - 61, 50, 34);
    box(ctx, '#708e9e', 343, fy - 61, 50, 1);
    box(ctx, '#1b3c53', 343, fy - 28, 50, 1);
    const boardPaper = mixColor('#e2cda5', '#cbb183', night);
    const boardRule = mixColor('#ac936e', '#8b7454', night);
    box(ctx, boardPaper, 345, fy - 59, 46, 29);

    // Left section sidebar inside the planning board
    box(ctx, boardRule, 354, fy - 59, 1, 29);
    box(ctx, '#285d52', 347, fy - 57, 6, 3);
    dot(ctx, '#a9e9e9', 348, fy - 56);
    box(ctx, '#8ea685', 347, fy - 52, 6, 3);
    box(ctx, '#82a6b8', 347, fy - 47, 6, 3);

    // Subtle dot grid & section lane divider
    for (let gy = fy - 56; gy < fy - 32; gy += 6) {
      for (let gx = 358; gx < 389; gx += 6) {
        dot(ctx, boardRule, gx, gy);
      }
    }
    box(ctx, '#73909a', 357, fy - 57, 13, 2);
    box(ctx, '#73909a', 374, fy - 57, 14, 2);

    // Post-its in BitBuddies paper colors (amarelo, verde, azul Gelo, rosa)
    box(ctx, '#f7de8e', 357, fy - 53, 14, 9);
    box(ctx, '#bd9b47', 357, fy - 44, 14, 1);
    box(ctx, '#5a4136', 359, fy - 51, 9, 1);
    box(ctx, '#5a4136', 359, fy - 48, 7, 1);

    box(ctx, '#d0e3c9', 374, fy - 52, 14, 9);
    box(ctx, '#8ea685', 374, fy - 43, 14, 1);
    box(ctx, '#263f3a', 376, fy - 50, 9, 1);
    box(ctx, '#263f3a', 376, fy - 47, 8, 1);

    box(ctx, '#c9e0eb', 358, fy - 41, 13, 9);
    box(ctx, '#82a6b8', 358, fy - 32, 13, 1);
    box(ctx, '#21506c', 360, fy - 39, 8, 1);
    box(ctx, '#21506c', 360, fy - 36, 6, 1);

    box(ctx, '#f1d2c8', 374, fy - 40, 14, 8);
    box(ctx, '#be9181', 374, fy - 32, 14, 1);
    box(ctx, '#5a4136', 376, fy - 38, 9, 1);
    box(ctx, '#5a4136', 376, fy - 35, 7, 1);

    // Marker tray at bottom of Planning Board
    box(ctx, '#91a5af', 345, fy - 29, 46, 2);
    box(ctx, '#b78946', 366, fy - 29, 5, 1);
    box(ctx, '#3a647a', 374, fy - 29, 5, 1);
    box(ctx, '#976653', 382, fy - 29, 5, 1);

    drawPottedFern(ctx, 400, fy, night);
  }

  // --- PISO 3 (y = 268): Sala de Operações (3 Engines + Flowchart Whiteboard + Shelf + Semaphore) ---
  {
    const fy = FLOOR_BASE_Y[3];

    // Live Agent Status Semaphore
    const waitingCount = agents.filter((a) => a.status === 'waiting').length;
    box(ctx, '#151c1f', 105, fy - 64, 13, 25);
    box(ctx, '#293843', 106, fy - 63, 11, 23);
    box(ctx, waitingCount > 0 ? '#f19595' : '#3b4d58', 108, fy - 60, 7, 5);
    box(ctx, '#efb769', 108, fy - 53, 7, 5);
    box(ctx, waitingCount === 0 ? '#8dd1a1' : '#3b4d58', 108, fy - 46, 7, 5);

    // Flowchart Whiteboard between Codex & Claude (on solid wall x = 198..244)
    box(ctx, '#3b4d58', 198, fy - 76, 46, 32);
    box(ctx, mixColor('#f2fbff', '#cfdee5', night), 200, fy - 74, 42, 28);
    box(ctx, '#4b6071', 202, fy - 44, 38, 2); // marker tray
    box(ctx, '#c6595b', 206, fy - 45, 4, 1);
    box(ctx, '#657bfa', 214, fy - 45, 4, 1);
    // Flowchart boxes & connectors
    box(ctx, '#657bfa', 204, fy - 70, 9, 5);
    box(ctx, '#4b6071', 213, fy - 68, 4, 1);
    box(ctx, '#dc906a', 217, fy - 70, 9, 5);
    box(ctx, '#4b6071', 226, fy - 68, 4, 1);
    box(ctx, '#54b881', 230, fy - 70, 9, 5);
    box(ctx, '#a9e9e9', 214, fy - 61, 14, 6);
    dot(ctx, '#151c1f', 221, fy - 64);
    dot(ctx, '#151c1f', 221, fy - 63);

    // Wall Shelf with books & trailing plant (between Window 2 and Antigravity plaque)
    box(ctx, '#896141', 326, fy - 54, 20, 3);
    box(ctx, '#c6595b', 328, fy - 60, 3, 6);
    box(ctx, '#ffd16d', 331, fy - 59, 3, 5);
    box(ctx, '#a9e9e9', 334, fy - 61, 3, 7);
    box(ctx, '#b86545', 339, fy - 59, 5, 5);
    box(ctx, '#8dd1a1', 338, fy - 62, 6, 3);
    dot(ctx, '#638357', 343, fy - 54);
    dot(ctx, '#8dd1a1', 344, fy - 51);

    drawPottedFern(ctx, 402, fy, night);

    // 3 Workstations (Codex, Claude Code, Antigravity CLI)
    drawDeskAndMonitor(ctx, 176, fy, night, timeMs, '#a9e9e9', 'codex');
    drawDeskAndMonitor(ctx, 270, fy, night, timeMs + 300, '#efb769', 'claude');
    drawDeskAndMonitor(ctx, 364, fy, night, timeMs + 600, '#8dd1a1', 'antigravity');
  }

  // --- FLOOR 2: Chat Center, O Meu Dia & Diário de Bordo + Telemóvel ---
  {
    const fy = FLOOR_BASE_Y[2];

    // Left: chat board, session folders and monitor
    box(ctx, '#151c1f', 112, fy - 72, 38, 22);
    box(ctx, '#25333d', 114, fy - 70, 34, 18);
    drawMicroText(ctx, 'CHATS', 117, fy - 67, '#a9e9e9', 1, 1);
    box(ctx, '#a9e9e9', 117, fy - 59, 8, 4);
    box(ctx, '#8dd1a1', 127, fy - 59, 8, 4);
    box(ctx, '#ffd16d', 137, fy - 59, 8, 4);

    contactShadow(ctx, 110, fy - 1, 46, 2);
    box(ctx, '#293843', 112, fy - 34, 42, 34);
    box(ctx, '#3b4d58', 114, fy - 32, 38, 13);
    // Colored hanging folders (`bitbuddies`, `quinas`, `docs`)
    box(ctx, '#a9e9e9', 116, fy - 30, 10, 9);
    box(ctx, '#f2fbff', 116, fy - 31, 4, 1);
    box(ctx, '#8dd1a1', 128, fy - 30, 10, 9);
    box(ctx, '#f2fbff', 128, fy - 31, 4, 1);
    box(ctx, '#ffd16d', 140, fy - 30, 10, 9);
    box(ctx, '#f2fbff', 140, fy - 31, 4, 1);
    box(ctx, '#4b6071', 114, fy - 17, 38, 7);
    box(ctx, '#4b6071', 114, fy - 8, 38, 7);
    box(ctx, '#ffd16d', 130, fy - 14, 6, 1);
    box(ctx, '#ffd16d', 130, fy - 5, 6, 1);

    // Compact Project Hub Monitor + 3 Engine LEDs
    contactShadow(ctx, 158, fy - 1, 34, 2);
    box(ctx, '#896141', 158, fy - 14, 34, 14);
    box(ctx, '#151c1f', 162, fy - 32, 26, 18);
    box(ctx, '#25333d', 164, fy - 30, 22, 13);
    box(ctx, '#a9e9e9', 166, fy - 28, 12, 2);
    box(ctx, '#8dd1a1', 168, fy - 24, 10, 2);
    box(ctx, '#efb769', 168, fy - 20, 8, 2);
    // 3 Engine status LEDs on top of monitor bezel
    const ledBeat = Math.floor(timeMs / 400) % 3;
    dot(ctx, ledBeat === 0 ? '#a9e9e9' : '#657bfa', 168, fy - 31);
    dot(ctx, ledBeat === 1 ? '#ffd16d' : '#dc906a', 174, fy - 31);
    dot(ctx, ledBeat === 2 ? '#f2fbff' : '#a9e9e9', 180, fy - 31);

    // Center: Large Wall Screen "O meu dia" with Animated Hourly Activity Bar Chart + Spot Lamp
    box(ctx, '#151c1f', 257, fy - 88, 6, 3);
    box(ctx, '#4b6071', 255, fy - 85, 10, 3);
    box(ctx, night > 0.25 ? '#ffd16d' : '#f2fbff', 257, fy - 82, 6, 2);
    if (night > 0.25) {
      ctx.fillStyle = 'rgba(255, 209, 109, 0.08)';
      ctx.beginPath();
      ctx.moveTo(255, fy - 80);
      ctx.lineTo(265, fy - 80);
      ctx.lineTo(298, fy - 24);
      ctx.lineTo(220, fy - 24);
      ctx.closePath();
      ctx.fill();
    }

    box(ctx, '#151c1f', 220, fy - 74, 78, 50);
    box(ctx, '#25333d', 222, fy - 72, 74, 46);
    // 10-segment animated quota bar at top of screen
    const segFill = 4 + (Math.floor(timeMs / 550) % 6);
    for (let s = 0; s < 10; s++) {
      box(ctx, s < segFill ? '#a9e9e9' : '#3b4d58', 226 + s * 6, fy - 68, 5, 4);
    }
    // 8 animated hourly bar columns matching O meu dia states
    const baseHeights = [10, 16, 22, 14, 24, 18, 12, 20];
    const barColors = ['#8dd1a1', '#8dd1a1', '#a9e9e9', '#efb769', '#8dd1a1', '#a9e9e9', '#f19595', '#8dd1a1'];
    for (let b = 0; b < baseHeights.length; b++) {
      const pulseH = Math.round(Math.sin(timeMs * 0.002 + b * 0.9) * 2);
      const bh = Math.max(4, baseHeights[b] + pulseH);
      const bx = 226 + b * 8;
      box(ctx, barColors[b], bx, fy - 30 - bh, 6, bh);
      if (bh > 8) box(ctx, '#f2fbff', bx, fy - 30 - bh, 6, 1);
    }
    box(ctx, '#4b6071', 225, fy - 29, 68, 1);

    contactShadow(ctx, 242, fy - 1, 34, 2);
    box(ctx, '#4b6071', 244, fy - 18, 30, 18);
    box(ctx, '#293843', 247, fy - 14, 24, 12);

    // Right: Reel-to-Reel Diário de Bordo (500 eventos) + Smartphone Dock (Telemóvel)
    contactShadow(ctx, 344, fy - 1, 34, 2);
    box(ctx, '#3b4d58', 346, fy - 28, 32, 28);
    box(ctx, '#151c1f', 348, fy - 48, 28, 22);
    box(ctx, '#25333d', 350, fy - 46, 24, 18);
    // Two rotating silver/ice reels
    for (const [rx, dir] of [[355, 1], [369, -1]]) {
      box(ctx, '#cfdee5', rx - 4, fy - 43, 8, 8);
      box(ctx, '#4b6071', rx - 2, fy - 41, 4, 4);
      const ang = timeMs * 0.006 * dir;
      dot(ctx, '#151c1f', rx + Math.round(Math.cos(ang) * 2.5), fy - 39 + Math.round(Math.sin(ang) * 2.5));
      dot(ctx, '#151c1f', rx - Math.round(Math.cos(ang) * 2.5), fy - 39 - Math.round(Math.sin(ang) * 2.5));
    }
    // Event paper tape & VU status LED
    box(ctx, '#f2fbff', 354, fy - 25, 16, 12);
    box(ctx, '#4b6071', 356, fy - 22, 12, 1);
    box(ctx, '#a9e9e9', 356, fy - 19, 9, 1);
    box(ctx, '#8dd1a1', 356, fy - 16, 11, 1);
    dot(ctx, (Math.floor(timeMs / 300) % 2) === 0 ? '#8dd1a1' : '#efb769', 362, fy - 32);

    // Smartphone Charging Dock (Telemóvel)
    contactShadow(ctx, 382, fy - 1, 20, 2);
    box(ctx, '#5a4136', 384, fy - 12, 16, 12);
    box(ctx, '#293843', 387, fy - 15, 10, 3);
    box(ctx, '#151c1f', 388, fy - 29, 8, 14);
    box(ctx, '#a9e9e9', 389, fy - 27, 6, 10);
    box(ctx, '#25333d', 390, fy - 25, 4, 5);
    dot(ctx, '#8dd1a1', 392, fy - 22);
    dot(ctx, '#8dd1a1', 395, fy - 14);
  }

  // --- PISO 1 (y = 508): Receção acolhedora, Lounge & Porta Envidraçada para o Circuit ---
  {
    const fy = FLOOR_BASE_Y[1];

    // Framed BitBuddies Circuit Street Map on reception wall
    box(ctx, '#5a4136', 136, fy - 74, 46, 32);
    box(ctx, '#25333d', 138, fy - 72, 42, 28);
    box(ctx, '#8ebacb', 140, fy - 70, 38, 12);
    box(ctx, '#4b6071', 142, fy - 66, 8, 8);
    box(ctx, '#4b6071', 152, fy - 66, 8, 8);
    box(ctx, '#a9e9e9', 162, fy - 66, 6, 8);
    box(ctx, '#4b6071', 170, fy - 66, 6, 8);
    box(ctx, '#d4dbdf', 140, fy - 58, 38, 6);
    box(ctx, '#4f8fa3', 140, fy - 52, 38, 6);
    dot(ctx, '#ffd16d', 165, fy - 68);

    // Welcome Rug `01` on pine floor
    box(ctx, '#34576a', 134, fy - 3, 56, 3);
    box(ctx, '#a9e9e9', 138, fy - 2, 48, 1);

    // Paneled Reclaimed-Wood Reception Counter + Monitor + Warm Table Lamp
    contactShadow(ctx, 120, fy - 1, 86, 2);
    box(ctx, '#735344', 122, fy - 20, 82, 20);
    box(ctx, '#a57750', 120, fy - 23, 86, 4);
    box(ctx, '#c89c72', 121, fy - 23, 84, 1);
    for (const px of [126, 152, 178]) {
      box(ctx, '#5a4136', px, fy - 16, 20, 12);
      box(ctx, '#896141', px + 2, fy - 14, 16, 8);
    }

    // Reception Monitor
    box(ctx, '#151c1f', 134, fy - 36, 20, 13);
    box(ctx, '#25333d', 136, fy - 34, 16, 9);
    drawMicroText(ctx, '01', 140, fy - 32, '#a9e9e9', 1, 1);

    // Warm Banker's / Table Lamp
    box(ctx, '#bd792b', 184, fy - 26, 6, 3);
    box(ctx, '#bd792b', 186, fy - 33, 2, 7);
    box(ctx, '#4d9465', 182, fy - 36, 10, 4);
    box(ctx, '#ffd16d', 184, fy - 32, 6, 2);
    if (night > 0.25) {
      ctx.fillStyle = 'rgba(255, 209, 109, 0.14)';
      ctx.fillRect(174, fy - 40, 26, 18);
    }

    // Waiting Lounge: Sofa with Cushions + Side Table w/ Plant + Floor Fern
    contactShadow(ctx, 224, fy - 1, 50, 2);
    box(ctx, '#5a4136', 226, fy - 6, 3, 6);
    box(ctx, '#5a4136', 269, fy - 6, 3, 6);
    box(ctx, '#2e404e', 224, fy - 18, 50, 13);
    box(ctx, '#34576a', 228, fy - 17, 42, 7);
    box(ctx, '#4b6071', 228, fy - 10, 42, 5);
    // Throw cushions
    box(ctx, '#ffd16d', 231, fy - 15, 6, 6);
    box(ctx, '#a9e9e9', 261, fy - 15, 6, 6);

    // Side table & small plant
    contactShadow(ctx, 279, fy - 1, 22, 2);
    box(ctx, '#896141', 280, fy - 11, 20, 2);
    box(ctx, '#5a4136', 282, fy - 9, 2, 9);
    box(ctx, '#5a4136', 296, fy - 9, 2, 9);
    box(ctx, '#b86545', 287, fy - 15, 6, 4);
    box(ctx, '#8dd1a1', 286, fy - 18, 8, 3);

    drawPottedFern(ctx, 314, fy, night);

    // Luminous Portal Door & Animated "CIRCUIT ->" Marquee Sign
    const doorX = 350;
    box(ctx, '#151c1f', doorX - 2, fy - 76, 52, 14);
    box(ctx, '#25333d', doorX, fy - 74, 48, 10);
    drawMicroText(ctx, 'CIRCUIT', doorX + 3, fy - 71, '#a9e9e9', 1, 1);
    const arrowBob = Math.floor(Math.sin(timeMs * 0.006) * 2);
    drawMicroText(ctx, '>', doorX + 39 + arrowBob, fy - 71, '#ffd16d', 1, 1);

    box(ctx, '#151c1f', doorX, fy - 58, 48, 58);
    box(ctx, '#a9e9e9', doorX + 2, fy - 56, 44, 56);
    box(ctx, mixColor('#89bfd2', '#173342', night), doorX + 4, fy - 54, 40, 54);
    // Mullions & Circuit silhouette visible through glass door
    box(ctx, '#34576a', doorX + 23, fy - 54, 2, 54);
    box(ctx, '#34576a', doorX + 4, fy - 30, 40, 2);
    box(ctx, '#a9e9e9', doorX + 14 + arrowBob, fy - 24, 14, 3);
    box(ctx, '#f2fbff', doorX + 26 + arrowBob, fy - 26, 3, 7);
    if (night > 0.25) {
      ctx.fillStyle = 'rgba(169, 233, 233, 0.14)';
      ctx.fillRect(doorX - 4, fy - 62, 56, 62);
    }
  }

  // Basement stations: quick-start terminal and a reference shelf.
  drawDeskAndMonitor(ctx, 180, basementY, night, timeMs, '#a9e9e9', 'codex');
  box(ctx, '#151c1f', 292, basementY - 43, 56, 43);
  box(ctx, '#3b4d58', 295, basementY - 40, 50, 37);
  for (const y of [basementY - 33, basementY - 17]) {
    box(ctx, '#212d38', 298, y - 5, 44, 13);
    for (let i = 0; i < 7; i++) {
      const h = 7 + (i * 3) % 5;
      box(ctx, ['#687eaa', '#d2a374', '#a9e9e9'][i % 3], 300 + i * 6, y + 6 - h, 4, h);
    }
    box(ctx, '#4b6071', 296, y + 6, 48, 2);
  }

  // 6. Working Pixel Elevator Shaft
  {
    const shaftX = ELEVATOR_X - 18;
    const shaftW = 36;
    box(ctx, '#151c1f', shaftX, 52, shaftW, basementY - 50);
    box(ctx, '#1f2b33', shaftX + 2, 54, shaftW - 4, basementY - 52);
    box(ctx, '#3b4d58', shaftX + 5, 56, 2, basementY - 56);
    box(ctx, '#3b4d58', shaftX + shaftW - 7, 56, 2, basementY - 56);
    box(ctx, '#687eaa', ELEVATOR_X, 56, 1, Math.max(0, elevator.y - 44 - 56));

    for (const fl of floors) {
      const fy = FLOOR_BASE_Y[fl];
      const active = Math.round(elevator.floor) === fl;
      box(ctx, '#151c1f', shaftX + shaftW + 2, fy - 36, 7, 9);
      box(ctx, active ? '#a9e9e9' : '#4b6071', shaftX + shaftW + 3, fy - 35, 5, 7);
    }

    const cabY = Math.round(elevator.y) - 44;
    box(ctx, '#4b6071', shaftX + 3, cabY, shaftW - 6, 44);
    box(ctx, '#293843', shaftX + 5, cabY + 3, shaftW - 10, 38);
    box(ctx, '#ffd16d', shaftX + 9, cabY + 4, shaftW - 18, 2);

    if (visitor.inElevator && assets.visitorAtlas) {
      const col = visitor.moving ? 2 + (Math.floor(timeMs / 96) % 8) : (Math.floor(timeMs / 600) % 7 === 0 ? 1 : 0);
      drawCharacterSprite(ctx, assets.visitorAtlas, 0, 'sul', col, ELEVATOR_X, elevator.y);
    }

    const doorW = Math.round(((shaftW - 10) / 2) * (1 - elevator.doorOpen));
    if (doorW > 0) {
      box(ctx, '#34576a', shaftX + 5, cabY + 3, doorW, 38);
      box(ctx, '#34576a', shaftX + shaftW - 5 - doorW, cabY + 3, doorW, 38);
      box(ctx, '#a9e9e9', shaftX + 5 + doorW - 1, cabY + 14, 1, 10);
      box(ctx, '#a9e9e9', shaftX + shaftW - 5 - doorW, cabY + 14, 1, 10);
    }
  }

  // 7. Highlighted Near Station Halo
  if (nearStationId) {
    const st = state.stations.find((s) => s.id === nearStationId);
    if (st) {
      const sy = FLOOR_BASE_Y[st.floor];
      const pulse = 0.4 + 0.3 * Math.sin(timeMs * 0.008);
      ctx.fillStyle = `rgba(169, 233, 233, ${pulse.toFixed(2)})`;
      ctx.fillRect(st.x - 18, sy - 4, 36, 3);
    }
  }

  // 8. Draw Agents + Visitor Y-sorted
  const actors = [];
  for (const ag of agents) {
    actors.push({
      kind: 'agent',
      id: ag.id,
      x: ag.x,
      y: FLOOR_BASE_Y[ag.floor],
      dir: ag.dir,
      castIndex: ag.castIndex,
      working: ag.status === 'working',
      ag,
    });
  }
  if (!visitor.inElevator) {
    actors.push({
      kind: 'visitor',
      id: 'visitor',
      x: visitor.x,
      y: FLOOR_BASE_Y[visitor.floor],
      dir: visitor.dir,
      moving: visitor.moving,
    });
  }
  actors.sort((a, b) => a.y - b.y || a.x - b.x);

  for (const actor of actors) {
    ctx.fillStyle = 'rgba(21, 28, 31, 0.38)';
    ctx.fillRect(Math.round(actor.x - 6), Math.round(actor.y - 1), 12, 3);

    if (actor.kind === 'agent' && assets.castAtlas) {
      const ag = actor.ag;
      let col = 0;
      if (ag.status === 'working') {
        col = ag.walking ? 2 + (Math.floor(timeMs / 96) % 8) : (Math.floor(timeMs / 420) % 2);
      } else {
        col = Math.floor(timeMs / 700) % 6 === 0 ? 1 : 0;
      }
      drawCharacterSprite(ctx, assets.castAtlas, actor.castIndex * 4, actor.dir, col, actor.x, actor.y);

      if (ag.status === 'working') {
        const sparkIdx = Math.floor(timeMs / 180) % 4;
        dot(ctx, '#a9e9e9', actor.x - 8 + sparkIdx * 4, actor.y - 24 - (sparkIdx % 2));
      }

      if (ag.reaction && timeMs < ag.reactionUntil) {
        const rArt = REACTION_SPRITES[ag.reaction];
        if (rArt) {
          const lift = Math.round(Math.sin(((ag.reactionUntil - timeMs) / 1400) * Math.PI) * 5);
          drawPixelMatrix(ctx, rArt.frames[0], rArt.colors, actor.x - 8, actor.y - 50 - lift, 1);
        }
      }
    } else if (actor.kind === 'visitor' && assets.visitorAtlas) {
      const col = actor.moving
        ? 2 + (Math.floor(timeMs / 96) % 8)
        : (Math.floor(timeMs / 650) % 7 === 0 ? 1 : 0);
      drawCharacterSprite(ctx, assets.visitorAtlas, 0, actor.dir, col, actor.x, actor.y);
    }
  }
}

// ---------- BitBuddies Circuit Street Renderer (Edge-to-Edge Extended) ----------

function drawCircuitArchFacade(ctx, cx, hy, hw, hh, kind, isHighlighted, night, brandIcon) {
  const hx = cx - Math.floor(hw / 2);
  const stoneWall = mixColor('#d8d2c7', '#2b3844', night);
  const stoneTrim = mixColor('#6f787e', '#1a232b', night);
  const roofCol = mixColor('#8997a1', '#222d37', night);
  const archGlass = mixColor('#4a7284', '#162936', night);

  const isOwn = kind === 'own';
  const isOff = kind === 'offline';

  // Stone viaduct parapet + railing
  box(ctx, roofCol, hx - 2, hy - 12, hw + 4, 12);
  box(ctx, stoneTrim, hx - 2, hy - 14, hw + 4, 2);
  box(ctx, stoneTrim, hx, hy, hw, hh);
  box(ctx, isOff ? mixColor('#9aa3ab', '#1e2730', night) : stoneWall, hx + 2, hy + 2, hw - 4, hh - 4);

  // Arched transom glass above shopfront
  box(ctx, stoneTrim, hx + 8, hy + 4, hw - 16, 12);
  box(ctx, archGlass, hx + 10, hy + 6, hw - 20, 10);
  box(ctx, stoneTrim, cx - 1, hy + 6, 2, 10);

  // Windows
  const wGlow = isOff ? '#1d2730' : (night > 0.35 ? '#ffd16d' : '#7ba6b8');
  box(ctx, '#151c1f', hx + 10, hy + 22, 14, 18);
  box(ctx, wGlow, hx + 12, hy + 24, 10, 14);
  box(ctx, '#151c1f', hx + hw - 24, hy + 22, 14, 18);
  box(ctx, wGlow, hx + hw - 22, hy + 24, 10, 14);

  // Door & porch step
  const doorCol = isOwn ? '#a9e9e9' : isOff ? '#293843' : kind === 'quiet' ? '#4b6071' : '#57929c';
  box(ctx, stoneTrim, cx - 14, hy + 38, 28, 40);
  box(ctx, '#151c1f', cx - 11, hy + 42, 22, 36);
  box(ctx, doorCol, cx - 9, hy + 44, 18, 34);
  box(ctx, '#cfdee5', cx - 13, hy + 77, 26, 2);

  if (isOwn && brandIcon) {
    ctx.drawImage(brandIcon, cx - 8, hy + 20, 16, 16);
  }
  if (isHighlighted) {
    box(ctx, '#a9e9e9', cx - 13, hy + 39, 26, 2);
  }
}

export function renderCircuitFrame(ctx, state, assets, viewBounds = null) {
  const { timeMs, night, visitor, hoveredHouseId, nearHouseId, selectedHouseId } = state;
  const bounds = viewBounds || { left: 0, right: CIRCUIT_W, top: 0, bottom: CIRCUIT_H };
  const left = Math.floor(bounds.left);
  const right = Math.ceil(bounds.right);
  const bottom = Math.ceil(Math.max(CIRCUIT_H, bounds.bottom));
  const fullW = right - left;

  const streetHorizonY = 170;

  // 1. Continuous sky, stars/moon/clouds
  drawSkyAndHorizon(ctx, bounds, streetHorizonY, streetHorizonY, timeMs, night, { moonX: 432, moonY: 18 });

  // Distant iron rail parapet along back wall between buildings
  const wallBack = mixColor('#95a5af', '#1c262e', night);
  box(ctx, wallBack, left, 144, fullW, 26);
  box(ctx, mixColor('#687eaa', '#293843', night), left, 142, fullW, 2);

  // 2. Neighboring quiet viaduct arches extending left (< 68) and right (> 452)
  const archStep = 104;
  for (let ax = 108 - archStep; ax > left - 80; ax -= archStep) {
    drawCircuitArchFacade(ctx, ax, 92, 80, 78, 'quiet', false, night, null);
  }
  for (let ax = 412 + archStep; ax < right + 80; ax += archStep) {
    drawCircuitArchFacade(ctx, ax, 92, 80, 78, 'quiet', false, night, null);
  }

  // 3. The 4 Named Interactive Houses
  for (const house of CIRCUIT_HOUSES) {
    const isHighlighted = house.id === hoveredHouseId || house.id === nearHouseId || house.id === selectedHouseId;
    drawCircuitArchFacade(ctx, house.x, 92, 80, 78, house.kind, isHighlighted, night, assets.brandIcon);
  }

  // 4. Continuous Stone Promenade across left..right
  const paving = mixColor('#d4dbdf', '#26323c', night);
  const pavingGrout = mixColor('#a5b3bd', '#19222a', night);
  box(ctx, paving, left, 170, fullW, 56);
  for (let y = 174; y < 224; y += 8) {
    box(ctx, pavingGrout, left, y, fullW, 1);
  }

  // Continuous benches, planter boxes & cobblestone wave trim
  const xStep = 14;
  const x0 = Math.floor(left / xStep) * xStep;
  for (let x = x0; x < right + xStep; x += xStep) {
    const wave = Math.round(Math.sin(x * 0.14) * 2);
    box(ctx, '#3b4d58', x, 218 + wave, 8, 3);
  }

  // Periodic coastal trees & park benches along promenade
  const propStep = 104;
  const p0 = Math.floor((left - 40) / propStep) * propStep;
  for (let px = p0; px <= right + 40; px += propStep) {
    const lx = px + 56;
    if (lx < 48 || lx > 460) {
      drawStreetTree(ctx, lx - 14, 171, night, Math.abs(px));
    }
    // Promenade bench near seawall edge
    const bx = px + 14;
    contactShadow(ctx, bx, 213, 22, 2);
    box(ctx, '#896141', bx, 206, 22, 4);
    box(ctx, '#5a4136', bx + 2, 210, 3, 4);
    box(ctx, '#5a4136', bx + 17, 210, 3, 4);
  }

  // Periodic streetlamps across left..right
  const lampStart = Math.floor((left - 30) / 104) * 104 + 56;
  for (let lx = lampStart; lx <= right + 30; lx += 104) {
    box(ctx, '#151c1f', lx, 134, 2, 38);
    box(ctx, night > 0.3 ? '#ffd16d' : '#f2fbff', lx - 2, 128, 6, 6);
    if (night > 0.3) {
      ctx.fillStyle = 'rgba(255, 209, 109, 0.16)';
      ctx.fillRect(lx - 10, 124, 22, 16);
    }
  }

  // 5. Continuous Seawall & Animated River extending to bottom
  const riverH = Math.max(42, bottom - 228);
  const riverA = mixColor('#4f8fa3', '#122634', night);
  const riverB = mixColor('#6aa8ba', '#193547', night);
  box(ctx, '#293843', left, 224, fullW, 4);
  box(ctx, riverA, left, 228, fullW, riverH);

  const rippleStep = 36;
  const rx0 = Math.floor(left / rippleStep) * rippleStep;
  for (let rx = rx0; rx <= right + rippleStep; rx += rippleStep) {
    const idx = Math.floor(rx / rippleStep);
    const shift = Math.floor((timeMs * 0.025 + Math.abs(idx) * 11) % rippleStep);
    for (let row = 0; row < Math.ceil(riverH / 8); row++) {
      const ry = 232 + row * 8 + ((Math.abs(idx) + row) % 2) * 2;
      if (ry < bottom - 2) {
        const isGlint = ((Math.abs(idx) + row) % 4 === 0) && night > 0.35;
        box(ctx, isGlint ? '#a9e9e9' : riverB, rx + shift - 14, ry, 10, 1);
      }
    }
  }

  // 6. Walkers & Visitor Y-sorted
  const walkers = [
    { kind: 'npc', cast: 0, x: 145 + Math.sin(timeMs * 0.00045) * 34, y: 192, dir: Math.cos(timeMs * 0.00045) > 0 ? 'este' : 'oeste' },
    { kind: 'npc', cast: 1, x: 332 + Math.cos(timeMs * 0.00035) * 28, y: 204, dir: -Math.sin(timeMs * 0.00035) > 0 ? 'este' : 'oeste' },
    { kind: 'visitor', x: visitor.circuitX, y: visitor.circuitY, dir: visitor.dir, moving: visitor.moving },
  ];
  walkers.sort((a, b) => a.y - b.y);

  for (const w of walkers) {
    ctx.fillStyle = 'rgba(21, 28, 31, 0.38)';
    ctx.fillRect(Math.round(w.x - 6), Math.round(w.y - 1), 12, 3);
    if (w.kind === 'npc' && assets.castAtlas) {
      const col = 2 + (Math.floor(timeMs / 110) % 8);
      drawCharacterSprite(ctx, assets.castAtlas, w.cast * 4, w.dir, col, w.x, w.y);
    } else if (w.kind === 'visitor' && assets.visitorAtlas) {
      const col = w.moving ? 2 + (Math.floor(timeMs / 96) % 8) : 0;
      drawCharacterSprite(ctx, assets.visitorAtlas, 0, w.dir, col, w.x, w.y);
    }
  }
}
