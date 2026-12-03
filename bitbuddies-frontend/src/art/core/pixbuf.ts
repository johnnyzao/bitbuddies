// RGBA raster used by the office's procedural artwork before it reaches Canvas.
import { outlineFor, parseColor, type RGBA } from './color';

export type Palette = Readonly<Record<string, string | undefined>>;
type Rect = { x: number; y: number; w: number; h: number };

const STRIDE = 4;
const ALPHA = 3;

export class PixelBuf {
  readonly data: Uint8ClampedArray<ArrayBuffer>;
  ox = 0;
  oy = 0;

  constructor(readonly w: number, readonly h: number) {
    this.data = new Uint8ClampedArray(w * h * STRIDE);
  }

  inside(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.w && y < this.h;
  }

  private address(x: number, y: number): number {
    return STRIDE * (y * this.w + x);
  }

  alpha(x: number, y: number): number {
    const tx = this.ox + x, ty = this.oy + y;
    return this.inside(tx, ty) ? this.data[this.address(tx, ty) + ALPHA] : 0;
  }

  private composite(i: number, r: number, g: number, b: number, a: number, beneath = false): void {
    const dst = this.data;
    const alpha = i + ALPHA;
    if (a <= 0 || (beneath && dst[alpha] === 255)) return;
    if (!beneath && a >= 255) {
      dst[i] = r;
      dst[i + 1] = g;
      dst[i + 2] = b;
      dst[alpha] = 255;
      return;
    }
    const ink = a / 255;
    const previous = dst[alpha] / 255;
    const incoming = beneath ? ink * (1 - previous) : ink;
    const uncovered = beneath ? 1 : 1 - ink;
    const coverage = incoming + previous * uncovered;
    if (!(coverage > 0)) return;
    dst[i] = (r * incoming + dst[i] * previous * uncovered) / coverage;
    dst[i + 1] = (g * incoming + dst[i + 1] * previous * uncovered) / coverage;
    dst[i + 2] = (b * incoming + dst[i + 2] * previous * uncovered) / coverage;
    dst[alpha] = coverage * 255;
  }

  set(x: number, y: number, color: string | undefined): void {
    if (!color) return;
    const tx = this.ox + Math.floor(x), ty = this.oy + Math.floor(y);
    if (this.inside(tx, ty)) this.composite(this.address(tx, ty), ...parseColor(color));
  }

  put(x: number, y: number, color: RGBA): void {
    const tx = this.ox + x, ty = this.oy + y;
    const index = this.address(tx, ty);
    if (this.inside(tx, ty) && Number.isInteger(index)) {
      for (let channel = 0; channel < STRIDE; channel++) this.data[index + channel] = color[channel];
    }
  }

  under(x: number, y: number, color: string): void {
    const tx = this.ox + Math.floor(x), ty = this.oy + Math.floor(y);
    if (this.inside(tx, ty)) this.composite(this.address(tx, ty), ...parseColor(color), true);
  }

  clear(x: number, y: number): void {
    const tx = this.ox + x, ty = this.oy + y;
    if (!this.inside(tx, ty)) return;
    const i = this.address(tx, ty);
    this.data.fill(0, i, i + STRIDE);
  }

  clearRect(x: number, y: number, w: number, h: number): void {
    const left = this.ox + x;
    const top = this.oy + y;
    if (!Number.isInteger(left) || !Number.isInteger(top)) {
      for (let row = y; row < y + h; row += 1) {
        for (let column = x; column < x + w; column += 1) this.clear(column, row);
      }
      return;
    }
    const x0 = Math.max(0, left);
    const x1 = Math.min(this.w, left + Math.ceil(w));
    if (x1 <= x0) return;
    for (let row = Math.max(0, top); row < Math.min(this.h, top + Math.ceil(h)); row += 1) {
      this.data.fill(0, this.address(x0, row), this.address(x1, row));
    }
  }

  rect(x: number, y: number, w: number, h: number, color: string | undefined): void {
    if (!color || w <= 0 || h <= 0) return;
    const left = this.ox + Math.floor(x), top = this.oy + Math.floor(y);
    const x0 = Math.max(0, left), x1 = Math.min(this.w, left + Math.ceil(w));
    const y0 = Math.max(0, top), y1 = Math.min(this.h, top + Math.ceil(h));
    const [r, g, b, a] = parseColor(color);
    for (let row = y0; row < y1; row += 1) {
      const first = this.address(x0, row), last = this.address(x1, row);
      for (let i = first; i < last; i += STRIDE) this.composite(i, r, g, b, a);
    }
  }

  hline(from: number, to: number, y: number, color: string | undefined): void {
    this.rect(Math.min(from, to), y, Math.floor(Math.abs(to - from)) + 1, 1, color);
  }

  vline(x: number, from: number, to: number, color: string | undefined): void {
    this.rect(x, Math.min(from, to), 1, Math.floor(Math.abs(to - from)) + 1, color);
  }

  line(x0: number, y0: number, x1: number, y1: number, color: string | undefined, size = 1): void {
    if (!color || ![x0, x1, y0, y1].every(Number.isFinite)) return;
    const startX = Math.round(x0), startY = Math.round(y0);
    const dx = Math.round(x1) - startX, dy = Math.round(y1) - startY;
    const samples = Math.max(Math.abs(dx), Math.abs(dy));
    for (let i = 0; i <= samples; i += 1) {
      const denominator = samples || 1;
      const x = startX + Math.sign(dx) * Math.round(Math.abs(dx) * i / denominator);
      const y = startY + Math.sign(dy) * Math.round(Math.abs(dy) * i / denominator);
      if (size <= 1) this.set(x, y, color);
      else this.rect(x, y, size, size, color);
    }
  }

  private ellipsePoints(cx: number, cy: number, rx: number, ry: number, paint: (x: number, y: number, distance: number) => void): void {
    if (!(rx > 0 && ry > 0)) return;
    const left = Math.floor(cx - rx);
    const right = Math.ceil(cx + rx);
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y += 1) {
      const vertical = (y + .5 - cy) / ry;
      const square = vertical * vertical;
      if (square > 1) continue;
      for (let x = left; x <= right; x += 1) {
        const horizontal = (x + .5 - cx) / rx;
        const distance = horizontal * horizontal + square;
        if (distance <= 1) paint(x, y, distance);
      }
    }
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, color: string | undefined): void {
    if (color) this.ellipsePoints(cx, cy, rx, ry, (x, y) => this.set(x, y, color));
  }

  shadow(cx: number, cy: number, rx: number, ry: number, color = '#1c2034', alpha = .22): void {
    const [r, g, b] = parseColor(color);
    const shade = (a: number) => ['rgba(', [r, g, b, a].join(','), ')'].join('');
    const light = shade(alpha);
    const deep = shade(Math.min(1, alpha * 1.35));
    this.ellipsePoints(cx, cy, rx, ry, (x, y, d) => this.under(x, y, d < .45 ? deep : light));
  }

  stamp(rows: readonly string[], x: number, y: number, colors: Palette, mirror = false): void {
    rows.forEach((row, offset) => {
      for (let i = 0; i < row.length; i += 1) {
        const glyph = row[i];
        if (glyph === ' ' || glyph === '.') continue;
        this.set(x + (mirror ? row.length - 1 - i : i), y + offset, colors[glyph]);
      }
    });
  }

  draw(src: PixelBuf, x: number, y: number, mirror = false): void {
    const rootX = this.ox + x;
    const rootY = this.oy + y;
    const input = src.data;
    const direction = mirror ? -1 : 1;
    const firstX = rootX + (mirror ? src.w - 1 : 0);
    for (let row = 0; row < src.h; row += 1) {
      const ty = rootY + row;
      if (ty < 0 || ty >= this.h) continue;
      const end = STRIDE * (row + 1) * src.w;
      let tx = firstX;
      for (let i = STRIDE * row * src.w; i < end; i += STRIDE, tx += direction) {
        if (tx < 0 || tx >= this.w || !input[i + ALPHA]) continue;
        this.composite(this.address(tx, ty), input[i], input[i + 1], input[i + 2], input[i + ALPHA]);
      }
    }
  }

  flipped(): PixelBuf {
    const result = new PixelBuf(this.w, this.h);
    result.draw(this, 0, 0, true);
    return result;
  }

  crop(x: number, y: number, w: number, h: number): PixelBuf {
    const region = new PixelBuf(w, h);
    const x0 = Math.max(0, x), x1 = Math.min(this.w, x + w);
    if (x1 <= x0) return region;
    for (let row = Math.max(0, y); row < Math.min(this.h, y + h); row += 1) {
      const pixels = this.data.subarray(this.address(x0, row), this.address(x1, row));
      region.data.set(pixels, region.address(x0 - x, row - y));
    }
    return region;
  }

  outline(inside?: Rect): void {
    const { w, h, data } = this;
    const left = Math.max(0, inside?.x ?? 0), top = Math.max(0, inside?.y ?? 0);
    const right = Math.min(w, inside ? inside.x + inside.w : w);
    const bottom = Math.min(h, inside ? inside.y + inside.h : h);
    const donors = new Int32Array(w * h);
    const luminance = (i: number) => data[i] * .3 + data[i + 1] * .59 + data[i + 2] * .11;
    const nominate = (x: number, y: number, donor: number, light: number) => {
      if (x < left || x >= right || y < top || y >= bottom) return;
      const target = y * w + x;
      if (data[target * STRIDE + ALPHA] >= 160) return;
      const prior = donors[target] - 1;
      if (prior < 0 || luminance(prior) > light) donors[target] = donor + 1;
    };
    for (let y = Math.max(0, top - 1); y < Math.min(h, bottom + 1); y += 1) {
      for (let x = Math.max(0, left - 1); x < Math.min(w, right + 1); x += 1) {
        const index = this.address(x, y);
        if (data[index + ALPHA] < 160) continue;
        const value = luminance(index);
        nominate(x, y + 1, index, value);
        nominate(x + 1, y, index, value);
        nominate(x - 1, y, index, value);
        nominate(x, y - 1, index, value);
      }
    }
    donors.forEach((encoded, pixel) => {
      if (!encoded) return;
      const i = encoded - 1;
      data.set(parseColor(outlineFor(data[i], data[i + 1], data[i + 2])), pixel * STRIDE);
    });
  }

  bounds(): Rect | null {
    let left = Infinity, right = -1, top = Infinity, bottom = -1;
    for (let offset = ALPHA; offset < this.data.length; offset += STRIDE) {
      if (!this.data[offset]) continue;
      const pixel = (offset - ALPHA) / STRIDE;
      const row = Math.floor(pixel / this.w);
      const column = pixel - row * this.w;
      left = Math.min(left, column);
      right = Math.max(right, column);
      top = Math.min(top, row);
      bottom = row;
    }
    return right < 0 ? null : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
  }

  countOpaque(): number {
    let visible = 0;
    for (let i = ALPHA; i < this.data.length; i += STRIDE) visible += Number(this.data[i] > 0);
    return visible;
  }
}
