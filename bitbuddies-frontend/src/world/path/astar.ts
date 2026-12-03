import { BLOCKED, SEAT, type WalkGrid } from './grid';

const STEPS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
const FLOOR = 20;
const CHAIR = 120;
const TURN = 7;

// Each move raises the estimated total cost by at most CHAIR + TURN + FLOOR.
// The circular buckets cover that window, so they can be reused without a heap.
const BUCKETS = CHAIR + TURN + FLOOR + 1;

export class PathFinder {
  private readonly queue: number[][] = Array.from({ length: BUCKETS }, () => []);
  private costs = new Uint32Array(0);
  private parents = new Int32Array(0);
  private visited = new Uint32Array(0);
  private search = 0;

  constructor(private grid: WalkGrid) {
    this.setGrid(grid);
  }

  setGrid(grid: WalkGrid): void {
    this.grid = grid;
    // Arriving from different directions can change the cost of the next move.
    // Keep an independent best cost for each arrival direction at each tile.
    const size = grid.cells.length * STEPS.length;
    if (this.costs.length === size) return;
    this.costs = new Uint32Array(size);
    this.parents = new Int32Array(size);
    this.visited = new Uint32Array(size);
    this.search = 0;
  }

  /** Write destination-inclusive [x, y] pairs to out. A blocked start can still be left. */
  find(sx: number, sy: number, gx: number, gy: number, out: number[]): boolean {
    out.length = 0;
    const grid = this.grid;
    if (![sx, sy, gx, gy].every(Number.isInteger) || !grid.inside(sx, sy) || !grid.walkable(gx, gy)) return false;
    if (sx === gx && sy === gy) return true;

    for (const bucket of this.queue) bucket.length = 0;
    if (++this.search > 0xffffffff) {
      this.visited.fill(0);
      this.search = 1;
    }

    const total = grid.cells.length * STEPS.length;
    const start = grid.index(sx, sy);
    const distance = (x: number, y: number) => FLOOR * (Math.abs(gx - x) + Math.abs(gy - y));
    let priority = distance(sx, sy);
    this.queue[priority % BUCKETS].push(total);
    let pending = 1;

    while (pending > 0) {
      const state = this.queue[priority % BUCKETS].pop();
      if (state === undefined) {
        priority++;
        continue;
      }
      pending--;
      const cell = state === total ? start : Math.floor(state / STEPS.length);
      const x = grid.minX + cell % grid.w;
      const y = grid.minY + Math.floor(cell / grid.w);
      const cost = state === total ? 0 : this.costs[state];
      if (cost + distance(x, y) !== priority) continue;

      if (x === gx && y === gy) {
        for (let cursor = state; cursor !== total; cursor = this.parents[cursor]) {
          const tile = Math.floor(cursor / STEPS.length);
          out.push(grid.minY + Math.floor(tile / grid.w), grid.minX + tile % grid.w);
        }
        out.reverse();
        return true;
      }

      for (let direction = 0; direction < STEPS.length; direction++) {
        const [dx, dy] = STEPS[direction];
        const nextX = x + dx;
        const nextY = y + dy;
        const terrain = grid.get(nextX, nextY);
        if (terrain === BLOCKED) continue;
        const next = grid.index(nextX, nextY) * STEPS.length + direction;
        const remaining = distance(nextX, nextY);
        const turn = state !== total && state % STEPS.length !== direction ? TURN : 0;
        const nextCost = cost + turn + (terrain === SEAT && remaining > 0 ? CHAIR : FLOOR);
        if (this.visited[next] === this.search && this.costs[next] <= nextCost) continue;
        this.visited[next] = this.search;
        this.costs[next] = nextCost;
        this.parents[next] = state;
        this.queue[(nextCost + remaining) % BUCKETS].push(next);
        pending++;
      }
    }
    return false;
  }
}
