import { expect, it } from 'vitest';
import { PathFinder } from './astar';
import { BLOCKED, FREE, SEAT, WalkGrid } from './grid';

type Point = readonly [number, number];
type Route = { point: Point; vector?: string; cost: number };
const adjacent: Point[] = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const same = ([ax, ay]: Point, [bx, by]: Point) => ax === bx && ay === by;

function extend(grid: WalkGrid, goal: Point, from: Route, to: Point): Route {
  const vector = `${to[0] - from.point[0]},${to[1] - from.point[1]}`;
  const corner = from.vector === undefined || from.vector === vector ? 0 : 7;
  const furniture = grid.get(...to) === SEAT && !same(to, goal) ? 100 : 0;
  return { point: to, vector, cost: from.cost + 20 + corner + furniture };
}

// Exhaustive frontier ordered only by cost, with no heuristic or circular queue.
function cheapest(grid: WalkGrid, from: Point, goal: Point): number | undefined {
  if (!grid.walkable(...goal)) return undefined;
  const pending: Route[] = [{ point: from, cost: 0 }];
  const settled = new Set<string>();
  for (;;) {
    pending.sort((a, b) => b.cost - a.cost);
    const state = pending.pop();
    if (!state) return undefined;
    const key = `${state.point}/${state.vector}`;
    if (settled.has(key)) continue;
    settled.add(key);
    if (same(state.point, goal)) return state.cost;
    const [x, y] = state.point;
    for (const [dx, dy] of adjacent) {
      const step: Point = [x + dx, y + dy];
      if (grid.walkable(...step)) pending.push(extend(grid, goal, state, step));
    }
  }
}

function checkRoute(path: PathFinder, grid: WalkGrid, from: Point, goal: Point, trail: number[]) {
  const expected = cheapest(grid, from, goal);
  const found = path.find(...from, ...goal, trail);
  expect(found, `${from} to ${goal}`).toBe(expected !== undefined);
  if (!found) { expect(trail).toEqual([]); return; }
  let state: Route = { point: from, cost: 0 };
  expect(trail.length % 2).toBe(0);
  for (let i = 0; i < trail.length; i += 2) {
    const step: Point = [trail[i], trail[i + 1]];
    const [x, y] = state.point;
    expect(Math.abs(x - step[0]) + Math.abs(y - step[1])).toBe(1);
    expect(grid.walkable(...step)).toBe(true);
    state = extend(grid, goal, state, step);
  }
  expect(state.point).toEqual(goal);
  expect(state.cost).toBe(expected);
}

it.each([3, 5, 7, 11, 13, 17, 19, 23])('finds the least-cost route through floor, corners and seats on plan %s', seed => {
  const grid = new WalkGrid(7, 6, 0, -3, -2);
  for (let x = -3; x <= 3; x++) for (let y = -2; y <= 3; y++) {
    const chosen = Math.abs((x + 2 * y) * (y - seed) + x * x * seed) % 17;
    grid.set(x, y, chosen < 4 ? BLOCKED : chosen < 7 ? SEAT : FREE);
  }
  const finder = new PathFinder(grid);
  const out: number[] = [];
  for (const start of [[-3, -2], [1, 0], [3, 3]] as const) {
    for (const end of [[-3, -2], [3, 0], [0, 1], [-2, 3], [3, 3]] as const) checkRoute(finder, grid, start, end, out);
  }
});

it('reuses the search after a same-size map change and clears invalid output', () => {
  const grid = new WalkGrid(4, 3), shifted = new WalkGrid(4, 3, 1, 4, 5);
  grid.cells.fill(FREE);
  shifted.cells.fill(FREE);
  const finder = new PathFinder(grid);
  const trail: number[] = [];
  checkRoute(finder, grid, [0, 0], [3, 2], trail);
  finder.setGrid(shifted);
  checkRoute(finder, shifted, [4, 5], [7, 7], trail);
  expect(finder.find(4.5, 5, 7, 7, trail)).toBe(false);
  expect(trail).toHaveLength(0);
  expect(shifted.nearestWalkable(0, 0, 2)).toBeNull();
  expect(shifted.nearestWalkable(3, 4)).toEqual({ x: 4, y: 5 });
});
