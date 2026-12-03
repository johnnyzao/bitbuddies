import { expect, it } from 'vitest';
import { PathFinder } from './astar';
import { BLOCKED, FREE, SEAT, WalkGrid } from './grid';

it('leaves a blocked start, avoids occupied seating and keeps an open route to one corner', () => {
  const floor = new WalkGrid(7, 5, 1, -3, 12);
  floor.cells.fill(FREE);
  floor.set(-3, 12, BLOCKED);
  floor.set(-1, 12, SEAT);
  const navigation = new PathFinder(floor);
  const route: number[] = [];
  expect(navigation.find(-3, 12, 3, 16, route)).toBe(true);
  expect(route).toHaveLength(2 * (6 + 4));
  let x = -3, y = 12, heading = '', turns = 0;
  for (let i = 0; i < route.length; i += 2) {
    const nx = route[i], ny = route[i + 1];
    const to = nx === x ? 'vertical' : 'horizontal';
    if (heading && heading !== to) turns++;
    heading = to;
    expect(Math.abs(nx - x) + Math.abs(ny - y)).toBe(1);
    expect(floor.get(nx, ny)).toBe(FREE);
    x = nx; y = ny;
  }
  expect([x, y]).toEqual([3, 16]);
  expect(turns).toBe(1);
  expect(navigation.find(0, 12, -1, 12, route)).toBe(true);
  expect(route).toEqual([-1, 12]);
});

it('resets the caller-held route each time regardless of the previous result', () => {
  const floor = new WalkGrid(9, 5, 1, 8, 2);
  floor.cells.fill(FREE);
  floor.fill(12, 2, 1, 5, BLOCKED);
  const navigation = new PathFinder(floor);
  const route = [0, 0];
  for (let y = 2; y <= 6; y++) {
    expect(navigation.find(8, y, 11, y, route)).toBe(true);
    expect(route).toEqual([9, y, 10, y, 11, y]);
    expect(navigation.find(8, y, 16, y, route)).toBe(false);
    expect(route).toHaveLength(0);
    expect(navigation.find(16, y, 16, y, route)).toBe(true);
    expect(route).toHaveLength(0);
  }
  expect(floor.nearestWalkable(8, 3)).toEqual({ x: 8, y: 3 });
  expect(floor.nearestWalkable(12, 3)?.x).not.toBe(12);
});
