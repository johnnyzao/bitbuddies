// Building walkability grid (1 cell per tile).
// 0 = locked, 1 = free, 2 = free but avoided (seats: A* only passes if needed).

export const BLOCKED = 0;
export const FREE = 1;
export const SEAT = 2;

export class WalkGrid {
  readonly cells: Uint8Array;

  constructor(
    readonly w: number,
    readonly h: number,
    readonly version = 0,
    readonly minX = 0,
    readonly minY = 0,
  ) {
    this.cells = new Uint8Array(w * h);
  }

  inside(x: number, y: number): boolean {
    return x >= this.minX && y >= this.minY && x < this.minX + this.w && y < this.minY + this.h;
  }

  index(x: number, y: number): number {
    return (y - this.minY) * this.w + (x - this.minX);
  }

  get(x: number, y: number): number {
    return this.inside(x, y) ? this.cells[this.index(x, y)] : BLOCKED;
  }

  set(x: number, y: number, v: number): void {
    if (this.inside(x, y)) this.cells[this.index(x, y)] = v;
  }

  walkable(x: number, y: number): boolean {
    return this.get(x, y) !== BLOCKED;
  }

  fill(x: number, y: number, w: number, h: number, v: number): void {
    if (![x, y, w, h, this.w, this.h, this.minX, this.minY].every(Number.isInteger)) {
      for (let row = y; row < y + h; row++) for (let col = x; col < x + w; col++) this.set(col, row, v);
      return;
    }
    const col = Math.max(this.minX, x);
    const width = Math.min(this.minX + this.w, x + w) - col;
    if (width <= 0) return;
    const first = Math.max(this.minY, y);
    const last = Math.min(this.minY + this.h, y + h);
    let offset = this.index(col, first);
    for (let row = first; row < last; row++, offset += this.w) this.cells.fill(v, offset, offset + width);
  }

  /** Nearest open tile in the first eligible band, breaking ties by row, then column. */
  nearestWalkable(x: number, y: number, maxR = 12): { x: number; y: number } | null {
    if (this.walkable(x, y)) return { x, y };
    // Skip bands that cannot reach the map at all.
    const first = Math.max(1, Math.ceil(Math.max(this.minX - x, x - (this.minX + this.w - 1), this.minY - y, y - (this.minY + this.h - 1))));
    for (let radius = first; radius <= maxR; radius++) {
      const west = x - radius, east = x + radius;
      const north = y - radius, south = y + radius;
      const left = Math.max(west, this.minX), right = Math.min(east, this.minX + this.w - 1);
      const top = Math.max(north, this.minY), bottom = Math.min(south, this.minY + this.h - 1);
      let closest: { x: number; y: number } | null = null;
      let distance = Infinity;
      const consider = (column: number, row: number) => {
        const score = (column - x) ** 2 + (row - y) ** 2;
        if (score >= distance || !this.walkable(column, row)) return;
        closest = { x: column, y: row };
        distance = score;
      };
      // Round the clipped starts on the caller's lattice as well (fractional origins).
      for (let row = north + Math.ceil(top - north); row <= bottom; row++) {
        if (row === north || row === south) {
          for (let column = west + Math.ceil(left - west); column <= right; column++) consider(column, row);
        } else {
          if (left === west) consider(west, row);
          if (right === east) consider(east, row);
        }
      }
      if (closest) return closest;
    }
    return null;
  }

  /** Flood contiguous horizontal runs, discovering adjacent runs above and below. */
  reachableFrom(x: number, y: number): Uint8Array {
    const seen = new Uint8Array(this.cells.length);
    if (!this.walkable(x, y)) return seen;
    const todo = [Math.trunc(this.index(x, y))];
    const open = (tile: number) => this.cells[tile] !== BLOCKED && !seen[tile];
    while (todo.length) {
      const tile = todo.pop()!;
      if (!open(tile)) continue;
      const start = tile - tile % this.w;
      const end = start + this.w - 1;
      let left = tile, right = tile;
      while (left > start && open(left - 1)) left--;
      while (right < end && open(right + 1)) right++;
      seen.fill(1, left, right + 1);
      for (const row of [left - this.w, left + this.w]) {
        if (row < 0 || row >= seen.length) continue;
        for (let next = row; next <= row + right - left; next++) {
          if (!open(next)) continue;
          todo.push(next);
          while (next < row + right - left && open(next + 1)) next++;
        }
      }
    }
    return seen;
  }
}
