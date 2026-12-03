import type { SpotDef, SpotKind } from '../layout/types';
import { hasTrait, personaFor, soloWeights } from '../social/persona';
import type { Social } from '../social/social';
import { pickIdleActivity, type IdleActivity } from './behavior';
import type { Character } from './character';
import type { SpotRegistry } from './spots';
import type { Step } from './steps';

type Carry = 'none' | 'coffee' | 'water';
type Reservation = Pick<SpotRegistry, 'findFree' | 'ofKind' | 'isFree' | 'release'>;
type Scene = {
  spots: Reservation;
  social: Pick<Social, 'hasCompany' | 'tryInitiate' | 'plan' | 'startSolo' | 'hasPatioFor' | 'tryPatio'>;
  reserve: (spot: SpotDef) => boolean;
  returnHome: (held: Carry) => void;
  resetDelay: () => void;
};

const lounge = ['sofa', 'armchair', 'beanbag'] as const;
const phone = ['beanbag', 'sofa', 'armchair', 'cafe_seat', 'bench'] as const;

export function sampleUnclaimedSpot(spots: Reservation, kinds: readonly SpotKind[], actor: Character): SpotDef | null {
  const pool = kinds.flatMap(kind => spots.ofKind(kind).filter(spot => spots.isFree(spot.id, actor.id)));
  return pool.length === 0 ? null : pool[Math.floor(pool.length * actor.rng())];
}

type Act = Extract<Step, { t: 'act' }>;
type Use = (spot: SpotDef) => void;

/** A visit checks out one fixture, performs its actions, and releases it on the actor's queue. */
class BreakItinerary {
  private readonly route: Step[] = [];
  carry: Carry = 'none';

  constructor(readonly scene: Scene, readonly actor: Character) {}

  find(kind: SpotKind, near?: { tx: number; ty: number }): SpotDef | null {
    return this.scene.spots.findFree(kind, { by: this.actor.id, near, rng: this.actor.rng });
  }

  roll(probability: number): boolean {
    return this.actor.rng() < probability;
  }

  duration(min: number, max: number): number {
    return min + this.actor.rng() * (max - min);
  }

  visit(destination: SpotDef | null | undefined, perform: Use): boolean {
    if (!destination || !this.scene.reserve(destination)) return false;
    if (this.route.length === 0 && this.actor.atSpot) this.add({ t: 'exit' });
    perform(destination);
    this.add({ t: 'do', fn: () => this.scene.spots.release(destination.id, this.actor.id) });
    return true;
  }

  add(...legs: Step[]): void {
    this.route.push(...legs);
  }

  travel(spot: SpotDef, approach: 'tile' | 'fixture', held?: Carry): void {
    const target: Extract<Step, { t: 'go' }> = { t: 'go', tx: spot.tx, ty: spot.ty };
    if (approach === 'fixture') Object.assign(target, { fx: spot.x, fy: spot.y, dir: spot.dir, held: held ?? 'none' });
    else if (held !== undefined) target.held = held;
    this.add(target);
  }

  seated(spot: SpotDef, whileSeated: () => Act[], held?: Carry): void {
    this.travel(spot, 'tile', held);
    this.add({ t: 'enter', spot: spot.id }, ...whileSeated(), { t: 'exit' });
  }

  resting(spot: SpotDef, actions: () => Act[]): void {
    this.travel(spot, 'fixture');
    this.add(...actions());
  }

  commit(thenHome: boolean): void {
    this.actor.queue.push(...this.route);
    if (thenHome) this.scene.returnHome(this.carry);
  }
}

function coffeeTrip(trip: BreakItinerary): boolean {
  let coffeeBar: SpotDef | undefined;
  const served = trip.visit(trip.find('coffee', trip.actor), spot => {
    coffeeBar = spot;
    trip.resting(spot, () => [
      { t: 'act', pose: 'use', ms: 1900, machine: spot.furnitureId, icon: 'coffee' },
      { t: 'act', pose: 'drink', held: 'coffee', ms: 2600 },
    ]);
  });
  if (!served) return false;
  trip.carry = 'coffee';
  if (trip.roll(0.45)) {
    trip.visit(trip.find('cafe_seat', coffeeBar), seat =>
      trip.seated(seat, () => [{ t: 'act', pose: 'sit', held: 'coffee', ms: trip.duration(6000, 15_000) }], 'coffee'));
  }
  return true;
}

function waterTrip(trip: BreakItinerary): boolean {
  const served = trip.visit(trip.find('water', trip.actor), spot => {
    trip.resting(spot, () => [
      { t: 'act', pose: 'use', ms: 1000 },
      { t: 'act', pose: 'drink', held: 'water', ms: 2500 },
    ]);
  });
  if (served && trip.roll(0.4)) trip.carry = 'water';
  return served;
}

function restroomTrip(trip: BreakItinerary): boolean {
  const stall = trip.find('stall');
  if (!trip.visit(stall, spot => {
    trip.travel(spot, 'tile');
    trip.add({ t: 'stall', spot: spot.id, ms: trip.duration(5000, 12_000), phase: 0 });
  })) return false;
  const sink = trip.scene.spots.findFree('sink', { by: trip.actor.id, near: stall! });
  trip.visit(sink, spot => trip.resting(spot, () => [{ t: 'act', pose: 'use', ms: 2200 }]));
  return true;
}

function loungeTrip(trip: BreakItinerary): boolean {
  const chair = sampleUnclaimedSpot(trip.scene.spots, lounge, trip.actor);
  return trip.visit(chair, spot => trip.seated(spot, () => {
    if (trip.roll(hasTrait(personaFor(trip.actor.info.seed), 'sonecas') ? 0.7 : 0.25)) {
      return [
        { t: 'act', pose: 'sit', ms: trip.duration(3000, 6000) },
        { t: 'act', pose: 'sleep', ms: trip.duration(8000, 16_000), icon: 'zzz' },
      ];
    }
    return [{ t: 'act', pose: 'sit', ms: trip.duration(9000, 22_000), icon: trip.roll(0.3) ? 'music' : undefined }];
  }));
}

function readRoom(trip: BreakItinerary): boolean {
  const { actor, scene } = trip;
  const board = trip.roll(0.35) && scene.spots.findFree('whiteboard', { by: actor.id, filter: spot => spot.areaId === actor.roomId });
  return trip.visit(board || trip.find('window'), spot => trip.resting(spot, () => [{
    t: 'act', pose: board ? 'read' : 'stand', held: board ? 'papers' : 'none',
    ms: trip.duration(5000, 10_000), icon: trip.roll(0.3) ? 'idea' : undefined,
  }]));
}

function stretchAtDesk(trip: BreakItinerary): boolean {
  if (!trip.actor.homeSpot) return false;
  trip.add({ t: 'exit' }, { t: 'act', pose: 'stretch', ms: 2600 }, { t: 'enter', spot: trip.actor.homeSpot },
    { t: 'do', fn: trip.scene.resetDelay });
  return true;
}

type SoloBreak = Exclude<IdleActivity, 'pingpong' | 'talk' | 'mirror' | 'patio'>;
const routes: Record<SoloBreak, (trip: BreakItinerary) => boolean> = {
  coffee: coffeeTrip,
  water: waterTrip,
  bathroom: restroomTrip,
  lounge: loungeTrip,
  window: readRoom,
  phone: trip => trip.visit(sampleUnclaimedSpot(trip.scene.spots, phone, trip.actor),
    seat => trip.seated(seat, () => [{ t: 'act', pose: 'read', held: 'phone', ms: trip.duration(8000, 18_000) }])),
  shelf: trip => trip.visit(trip.find('shelf'), spot =>
    trip.resting(spot, () => [{ t: 'act', pose: 'read', held: 'book', ms: trip.duration(5000, 9000) }])),
  arcade: trip => trip.visit(trip.find('arcade'), spot =>
    trip.resting(spot, () => [{ t: 'act', pose: 'use', ms: trip.duration(6000, 12_000), icon: trip.roll(0.4) ? 'star' : undefined }])),
  snack: trip => trip.visit(trip.find(trip.roll(0.6) ? 'snack' : 'fridge') ?? trip.find('snack'), spot =>
    trip.resting(spot, () => [{ t: 'act', pose: 'use', ms: 1600 }, { t: 'act', pose: 'stand', ms: 900 }])),
  stretch: stretchAtDesk,
};

const simpleDestinations = { coffee: 'coffee', water: 'water', bathroom: 'stall', window: 'window', shelf: 'shelf', arcade: 'arcade', snack: 'snack' } as const;

export function scheduleOfficeBreak(scene: Scene, actor: Character, now: number): boolean {
  const { social, spots } = scene;
  const persona = personaFor(actor.info.seed);
  if (social.hasCompany(actor, now) && actor.rng() < 0.45 + persona.sociability * 0.4 && social.tryInitiate(actor, now, false)) return true;

  const by = { by: actor.id };
  const available: Partial<Record<IdleActivity, boolean>> = { stretch: true, pingpong: false, talk: false };
  for (const [activity, kind] of Object.entries(simpleDestinations)) available[activity as IdleActivity] = spots.findFree(kind, by) !== null;
  available.lounge = lounge.some(kind => spots.findFree(kind, by) !== null);
  available.mirror = !!social.plan('mirror', 1, actor);
  available.phone = sampleUnclaimedSpot(spots, phone, actor) !== null;
  available.patio = social.hasPatioFor(actor, now);
  const decision = pickIdleActivity(actor.rng, available, soloWeights(persona));
  if (!decision) return false;
  if (decision === 'mirror') return social.startSolo('mirror', actor, now);
  if (decision === 'patio') return social.tryPatio(actor, now);
  if (decision === 'pingpong' || decision === 'talk') return social.tryInitiate(actor, now, false);

  const route = new BreakItinerary(scene, actor);
  if (!routes[decision](route)) return false;
  route.commit(decision !== 'stretch');
  return true;
}
