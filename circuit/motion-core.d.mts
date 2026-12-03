type Point = { x: number; y: number };
type Stand = (x: number, y: number) => boolean;
type Direction = 'up' | 'down' | 'left' | 'right';
type Bounds = { width: number; height: number };

export const FOOTPRINT: Readonly<{ rx: number; ry: number }>;
export const WALK_PX: number;
export const RUN_PX: number;
export function canStand(x: number, y: number, canStep: Stand, bounds?: Bounds): boolean;
export function clearPath(a: Point, b: Point, stand: Stand): boolean;
export function reachableStep(a: Point, b: Point, budget: number, stand: Stand): boolean;
export function slideMove(x: number, y: number, dx: number, dy: number, stand: Stand):
  Point & { blockedX: boolean; blockedY: boolean };
export function nearestStandable(x: number, y: number, stand: Stand, maxRadiusPx?: number, stepPx?: number): Point | null;
export function smoothPath(points: Point[], stand: Stand): Point[];
export function facingWithHysteresis(dx: number, dy: number, current: Direction): Direction;

export class CircuitMover {
  constructor(x: number, y: number, stand: Stand);
  x: number;
  y: number;
  vx: number;
  vy: number;
  animT: number;
  dir: Direction;
  moving: boolean;
  running: boolean;
  get hasPath(): boolean;
  follow(waypoints: Point[], run: boolean): void;
  stopPath(): void;
  correct(x: number, y: number, dir?: Direction): void;
  stop(): void;
  update(dt: number, intent: { dx: number; dy: number; run: boolean }): void;
}
