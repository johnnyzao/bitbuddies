import type { Rect } from '../art/api';

export const RECEPTION_OPEN_MS = 690;
export const RECEPTION_CLOSE_MS = 465;

type Point = { x: number; y: number };
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const range = (p: number, from: number, to: number) => clamp((p - from) / (to - from));
const smooth = (p: number) => p * p * (3 - 2 * p);
const fade = (p: number, start: number, lit: number, dim: number, end: number) => range(p, start, lit) * (1 - range(p, dim, end));

/** The fixed-size slip and its trails share one reversible timeline. */
export function receptionFlight(progress: number, desk: Rect | null, center: Point) {
  const p = clamp(progress);
  const travel = smooth(range(p, .12, .68));
  const panel = smooth(range(p, desk ? .61 : .13, desk ? .96 : .8));
  const from = desk ? { x: desk.x + desk.w / 2, y: desk.y + desk.h / 2 } : center;
  const dx = center.x - from.x, dy = center.y - from.y;
  const arc = Math.min(42, center.y * .32);
  const slip = desk ? {
    x: from.x + dx * travel,
    y: from.y + dy * travel - arc * Math.sin(Math.PI * travel),
    angle: (1 - travel) * -16 + Math.sin(Math.PI * travel) * 24,
    opacity: fade(p, .10, .20, .63, .78),
    trailOpacity: fade(p, .18, .33, .61, .74),
  } : null;
  return {
    shade: .62 * smooth(range(p, .11, .73)),
    panel,
    panelY: 7 * (1 - panel),
    deskFrame: desk ? Math.round(smooth(range(p, .06, .36)) * 4) : 0,
    slip,
    trails: slip && slip.trailOpacity > 0
      ? slipTrails(slip, travel, dx, dy - Math.cos(Math.PI * travel) * Math.PI * arc, center.x * 2)
      : [],
  };
}

function slipTrails(tip: Point, travel: number, dx: number, dy: number, width: number): string[] {
  const norm = Math.hypot(dx, dy) || 1, ux = dx / norm, uy = dy / norm;
  const spread = smooth(range(travel, .03, .35));
  const length = (width < 550 ? 62 : 93) * spread;
  const point = (back: number, side: number) => `${(tip.x - ux * back - uy * side).toFixed(1)} ${(tip.y - uy * back + ux * side).toFixed(1)}`;
  return [-25, 3, 25].map((offset, index) => {
    const side = offset * spread;
    const tail = length * [.88, 1, .76][index]!;
    return `M ${point(tail, side)} C ${point(tail * .67, side * 1.14 + 6 * spread)}, ${point(28 * spread, side * .33)}, ${point(9, 0)}`;
  });
}
