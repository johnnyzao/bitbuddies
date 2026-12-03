import { describe, expect, it } from 'vitest';
import { signalCrosses, signalMotion, signalSocket, signalSlots, signalTail } from './office-signal-layout';

describe('head signal motion', () => {
  it('lets the glyph land before opening the caption and does not rejump while the request is pending', () => {
    expect(signalMotion(75, true)).toMatchObject({ lift: 1, reveal: 0 });
    expect(signalMotion(150, true)).toMatchObject({ lift: 0, reveal: 0 });
    expect(signalMotion(225, true)).toMatchObject({ lift: 0, reveal: .5 });
    expect(signalMotion(280, true)).toMatchObject({ lift: 0, reveal: 1 });
    expect(signalMotion(2600, true)).toMatchObject({ lift: 0, reveal: 1 });
    expect(signalMotion(2600, true).glint).toBeGreaterThan(0);
  });

  it('uses the visible glyph edge above or beside the icon', () => {
    const ink = { x: 80, y: 145, w: 16, h: 12 };
    expect(signalSocket(ink, 'above')).toEqual({ x: 88, y: 143.5 });
    expect(signalSocket(ink, 'left')).toEqual({ x: 78.5, y: 151 });
    expect(signalSocket(ink, 'right')).toEqual({ x: 97.5, y: 151 });
    const [above] = signalSlots(ink, 100, 19, -1);
    expect(signalTail(above, ink)?.tip).toEqual({ x: 88, y: 143.5 });
  });

  it('rejects tails across another sprite and offers outside alternatives', () => {
    const ink = { x: 100, y: 101, w: 16, h: 16 };
    const path = signalTail({ x: 83, y: 70, w: 50, h: 20, edge: 'above', bias: 0 }, ink)!;
    expect(signalCrosses(path, [{ x: 105, y: 92, w: 6, h: 4 }])).toBe(true);
    expect(signalCrosses(path, [{ x: 118, y: 92, w: 6, h: 4 }])).toBe(false);
    expect(signalSlots(ink, 86, 19, -1).find(box => box.edge !== 'above')?.edge).toBe('left');
  });
});
