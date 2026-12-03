export interface BuildAnim {
  floor: number;
  walls: number;
  sign: number;
  mode: 'none' | 'build' | 'dismantle';
  p: number;
}

export const NO_ANIM: BuildAnim = { floor: 1, walls: 1, sign: 1, mode: 'none', p: 1 };

type Segment = readonly [at: number, span: number, curve?: (t: number) => number];
type Layer = 'floor' | 'walls' | 'sign';
const saturate = (t: number) => Math.min(1, Math.max(0, t));
const settle = (t: number) => 1 - (1 - t) ** 3;

const arrival = {
  floor: [0, 0.4],
  walls: [0.22, 0.3, settle],
  sign: [0.84, 0.16, settle],
} satisfies Record<Layer, Segment>;

const departure = {
  sign: [0, 0.15],
  walls: [0.47, 0.25],
  floor: [0.7, 0.3],
} satisfies Record<Layer, Segment>;

function sample(progress: number, [start, length, curve]: Segment): number {
  const local = saturate((progress - start) / length);
  return curve ? curve(local) : local;
}

/** Compose a frame from the independent floor, walls and sign tracks. */
export function buildAnim(phase: string, p: number): BuildAnim {
  if (phase !== 'building' && phase !== 'dismantling') return NO_ANIM;
  const removing = phase === 'dismantling';
  const timeline = removing ? departure : arrival;
  const sampleLayer = (track: Segment) => removing ? 1 - sample(p, track) : sample(p, track);
  return {
    floor: sampleLayer(timeline.floor),
    walls: sampleLayer(timeline.walls),
    sign: sampleLayer(timeline.sign),
    mode: removing ? 'dismantle' : 'build',
    p,
  };
}

export function patioOpacity(phase?: string, progress = 0): number {
  if (!phase || phase === 'gone') return 1;
  return 1 - buildAnim(phase, progress).floor;
}

const spring = 1.70158;
const departureCurve = (t: number) => 1 - t ** 2 * ((1 + spring) * t - spring);
const arrivalCurve = (t: number) => departureCurve(1 - t);

export function furnitureScale(frame: BuildAnim, order: number): number {
  if (frame.mode === 'none') return 1;
  const removing = frame.mode === 'dismantle';
  const start = removing ? 0.33 * (1 - order) : 0.48 + 0.36 * order;
  const progress = sample(frame.p, [start, removing ? 0.12 : 0.13]);
  if (progress === 0 || progress === 1) return removing ? 1 - progress : progress;
  return Math.max(0, (removing ? departureCurve : arrivalCurve)(progress));
}

const rowSlope = 0.8;
export function sweepDelay(column: number, row: number, columns: number, rows: number): number {
  return (column + rowSlope * row) / (columns + rowSlope * rows);
}

/** Find the contiguous painted run on a row without visiting unpainted tiles. */
export function floorRun(columns: number, rows: number, row: number, coverage: number): number {
  if (coverage <= 0) return 0;
  if (coverage >= 1) return columns;
  const frontier = coverage * 1.06;
  let left = 0;
  let right = columns;
  while (left < right) {
    const middle = Math.floor((left + right) / 2);
    if (sweepDelay(middle, row, columns, rows) <= frontier) left = middle + 1;
    else right = middle;
  }
  return left;
}
