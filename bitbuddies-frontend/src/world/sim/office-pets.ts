import { mulberry32 } from '../../../../shared/hash';
import { FOOT_DX, FOOT_DY, TILE } from '../constants';
import type { BuildingLayout } from '../layout/building';
import { LOUNGE_ID, RECEPTION_ID } from '../layout/core';
import type { AreaLayout } from '../layout/types';
import { PathFinder } from '../path/astar';
import { FREE, WalkGrid } from '../path/grid';
import type { Character } from './character';
import { petClipDuration, petIds, type PetAction, type PetId, type PetInteraction } from './office-pet-clips';

type PetGuest = Pick<Character, 'id' | 'x' | 'y' | 'tx' | 'ty' | 'mode' | 'pose' | 'held' | 'visible' |
  'inside' | 'arriving' | 'leaving' | 'gone' | 'missingSince' | 'hiddenUntil' | 'alpha' | 'gathering'> &
  { info: Pick<Character['info'], 'status'> };
type Point = { x: number; y: number };
type Tile = Point;
type Rest = 'idle' | 'sit' | 'sleep';
type Visit = { actorId: string; kind: PetInteraction };
type Destination = { tile: Tile; rest: Rest; visit?: Visit };
type Route = { steps: number[]; index: number; destination: Destination };
type RoomStops = { area: AreaLayout; tiles: Tile[] };

export interface OfficePet {
  readonly id: PetId;
  x: number;
  y: number;
  facing: 'left' | 'right';
  action: PetAction;
  since: number;
  until: number;
  walkDistance: number;
  audience?: PetGuest;
}

interface Resident extends OfficePet {
  tile: Tile;
  random: () => number;
  turns: number;
  interactions: number;
  nextVisit: number;
  roamNext: boolean;
  roomVisits: Map<string, number>;
  route?: Route;
  lastStop?: Tile;
}

const MOVE_SPEED = 14;
const VISIT_RANGE = 12 * TILE;
const MAX_REACH = 31;
const MIN_REACH = 11;
const MAX_VISIT_ROUTE = 19 * 2;
const restActions: readonly Rest[] = ['sit', 'idle', 'sleep', 'sit', 'idle'];
const interactions: readonly PetInteraction[] = ['food', 'belly', 'bark'];

const tileAt = (p: Point): Tile => ({ x: Math.floor(p.x / TILE), y: Math.floor(p.y / TILE) });
const footAt = (tile: Tile): Point => ({ x: tile.x * TILE + FOOT_DX, y: tile.y * TILE + FOOT_DY });
const sameTile = (left: Tile | undefined, right: Tile): boolean => left?.x === right.x && left.y === right.y;
const distance = (left: Point, right: Point): number => Math.hypot(left.x - right.x, left.y - right.y);
const tileKey = ({ x, y }: Tile): string => `${x}:${y}`;

function mayVisit(actor: PetGuest, now: number): boolean {
  return actor.mode === 'idle' && (actor.info.status === 'idle' || actor.info.status === 'done') &&
    actor.visible && actor.alpha > .9 && !actor.inside && !actor.arriving && !actor.leaving && !actor.gone &&
    actor.missingSince === null && actor.hiddenUntil <= now && !actor.gathering &&
    (actor.pose === 'stand' || actor.pose === 'sit') && actor.held === 'none';
}

function restTime(action: Rest, random: () => number): number {
  const [base, spread] = action === 'sleep' ? [10_000, 11_000] : action === 'sit' ? [4_800, 4_300] : [1_500, 2_500];
  return base + spread * random();
}

function setAction(pet: Resident, action: PetAction, now: number, duration: number): void {
  pet.action = action;
  if (action === 'walk') pet.walkDistance = 0;
  pet.since = now;
  pet.until = now + duration;
}

function place(pet: Resident, tile: Tile): void {
  pet.tile = tile;
  const point = footAt(tile);
  pet.x = point.x;
  pet.y = point.y;
}

function face(pet: Resident, point: Point): void {
  if (Math.abs(point.x - pet.x) > .5) pet.facing = point.x < pet.x ? 'left' : 'right';
}

function tileIn(area: AreaLayout, tile: Tile): boolean {
  const { x, y, w, h } = area.rect;
  return tile.x >= x && tile.y >= y && tile.x < x + w && tile.y < y + h;
}

/** Scenic residents use a floor-only path grid. They are never session actors or seat owners. */
export class OfficePets {
  private readonly residents: Resident[];
  private layout?: BuildingLayout;
  private grid?: WalkGrid;
  private finder?: PathFinder;
  private rooms: RoomStops[] = [];

  constructor(seed: number, private readonly projectIsOpen: (area: AreaLayout) => boolean = () => true) {
    this.residents = petIds.map((id, i) => {
      const random = mulberry32((seed ^ (0x4ab1e5ab + i * 0x2545f491)) >>> 0);
      return {
        id, random, turns: i, interactions: i, tile: { x: 0, y: 0 },
        x: 0, y: 0, facing: i ? 'left' : 'right', since: 0, until: 0, action: 'idle', nextVisit: 0, walkDistance: 0,
        roamNext: false, roomVisits: new Map(),
      };
    });
  }

  get all(): readonly OfficePet[] { return this.layout ? this.residents : []; }

  guestOf(actorId: string): OfficePet | undefined {
    return this.residents.find(pet => pet.audience?.id === actorId);
  }

  private adoptLayout(layout: BuildingLayout, now: number): void {
    if (this.layout === layout) return;
    const first = !this.layout;
    this.layout = layout;
    const { grid: floor, rect } = layout;
    const grid = this.grid = new WalkGrid(floor.w, floor.h, floor.version, floor.minX, floor.minY);
    if (this.finder) this.finder.setGrid(grid);
    else this.finder = new PathFinder(grid);
    const rooms = [...layout.core, ...layout.rooms];
    for (const area of [...rooms, layout.corridor]) {
      const { x, y, w, h } = area.rect;
      for (let ty = Math.max(y, rect.y); ty < Math.min(y + h, rect.y + rect.h); ty++) {
        for (let tx = Math.max(x, rect.x); tx < Math.min(x + w, rect.x + rect.w); tx++) {
          if (floor.get(tx, ty) === FREE) grid.set(tx, ty, FREE);
        }
      }
    }

    const occupiedSpots = new Set(layout.spots.map(spot => tileKey({ x: spot.tx, y: spot.ty })));
    this.rooms = rooms.map(area => {
      const { x, y, w, h } = area.rect;
      const tiles: Tile[] = [];
      for (let ty = y + 3; ty < y + h - 2; ty++) for (let tx = x + 1; tx < x + w - 1; tx++) {
        const tile = { x: tx, y: ty };
        if (grid.get(tx, ty) === FREE && !occupiedSpots.has(tileKey(tile))) tiles.push(tile);
      }
      return { area, tiles };
    });
    const roomIds = new Set(rooms.map(room => room.id));
    for (const [i, pet] of this.residents.entries()) {
      for (const id of pet.roomVisits.keys()) if (!roomIds.has(id)) pet.roomVisits.delete(id);
      const tile = tileAt(pet);
      if (first || !grid.walkable(tile.x, tile.y)) {
        const home = this.rooms.find(({ area }) => area.id === (i ? LOUNGE_ID : RECEPTION_ID));
        const candidates = first && home ? home.tiles : [];
        const landing = candidates[Math.floor(pet.random() * candidates.length)] ??
          grid.nearestWalkable(tile.x, tile.y, floor.w + floor.h);
        if (landing) place(pet, landing);
        if (first && home && landing && tileIn(home.area, landing)) pet.roomVisits.set(home.area.id, now);
        this.settle(pet, 'idle', now, 1_400 + i * 1_300);
      } else if (pet.route && !this.routeStillWalkable(pet.route, grid)) {
        // Keep long walks across unrelated office changes, but discard removed waypoints.
        place(pet, tile);
        this.settle(pet, 'idle', now, 850);
      }
      if (first) pet.nextVisit = now + 9_000 + i * 4_000;
    }
  }

  update(layout: BuildingLayout, characters: ReadonlyMap<string, PetGuest>, now: number, dt: number): void {
    this.adoptLayout(layout, now);
    if (!this.grid || !this.finder) return;
    for (const pet of this.residents) {
      if (pet.route) {
        const destination = pet.route.destination;
        if (!this.canStopAt(destination.tile)) {
          place(pet, pet.tile);
          this.settle(pet, 'idle', now, 0);
        } else if (destination.visit && !this.visitGuest(pet, destination.visit, characters, now)) {
          // Finish the current step on floor before giving the dog a new plan.
          if (this.walk(pet, dt, true)) this.settle(pet, 'idle', now, 700);
        } else if (this.walk(pet, dt)) {
          this.arrive(pet, destination, characters, now);
        }
        continue;
      }
      if (pet.audience && (!mayVisit(pet.audience, now) || characters.get(pet.audience.id) !== pet.audience || distance(pet, pet.audience) > MAX_REACH)) {
        this.settle(pet, 'idle', now, 700);
      }
      const shouldLeave = !this.canStopAt(pet.tile);
      if (now < pet.until && (!shouldLeave || pet.action === 'idle')) continue;

      if (!shouldLeave && !pet.roamNext && now >= pet.nextVisit && this.planVisit(pet, characters, now)) continue;
      const rest = restActions[pet.turns++ % restActions.length];
      if (this.planRoam(pet, rest, characters, now)) {
        pet.roamNext = false;
        continue;
      }
      if (shouldLeave) this.settle(pet, 'idle', now, 850);
      else this.settle(pet, rest, now);
    }
  }

  private settle(pet: Resident, rest: Rest, now: number, duration = restTime(rest, pet.random)): void {
    pet.route = undefined;
    pet.audience = undefined;
    setAction(pet, rest, now, duration);
  }

  private route(pet: Resident, destination: Destination, now: number): boolean {
    const steps: number[] = [];
    if (!this.finder?.find(pet.tile.x, pet.tile.y, destination.tile.x, destination.tile.y, steps) ||
        (destination.visit ? steps.length > MAX_VISIT_ROUTE : steps.length === 0)) return false;
    pet.route = { steps, index: 0, destination };
    pet.audience = undefined;
    setAction(pet, steps.length ? 'walk' : 'idle', now, 0);
    return true;
  }

  private routeStillWalkable(route: Route, grid: WalkGrid): boolean {
    for (let i = route.index; i < route.steps.length; i += 2) {
      if (!grid.walkable(route.steps[i], route.steps[i + 1])) return false;
    }
    return true;
  }

  private canStopAt(tile: Tile): boolean {
    const project = this.layout?.rooms.find(room => tileIn(room, tile));
    return !project || this.projectIsOpen(project);
  }

  private walk(pet: Resident, dt: number, stopAfterStep = false): boolean {
    const route = pet.route!;
    let remaining = MOVE_SPEED * Math.min(.25, Math.max(0, dt));
    while (route.index < route.steps.length && remaining > 0) {
      const tile = { x: route.steps[route.index], y: route.steps[route.index + 1] };
      const foot = footAt(tile);
      const length = distance(pet, foot);
      face(pet, foot);
      pet.walkDistance += Math.min(length, remaining);
      if (remaining < length) {
        pet.x += (foot.x - pet.x) * remaining / length;
        pet.y += (foot.y - pet.y) * remaining / length;
        return false;
      }
      place(pet, tile);
      route.index += 2;
      remaining -= length;
      if (stopAfterStep) return true;
    }
    return route.index === route.steps.length;
  }

  private occupied(tile: Tile, pet: Resident, characters: ReadonlyMap<string, PetGuest>): boolean {
    if (this.residents.some(other => other !== pet && (sameTile(other.tile, tile) || sameTile(other.route?.destination.tile, tile)))) return true;
    for (const actor of characters.values()) {
      if (actor.visible && !actor.inside && actor.tx === tile.x && actor.ty === tile.y) return true;
    }
    return false;
  }

  private planRoam(pet: Resident, rest: Rest, characters: ReadonlyMap<string, PetGuest>, now: number): boolean {
    const grid = this.grid!;
    const reachable = grid.reachableFrom(pet.tile.x, pet.tile.y);
    const age = ({ area }: RoomStops) => pet.roomVisits.get(area.id) ?? -Infinity;
    const proximity = ({ area: { rect } }: RoomStops) => Math.abs(rect.x + rect.w / 2 - pet.tile.x) +
      Math.abs(rect.y + rect.h / 2 - pet.tile.y);
    // Choose a room, not a random tile across the building. Large or near rooms cannot monopolize a tour.
    const rooms = this.rooms.filter(({ area }) => area.kind !== 'room' || this.projectIsOpen(area))
      .sort((a, b) => age(a) - age(b) || proximity(a) - proximity(b));
    for (const { tiles } of rooms) {
      const distanceFromPet = (tile: Tile) => Math.abs(tile.x - pet.tile.x) + Math.abs(tile.y - pet.tile.y);
      const candidates = tiles.filter(tile => reachable[grid.index(tile.x, tile.y)] &&
        distanceFromPet(tile) >= 2 && !sameTile(pet.lastStop, tile) && !this.occupied(tile, pet, characters))
        .sort((a, b) => distanceFromPet(a) - distanceFromPet(b));
      const tile = candidates[Math.floor(pet.random() * Math.min(candidates.length, 6))];
      if (tile && this.route(pet, { tile, rest }, now)) return true;
    }
    return false;
  }

  private planVisit(pet: Resident, characters: ReadonlyMap<string, PetGuest>, now: number): boolean {
    const eligible = [...characters.values()].filter(actor =>
      mayVisit(actor, now) && distance(actor, pet) <= VISIT_RANGE && this.canStopAt(tileAt(actor)) &&
      !this.residents.some(other => other !== pet && (other.audience === actor || other.route?.destination.visit?.actorId === actor.id)),
    ).sort((a, b) => distance(a, pet) - distance(b, pet));
    for (const actor of eligible.slice(0, 4)) {
      const kind = interactions[pet.interactions % interactions.length];
      const side = actor.x < pet.x ? 1 : -1;
      for (const [dx, dy] of [[side, 0], [-side, 0], [side, 1], [-side, 1], [side, -1], [-side, -1]]) {
        const tile = { x: actor.tx + dx, y: actor.ty + dy };
        const reach = distance(footAt(tile), actor);
        if (reach < MIN_REACH || reach > MAX_REACH || !this.canStopAt(tile) || this.occupied(tile, pet, characters)) continue;
        if (this.route(pet, { tile, rest: 'idle', visit: { actorId: actor.id, kind } }, now)) {
          pet.nextVisit = now + 19_000 + 18_000 * pet.random();
          pet.roamNext = true;
          return true;
        }
      }
    }
    pet.nextVisit = now + 5_000;
    return false;
  }

  private visitGuest(pet: Resident, visit: Visit, characters: ReadonlyMap<string, PetGuest>, now: number): PetGuest | undefined {
    const actor = characters.get(visit.actorId);
    const goal = pet.route?.destination.tile;
    if (actor && goal && mayVisit(actor, now) && distance(footAt(goal), actor) <= MAX_REACH) return actor;
  }

  private arrive(pet: Resident, destination: Destination, characters: ReadonlyMap<string, PetGuest>, now: number): void {
    const visit = destination.visit;
    const actor = visit && this.visitGuest(pet, visit, characters, now);
    pet.route = undefined;
    if (visit && actor) {
      face(pet, actor);
      pet.audience = actor;
      pet.interactions++;
      setAction(pet, visit.kind, now, petClipDuration(visit.kind));
    } else {
      pet.lastStop = pet.tile;
      const room = this.rooms.find(({ area }) => tileIn(area, pet.tile));
      if (room) pet.roomVisits.set(room.area.id, now);
      this.settle(pet, destination.rest, now);
    }
  }
}
