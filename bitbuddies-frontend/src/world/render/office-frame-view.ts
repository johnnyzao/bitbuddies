import type { Rect } from '../../art/api';

type FrameTransform = { scale: number; ox: number; oy: number };
type Backdrop = { width: number; height: number };

/** Clip in world pixels before queueing work for the depths of the office scene. */
export class OfficeFrameView {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;

  constructor({ scale, ox, oy }: FrameTransform, width: number, height: number) {
    this.x0 = -ox / scale;
    this.y0 = -oy / scale;
    this.x1 = this.x0 + width / scale;
    this.y1 = this.y0 + height / scale;
  }

  readonly intersects = (x: number, y: number, width: number, height: number): boolean =>
    Math.min(this.x1, x + width) > Math.max(this.x0, x) &&
    Math.min(this.y1, y + height) > Math.max(this.y0, y);

  /** One source pixel of bleed lets the tiled backdrop meet adjacent layers after projection. */
  backdropCrop(backdrop: Backdrop, originX: number, originY: number): Rect | undefined {
    const x = Math.max(0, Math.floor(this.x0 - originX) - 1);
    const y = Math.max(0, Math.floor(this.y0 - originY) - 1);
    const right = Math.min(backdrop.width, x + Math.ceil(this.x1 - this.x0) + 3);
    const bottom = Math.min(backdrop.height, y + Math.ceil(this.y1 - this.y0) + 3);
    return right > x && bottom > y ? { x, y, w: right - x, h: bottom - y } : undefined;
  }
}

/** Sample each sign sprite once without placing office state on the art cache. */
export class OfficeSignContrast {
  private readonly cache = new WeakMap<HTMLCanvasElement, boolean>();

  dark(canvas: HTMLCanvasElement, crop: Rect = { x: 2, y: 2, w: canvas.width - 4, h: canvas.height - 4 }): boolean {
    const previous = this.cache.get(canvas);
    if (previous !== undefined) return previous;
    let result = false;
    try {
      const pixels = canvas.getContext('2d')?.getImageData(crop.x, crop.y, Math.max(1, crop.w), Math.max(1, crop.h)).data;
      if (pixels) {
        let visible = 0, luma = 0;
        for (let at = 0; at < pixels.length; at += 4) {
          if (pixels[at + 3] < 128) continue;
          luma += pixels[at] * .2126 + pixels[at + 1] * .7152 + pixels[at + 2] * .0722;
          visible++;
        }
        result = luma < visible * 120;
      }
    } catch {
      // If the canvas cannot be read, use the standard light-sign lettering.
    }
    this.cache.set(canvas, result);
    return result;
  }
}
