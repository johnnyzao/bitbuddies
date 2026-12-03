import { describe, expect, it } from 'vitest';
import { BLOCKED, FREE, SEAT, WalkGrid } from './grid';

describe('office tile recovery', () => {
  it('uses the first band and settles equal distances from top to bottom and left to right', () => {
    const grid = new WalkGrid(10, 10, 1, -4, -4);
    grid.set(-2, -2, SEAT);
    grid.set(2, -2, FREE);
    grid.set(-2, 2, FREE);
    grid.set(3, 0, FREE);
    expect(grid.nearestWalkable(0, 0, 1)).toBeNull();
    expect(grid.nearestWalkable(0, 0)).toEqual({ x: -2, y: -2 });
    expect(grid.nearestWalkable(5, 0, 2)).toEqual({ x: 3, y: 0 });
    expect(grid.nearestWalkable(-7, -2, 4)).toBeNull();
    expect(grid.nearestWalkable(-7, -2, 5)).toEqual({ x: -2, y: -2 });
  });

  it('resolves both branches of a fork without joining diagonals or wrapping a row', () => {
    const grid = new WalkGrid(7, 4, 1, -3, -1);
    grid.fill(-3, -1, 5, 1, FREE);
    grid.fill(-3, 0, 5, 1, FREE);
    grid.set(-2, 0, BLOCKED);
    grid.set(0, 0, BLOCKED);
    grid.set(-3, 1, SEAT);
    grid.set(-1, 1, FREE);
    grid.set(1, 1, FREE);
    grid.set(2, 2, FREE);
    grid.set(3, 0, FREE);
    const found = grid.reachableFrom(-1, -1);
    const cells = (value: Uint8Array) => Array.from({ length: 4 }, (_, row) => Array.from(value.slice(row * 7, row * 7 + 7)));
    expect(cells(found)).toEqual([
      [1, 1, 1, 1, 1, 0, 0],
      [1, 0, 1, 0, 1, 0, 0],
      [1, 0, 1, 0, 1, 0, 0],
      [0, 0, 0, 0, 0, 0, 0],
    ]);
    expect(grid.reachableFrom(-2, 0).some(Boolean)).toBe(false);
  });
});
