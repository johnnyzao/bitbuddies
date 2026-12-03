// Procedural pixel-art dressing-room backdrops for the BitBuddies Wardrobe (Studio 01).
// Integer-scaled procedural pixel art with Day and Night lighting.

export type WardrobeBackdrop = 'studio' | 'street' | 'office';

export interface WardrobeStageOptions {
  isNight: boolean;
  backdrop: WardrobeBackdrop;
  timeMs: number;
  celebrateUntil: number;
}

const bufferCache = new WeakMap<HTMLCanvasElement, HTMLCanvasElement>();

function pxRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string): void {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
}

function drawWindow(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, isNight: boolean, lit: boolean): void {
  pxRect(ctx, x - 1, y - 1, w + 2, h + 2, isNight ? '#1b2630' : '#4b6071');
  pxRect(ctx, x - 2, y + h + 1, w + 4, 2, isNight ? '#354858' : '#b8cad4');
  const glass = isNight ? (lit ? '#f4cb72' : '#1e303e') : '#6e96ad';
  pxRect(ctx, x, y, w, h, glass);
  if (isNight && lit) {
    pxRect(ctx, x + 1, y + 1, w - 2, Math.max(2, Math.floor(h / 2)), '#ffe49e');
  } else if (!isNight) {
    pxRect(ctx, x + 1, y + 1, 2, h - 2, '#a9d2e0');
    pxRect(ctx, x + 4, y + 1, 1, Math.floor(h / 2), '#d6eef5');
  }
  const midX = x + Math.floor(w / 2);
  const midY = y + Math.floor(h / 2);
  pxRect(ctx, midX, y, 1, h, isNight ? '#263542' : '#eef7fa');
  pxRect(ctx, x, midY, w, 1, isNight ? '#263542' : '#eef7fa');
}

function drawPottedPlant(ctx: CanvasRenderingContext2D, x: number, y: number, isNight: boolean): void {
  pxRect(ctx, x + 1, y - 5, 6, 5, isNight ? '#754135' : '#b86643');
  pxRect(ctx, x, y - 6, 8, 2, isNight ? '#8c5041' : '#cc805f');
  const dark = isNight ? '#22453b' : '#355f5b';
  const mid = isNight ? '#2f6152' : '#4f9185';
  const hi = isNight ? '#44826f' : '#77b39e';
  pxRect(ctx, x + 1, y - 12, 6, 6, dark);
  pxRect(ctx, x, y - 11, 8, 4, mid);
  pxRect(ctx, x + 2, y - 14, 4, 3, mid);
  pxRect(ctx, x + 2, y - 13, 2, 2, hi);
  pxRect(ctx, x + 5, y - 10, 2, 2, hi);
}

function drawBitBuddiesPlaque(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  pxRect(ctx, x, y, 13, 9, '#151c1f');
  pxRect(ctx, x + 1, y + 1, 11, 7, '#293843');
  // '0' in BitBuddies Gelo (#a9e9e9)
  pxRect(ctx, x + 2, y + 2, 4, 5, '#a9e9e9');
  pxRect(ctx, x + 3, y + 3, 2, 3, '#293843');
  // '1' in light ink (#f2fbff)
  pxRect(ctx, x + 8, y + 2, 2, 5, '#f2fbff');
  pxRect(ctx, x + 7, y + 3, 1, 1, '#f2fbff');
}

function drawWardrobeRack(ctx: CanvasRenderingContext2D, x: number, floorY: number, isNight: boolean): void {
  const steel = isNight ? '#354957' : '#586d7d';
  const steelHi = isNight ? '#587185' : '#8ea5b2';
  const dark = isNight ? '#151c1f' : '#2f3d47';
  pxRect(ctx, x, floorY - 50, 2, 50, steel);
  pxRect(ctx, x + 28, floorY - 50, 2, 50, steel);
  pxRect(ctx, x - 1, floorY - 2, 4, 2, dark);
  pxRect(ctx, x + 27, floorY - 2, 4, 2, dark);
  pxRect(ctx, x, floorY - 49, 30, 2, steelHi);

  const hangers = [
    { ox: 4, w: 7, h: 20, col: isNight ? '#44798a' : '#5f9eb0', hi: isNight ? '#63a6b8' : '#85c4d6' },
    { ox: 12, w: 7, h: 24, col: isNight ? '#82553f' : '#c78159', hi: isNight ? '#a36e54' : '#e09d75' },
    { ox: 20, w: 6, h: 18, col: isNight ? '#3d6352' : '#548c74', hi: isNight ? '#56856f' : '#73b095' },
  ];
  for (const h of hangers) {
    pxRect(ctx, x + h.ox + 2, floorY - 47, 2, 3, steelHi);
    pxRect(ctx, x + h.ox, floorY - 44, h.w, h.h, h.col);
    pxRect(ctx, x + h.ox + 1, floorY - 43, 2, h.h - 3, h.hi);
    pxRect(ctx, x + h.ox, floorY - 44 + h.h - 2, h.w, 2, dark);
  }

  pxRect(ctx, x + 2, floorY - 8, 26, 2, steel);
  pxRect(ctx, x + 5, floorY - 12, 6, 4, isNight ? '#5c4333' : '#9c6e4e');
  pxRect(ctx, x + 15, floorY - 12, 7, 4, isNight ? '#2c3d4a' : '#4b6071');
}

export function renderWardrobeStage(canvas: HTMLCanvasElement, opts: WardrobeStageOptions): void {
  const { isNight, backdrop, timeMs, celebrateUntil } = opts;
  const cssW = canvas.clientWidth || 520;
  const cssH = canvas.clientHeight || 380;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const targetW = Math.max(1, Math.round(cssW * dpr));
  const targetH = Math.max(1, Math.round(cssH * dpr));

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;

  const spriteScale = Math.max(4, Math.min(7, Math.floor((Math.min(cssW, cssH) * 0.56) / 34))) * Math.round(dpr);
  const bgScale = Math.max(2, Math.round(spriteScale / 2));
  const vw = Math.ceil(targetW / bgScale);
  const vh = Math.ceil(targetH / bgScale);

  let buf = bufferCache.get(canvas);
  if (!buf || buf.width !== vw || buf.height !== vh) {
    buf = document.createElement('canvas');
    buf.width = vw;
    buf.height = vh;
    bufferCache.set(canvas, buf);
  }
  const b = buf.getContext('2d');
  if (!b) return;
  b.imageSmoothingEnabled = false;

  const floorY = Math.round(vh * 0.74);
  const cx = Math.round(vw / 2);

  if (backdrop === 'studio') {
    pxRect(b, 0, 0, vw, floorY, isNight ? '#19242d' : '#d6e5ec');
    const gridCol = isNight ? '#212f3a' : '#c5d8e2';
    for (let gx = 0; gx < vw; gx += 16) pxRect(b, gx, 0, 1, floorY - 22, gridCol);
    pxRect(b, 0, floorY - 22, vw, 22, isNight ? '#1e2c36' : '#c6d8e1');
    pxRect(b, 0, floorY - 23, vw, 2, isNight ? '#324554' : '#9ab2bf');

    const mirW = Math.min(92, Math.max(66, Math.round(vw * 0.44)));
    const mirH = Math.min(floorY - 12, Math.max(76, Math.round(floorY * 0.84)));
    const mirX = cx - Math.round(mirW / 2);
    const mirY = floorY - mirH - 2;

    pxRect(b, mirX - 4, mirY - 4, mirW + 8, mirH + 6, isNight ? '#4a3629' : '#8c6244');
    pxRect(b, mirX - 3, mirY - 3, mirW + 6, mirH + 4, isNight ? '#634837' : '#b07f5b');
    pxRect(b, mirX - 1, mirY - 1, mirW + 2, mirH + 2, isNight ? '#243440' : '#4b6071');
    pxRect(b, mirX, mirY, mirW, mirH, isNight ? '#223642' : '#e6f5fa');

    const refl = isNight ? '#2c4654' : '#f4fcff';
    for (let r = 0; r < 14; r++) {
      pxRect(b, mirX + 6 + r * 2, mirY + 8 + r * 3, 6, 3, refl);
      pxRect(b, mirX + 20 + r * 2, mirY + 6 + r * 3, 3, 2, refl);
    }

    const lampY = Math.max(3, mirY - 9);
    pxRect(b, mirX + 4, lampY, mirW - 8, 3, isNight ? '#263542' : '#4b6071');
    const bulbPulse = Math.sin(timeMs * 0.004) > -0.6;
    const bulbCol = isNight ? (bulbPulse ? '#ffe599' : '#f5cf73') : '#fff8e0';
    const bulbCount = 5;
    for (let i = 0; i < bulbCount; i++) {
      const bx = mirX + 10 + Math.round((i / (bulbCount - 1)) * (mirW - 24));
      pxRect(b, bx, lampY + 2, 4, 3, bulbCol);
      if (isNight) {
        b.fillStyle = 'rgba(255, 226, 145, 0.14)';
        b.fillRect(bx - 3, lampY, 10, 9);
      }
    }

    b.save();
    b.fillStyle = isNight ? 'rgba(255, 224, 140, 0.06)' : 'rgba(255, 255, 255, 0.22)';
    b.beginPath();
    b.moveTo(mirX + 8, lampY + 5);
    b.lineTo(mirX + mirW - 8, lampY + 5);
    b.lineTo(cx + 60, floorY + 12);
    b.lineTo(cx - 60, floorY + 12);
    b.closePath();
    b.fill();
    b.restore();

    if (mirX > 36) {
      drawWardrobeRack(b, Math.max(6, mirX - 38), floorY, isNight);
    }
    if (vw - (mirX + mirW) > 28) {
      drawBitBuddiesPlaque(b, mirX + mirW + 10, mirY + 12);
      drawPottedPlant(b, mirX + mirW + 12, floorY + 2, isNight);
    }

    pxRect(b, 0, floorY, vw, vh - floorY, isNight ? '#2d2520' : '#bfa07a');
    for (let py = floorY + 4; py < vh; py += 5) {
      pxRect(b, 0, py, vw, 1, isNight ? '#231c18' : '#a88964');
    }
    pxRect(b, 0, floorY - 3, vw, 3, isNight ? '#3d3028' : '#8c6d53');

    const pedW = 78;
    const pedX = cx - Math.round(pedW / 2);
    const pedY = floorY + 2;
    pxRect(b, pedX - 6, pedY + 7, pedW + 12, 7, isNight ? '#151c1f' : '#4b6071');
    pxRect(b, pedX - 4, pedY + 5, pedW + 8, 4, isNight ? '#2f4352' : '#8ea5b2');
    pxRect(b, pedX, pedY, pedW, 6, isNight ? '#3f5769' : '#e6f2f7');
    pxRect(b, pedX + 2, pedY + 1, pedW - 4, 2, '#a9e9e9');
  } else if (backdrop === 'street') {
    pxRect(b, 0, 0, vw, floorY, isNight ? '#253542' : '#e4eef2');
    pxRect(b, 0, floorY - 22, vw, 22, isNight ? '#1d2b36' : '#cfdee5');
    pxRect(b, cx - 28, floorY - 76, 56, 76, isNight ? '#151c1f' : '#4b6071');
    pxRect(b, cx - 24, floorY - 72, 48, 72, isNight ? '#293e4a' : '#687eaa');
    pxRect(b, cx - 18, floorY - 64, 36, 26, isNight ? '#f4cb72' : '#a9d2e0');
    for (let ax = -34; ax < 34; ax += 6) {
      const col = Math.floor((ax + 34) / 6) % 2 === 0 ? '#a9e9e9' : (isNight ? '#1f2e3a' : '#4b6071');
      pxRect(b, cx + ax, floorY - 82, 6, 8, col);
    }
    pxRect(b, 0, floorY, vw, vh - floorY, isNight ? '#2a3740' : '#c9d6dc');
    for (let sx = 0; sx < vw; sx += 16) {
      pxRect(b, sx, floorY, 1, vh - floorY, isNight ? '#1f2a31' : '#b2c3cc');
    }
  } else {
    pxRect(b, 0, 0, vw, floorY, isNight ? '#243038' : '#e3dfd3');
    drawWindow(b, cx - 34, 14, 68, 40, isNight, false);
    pxRect(b, 0, floorY - 4, vw, 4, isNight ? '#3c322c' : '#8c6d53');
    pxRect(b, 0, floorY, vw, vh - floorY, isNight ? '#423329' : '#c49b6c');
    for (let py = floorY + 5; py < vh; py += 6) {
      pxRect(b, 0, py, vw, 1, isNight ? '#33261e' : '#ad8457');
    }
    drawPottedPlant(b, 18, floorY + 8, isNight);
    drawPottedPlant(b, vw - 26, floorY + 8, isNight);
  }

  ctx.clearRect(0, 0, targetW, targetH);
  ctx.drawImage(buf, 0, 0, vw, vh, 0, 0, vw * bgScale, vh * bgScale);

  const footY = Math.round((floorY + 5) * bgScale);
  const centerPx = Math.round(targetW / 2);

  if (celebrateUntil && timeMs < celebrateUntil) {
    const progress = 1 - (celebrateUntil - timeMs) / 900;
    const sparkCols = ['#a9e9e9', '#f2fbff', '#efb54a', '#8dd1a1'];
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2 + progress * 0.8;
      const dist = (28 + progress * 72) * dpr;
      const sx = Math.round(centerPx + Math.cos(ang) * dist);
      const sy = Math.round(footY - 16 * spriteScale + Math.sin(ang) * dist * 0.75 - progress * 20 * dpr);
      const sz = Math.max(3, Math.round((1 - progress * 0.55) * 6 * dpr));
      ctx.fillStyle = sparkCols[i % sparkCols.length];
      ctx.fillRect(sx, sy, sz, sz);
    }
  }
}
