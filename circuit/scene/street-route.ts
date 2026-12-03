import { clearPath, nearestStandable, smoothPath } from '../motion-core.mjs';

type Point = { x: number; y: number };
type Stand = (x: number, y: number) => boolean;

const CELL = 8;
const ANCHORS = [
  [4, 4], [2, 4], [6, 4], [4, 2], [4, 6], [2, 2], [6, 2], [2, 6], [6, 6],
] as const;
const NEIGHBORS = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const;

/** Navigation samples the current street. Every accepted link sweeps the same footprint as movement. */
export class StreetRoutes {
  private readonly cols: number;
  private readonly rows: number;
  private readonly anchors: (Point | undefined)[];
  private readonly stand: Stand;

  constructor(width: number, height: number, stand: Stand) {
    this.stand = stand;
    this.cols = Math.ceil(width / CELL);
    this.rows = Math.ceil(height / CELL);
    this.anchors = Array(this.cols * this.rows);
    this.refresh();
  }

  refresh() {
    for (let row = 0; row < this.rows; row++) {
      for (let col = 0; col < this.cols; col++) {
        const offset = ANCHORS.find(([dx, dy]) => this.stand(col * CELL + dx, row * CELL + dy));
        this.anchors[row * this.cols + col] = offset
          ? { x: col * CELL + offset[0], y: row * CELL + offset[1] }
          : undefined;
      }
    }
  }

  private links(point: Point) {
    const col = Math.floor(point.x / CELL), row = Math.floor(point.y / CELL);
    const choices: number[] = [];
    for (let y = Math.max(0, row - 2); y <= Math.min(this.rows - 1, row + 2); y++) {
      for (let x = Math.max(0, col - 2); x <= Math.min(this.cols - 1, col + 2); x++) {
        const id = y * this.cols + x, anchor = this.anchors[id];
        if (anchor && clearPath(point, anchor, this.stand)) choices.push(id);
      }
    }
    const distance = (id: number) => {
      const { x, y } = this.anchors[id]!;
      return (x - point.x) ** 2 + (y - point.y) ** 2;
    };
    return choices.sort((a, b) => distance(a) - distance(b));
  }

  find(from: Point, click: Point): Point[] | null {
    const to = nearestStandable(click.x, click.y, this.stand, 48, 2);
    if (!to) return null;
    if (clearPath(from, to, this.stand)) return [to];
    const ends = new Set(this.links(to)), start = this.links(from);
    if (!ends.size || !start.length) return null;

    const parent = new Int32Array(this.anchors.length).fill(-2);
    const queue = new Int32Array(parent.length);
    let tail = 0;
    for (const id of start) {
      parent[id] = -1;
      queue[tail++] = id;
    }
    for (let head = 0; head < tail; head++) {
      const id = queue[head];
      if (ends.has(id)) {
        const points: Point[] = [];
        for (let node = id; node >= 0; node = parent[node]) points.push(this.anchors[node]!);
        return smoothPath([from, ...points.reverse(), to], this.stand);
      }
      const col = id % this.cols, row = Math.floor(id / this.cols), current = this.anchors[id]!;
      for (const [dx, dy] of NEIGHBORS) {
        const x = col + dx, y = row + dy;
        if (x < 0 || x >= this.cols || y < 0 || y >= this.rows) continue;
        const next = y * this.cols + x, anchor = this.anchors[next];
        if (parent[next] !== -2 || !anchor || !clearPath(current, anchor, this.stand)) continue;
        parent[next] = id;
        queue[tail++] = next;
      }
    }
    return null;
  }
}
