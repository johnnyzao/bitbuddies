import type { Dir } from '../../art/api';
import { FOOT_DX, FOOT_DY, TILE } from '../constants';
import type { PatioKind, PatioLayout } from './patios';
import type { SpotDef, TileRect } from './types';

type Point = readonly [x: number, y: number];
type Position = readonly [x: number, y: number, dir: Dir];

// Tiles follow the paving and avoid the furniture, the pond and the telescope supports.
// The route is written on the 256 × 160 artwork grid and works from either end.
const PLANS: Readonly<Record<PatioKind, { walks: readonly (readonly Point[])[]; positions: readonly Position[] }>> = {
  vineyard: {
    walks: [[[8, 0], [8, 9]], [[5, 6], [10, 6]]],
    positions: [[5, 6, 'up'], [10, 6, 'up']],
  },
  koi: {
    walks: [[[8, 0], [13, 0], [13, 1], [14, 1], [14, 5], [13, 5], [13, 6], [12, 6], [12, 7], [8, 7], [8, 9]]],
    positions: [[14, 4, 'left'], [11, 0, 'down']],
  },
  pottery: {
    walks: [[[7, 0], [7, 9]], [[6, 5], [7, 5]]],
    positions: [[7, 5, 'right'], [6, 5, 'left']],
  },
  chess: {
    walks: [[[7, 0], [7, 1], [6, 1], [6, 7], [7, 7], [7, 9]], [[6, 2], [8, 2], [8, 5]]],
    positions: [[8, 5, 'left'], [6, 4, 'left']],
  },
  observatory: {
    walks: [[[7, 0], [7, 2], [6, 2], [6, 3], [5, 3], [5, 7], [7, 7], [7, 9]], [[5, 4], [6, 4]]],
    positions: [[6, 4, 'up']],
  },
};

export function patioWalkable(patio: PatioLayout): TileRect[] {
  const x = patio.x / TILE;
  const y = patio.y / TILE;
  const paths = PLANS[patio.kind].walks;
  return [
    { x: x + 7, y, w: 2, h: 1 },
    { x: x + 7, y: y + 9, w: 2, h: 1 },
    ...paths.flatMap(path => path.slice(1).map(([bx, by], i) => {
      const [ax, ay] = path[i];
      return { x: x + Math.min(ax, bx), y: y + Math.min(ay, by), w: Math.abs(ax - bx) + 1, h: Math.abs(ay - by) + 1 };
    })),
  ];
}

export function patioSpots(patio: PatioLayout): SpotDef[] {
  return PLANS[patio.kind].positions.map(([x, y, dir], i) => {
    const tx = patio.x / TILE + x;
    const ty = patio.y / TILE + y;
    return { id: `${patio.id}:${i}`, kind: 'patio', areaId: patio.id, tx, ty, x: tx * TILE + FOOT_DX, y: ty * TILE + FOOT_DY, dir };
  });
}
