import { tr } from '../../../../shared/i18n';
import type { Character } from '../sim/character';
import type { Sim } from '../sim/sim';
import type { SpotDef } from '../layout/types';
import type { Step } from '../sim/steps';
import type { GatherKind, Gathering, Member } from './gathering';
import * as lines from './lines';
import { bondBetween, hasTrait, personaFor } from './persona';
import { formatCoins } from './wallet';

type GreetingContext = { group: Gathering; host: Character; first?: Character };

function chooseGreeting({ group, host, first }: GreetingContext): lines.Pool | string | null {
  const invite = lines.INVITE;
  const hostProfile = personaFor(host.info.seed);
  if (group.kind === 'patio') return group.patio?.kind === 'chess' && first ? tr('Up for a game of chess?') : null;
  const custom: Partial<Record<Exclude<GatherKind, 'patio'>, () => lines.Pool | string | null>> = {
    tv: () => group.rng() < 0.5 ? invite.tv : invite[group.program ?? 'football'],
    pingpong: () => first && bondBetween(host.info.seed, first.info.seed) === 'rivalidade' ? invite.pingpongRival : invite.pingpong,
    kitchen: () => hasTrait(hostProfile, 'fofoca') ? invite.kitchenGossip : invite.kitchen,
    rps: () => group.bet ? invite.rps : invite.rpsHonor,
    mirror: () => first ? invite.mirror : null,
    review: () => group.review ? invite.review : lines.REVIEW_TV.invite,
  };
  const pick = custom[group.kind];
  return pick ? pick() : invite[group.kind];
}

function responsePool(group: Gathering, first: Character | undefined, guest: Character, tired: boolean): lines.Pool {
  if (tired) return lines.ACCEPT_SLEEPY;
  if (group.kind !== 'rps') return guest.mode === 'shell' ? lines.ACCEPT_SHELL : lines.ACCEPT;
  if (!group.bet) return lines.ACCEPT_BROKE;
  return first && hasTrait(personaFor(first.info.seed), 'economia') ? lines.ACCEPT_STINGY : lines.ACCEPT_BET;
}

export function publishInvitations(group: Gathering, host: Character, guests: readonly Character[], moment: number,
  tired: (actor: Character) => boolean, send: (actor: Character, text: string) => void): void {
  const first = guests[0];
  const greeting = chooseGreeting({ group, host, first });
  if (greeting) {
    const text = typeof greeting === 'string' ? greeting
      : lines.pick(greeting, group.rng, { name: first?.info.name, v: formatCoins(group.bet) });
    if (text) send(host, text);
  }
  for (const [index, actor] of guests.entries()) {
    group.pending.push({
      id: actor.id, at: moment + 900 + 650 * index,
      text: lines.pick(responsePool(group, first, actor, tired(actor)), group.rng),
    });
  }
}

type Routing = Pick<Sim, 'spots' | 'reserveTemp' | 'pushHome'>;
type Walk = Extract<Step, { t: 'go' }>;
const alignAt = ({ x, y, dir }: SpotDef) => ({ fx: x, fy: y, dir });
const toward = ({ tx, ty }: SpotDef): Walk => ({ t: 'go', tx, ty });

function beverageStop(sim: Routing, actor: Character): SpotDef | null {
  const coffeeFirst = hasTrait(personaFor(actor.info.seed), 'cafeina') || actor.rng() < 0.65;
  const options = { by: actor.id, rng: actor.rng };
  const stop = sim.spots.findFree(coffeeFirst ? 'coffee' : 'water', options)
    ?? sim.spots.findFree(coffeeFirst ? 'water' : 'coffee', options);
  return stop && actor.rng() < 0.8 && sim.reserveTemp(actor, stop) ? stop : null;
}

export function queueGatheringRoute(sim: Routing, group: Gathering, member: Member, actor: Character, now: number): void {
  actor.gathering = group;
  actor.nextSocialAt = 0;
  if (actor.icon === 'zzz') actor.setIcon(null, 0, now);
  if (actor.atSpot) actor.queue.push({ t: 'exit' });
  let held: Member['carry'] = 'none';
  const drink = group.kind === 'kitchen' ? beverageStop(sim, actor) : null;
  if (drink) {
    const coffee = drink.kind === 'coffee';
    const brewing: Step = { t: 'act', pose: 'use', ms: coffee ? 1500 : 900,
      machine: coffee ? drink.furnitureId : undefined, icon: coffee ? 'coffee' : undefined };
    actor.queue.push({ ...toward(drink), ...alignAt(drink) }, brewing,
      { t: 'do', fn: () => sim.spots.release(drink.id, actor.id) });
    held = member.carry = coffee ? 'coffee' : 'water';
  }

  const spot = sim.spots.get(member.spot);
  if (spot) {
    const destination = { ...toward(spot), held };
    actor.queue.push(spot.seated ? destination : { ...destination, ...alignAt(spot) });
    if (spot.seated) actor.queue.push({ t: 'enter', spot: spot.id });
  } else if (member.tile) {
    const { x, y, dir } = member.tile;
    actor.queue.push({ t: 'go', tx: x, ty: y, dir, held });
  }
  actor.queue.push({ t: 'gather', g: group }, { t: 'exit' },
    { t: 'do', fn: () => { if (actor.gathering === group) actor.gathering = null; } });
  sim.pushHome(actor, member.carry);
}
