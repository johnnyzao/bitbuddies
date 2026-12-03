import { tr } from '../../../../shared/i18n';
import type { Dir } from '../../art/api';
import { FOOT_DX, FOOT_DY, TILE } from '../constants';
import type { SpotDef } from '../layout/types';
import { shouldRun } from './behavior';
import { facing, type Character } from './character';
import type { Elevator } from './elevator';
import type { RoomState } from './room-state';
import type { Step } from './steps';

type Point = { x: number; y: number };
type Carry = 'none' | 'coffee' | 'water';
type Walk = Omit<Extract<Step, {t: 'go'}>, 't' | 'tx' | 'ty'>;
type Wait = Omit<Extract<Step, {t: 'until'}>, 't' | 'cond'>;
type Activity = Omit<Extract<Step, {t: 'act'}>, 't'>;

class Itinerary {
  private readonly commands: Step[] = [];

  constructor(private readonly actor: Character, depart = true) {
    if (depart && actor.atSpot) this.commands.push({ t: 'exit' });
  }
  walk(to: Point, properties: Walk = {}): this {
    this.commands.push({ t: 'go', tx: to.x, ty: to.y, ...properties });
    return this;
  }
  approach(spot: SpotDef): this {
    return this.walk(tile(spot), { fx: spot.x, fy: spot.y, dir: spot.dir });
  }
  seat(spot: string): this { return this.add({ t: 'enter', spot }); }
  wait(until: () => boolean, controls: Wait): this { return this.add({ t: 'until', cond: until, ...controls }); }
  act(action: Activity): this { return this.add({ t: 'act', ...action }); }
  then(task: () => void): this { return this.add({ t: 'do', fn: task }); }
  add(...steps: Step[]): this { this.commands.push(...steps); return this; }
  commit(): true { this.actor.queue.push(...this.commands); return true; }
}

const tile = (spot: Pick<SpotDef, 'tx' | 'ty'>) => ({ x: spot.tx, y: spot.ty });
const stepsTo = (start: Character, target: Point) => Math.abs(start.tx - target.x) + Math.abs(start.ty - target.y);

export function returnToDesk(actor: Character, desk: SpotDef | undefined, held: Carry, prepareNext: () => void): boolean {
  if (!desk) return false;
  const run = shouldRun(stepsTo(actor, tile(desk)), actor.mode) && (!actor.arriving || actor.mode === 'wait');
  const route = new Itinerary(actor).walk(tile(desk), { run, held }).seat(desk.id);
  if (actor.mode === 'idle') route.then(prepareNext);
  return route.commit();
}

export function returnFromBreak(
  actor: Character, desk: SpotDef | undefined, held: Carry, release: () => void, prepareNext: () => void,
): void {
  const route = new Itinerary(actor, false).then(release);
  if (desk) route.walk(tile(desk), { held }).seat(desk.id).then(prepareNext);
  route.commit();
}

export function awaitRoom(actor: Character, landing: Point, room?: RoomState): true {
  return new Itinerary(actor, false).walk(landing)
    .wait(() => room?.present === true, { minMs: 800, maxMs: 4_000, dir: 'down' }).commit();
}

export function standInRoom(actor: Character, at: Point, room: RoomState, available: () => boolean): true {
  actor.standTile = at;
  actor.arriving = false;
  const { x, y } = room.layout.rect;
  const dir = facing(at.x * TILE, at.y * TILE, (x + 5) * TILE, (y + 6) * TILE);
  const route = new Itinerary(actor);
  const distance = stepsTo(actor, at);
  if (distance || actor.atSpot) route.walk(at, { dir, run: shouldRun(distance, actor.mode) });
  const [pose, held] = actor.mode === 'work' ? ['read', 'laptop'] as const
    : actor.mode === 'wait' ? ['raise_hand', 'none'] as const : ['stand', 'none'] as const;
  return route.wait(available, { minMs: 1_500, maxMs: 12_000, pose, held, dir }).commit();
}

export function briefNewTeammates(actor: Character, now: number, room: RoomState | undefined, ready: () => boolean): void {
  const { homeSpot } = actor;
  if (!homeSpot || actor.atSpot !== homeSpot || actor.step !== null || actor.queue.length !== 0) return;
  const door = room?.layout.door;
  const dir: Dir = door ? facing(actor.x, actor.y, (door.x + door.w / 2) * TILE, (door.y + door.h / 2) * TILE) : 'down';
  new Itinerary(actor).wait(ready, { minMs: 2_600, maxMs: 7_500, pose: 'talk', held: 'none', dir })
    .walk(tile(actor)).seat(homeSpot).commit();
  actor.setIcon('chat', 2_600, now);
}

type Exit = {
  release: () => void;
  room?: RoomState;
  finalOccupant: () => boolean;
  vacant: () => boolean;
  lift: () => { lift: Elevator; spot: SpotDef };
};

export function departOffice(actor: Character, platform: Exit): true {
  actor.leaving = true;
  actor.arriving = false;
  platform.release();
  const route = new Itinerary(actor);
  const room = platform.room;
  if (room?.present && room.lightOn && platform.finalOccupant()) {
    const mark = room.layout.spots.find(spot => spot.kind === 'switch');
    if (mark) {
      room.switchClaim = actor.id;
      route.approach(mark)
        .wait(platform.vacant, { minMs: 250, maxMs: 9_000, dir: mark.dir })
        .add({ t: 'switch', room: room.id, on: false, phase: 0, onlyIfLast: true })
        .then(() => { if (room.switchClaim === actor.id) room.switchClaim = null; });
    }
  }
  const { lift, spot } = platform.lift();
  const foot = spot.tx * TILE + FOOT_DX;
  return route.walk(tile(spot), { fx: foot + (spot.x - foot) * 0.5, fy: spot.ty * TILE + FOOT_DY - 2, dir: 'up' })
    .add({ t: 'elevIn', elev: lift.index, phase: 0 }, { t: 'remove' }).commit();
}

type Delivery = {
  lead?: Character;
  near: (lead: Character) => Point;
  abandon: () => true;
  award: () => void;
  clock: () => number;
};

export function handOffWork(actor: Character, exchange: Delivery): true {
  const lead = exchange.lead;
  const finish = () => { actor.delivered = true; actor.mode = 'leave'; };
  if (!lead || lead.leaving || lead.gone) {
    finish();
    return exchange.abandon();
  }
  const place = exchange.near(lead);
  const held = actor.rng() < 0.5 ? 'papers' : 'box';
  const title = actor.info.title ?? tr("result");
  return new Itinerary(actor).walk(place, { held }).then(() => {
    const now = exchange.clock();
    actor.dir = facing(actor.x, actor.y, lead.x, lead.y);
    actor.showBubble('📦', tr("Delivering: {0}", [title]), 3_000, now);
    actor.setIcon('box', 2_800, now);
    lead.setIcon(lead.rng() < 0.5 ? 'heart' : 'check', 2_800, now);
  }).act({ pose: 'talk', held, ms: 2_700 }).then(() => {
    finish();
    exchange.award();
  }).commit();
}
