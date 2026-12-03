import { describe, expect, it } from 'vitest';
import { TILE } from '../../art/api';
import { markerRect, markerSide, OfficeHeadRows } from './office-inactivity';

describe('office inactivity indicators', () => {
  it('only considers visible heads less than 2.2 tiles away on nearly the same row', () => {
    const target = { x: 100, feetY: 19, visible: true };
    const close = [
      { x: 100, feetY: 19, visible: true },
      { x: 99, feetY: 29, visible: false },
      { x: 110, feetY: 30, visible: true },
      { x: 100 + 2.2 * TILE + 1, feetY: 19, visible: true },
      { x: 90, feetY: 9, visible: true },
    ];
    expect(new OfficeHeadRows(close).neighbors(target)).toEqual({ left: true, right: false });
    expect(new OfficeHeadRows([...close, { x: 101, feetY: 29, visible: true }]).neighbors(target)).toEqual({ left: true, right: true });
  });

  it('prefers the open side, breaking ties on the agent seed', () => {
    expect(markerSide(2, { left: false, right: false })).toBe(-1);
    expect(markerSide(3, { left: true, right: true })).toBe(1);
    expect(markerSide(2, { left: true, right: false })).toBe(1);
    expect(markerSide(3, { left: false, right: true })).toBe(-1);
  });

  it('anchors to the character contour, limiting reach into a neighboring seat', () => {
    const character = { bx: 30, by: 11, bw: 16 };
    const art = { width: 20, height: 10 };
    expect(markerRect(character, -1, art, 2, false)).toEqual({ x: -4, y: 13, width: 40, height: 20, mirrored: false });
    expect(markerRect(character, 1, art, 2, true)).toEqual({ x: 15, y: 13, width: 40, height: 20, mirrored: true });
  });
});
