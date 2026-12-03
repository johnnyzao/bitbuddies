import { describe, expect, it, vi } from 'vitest';
import { OfficeFrameView, OfficeSignContrast } from './office-frame-view';

describe('office frame view', () => {
  it('clips at the camera edges without losing the backdrop bleed', () => {
    const view = new OfficeFrameView({ scale: 2, ox: -6, oy: -10 }, 20, 40);
    expect(view).toMatchObject({ x0: 3, y0: 5, x1: 13, y1: 25 });
    expect(view.intersects(0, 5, 3, 10)).toBe(false);
    expect(view.intersects(0, 5, 4, 10)).toBe(true);
    expect(view.intersects(13, 5, 3, 10)).toBe(false);
    expect(view.backdropCrop({ width: 14, height: 100 }, 0, 0)).toEqual({ x: 2, y: 4, w: 12, h: 23 });
    expect(view.backdropCrop({ width: 1, height: 1 }, 0, 0)).toBeUndefined();
  });

  it('uses the sign crop, ignores transparent pixels and caches the result off the canvas', () => {
    const sample = vi.fn(() => ({ data: new Uint8ClampedArray([255, 255, 255, 0, 20, 20, 20, 255]) }));
    const image = Object.freeze({ width: 12, height: 8, getContext: () => ({ getImageData: sample }) }) as unknown as HTMLCanvasElement;
    const contrast = new OfficeSignContrast();
    expect(contrast.dark(image, { x: 3, y: 1, w: 2, h: 1 })).toBe(true);
    expect(contrast.dark(image)).toBe(true);
    expect(sample).toHaveBeenCalledExactlyOnceWith(3, 1, 2, 1);
  });
});
