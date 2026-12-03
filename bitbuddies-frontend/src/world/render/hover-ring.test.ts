import { describe, expect, it } from 'vitest';
import { drawHoverRing } from './hover-ring';

function paint(elapsed: number, night: boolean, foreground: boolean) {
  const pixels = new Map<string, string>();
  const ctx = {
    fillStyle: '',
    fillRect(x: number, y: number, width: number) {
      for (let dx = 0; dx < width; dx++) pixels.set(`${x + dx},${y}`, this.fillStyle);
    },
  };
  drawHoverRing(ctx as unknown as CanvasRenderingContext2D, 0, 0, elapsed, night, foreground);
  return pixels;
}

describe('focus ring', () => {
  it('sets the two steps to 60 and 120 ms and retains the pose', () => {
    expect(paint(59, false, true).get('8,1')).toBeUndefined();
    expect(paint(60, false, true).get('8,1')).toBe('#d1e0e7');
    expect(paint(119, false, true).get('11,0')).toBeUndefined();
    expect(paint(120, false, true).get('11,0')).toBe('#d1e0e7');
    expect(paint(Infinity, false, true)).toEqual(paint(120, false, true));
  });

  it('maintains geometry and applies the colors of Day and Night to both planes', () => {
    expect([...paint(120, false, false).keys()]).toEqual([...paint(120, true, false).keys()]);
    expect([...paint(120, false, true).keys()]).toEqual([...paint(120, true, true).keys()]);
    expect(paint(120, false, false).get('0,-4')).toBe('#21506c');
    expect(paint(120, true, false).get('0,-4')).toBe('#28536f');
    expect(paint(120, true, true).get('11,0')).toBe('#a9defe');
  });
});
