import { describe, expect, it } from 'vitest';
import { OverlayOccupancy } from './overlay-occupancy';

describe('office overlay reservations', () => {
  it('finds reservations across screen bands, without treating touching edges as overlaps', () => {
    const frame = new OverlayOccupancy();
    frame.add(20, -8, 84, 40);
    expect(frame.covers(40, -9, 15, 2)).toBe(true);
    expect(frame.covers(103, 27, 16, 8)).toBe(true);
    expect(frame.covers(104, 22, 16, 6)).toBe(false);
    expect(frame.covers(60, 32, 16, 6)).toBe(false);
    frame.clear();
    expect(frame.covers(40, -9, 15, 2)).toBe(false);
    frame.add(0, 40, 100, 8);
    expect(frame.covers(40, 46, 1, 1)).toBe(true);
    expect(frame.covers(40, 40, 0, 2)).toBe(false);
  });
});
