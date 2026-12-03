import { FOOT_DX, FOOT_DY, RUN_SPEED, TILE, WALK_SPEED } from '../constants';
import type { PathFinder } from '../path/astar';
import type { WalkGrid } from '../path/grid';
import { dirOf, type Character } from './character';
import type { Step } from './steps';

type Walk = Extract<Step, { t: 'go' }>;
interface Waypoint {
  x: number;
  y: number;
  tile?: readonly [number, number];
}

export interface OfficeRoute {
  remaining: Waypoint[];
  next: number;
}

function routeTo(grid: WalkGrid, finder: PathFinder, actor: Character, goal: Walk): number[] | undefined {
  const end = grid.walkable(goal.tx, goal.ty) ? { x: goal.tx, y: goal.ty } : grid.nearestWalkable(goal.tx, goal.ty, 4);
  if (!end) return undefined;
  const steps: number[] = [];
  if (finder.find(actor.tx, actor.ty, end.x, end.y, steps)) return steps;
  if (grid.walkable(actor.tx, actor.ty)) return undefined;
  const start = grid.nearestWalkable(actor.tx, actor.ty, 6);
  if (!start || !finder.find(start.x, start.y, end.x, end.y, steps)) return undefined;
  return [start.x, start.y, ...steps];
}

export function createOfficeRoute(grid: WalkGrid, finder: PathFinder, actor: Character, goal: Walk, mayReposition: boolean): OfficeRoute | undefined {
  const tiles = routeTo(grid, finder, actor, goal);
  const remaining: Waypoint[] = [];
  if (tiles) {
    for (let i = 0; i < tiles.length; i += 2) {
      const tx = tiles[i], ty = tiles[i + 1];
      remaining.push({ x: tx * TILE + FOOT_DX, y: ty * TILE + FOOT_DY, tile: [tx, ty] });
    }
  } else {
    if (!mayReposition) return undefined;
    actor.placeAtTile(goal.tx, goal.ty);
  }
  if (goal.fx !== undefined && goal.fy !== undefined) remaining.push({ x: goal.fx, y: goal.fy });
  return { remaining, next: 0 };
}

export function advanceOfficeRoute(actor: Character, goal: Walk, route: OfficeRoute, elapsed: number): boolean {
  const speed = goal.run ? RUN_SPEED : WALK_SPEED;
  const distance = actor.speedK * (elapsed * speed);
  let spent = 0;
  let traveled = false;
  while (route.next < route.remaining.length && distance - spent > 0.0001) {
    const point = route.remaining[route.next];
    if (point.tile) [actor.tx, actor.ty] = point.tile;
    const dx = point.x - actor.x, dy = point.y - actor.y;
    const length = Math.hypot(dx, dy);
    if (length > 0.001) actor.dir = dirOf(dx, dy, actor.dir);
    const step = Math.min(length, distance - spent);
    traveled = true;
    if (step === length) {
      actor.x = point.x;
      actor.y = point.y;
      spent += step;
      route.next++;
    } else {
      actor.x += step * (dx / length);
      actor.y += step * (dy / length);
      break;
    }
  }
  if (route.next === route.remaining.length && (goal.fx === undefined || goal.fy !== undefined)) {
    if (goal.dir) actor.dir = goal.dir;
    actor.setPose('stand', goal.held);
    return true;
  }
  if (traveled) actor.setPose(goal.run ? 'run' : 'walk', goal.held);
  return false;
}
