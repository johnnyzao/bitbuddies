import { TILE, ZOOM_MAX, ZOOM_MIN } from './constants';

type Point = { x: number; y: number };
type Insets = { top: number; right: number; bottom: number; left: number };
type Pose = Point & { zoom: number };

export type Bounds = Point & { w: number; h: number };
export const OVERVIEW_MARGIN = { top: 34, bottom: 10, side: 16 } as const;

const limit = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
const lerp = (a: number, b: number, t: number) => a * (1 - t) + b * t;

function usableSize(width: number, height: number, insets: Insets) {
  return { w: width - insets.left - insets.right, h: height - insets.top - insets.bottom };
}

export function overviewFrame(building: Bounds, width: number, height: number, insets: Insets) {
  const { top, bottom, side } = OVERVIEW_MARGIN;
  const free = usableSize(width, height, insets);
  return {
    zoom: Math.min(Math.max(80, free.w - side * 2) / (building.w + TILE),
      Math.max(80, free.h - top - bottom) / (building.h + TILE * 3.5)),
    cx: building.x + building.w / 2,
    cy: building.y + building.h / 2 + TILE / 4,
    dy: (top - bottom) / 2,
  };
}

/** CSS-pixel displacement of the visible center relative to the canvas center. */
function insetOffset(leading: number, trailing: number, zoom: number): number {
  return (leading - trailing) / (2 * zoom);
}

function confinedCenter(center: number, start: number, size: number, span: number): number {
  const half = span / 2;
  return span >= size ? start + size / 2 : limit(center, start + half, start + size - half);
}

export class Camera {
  x = 0;
  y = 0;
  zoom = 2;
  viewW = 800;
  viewH = 600;
  dpr = 1;
  minZoom = ZOOM_MIN;
  bounds: Bounds = { x: 0, y: 0, w: 800, h: 600 };
  follow: string | null = null;
  insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

  private transition?: { start: Pose; target: Pose; since: number; duration: number };
  private pinchActive = false;

  setView(width: number, height: number, pixelRatio: number): void {
    this.viewW = Math.max(1, width);
    this.viewH = Math.max(1, height);
    this.dpr = pixelRatio || 1;
  }

  get animating(): boolean {
    return this.transition !== undefined;
  }

  private zoomFloor(): number {
    return Math.min(this.minZoom, ZOOM_MIN);
  }

  levels(): number[] {
    const min = this.zoomFloor();
    const candidates = new Set<number>();
    for (let pixels = 1; pixels <= ZOOM_MAX * this.dpr; pixels++) {
      candidates.add(Math.round(pixels * 1000 / this.dpr) / 1000);
    }
    for (let value = 2; value <= ZOOM_MAX; value += 0.5) candidates.add(value);
    const levels = [...candidates].filter(value => value >= min - 1e-6 && value <= ZOOM_MAX + 1e-6);
    if (!levels.some(value => value <= min + 1e-6)) levels.push(min);
    return levels.sort((a, b) => a - b);
  }

  private nearestLevel(levels: number[], value: number): number {
    return levels.reduce((nearest, level, index) =>
      Math.abs(level - value) < Math.abs(levels[nearest] - value) ? index : nearest, 0);
  }

  snapZoom(value: number, direction: 'nearest' | 'down' | 'up' = 'nearest'): number {
    const levels = this.levels();
    if (direction === 'down') return levels.findLast(level => level <= value + 1e-6) ?? levels[0];
    if (direction === 'up') return levels.find(level => level >= value - 1e-6) ?? levels.at(-1)!;
    return levels[this.nearestLevel(levels, value)];
  }

  stepZoom(steps: number): number {
    const levels = this.levels();
    const index = this.nearestLevel(levels, this.transition?.target.zoom ?? this.zoom);
    return levels[limit(index + steps, 0, levels.length - 1)];
  }

  animateTo(x: number, y: number, zoom: number, now: number, duration = 400): void {
    this.transition = {
      start: { x: this.x, y: this.y, zoom: this.zoom },
      target: { x, y, zoom: limit(zoom, this.zoomFloor(), ZOOM_MAX) },
      since: now,
      duration,
    };
  }

  stop(): void {
    this.transition = undefined;
  }

  panBy(dx: number, dy: number): void {
    this.stop();
    this.x = this.x - dx / this.zoom;
    this.y = this.y - dy / this.zoom;
    this.clamp();
  }

  zoomAt(value: number, screenX: number, screenY: number, now: number, animate = true): void {
    const zoom = limit(value, this.zoomFloor(), ZOOM_MAX);
    const inverseDelta = 1 / this.zoom - 1 / zoom;
    const x = this.x + (screenX - this.viewW / 2) * inverseDelta;
    const y = this.y + (screenY - this.viewH / 2) * inverseDelta;
    if (animate) {
      this.animateTo(x, y, zoom, now, 160);
      return;
    }
    this.stop();
    this.x = x;
    this.y = y;
    this.zoom = zoom;
    this.pinchActive = true;
    this.clamp();
  }

  settle(now: number): void {
    if (!this.pinchActive) return;
    this.pinchActive = false;
    this.animateTo(this.x, this.y, this.snapZoom(this.zoom), now, 160);
  }

  update(now: number, target: Point | null, seconds: number): void {
    if (this.transition) {
      const { start, target, since, duration } = this.transition;
      const fraction = duration <= 0 ? 1 : limit((now - since) / duration, 0, 1);
      const edge = Math.min(fraction, 1 - fraction);
      const eased = 4 * edge ** 3;
      const mix = fraction <= 0.5 ? eased : 1 - eased;
      this.x = lerp(start.x, target.x, mix);
      this.y = lerp(start.y, target.y, mix);
      this.zoom = lerp(start.zoom, target.zoom, mix);
      if (fraction === 1) this.stop();
    } else if (target) {
      const mix = -Math.expm1(-6 * seconds);
      this.x = lerp(this.x, target.x, mix);
      this.y = lerp(this.y, target.y, mix);
    }
    this.clamp();
  }

  clamp(): void {
    const free = usableSize(this.viewW, this.viewH, this.insets);
    const dx = insetOffset(this.insets.left, this.insets.right, this.zoom);
    const dy = insetOffset(this.insets.top, this.insets.bottom, this.zoom);
    this.x = confinedCenter(this.x + dx, this.bounds.x, this.bounds.w, free.w / this.zoom) - dx;
    this.y = confinedCenter(this.y + dy, this.bounds.y, this.bounds.h, free.h / this.zoom) - dy;
  }

  transform(): { scale: number; ox: number; oy: number } {
    const scale = this.zoom * this.dpr;
    return {
      scale,
      ox: Math.round(this.dpr * (this.viewW / 2 - this.x * this.zoom)),
      oy: Math.round(this.dpr * (this.viewH / 2 - this.y * this.zoom)),
    };
  }

  worldToScreen(x: number, y: number): Point {
    const { scale, ox, oy } = this.transform();
    return { x: (x * scale + ox) / this.dpr, y: (y * scale + oy) / this.dpr };
  }

  screenToWorld(x: number, y: number): Point {
    const { scale, ox, oy } = this.transform();
    return { x: (x * this.dpr - ox) / scale, y: (y * this.dpr - oy) / scale };
  }

  fitZoom(bounds: Bounds, margin = 24): number {
    const free = usableSize(this.viewW, this.viewH, this.insets);
    return Math.min((Math.max(80, free.w) - 2 * margin) / bounds.w,
      (Math.max(80, free.h) - 2 * margin) / bounds.h);
  }

  centerFor(x: number, y: number, zoom: number): Point {
    return {
      x: x - insetOffset(this.insets.left, this.insets.right, zoom),
      y: y - insetOffset(this.insets.top, this.insets.bottom, zoom),
    };
  }
}
