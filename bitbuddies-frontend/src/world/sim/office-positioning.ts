import type { SpotDef, TileRect } from '../layout/types';
import { BLOCKED, FREE, SEAT, type WalkGrid } from '../path/grid';
import type { Character } from './character';

type Point = { x: number; y: number };
type Tile = { tx: number; ty: number };
type TrafficActor = Pick<Character, 'id' | 'gone' | 'tx' | 'ty' | 'step' | 'queue' | 'standTile'>;
type StandingActor = Pick<Character, 'tx' | 'ty' | 'standTile' | 'atSpot' | 'rng'>;

const distance = (x: number, y: number, to: Tile) => Math.abs(x - to.tx) + Math.abs(y - to.ty);

/** Project occupied tiles from the actor's current position, next walk and assigned standing place. */
export function forecastTraffic(grid: WalkGrid, actors: Iterable<TrafficActor>, ...except: Array<string | undefined>): Set<number> {
  const taken = new Set<number>();
  const add = ({ tx, ty }: Tile) => taken.add(grid.index(tx, ty));
  for (const actor of actors) {
    if (actor.gone || except.includes(actor.id)) continue;
    add(actor);
    const pending = actor.step?.t === 'go' ? actor.step : actor.queue.find(step => step.t === 'go');
    if (pending) add(pending);
    const standing = actor.standTile;
    if (standing) add({ tx: standing.x, ty: standing.y });
  }
  return taken;
}

const cross = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const entranceMargin = (door: TileRect | undefined) => {
  if (!door) return () => false;
  const centerX = door.x + (door.w - 1) / 2;
  const centerY = door.y + (door.h - 1) / 2;
  return (x: number, y: number) => Math.abs(centerX - x) <= 1.5 && Math.abs(centerY - y) <= 2;
};

/** Lay out overflow work positions on the grid, away from fixtures, project entrances and traffic. */
export class StandingSpace {
  private readonly fixtures = new Set<number>();

  constructor(private readonly grid: WalkGrid, private readonly traffic: ReadonlySet<number>, spots: Iterable<Pick<SpotDef, 'tx' | 'ty'>>) {
    for (const { tx, ty } of spots) {
      if (grid.inside(tx, ty)) this.fixtures.add(grid.index(tx, ty));
    }
  }

  assign(actor: StandingActor, room: TileRect, door?: TileRect, keepPosition = false): Point | null {
    const current = actor.standTile;
    if (keepPosition && current && !actor.atSpot && actor.tx === current.x && actor.ty === current.y && this.available(current.x, current.y)) {
      return current;
    }
    const inDoor = entranceMargin(door);
    let best: Point | null = null;
    let bestGrade = -Infinity;
    // The local office keeps this inset work band in both north and south rooms.
    for (let row = 2; row < 11; row++) {
      for (let column = 1; column < 15; column++) {
        const x = room.x + column;
        const y = room.y + row;
        if (inDoor(x, y) || !this.available(x, y)) continue;
        const grade = this.support(x, y) - 0.05 * distance(x, y, actor) + 0.8 * actor.rng();
        if (grade <= bestGrade) continue;
        bestGrade = grade;
        best = { x, y };
      }
    }
    return best;
  }

  private available(x: number, y: number): boolean {
    if (this.grid.get(x, y) !== FREE) return false;
    const tile = this.grid.index(x, y);
    return !this.traffic.has(tile) && !this.fixtures.has(tile);
  }

  private support(x: number, y: number): number {
    let walls = 0;
    let neighbours = 0;
    for (const [index, [dx, dy]] of cross.entries()) {
      const xx = x + dx;
      const yy = y + dy;
      if (this.grid.get(xx, yy) === BLOCKED) walls |= 1 << index;
      if (this.grid.inside(xx, yy) && this.traffic.has(this.grid.index(xx, yy))) neighbours++;
    }
    const sides = walls & 3;
    const ends = walls >>> 2;
    const back = ends !== 0 ? 2 : sides !== 0 ? 1 : 0;
    const squeeze = sides === 3 || ends === 3 ? 3 : 0;
    return back - squeeze - 3 * neighbours;
  }
}

export function receptionLanding(grid: WalkGrid, reception: TileRect, random: () => number): Point {
  const sample = (start: number, span: number) => start + Math.floor(span * random());
  const left = reception.x + 2;
  const top = reception.y + 3;
  let attempts = 20;
  while (attempts--) {
    const x = sample(left, 12);
    const y = sample(top, 7);
    if (grid.get(x, y) === FREE) return { x, y };
  }
  return { x: left + 4, y: top + 6 };
}

const approaches = [
  [-1, 0], [1, 0], [0, 1], [0, -1],
  [-1, 1], [1, 1], [-1, -1], [1, -1],
] as const;

export function handoffLanding(grid: WalkGrid, traffic: ReadonlySet<number>, receiver: Tile, courier: Tile): Point {
  const { tx, ty } = receiver;
  const rank = ({ x, y }: Point) => {
    const cell = grid.get(x, y);
    if (cell === BLOCKED) return Infinity;
    const usage = (cell === SEAT ? 20 : 0) + (traffic.has(grid.index(x, y)) ? 40 : 0);
    const diagonal = x !== tx && y !== ty ? 3 : 0;
    return distance(x, y, courier) + usage + diagonal;
  };
  const candidate = approaches.reduce<{ point: Point | null; grade: number }>((best, [dx, dy]) => {
    const point = { x: tx + dx, y: ty + dy };
    const grade = rank(point);
    return grade < best.grade ? { point, grade } : best;
  }, { point: null, grade: Infinity });
  return candidate.point ?? grid.nearestWalkable(tx, ty) ?? { x: tx, y: ty };
}
