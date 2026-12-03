// Interactive body-zone mirror engine for the BitBuddies Wardrobe.
// Segments native 24x34 office-human sprites into clickable pixel zones
// (head, torso, legs, feet) with crisp Gelo + warm-white pixel outlines.
import { tr } from '../../../shared/i18n';

export const WARDROBE_ZONES = ['head', 'torso', 'legs', 'feet'] as const;
export type WardrobeZone = (typeof WARDROBE_ZONES)[number];

export function wardrobeZoneLabel(zone: WardrobeZone): string {
  switch (zone) {
    case 'head': return tr("Head and hair");
    case 'torso': return tr("Top");
    case 'legs': return tr("Pants and skirts");
    case 'feet': return tr("Footwear");
  }
}

export interface BodyZoneSegment {
  zone: WardrobeZone;
  label: string;
  path: string;
  pieceCanvas: HTMLCanvasElement;
  outlineCanvas: HTMLCanvasElement;
  origin: string;
  pixels: number;
}

export interface InteractiveMirrorOptions {
  onSelectZone?: (zone: WardrobeZone) => void;
  onHoverChange?: (zone: WardrobeZone | null, label: string) => void;
}

export interface InteractiveMirror {
  update(spriteCanvas: HTMLCanvasElement | null, scale: number, forcedZone: WardrobeZone | null): void;
  getActiveZone(): WardrobeZone | null;
}

function zoneForRow(y: number): WardrobeZone {
  if (y <= 16) return 'head';
  if (y <= 23) return 'torso';
  if (y <= 28) return 'legs';
  return 'feet';
}

const zoneCache = new WeakMap<HTMLCanvasElement, BodyZoneSegment[]>();

export function buildBodyZones(sourceCanvas: HTMLCanvasElement): BodyZoneSegment[] {
  const cached = zoneCache.get(sourceCanvas);
  if (cached) return cached;

  const width = sourceCanvas.width;
  const height = sourceCanvas.height;
  const ctx = sourceCanvas.getContext('2d');
  if (!ctx) return [];
  const pixels = ctx.getImageData(0, 0, width, height).data;

  const masks: Record<WardrobeZone, Uint8Array> = {
    head: new Uint8Array(width * height),
    torso: new Uint8Array(width * height),
    legs: new Uint8Array(width * height),
    feet: new Uint8Array(width * height),
  };

  const bounds: Record<WardrobeZone, { left: number; right: number; top: number; bottom: number; count: number }> = {
    head: { left: width, right: 0, top: height, bottom: 0, count: 0 },
    torso: { left: width, right: 0, top: height, bottom: 0, count: 0 },
    legs: { left: width, right: 0, top: height, bottom: 0, count: 0 },
    feet: { left: width, right: 0, top: height, bottom: 0, count: 0 },
  };

  // Classify opaque sprite pixels (ignore soft ground contact shadow alpha < 200).
  for (let y = 0; y < height; y++) {
    const z = zoneForRow(y);
    const mask = masks[z];
    const b = bounds[z];
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const a = pixels[i * 4 + 3];
      if (a < 200) continue;
      mask[i] = 1;
      b.count++;
      if (x < b.left) b.left = x;
      if (x > b.right) b.right = x;
      if (y < b.top) b.top = y;
      if (y > b.bottom) b.bottom = y;
    }
  }

  const result = WARDROBE_ZONES.map((zone) => {
    const mask = masks[zone];
    const b = bounds[zone];

    const pieceCanvas = document.createElement('canvas');
    pieceCanvas.width = width;
    pieceCanvas.height = height;
    const pieceCtx = pieceCanvas.getContext('2d')!;
    const pieceData = pieceCtx.createImageData(width, height);

    const outlineCanvas = document.createElement('canvas');
    outlineCanvas.width = width;
    outlineCanvas.height = height;
    const outlineCtx = outlineCanvas.getContext('2d')!;
    const outlineData = outlineCtx.createImageData(width, height);

    let path = '';
    if (b.count > 0) {
      for (let y = 0; y < height; y++) {
        let x = 0;
        while (x < width) {
          const idx = y * width + x;
          if (!mask[idx]) {
            x++;
            continue;
          }
          const start = x;
          while (x < width && mask[y * width + x]) {
            const p = (y * width + x) * 4;
            pieceData.data[p] = pixels[p];
            pieceData.data[p + 1] = pixels[p + 1];
            pieceData.data[p + 2] = pixels[p + 2];
            pieceData.data[p + 3] = pixels[p + 3];
            x++;
          }
          path += `M${(start / width).toFixed(5)} ${(y / height).toFixed(5)}h${((x - start) / width).toFixed(5)}v${(1 / height).toFixed(5)}h${((start - x) / width).toFixed(5)}z`;
        }
      }

      // Crisp 2-pixel halo: 1px warm-white inner ring + 1px BitBuddies Gelo (#a9e9e9) outer ring.
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (mask[y * width + x]) continue;
          let dist = 3;
          for (let dy = -2; dy <= 2; dy++) {
            const yy = y + dy;
            if (yy < 0 || yy >= height) continue;
            for (let dx = -2; dx <= 2; dx++) {
              const xx = x + dx;
              if (xx < 0 || xx >= width) continue;
              if (mask[yy * width + xx]) {
                const d = Math.max(Math.abs(dx), Math.abs(dy));
                if (d < dist) dist = d;
              }
            }
          }
          if (dist === 1) {
            const p = (y * width + x) * 4;
            outlineData.data[p] = 242;
            outlineData.data[p + 1] = 251;
            outlineData.data[p + 2] = 255;
            outlineData.data[p + 3] = 255;
          } else if (dist === 2) {
            const p = (y * width + x) * 4;
            outlineData.data[p] = 169;
            outlineData.data[p + 1] = 233;
            outlineData.data[p + 2] = 233;
            outlineData.data[p + 3] = 245;
          }
        }
      }
    }

    pieceCtx.putImageData(pieceData, 0, 0);
    outlineCtx.putImageData(outlineData, 0, 0);

    const originX = b.count > 0 ? (((b.left + b.right + 1) / 2) / width) * 100 : 50;
    const originY = b.count > 0
      ? ((zone === 'feet' ? b.bottom + 1 : zone === 'head' ? b.bottom : b.top) / height) * 100
      : 50;

    return {
      zone,
      label: wardrobeZoneLabel(zone),
      path,
      pieceCanvas,
      outlineCanvas,
      origin: `${originX.toFixed(1)}% ${originY.toFixed(1)}%`,
      pixels: b.count,
    };
  });

  zoneCache.set(sourceCanvas, result);
  return result;
}

let mirrorCounter = 0;

function blitScaled(destCanvas: HTMLCanvasElement, srcCanvas: HTMLCanvasElement, scale: number): void {
  const w = srcCanvas.width * scale;
  const h = srcCanvas.height * scale;
  if (destCanvas.width !== w || destCanvas.height !== h) {
    destCanvas.width = w;
    destCanvas.height = h;
  }
  const c = destCanvas.getContext('2d');
  if (!c) return;
  c.imageSmoothingEnabled = false;
  c.clearRect(0, 0, w, h);
  c.drawImage(srcCanvas, 0, 0, srcCanvas.width, srcCanvas.height, 0, 0, w, h);
}

export function createInteractiveMirror(container: HTMLElement, opts: InteractiveMirrorOptions = {}): InteractiveMirror {
  const { onSelectZone, onHoverChange } = opts;
  const uid = `bb-wardrobe-mirror-${++mirrorCounter}`;

  container.innerHTML = '';
  container.classList.add('bb-wardrobe-avatar');

  const baseCanvas = document.createElement('canvas');
  baseCanvas.className = 'bb-wardrobe-avatar__base';
  baseCanvas.setAttribute('aria-hidden', 'true');
  container.appendChild(baseCanvas);

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'bb-wardrobe-clip-defs');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.setAttribute('aria-hidden', 'true');
  const defs = document.createElementNS(svgNS, 'defs');
  svg.appendChild(defs);
  container.appendChild(svg);

  const partEls = {} as Record<WardrobeZone, { wrap: HTMLDivElement; outlineCv: HTMLCanvasElement; pieceCv: HTMLCanvasElement }>;
  const clipPaths = {} as Record<WardrobeZone, SVGPathElement>;
  const targetBtns = {} as Record<WardrobeZone, HTMLButtonElement>;

  let hoveredZone: WardrobeZone | null = null;
  let focusedZone: WardrobeZone | null = null;
  let externalZone: WardrobeZone | null = null;
  let lastSpriteCanvas: HTMLCanvasElement | null = null;
  let lastScale = 0;

  const notifyActive = () => {
    const active = hoveredZone ?? focusedZone ?? externalZone;
    for (const z of WARDROBE_ZONES) {
      const el = partEls[z];
      el.wrap.classList.toggle('is-active', active === z);
      el.wrap.classList.toggle('is-hovered', (hoveredZone ?? externalZone) === z);
    }
    onHoverChange?.(active, active ? wardrobeZoneLabel(active) : '');
  };

  for (const zone of WARDROBE_ZONES) {
    const label = wardrobeZoneLabel(zone);

    const cp = document.createElementNS(svgNS, 'clipPath');
    cp.setAttribute('id', `${uid}-${zone}`);
    cp.setAttribute('clipPathUnits', 'objectBoundingBox');
    const pathEl = document.createElementNS(svgNS, 'path');
    cp.appendChild(pathEl);
    defs.appendChild(cp);
    clipPaths[zone] = pathEl;

    const wrap = document.createElement('div');
    wrap.className = 'bb-wardrobe-part';
    wrap.dataset.zone = zone;
    wrap.setAttribute('aria-hidden', 'true');

    const outlineCv = document.createElement('canvas');
    outlineCv.className = 'bb-wardrobe-part__outline';
    const pieceCv = document.createElement('canvas');
    pieceCv.className = 'bb-wardrobe-part__pixels';

    wrap.append(outlineCv, pieceCv);
    container.appendChild(wrap);
    partEls[zone] = { wrap, outlineCv, pieceCv };

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bb-wardrobe-body-target';
    btn.dataset.zone = zone;
    btn.setAttribute('aria-label', tr("Edit {0}", [label]));
    btn.title = label;
    btn.style.clipPath = `url(#${uid}-${zone})`;

    btn.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse' || e.pointerType === 'pen') {
        hoveredZone = zone;
        notifyActive();
      }
    });
    btn.addEventListener('pointerleave', () => {
      if (hoveredZone === zone) {
        hoveredZone = null;
        notifyActive();
      }
    });
    btn.addEventListener('focus', () => {
      if (btn.matches(':focus-visible')) {
        focusedZone = zone;
        notifyActive();
      }
    });
    btn.addEventListener('blur', () => {
      if (focusedZone === zone) {
        focusedZone = null;
        notifyActive();
      }
    });
    btn.addEventListener('click', () => {
      onSelectZone?.(zone);
    });

    container.appendChild(btn);
    targetBtns[zone] = btn;
  }

  return {
    update(spriteCanvas, scale, forcedZone) {
      if (!spriteCanvas) return;
      const nextForced = forcedZone ?? null;
      const forcedChanged = nextForced !== externalZone;
      externalZone = nextForced;

      const needsRedraw = spriteCanvas !== lastSpriteCanvas || scale !== lastScale;
      if (needsRedraw) {
        lastSpriteCanvas = spriteCanvas;
        lastScale = scale;

        const w = spriteCanvas.width * scale;
        const h = spriteCanvas.height * scale;
        container.style.width = `${w}px`;
        container.style.height = `${h}px`;

        blitScaled(baseCanvas, spriteCanvas, scale);
        const zones = buildBodyZones(spriteCanvas);

        for (const z of zones) {
          clipPaths[z.zone].setAttribute('d', z.path || 'M0 0z');
          partEls[z.zone].wrap.style.transformOrigin = z.origin;
          blitScaled(partEls[z.zone].outlineCv, z.outlineCanvas, scale);
          blitScaled(partEls[z.zone].pieceCv, z.pieceCanvas, scale);
          targetBtns[z.zone].hidden = z.pixels === 0;
        }
      }

      if (forcedChanged || needsRedraw) {
        notifyActive();
      }
    },
    getActiveZone() {
      return hoveredZone ?? focusedZone ?? externalZone;
    },
  };
}
