import { TILE } from '../../art/api';

interface HeadPoint {
  x: number;
  feetY: number;
  visible: boolean;
}

export type Side = -1 | 1;
const ROW_HEIGHT = 10;
const NEIGHBOR_RANGE = 2.2 * TILE;

export class OfficeHeadRows {
  private readonly rows = new Map<number, HeadPoint[]>();

  constructor(heads: Iterable<HeadPoint>) {
    for (const head of heads) {
      if (!head.visible) continue;
      const row = Math.floor(head.feetY / ROW_HEIGHT);
      const points = this.rows.get(row);
      if (points) points.push(head);
      else this.rows.set(row, [head]);
    }
  }

  neighbors(head: HeadPoint): { left: boolean; right: boolean } {
    let left = false;
    let right = false;
    const row = Math.floor(head.feetY / ROW_HEIGHT);
    for (let key = row - 1; key <= row + 1; key++) {
      const points = this.rows.get(key);
      if (!points) continue;
      for (const other of points) {
        const dx = other.x - head.x;
        if (!dx || Math.abs(dx) >= NEIGHBOR_RANGE || Math.abs(other.feetY - head.feetY) > ROW_HEIGHT) continue;
        if (dx < 0) left = true;
        else right = true;
        if (left && right) return { left, right };
      }
    }
    return { left, right };
  }
}

export function markerSide(seed: number, neighbors: { left: boolean; right: boolean }): Side {
  if (neighbors.left !== neighbors.right) return neighbors.right ? -1 : 1;
  return (seed & 1) === 0 ? -1 : 1;
}

export function markerRect(
  anchor: { bx: number; by: number; bw: number }, side: Side,
  size: { width: number; height: number }, scale: number, crowded: boolean,
): { x: number; y: number; width: number; height: number; mirrored: boolean } {
  const width = size.width * scale;
  const height = size.height * scale;
  const overhang = scale * (size.width - 3);
  const reach = crowded ? Math.min(overhang, 9) : overhang;
  const x = side < 0 ? anchor.bx - reach : anchor.bx + anchor.bw + reach - width;
  return { x: Math.round(x), y: Math.round(anchor.by + 2), width, height, mirrored: side > 0 };
}
