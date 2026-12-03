// Social life of the office: when two or more agents are out of the blue (free, or waiting for one
// shell for a while), they come together on wheels — TV, video game, arcade, ping-pong, cup talk,
// This "director" picks the wheel and the
// partners by personality, takes each one to their place (row steps) and leads the script
// (speaks, celebrations, score, bets).The simulation calls update() to each frame.
import type { AgentInfo } from '../../../../shared/types';
import type { Dir, HeldItem, Pose } from '../../art/api';
import type { AgentSocial } from '../api';
import type { PatioLayout } from '../layout/patios';
import type { Character } from '../sim/character';
import type { Sim } from '../sim/sim';
import {
  active,
  KINDS,
  PROGRAM_SEED,
  type Gathering,
  type GatherKind,
  type Member,
  type ReviewDelivery,
} from './gathering';
import * as L from './lines';
import { closeGathering, tickGathering, withdrawFromGathering, type OfficeClock } from './office-gathering-clock';
import { attendOfficeGathering, OfficeSocialCleanup } from './office-attendance';
import { allocateGatheringSeats, placeStandingViewer, type SeatPlan } from './office-seating';
import { chooseGuests, eligibleGuest, openingGathering } from './office-roster';
import { publishInvitations, queueGatheringRoute } from './office-invitations';
import { updateOfficeMatch } from './office-matches';
import { OfficeMatchResults } from './office-match-result';
import { mirrorBeat } from './office-mirror';
import { updateHandGame } from './office-hand-game';
import { colleagueName, projectName } from './office-conversation-subject';
import { conversationTurn, meetingTurn } from './office-talk';
import { updateBroadcast } from './office-broadcast';
import { advanceOfficeReview, OfficeReviewQueue } from './office-review';
import { openOfficeProgramme } from './office-programme';
import { bestOpenGathering, chooseNewGathering, enrolWalkIn, planWalkIn } from './office-social-choice';
import { officeActivity, OfficeSocialLog, officeSocialProfile } from './office-social-view';
import { personaFor } from './persona';
import { DELIVERY_REWARD, formatCoinDelta, TURN_REWARD, Wallets, type StorageLike } from './wallet';
import { publishOfficeEmoji, publishOfficeLine, stageOfficeGesture } from './office-social-signals';
import { tr } from '../../../../shared/i18n';

/** Change in the balance presented with the staff member. */
export interface Floater {
  charId: string;
  delta: number;
  text: string;
  color: string;
  at: number;
  until: number;
}

export type { SocialEvent } from '../api';

/** Whoever waits for a shell doesn't leave the table until after this (before popcorn on the table). */
export const SHELL_SOCIAL_MIN_MS = 40_000;
const SAY_MS = 2_600;
const FLOATER_MS = 1_900;
const MAX_FLOATERS = 24;
const COIN_COLOR = '#dbeeff';
const LOSS_COLOR = '#ff8a8a';

export class Social {
  readonly gatherings = new Set<Gathering>();
  readonly wallets: Wallets;
  readonly floaters: Floater[] = [];
  private readonly eventLog = new OfficeSocialLog();
  readonly events = this.eventLog.pending;
  private seq = 1;
  private readonly reviewQueue = new OfficeReviewQueue();
  private readonly officeCleanup = new OfficeSocialCleanup();
  private readonly matchResults = new OfficeMatchResults();

  constructor(
    private readonly sim: Sim,
    storage: StorageLike | null,
  ) {
    this.wallets = new Wallets(storage);
  }

  // ==References====External links==

  /**
   * You can enter a wheel now: idle (or waiting for a shell there is SHELL_SOCIAL_MIN_MS ), sitting at your own
   * table with nothing planned. Those who nap so idle can be woken by an invitation.
   */
  canJoin(actor: Character, now: number): boolean {
    return eligibleGuest(actor, now, SHELL_SOCIAL_MIN_MS);
  }

  private *availablePeers(now: number, include: (peer: Character) => boolean): Iterable<Character> {
    for (const peer of this.sim.chars.values()) {
      if (include(peer) && this.canJoin(peer, now)) yield peer;
    }
  }

  hasCompany(actor: Character, now: number): boolean {
    for (const _ of this.availablePeers(now, peer => peer.id !== actor.id)) return true;
    for (const group of this.gatherings) {
      if (this.walkIn(group, actor)) return true;
    }
    return false;
  }

  // "==References====External links==

  /**
   * `ch` wants company: get on a wheel in progress (TV, cheers, chat) or start a new one with free colleagues.
   * `groupOnly` (waiting shell): no activity alone.
   */
  tryInitiate(ch: Character, now: number, groupOnly: boolean): boolean {
    if (!this.canJoin(ch, now)) return false;
    const identity = personaFor(ch.info.seed);
    const open = bestOpenGathering(ch, this.gatherings, identity, gathering => this.walkIn(gathering, ch) !== undefined,
      id => this.sim.chars.get(id));
    if (open && ch.rng() < 0.4) return this.join(open, ch, now);
    const guests = Array.from(this.availablePeers(now, peer => peer !== ch));
    const kind = chooseNewGathering(identity, ch.rng, guests.length, groupOnly, (kind, places) => this.plan(kind, places, ch) !== null);
    if (kind && this.start(kind, ch, guests, now, groupOnly)) return true;
    return open ? this.join(open, ch, now) : false;
  }

  /** Activity alone that uses the wheel script (the mirror). */
  startSolo(kind: 'mirror', ch: Character, now: number): boolean {
    if (!this.canJoin(ch, now)) return false;
    return this.start(kind, ch, [], now, false, 0);
  }

  private patioPlans(slot?: number): SeatPlan[] {
    const spots = this.sim.spots.ofKind('patio');
    return this.sim.building.patios.flatMap(patio => {
      if (slot !== undefined && patio.slot !== slot) return [];
      const pool = spots.filter(s => s.areaId === patio.id);
      if (!pool.length || pool.some(s => !this.sim.spots.isFree(s.id))) return [];
      return [{ patio, seats: pool, pool }];
    });
  }

  hasPatioFor(ch: Character, now: number): boolean {
    return ch.mode === 'idle' && this.canJoin(ch, now) && !!this.patioPlans().length;
  }

  /** Uses the same reservation and departure lifecycle as the indoor activities. */
  tryPatio(ch: Character, now: number, slot?: number, eligible?: readonly Character[]): boolean {
    if (ch.mode !== 'idle' || !this.canJoin(ch, now)) return false;
    const guests = Array.from(this.availablePeers(now, peer => peer !== ch))
      .filter(peer => peer.mode === 'idle' && (!eligible || eligible.includes(peer)));
    const plan = this.patioNear(ch, this.patioPlans(slot));
    if (!plan) return false;
    const count = plan.patio?.kind === 'chess' && guests.length > 0 ? 1 : 0;
    return this.start('patio', ch, guests, now, false, count, true, undefined, plan);
  }

  private patioNear(actor: Character, plans: SeatPlan[]): SeatPlan | undefined {
    if (!plans.length) return undefined;
    const distance = ({ seats: [seat] }: SeatPlan) => Math.abs(seat.tx - actor.tx) + Math.abs(seat.ty - actor.ty);
    plans.sort((a, b) => distance(a) - distance(b));
    return plans[Math.floor(actor.rng() * Math.min(3, plans.length))];
  }

  retainPatios(patios: readonly PatioLayout[]): void {
    for (const g of this.gatherings) {
      if (g.patio && !patios.some(p => p.slot === g.patio?.slot)) this.end(g, this.sim.now);
    }
  }

  chessStartedAt(slot: number): number | undefined {
    for (const g of this.gatherings) {
      if (g.patio?.slot === slot && g.patio.kind === 'chess' && g.members.length === 2 && (g.phase === 'run' || g.phase === 'final')) return g.startAt;
    }
  }

  /** Rehearse a group with an ordered shortlist. Let physical transfers finish in the simulation. */
  force(kind: GatherKind, now: number, ids?: string[]): string[] | null {
    const roster = this.sim.chars;
    const requested = ids?.length ? new Set(ids) : roster.keys();
    const available: Character[] = [];
    for (const id of requested) {
      const actor = roster.get(id);
      if (!actor || actor.gone || actor.leaving || actor.arriving || actor.inside) continue;
      if (actor.mode !== 'idle' && actor.mode !== 'shell') continue;
      if (!actor.homeSpot || actor.atSpot !== actor.homeSpot) continue;
      if (actor.step && !this.sim.interruptible(actor.step)) continue;
      available.push(actor);
    }
    const { min, max } = KINDS[kind];
    const [host, ...guests] = available;
    if (!host || available.length < min) return null;
    const reclaim = (actors: readonly Character[]) => {
      for (const actor of actors) {
        if (actor.gathering || actor.step || actor.queue.length) this.sim.clearPlan(actor);
      }
    };
    if (kind === 'patio') {
      if (host.mode !== 'idle' || host.reactUntil > now) return null;
      const plan = this.patioNear(host, this.patioPlans());
      if (!plan) return null;
      // Preserve the usual roster order for patio partners inside the explicit shortlist.
      const nominated = new Set(guests);
      const partners = Array.from(roster.values()).filter(actor =>
        nominated.has(actor) && actor.mode === 'idle' && actor.reactUntil <= now);
      const count = plan.patio?.kind === 'chess' && partners.length ? 1 : 0;
      if (!this.start(kind, host, partners, now, false, count, true, undefined, plan, reclaim)) return null;
    } else {
      const largeTable = kind === 'tv' || kind === 'kitchen' || kind === 'meeting';
      const count = Math.max(min - 1, Math.min(guests.length, max - 1, largeTable ? 3 : 1));
      if (!this.start(kind, host, guests, now, false, count, true, undefined, undefined, reclaim)) return null;
    }
    return host.gathering?.members.map(({ id }) => roster.get(id)?.info.name ?? id) ?? null;
  }

  private start(kind: GatherKind, host: Character, candidates: Character[], now: number, groupOnly: boolean,
    count?: number, forced = false, review?: ReviewDelivery, prepared?: SeatPlan,
    prepare?: (attendees: readonly Character[]) => void): boolean {
    const guests = chooseGuests(kind, host, candidates, actor => this.sim.longIdle(actor, now), groupOnly, count, forced);
    if (!guests) return false;
    const plan = prepared ?? this.plan(kind, guests.length + 1, host, review !== undefined);
    if (!plan) return false;
    prepare?.([host, ...guests]);
    const group = openingGathering({
      hold: (spot, owner) => this.sim.spots.reserve(spot, owner),
      stand: (group, actor) => this.standNear(group, actor),
      balance: id => this.wallets.coins(id),
    }, this.seq++, kind, now, host, guests, plan, review);
    this.gatherings.add(group);
    for (const member of group.members) this.dispatch(group, member, this.sim.chars.get(member.id)!, now);
    this.invite(group, host, guests, now);
    return true;
  }

  private invite(group: Gathering, host: Character, guests: Character[], now: number): void {
    publishInvitations(group, host, guests, now, actor => this.sim.longIdle(actor, now),
      (actor, text) => this.say(actor, text, now));
  }

  private dispatch(group: Gathering, member: Member, actor: Character, now: number): void {
    queueGatheringRoute(this.sim, group, member, actor, now);
  }

  private walkIn(group: Gathering, actor: Character) {
    return planWalkIn(group, actor.id, id => this.sim.spots.get(id), () => this.standNear(group, actor));
  }

  private join(group: Gathering, actor: Character, now: number): boolean {
    const place = this.walkIn(group, actor);
    if (!place) return false;
    this.dispatch(group, enrolWalkIn(group, actor, place), actor, now);
    this.say(actor, place.greeting(), now);
    return true;
  }

  private standNear(gathering: Gathering, actor: Character): { x: number; y: number; dir: Dir } | null {
    return placeStandingViewer(this.sim.building.grid, gathering,
      id => this.sim.spots.get(id), this.sim.busyTiles(actor.id));
  }

  plan(kind: GatherKind, count: number, actor: Character, presenting = false): SeatPlan | null {
    const occupied = new Set<GatherKind>();
    for (const gathering of this.gatherings) if (gathering.phase !== 'ended') occupied.add(gathering.kind);
    return allocateGatheringSeats(kind, {
      spots: this.sim.spots,
      actorId: actor.id,
      random: actor.rng,
      count,
      occupied,
      presenting,
      deliveryQueued: kind === 'review' && this.reviewQueue.queued,
    });
  }

  /** The TV of the lounge is busy (program or video game). */
  tvBusy(): boolean {
    for (const g of this.gatherings) if ((g.kind === 'tv' || g.kind === 'videogame') && g.phase !== 'ended') return true;
    return false;
  }

  /** What the TV of the lounge now shows (null = normal programming). */
  tvScreen(): { mode: 'show' | 'game'; seed: number } | null {
    for (const g of this.gatherings) {
      if (g.phase !== 'run' && g.phase !== 'final') continue;
      if (g.kind === 'tv') return { mode: 'show', seed: PROGRAM_SEED[g.program ?? 'football'] };
      if (g.kind === 'videogame') return { mode: 'game', seed: g.seed };
    }
    return null;
  }

  /** Starting at the arcade in progress (screens show the game). */
  arcadeSeed(): number | null {
    for (const g of this.gatherings) if (g.kind === 'arcade' && (g.phase === 'run' || g.phase === 'final')) return g.seed;
    return null;
  }

  setReviewDeliveries(deliveries: readonly ReviewDelivery[], now: number): void {
    this.reviewQueue.replace(deliveries);
    for (const g of this.gatherings) {
      if (g.review && !this.reviewQueue.contains(g.review.delivery.id)) this.end(g, now);
    }
  }

  reviewScreen(): Gathering['review'] {
    for (const g of this.gatherings) {
      if (g.review && (g.phase === 'run' || g.phase === 'final')) return g.review;
    }
    return undefined;
  }

  reviewTvScreen(): Gathering['reviewTv'] {
    for (const g of this.gatherings) {
      if (g.reviewTv && g.phase === 'run') return g.reviewTv;
    }
    return undefined;
  }

  private tryReview(now: number): void {
    const cast = this.reviewQueue.audition(now, this.gatherings, () =>
      Array.from(this.sim.chars.values()).filter(actor => this.canJoin(actor, now)));
    if (cast) this.start('review', cast.host, cast.guests, now, true, 1, false, cast.delivery);
  }

  // "==References====External links==

  /** Participant pose while the wheel lasts. Returns true when it must leave (wheel is over). */
  stepGather(ch: Character, g: Gathering, now: number): boolean {
    return attendOfficeGathering(g, ch, now, id => this.sim.spots.get(id)?.dir) === 'dismissed';
  }

  // ==References====External links==

  private readonly clock: OfficeClock = {
    send: (id, text, now) => {
      const speaker = this.sim.chars.get(id);
      if (speaker) this.say(speaker, text, now);
    },
    start: (group, now) => this.begin(group, now),
    beat: (group, now) => this.beat(group, now),
    finish: (group, now) => this.end(group, now),
    releaseSeat: (seat, owner) => this.sim.spots.release(seat, owner),
    disengage: (member, group) => {
      const actor = this.sim.chars.get(member.id);
      if (actor?.gathering === group && (!member.arrived || actor.step?.t !== 'gather')) this.sim.clearPlan(actor);
    },
    forfeit: (winner, now) => {
      const actor = this.sim.chars.get(winner.id);
      if (!actor) return;
      this.say(actor, tr("Nobody came back for the deciding turn."), now);
      this.act(winner, 'cheer', 'none', 1600, now);
    },
  };

  leave(actor: Character, now: number): void {
    const group = actor.gathering;
    actor.gathering = null;
    if (group) withdrawFromGathering(this.clock, group, actor.id, now);
  }

  /** Leaving the wheel because the work called (or the shell finished): warn the class. */
  calledAway(ch: Character, prevMode: string, now: number): void {
    if (!ch.gathering) return;
    this.say(ch, L.pick(prevMode === 'shell' ? L.SHELL_DONE : L.CALLED, ch.rng), now);
  }

  private end(group: Gathering, _now: number): void {
    closeGathering(this.clock, group);
  }

  /** It closes everything (the back of the background). */
  reset(now: number): void {
    this.officeCleanup.reset(this.gatherings, this.sim.chars.values(), this.floaters, group => this.end(group, now));
  }

  // ==References====External links==

  update(now: number): void {
    for (const group of this.gatherings) tickGathering(this.clock, group, now);
    this.tryReview(now);
    this.officeCleanup.removeExpired(this.floaters, now);
  }

  /** Low frequency: clean completed gatherings and save wallets. */
  housekeeping(now: number): void {
    this.officeCleanup.maintain(this.gatherings, at => this.wallets.save(at), now);
  }

  private begin(g: Gathering, now: number): void {
    openOfficeProgramme(g, now, {
      seedOf: id => this.sim.chars.get(id)?.info.seed,
      acknowledge: id => this.reviewQueue.acknowledge(id),
      kickOff: (place, at) => place === 'patio' ? this.beatPatio(g, at) : this.reviewBeat(g, at),
    });
  }

  private beat(g: Gathering, now: number): void {
    switch (g.kind) {
      case 'patio': return this.beatPatio(g, now);
      case 'tv':
        return this.beatTv(g, now);
      case 'videogame':
      case 'arcade':
      case 'pingpong':
        return this.matchBeat(g, now);
      case 'kitchen':
      case 'talk':
        return this.beatChat(g, now);
      case 'meeting':
      case 'board':
        return this.beatPlanning(g, L.PLANNING[g.kind], now);
      case 'review':
        return this.reviewBeat(g, now);
      case 'rps':
        return this.beatRps(g, now);
      case 'mirror':
        return this.beatMirror(g, now);
    }
  }

  private beatPatio(g: Gathering, now: number): void {
    if (now >= g.until || !g.patio) return this.end(g, now);
    const members = active(g);
    const m = members[g.step % members.length];
    if (!m) return this.end(g, now);
    const kind = g.patio.kind;
    const puzzle = kind === 'chess' && g.members.length < 2;
    const pose: Pose = kind === 'vineyard' ? 'stretch' : kind === 'koi' ? 'stand' : puzzle ? 'read' : 'use';
    if (kind !== 'chess' || puzzle || g.step < 2) this.act(m, pose, puzzle ? 'book' : 'none', kind === 'observatory' ? 2_900 : 1_800, now);
    g.step++;
    g.nextAt = now + 3_600;
  }

  private reviewBeat(group: Gathering, now: number): void {
    advanceOfficeReview(group, now, SAY_MS, {
      actor: id => this.sim.chars.get(id),
      spot: id => this.sim.spots.get(id),
      point: (member, duration) => this.act(member, 'raise_hand', 'none', duration, now),
      speak: (actor, text) => this.say(actor, text, now),
      dismiss: () => this.end(group, now),
    });
  }

  private beatTv(group: Gathering, now: number): void {
    updateBroadcast(group, now, {
      actor: id => this.sim.chars.get(id),
      pose: (member, pose, duration) => this.act(member, pose, 'none', duration, now),
      speak: (actor, text) => this.say(actor, text, now),
      surprised: member => this.emote(member, '😱', now),
      football: () => this.sim.footballLance(now),
    });
  }

  private matchBeat(group: Gathering, now: number): void {
    updateOfficeMatch(group, {
      actor: member => this.charOf(member),
      pose: (member, pose, held, duration) => this.act(member, pose, held, duration, now),
      say: (actor, text) => this.say(actor, text, now),
      finish: (winner, loser) => this.matchResults.finish(group, winner, loser, now, this.matchOffice(group, now)),
    }, now);
  }

  private matchOffice(group: Gathering, now: number) {
    return {
      wallets: this.wallets,
      actor: (id: string) => this.sim.chars.get(id),
      pose: (member: Member, pose: Pose, held: HeldItem, duration: number) => this.act(member, pose, held, duration, now),
      speak: (actor: Character, text: string) => this.say(actor, text, now),
      moveCoins: (winner: Character, loser: Character, amount: number) => {
        this.float(winner, amount, now);
        this.float(loser, -amount, now);
        this.sim.pushEffect({ kind: 'coins', charId: loser.id, toId: winner.id, at: now });
      },
      announce: (icon: string, agent: string, text: string) => this.event(group, icon, agent, text, now),
    };
  }

  private conversation(group: Gathering, now: number) {
    return {
      actor: (id: string) => this.sim.chars.get(id),
      pose: (member: Member, pose: Pose, held: HeldItem, duration: number) => this.act(member, pose, held, duration, now),
      speak: (actor: Character, text: string) => this.say(actor, text, now),
      glance: (member: Member, at: number) => this.emote(member, '👀', at),
      colleague: (actor: Character) => colleagueName(this.sim.chars.values(), group, actor),
      project: (actor: Character) => projectName(this.sim.rooms, actor, group.rng),
    };
  }

  private beatPlanning(group: Gathering, scripts: readonly L.Pool[], now: number): void {
    meetingTurn(group, now, scripts, SAY_MS, this.conversation(group, now));
  }

  private beatChat(group: Gathering, now: number): void {
    conversationTurn(group, now, this.conversation(group, now));
  }

  private beatRps(group: Gathering, now: number): void {
    updateHandGame(group, now, {
      actor: id => this.sim.chars.get(id),
      pose: (member, pose, held, duration) => this.act(member, pose, held, duration, now),
      speak: (actor, text, duration) => this.say(actor, text, now, duration),
      cheer: member => this.emote(member, '✊', now),
      settle: (winner, loser) => this.matchResults.book(group, winner, loser, now, this.matchOffice(group, now)),
      balance: id => this.wallets.coins(id),
    });
  }

  private beatMirror(g: Gathering, now: number): void {
    const next = mirrorBeat({ members:active(g), until:g.until, step:g.step, rng:g.rng },now,{
      actor: member=>this.charOf(member),
      duo: actor=>this.say(actor,L.pick(L.MIRROR.duo,g.rng,{},g.lastLine),now),
      glance: (member,emoji)=>this.emote(member,emoji,now),
      farewell: (member,actor,lipstick)=>{
        actor.setIcon('sparkle',1800,now);
        this.sim.pushEffect({kind:'sparkle',charId:actor.id,at:now});
        this.say(actor,L.pick(lipstick?L.MIRROR.lipstick:L.MIRROR.solo,g.rng),now);
        this.act(member,'stand','none',2000,now);
      },
    });
    if (next.kind === 'closing') {
      g.phase='final';
      g.until=next.until;
    } else if (next.kind === 'next') {
      g.nextAt=next.nextAt;
      g.step=next.step;
    }
  }

  // ==References====External links==

  /** Ensures the wallet and pays completed tasks, with visual indication live. */
  syncAgent(ch: Character, a: AgentInfo, now: number, live: boolean): void {
    const credit = this.wallets.observe(a, now);
    if (live && credit > 0) this.earned(ch, credit, now);
  }

  /** User request served (main shift end). */
  turnDone(ch: Character, now: number): void {
    const v = this.wallets.credit(ch.id, TURN_REWARD, '💬', tr("Request handled"), now);
    if (v) this.earned(ch, v, now);
  }

  /** Subagent delivered the result: his task is paid for. */
  delivered(ch: Character, now: number): void {
    const v = this.wallets.credit(ch.id, DELIVERY_REWARD, '📦', tr("Delivered: {0}", [ch.info.title ?? tr("result")]), now);
    if (v) this.earned(ch, v, now);
  }

  private earned(ch: Character, v: number, now: number): void {
    this.float(ch, v, now);
  }

  // =================================================================== consulta (interface)

  /** "Seeing TV with Rafaela and Bia" -- what the agent is doing on a wheel if he is. */
  doing(id: string): string | null {
    const actor = this.sim.chars.get(id);
    return actor ? officeActivity(actor, agent => this.sim.chars.get(agent)?.info.name) : null;
  }

  /** Everything that the interface shows from the social life of a present agent (null if it is not in the office). */
  info(id: string): AgentSocial | null {
    const actor = this.sim.chars.get(id);
    return actor ? officeSocialProfile(actor, this.sim.chars, this.wallets.get(id)) : null;
  }

  // ==References====External links==

  say(ch: Character, text: string, now: number, ms = SAY_MS): void {
    publishOfficeLine(ch, text, now, ms);
  }

  private act(m: Member, pose: Pose, held: HeldItem, ms: number, now: number): void {
    stageOfficeGesture(m, pose, held, now + ms);
  }

  private emote(m: Member, emoji: string, now: number): void {
    publishOfficeEmoji(this.charOf(m), emoji, now);
  }

  private float(ch: Character, delta: number, now: number): void {
    const sameGain = delta > 0 && this.floaters.findLast(f => f.charId === ch.id && f.at === now && f.delta > 0);
    if (sameGain) {
      sameGain.delta += delta;
      sameGain.text = formatCoinDelta(sameGain.delta);
      return;
    }
    if (this.floaters.length >= MAX_FLOATERS) this.floaters.shift();
    this.floaters.push({
      charId: ch.id, delta, text: formatCoinDelta(delta), color: delta > 0 ? COIN_COLOR : LOSS_COLOR,
      at: now, until: now + FLOATER_MS,
    });
  }

  private event(g: Gathering, icon: string, agentId: string, text: string, now: number): void {
    this.eventLog.publish(g, { at: now, icon, agentId, text }, spot => this.sim.spots.get(spot)?.areaId, area => this.sim.rooms.get(area)?.info.name);
  }

  private charOf(m: Member | undefined): Character | undefined {
    return m ? this.sim.chars.get(m.id) : undefined;
  }
}
