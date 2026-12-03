type Point = { x: number; y: number };
type View = Point & { zoom: number };

const MAX_ZOOM = 6;
const limit = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export class StreetCamera {
  x = 0;
  y = 0;
  zoom = 2;
  viewW = 800;
  viewH = 600;
  dpr = 1;
  fit = 1;
  width: number;
  height: number;
  private flight?: { from: View; to: View; start: number; ms: number };

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }

  measure(width: number, height: number, dpr: number) {
    this.viewW = width;
    this.viewH = height;
    this.dpr = dpr;
    this.measureMap(this.width, this.height);
  }

  measureMap(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.fit = Math.min(this.viewW / width, this.viewH / height);
    this.zoom = Math.max(this.zoom, this.fit);
  }

  levels() {
    const levels = new Set([this.fit]);
    for (let n = 1; n / this.dpr <= MAX_ZOOM; n++) {
      const z = Math.round(n / this.dpr * 1000) / 1000;
      if (z >= 1 && z > this.fit + 1e-6) levels.add(z);
    }
    if (1 > this.fit + 1e-6) levels.add(1);
    for (let z = 2; z <= MAX_ZOOM; z += .5) if (z > this.fit + 1e-6) levels.add(z);
    return [...levels].sort((a, b) => a - b);
  }

  stepZoom(steps: number) {
    const levels = this.levels();
    const zoom = this.flight?.to.zoom ?? this.zoom;
    const nearest = levels.reduce((best, level, i) =>
      Math.abs(level - zoom) < Math.abs(levels[best] - zoom) ? i : best, 0);
    return levels[limit(nearest + steps, 0, levels.length - 1)];
  }

  moveTo(x: number, y: number, zoom: number) {
    this.stop();
    Object.assign(this, { x, y, zoom });
    this.clamp();
  }

  animateTo(x: number, y: number, zoom: number, now: number, ms: number) {
    this.flight = { from: { x: this.x, y: this.y, zoom: this.zoom }, to: { x, y, zoom }, start: now, ms };
  }

  stop() { this.flight = undefined; }

  pan(dx: number, dy: number) {
    this.moveTo(this.x - dx / this.zoom, this.y - dy / this.zoom, this.zoom);
  }

  zoomAt(value: number, x: number, y: number, now: number, smooth = true) {
    const zoom = limit(value, this.fit, Math.max(MAX_ZOOM, this.fit));
    const shift = 1 / this.zoom - 1 / zoom;
    const cx = this.x + (x - this.viewW / 2) * shift;
    const cy = this.y + (y - this.viewH / 2) * shift;
    if (smooth) this.animateTo(cx, cy, zoom, now, 160);
    else this.moveTo(cx, cy, zoom);
  }

  settle(now: number) {
    this.animateTo(this.x, this.y, this.stepZoom(0), now, 160);
  }

  update(now: number, follow: Point | null, seconds: number) {
    if (this.flight) {
      const { from, to, start, ms } = this.flight;
      const p = limit((now - start) / ms, 0, 1);
      const t = p < .5 ? 4 * p ** 3 : 1 - 4 * (1 - p) ** 3;
      this.x = lerp(from.x, to.x, t);
      this.y = lerp(from.y, to.y, t);
      this.zoom = lerp(from.zoom, to.zoom, t);
      if (p === 1) this.stop();
    } else if (follow) {
      const keep = Math.exp(-6 * seconds);
      this.x = follow.x + (this.x - follow.x) * keep;
      this.y = follow.y + (this.y - follow.y) * keep;
    }
    this.clamp();
  }

  clamp() {
    const hx = Math.min(this.width, this.viewW / this.zoom) / 2;
    const hy = Math.min(this.height, this.viewH / this.zoom) / 2;
    this.x = limit(this.x, hx, this.width - hx);
    this.y = limit(this.y, hy, this.height - hy);
  }

  transform() {
    const scale = this.zoom * this.dpr;
    return {
      scale,
      ox: Math.round(this.viewW * this.dpr / 2 - this.x * scale),
      oy: Math.round(this.viewH * this.dpr / 2 - this.y * scale),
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
}
