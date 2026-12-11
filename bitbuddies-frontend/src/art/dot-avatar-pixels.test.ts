import { describe, expect, it } from 'vitest';
import { DOT_AVATAR_EDGE as edge, normalizeDotAvatar, readDotAvatarPixels } from './dot-avatar-pixels';

const blank = () => new Uint8ClampedArray(edge * edge * 4);
const pixel = (x: number, y: number) => (y * edge + x) * 4;

describe('Dot avatar imports', () => {
  it('removes only the connected backdrop and preserves enclosed details', () => {
    const raw = blank();
    for (let y = 0; y < edge; y++) for (let x = 0; x < edge; x++) {
      const inside = x >= 5 && x <= 10 && y >= 5 && y <= 10;
      raw.set(inside && !(x === 7 && y === 7) ? [221, 100, 25, 255] : [238, 238, 238, 255], pixel(x, y));
    }
    const raster = readDotAvatarPixels(normalizeDotAvatar(raw))!;
    expect(raster.slice(0, 4)).toEqual(Uint8ClampedArray.of(0, 0, 0, 0));
    expect(raster.slice(pixel(5, 5), pixel(5, 5) + 4)).toEqual(Uint8ClampedArray.of(221, 102, 17, 255));
    expect(raster[pixel(7, 7) + 3]).toBe(255);
  });

  it('keeps already-transparent artwork and discards hidden pixel data', () => {
    const raw = blank();
    raw.set([100, 110, 120, 0], 0);
    for (let x = 6; x <= 9; x++) raw.set([20, 77, 188, 240], pixel(x, 8));
    const raster = readDotAvatarPixels(normalizeDotAvatar(raw))!;
    expect(raster.slice(0, 4)).toEqual(Uint8ClampedArray.of(0, 0, 0, 0));
    expect(raster[pixel(7, 8) + 3]).toBe(255);
  });

  it('rejects empty images, invalid size, SVG and invalid raster encoding', () => {
    expect(normalizeDotAvatar(blank())).toBeUndefined();
    expect(normalizeDotAvatar(new Uint8ClampedArray(32))).toBeUndefined();
    expect(readDotAvatarPixels('data:image/svg+xml,<svg/>')).toBeUndefined();
    expect(readDotAvatarPixels('A'.repeat(1366) + '==')).toBeUndefined();
  });
});
