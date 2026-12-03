import { describe, expect, it } from 'vitest';
import { buildAnim, floorRun, furnitureScale } from './anim';

describe('office construction tracks', () => {
  it('reveals the floor before furnishing and sign, then retires the sign before the floor', () => {
    const opening = buildAnim('building', 0.1);
    expect(opening).toMatchObject({ floor: 0.25, walls: 0, sign: 0 });
    expect(furnitureScale(opening, 0)).toBe(0);
    const firstFurniture = buildAnim('building', 0.62);
    expect(firstFurniture).toMatchObject({ floor: 1, walls: 1, sign: 0 });
    expect(furnitureScale(firstFurniture, 0)).toBe(1);
    expect(furnitureScale(firstFurniture, 1)).toBe(0);
    const closing = buildAnim('dismantling', 0.6);
    expect(closing.floor).toBe(1);
    expect(closing.walls).toBeLessThan(1);
    expect(closing.sign).toBe(0);
  });

  it('provides a diagonal run per row and never retracts during construction', () => {
    const widths = (coverage: number) => Array.from({ length: 5 }, (_, row) => floorRun(8, 5, row, coverage));
    expect(widths(0)).toEqual([0, 0, 0, 0, 0]);
    expect(widths(0.25)).toEqual([4, 3, 2, 1, 0]);
    expect(widths(1)).toEqual([8, 8, 8, 8, 8]);
    for (let frame = 2; frame <= 100; frame++) {
      const current = widths(frame / 100);
      const previous = widths((frame - 1) / 100);
      expect(current.every((width, row) => width >= previous[row])).toBe(true);
    }
  });
});
