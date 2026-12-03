import { mulberry32 } from '../../../../shared/hash';
import type { Character } from '../sim/character';
import { betFor, KINDS, ownerTag, partnerScore, pickProgram, type GatherKind, type Gathering, type Member, type ReviewDelivery, type Role } from './gathering';
import type { SeatPlan } from './office-seating';
import { bondBetween, hasTrait, personaFor } from './persona';

const audienceDraw = new Set<GatherKind>(['pingpong', 'videogame', 'rps']);
const tableTalk = new Set<GatherKind>(['kitchen', 'talk', 'meeting', 'board', 'review']);
const variableGuests: Partial<Record<GatherKind, number>> = { tv: 3, kitchen: 2.4, meeting: 2.4 };

export function eligibleGuest(actor: Character, now: number, shellDelay: number): boolean {
  const { mode, homeSpot, atSpot, reactUntil, shellSince } = actor;
  const readyAt = mode === 'idle' ? reactUntil : mode === 'shell' && shellSince ? Math.max(reactUntil, shellSince + shellDelay) : Infinity;
  const atHome = homeSpot != null && homeSpot !== '' && atSpot === homeSpot;
  const hasWork = actor.gone || actor.leaving || actor.arriving || actor.inside || actor.gathering || actor.step || actor.queue.length > 0;
  return atHome && !hasWork && now >= readyAt;
}

export function chooseGuests(
  kind: GatherKind, host: Character, available: readonly Character[], longIdle: (actor: Character) => boolean,
  groupOnly: boolean, requested?: number, forced = false,
): Character[] | null {
  const { min, max } = KINDS[kind];
  const rng = host.rng;
  let capacity = requested ?? min - 1;
  if (requested === undefined) {
    const variability = variableGuests[kind];
    if (variability !== undefined) capacity = 1 + Math.floor(rng() * variability);
    if (kind === 'mirror') {
      const partner = groupOnly || (available.some(actor => hasTrait(personaFor(actor.info.seed), 'vaidade')) && rng() < 0.5);
      capacity = Number(partner);
    }
    if (audienceDraw.has(kind) && rng() < 0.3) capacity++;
  }
  capacity = Math.max(0, Math.min(capacity, available.length, max - 1));
  const winners: { actor: Character; score: number }[] = [];
  for (const actor of available) {
    const persona = personaFor(actor.info.seed);
    const friendship = bondBetween(host.info.seed, actor.info.seed);
    const value = partnerScore(kind, persona, friendship, rng);
    const score = value - (longIdle(actor) ? 1.5 : 0) - (kind === 'mirror' && !hasTrait(persona, 'vaidade') ? 2 : 0);
    if (capacity === 0) continue;
    const insertAt = winners.findIndex(entry => entry.score < score);
    winners.splice(insertAt < 0 ? winners.length : insertAt, 0, { actor, score });
    if (winners.length > capacity) winners.pop();
  }

  const attendees = winners.flatMap(({ actor }, place) =>
    forced || place < min - 1 || !longIdle(actor) || rng() < 0.35 ? [actor] : []);
  const minimum = groupOnly && kind === 'mirror' ? 2 : min;
  return attendees.length + 1 >= minimum ? attendees : null;
}

export function assignMember(actorId: string, role: Role, spot?: string | null): Member {
  return {
    id: actorId, role, spot: spot ?? null,
    arrived: false, left: false,
    pose: 'stand', held: 'none', carry: 'none',
    actPose: null, actHeld: 'none', actUntil: 0,
  };
}

type Assembly = {
  hold: (spot: string, tag: string) => boolean;
  stand: (group: Gathering, actor: Character) => Member['tile'] | null;
  balance: (id: string) => number;
};

/** Allocate the room and participants before publishing any movement to the simulation. */
export function openingGathering(
  scene: Assembly, id: number, kind: GatherKind, moment: number, host: Character, guests: readonly Character[],
  plan: SeatPlan, review: ReviewDelivery | undefined,
): Gathering {
  const seed = host.info.seed;
  const hostProfile = personaFor(seed);
  const rng = mulberry32((seed ^ Math.imul(id, 0x85ebca6b)) >>> 0);
  const playing = KINDS[kind].match === true;
  const group: Gathering = {
    id, kind, host: host.id,
    createdAt: moment, phase: 'gather', startAt: 0, nextAt: 0, until: 0, step: 0,
    seed: (seed ^ Math.imul(id, 0x9e3779b1)) >>> 0, rng,
    program: kind === 'tv' ? pickProgram(host.rng, hostProfile) : null,
    members: [], pool: [], pending: [], lastLine: null, lastSpeaker: null,
    bet: 0, score: [0, 0], gestures: null, ties: 0, rematches: 0, winner: null, loser: null,
    review: review && { delivery: review, version: 0 }, patio: plan.patio,
  };
  const lease = ownerTag(group);
  group.pool = plan.pool.map(spot => spot.id).filter(spot => scene.hold(spot, lease));
  for (const [index, actor] of [host, ...guests].entries()) {
    const role = playing ? (index < 2 ? 'player' : 'watcher') : tableTalk.has(kind) ? 'talker' : 'player';
    const member = assignMember(actor.id, role, plan.seats[index]?.id);
    if (!member.spot && role === 'watcher') member.tile = scene.stand(group, actor) ?? undefined;
    group.members.push(member);
  }
  if (playing && guests.length) {
    const opponent = guests[0];
    group.bet = betFor(kind, hostProfile, personaFor(opponent.info.seed),
      scene.balance(host.id), scene.balance(opponent.id), bondBetween(seed, opponent.info.seed), rng);
  }
  return group;
}
