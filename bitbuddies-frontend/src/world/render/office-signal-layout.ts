export interface SignalPoint { x: number; y: number }
export interface SignalBox extends SignalPoint { w: number; h: number }
export type SignalEdge = 'above' | 'left' | 'right';
export interface SignalSlot extends SignalBox { edge: SignalEdge; bias: number }
export interface SignalTail { base: SignalPoint; elbow: SignalPoint; tip: SignalPoint; length: number }

const clamp = (n: number, low = 0, high = 1) => Math.max(low, Math.min(high, n));
export const SIGNAL_CLEARANCE = 1.5;
export const SIGNAL_DELAY = 170;

export function signalMotion(age: number, urgent: boolean) {
  const reminder = (age - 2500) % 2550;
  return {
    lift: age < 150 ? Math.sin(Math.PI * clamp(age / 150)) : 0,
    reveal: clamp((age - SIGNAL_DELAY) / 110),
    glint: urgent && age >= 2500 && reminder < 220 ? .0925 * Math.sin(Math.PI * reminder / 220) : 0,
  };
}

export function signalSocket(ink: SignalBox, edge: SignalEdge): SignalPoint {
  const { x, y, w, h } = ink;
  return edge === 'above' ? { x: x + w / 2, y: y - SIGNAL_CLEARANCE }
    : { x: edge === 'right' ? x + w + SIGNAL_CLEARANCE : x - SIGNAL_CLEARANCE, y: y + h / 2 };
}

export function signalTail(box: SignalSlot, ink: SignalBox): SignalTail | undefined {
  const { edge, x, y, w, h } = box;
  const tip = signalSocket(ink, edge);
  const horizontal = edge !== 'above';
  const base = horizontal
    ? { x: edge === 'right' ? x + .4 : x + w - .4, y: clamp(tip.y, y + 6, y + h - 6) }
    : { x: clamp(tip.x, x + 8, x + w - 8), y: y + h - .4 };
  if (edge === 'above' ? tip.y <= base.y : edge === 'right' ? tip.x >= base.x : tip.x <= base.x) return;
  const elbow = horizontal ? { x: tip.x + .58 * (base.x - tip.x), y: base.y } : { x: base.x, y: tip.y + .58 * (base.y - tip.y) };
  return { base, elbow, tip, length: Math.hypot(base.x - tip.x, base.y - tip.y) };
}

export function signalSlots(ink: SignalBox, w: number, h: number, outer: number): SignalSlot[] {
  const cx = ink.x + ink.w / 2, cy = ink.y + ink.h / 2;
  const above = [0, 7, 14, 21].flatMap(dy => [0, outer * 17, -outer * 17, outer * 32, -outer * 32].map(dx =>
    ({ x: cx - w / 2 + dx, y: ink.y - h - 6 - dy, w, h, edge: 'above' as const, bias: 0 })));
  const beside = [0, -9, 9, -18, 18].flatMap(dy => [outer, -outer].map(dir =>
    ({ x: dir > 0 ? ink.x + ink.w + 6 : ink.x - w - 6, y: cy - h / 2 + dy,
      w, h, edge: dir > 0 ? 'right' as const : 'left' as const, bias: dir === outer ? 7 : 13 })));
  return [...above, ...beside];
}

export function signalCrosses(tail: SignalTail, boxes: readonly SignalBox[]): boolean {
  const segments = [[tail.base, tail.elbow], [tail.elbow, tail.tip]];
  for (const [a, b] of segments) {
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)));
    for (let i = 0; i <= steps; i++) {
      const x = a.x + (b.x - a.x) * i / steps, y = a.y + (b.y - a.y) * i / steps;
      if (boxes.some(r => x > r.x - .6 && x < r.x + r.w + .6 && y > r.y - .6 && y < r.y + r.h + .6)) return true;
    }
  }
  return false;
}
