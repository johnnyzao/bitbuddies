// Wheels (group activities of idles): pure types and rules — choice of activity by
// personality, betting, rock-paper-scissors and who wins a match. The script of each wheel (who speaks,
// Celebrates, pays) stays in social.ts .
import type { Dir, HeldItem, Pose } from '../../art/api';
import { hasTrait, type Bond, type Persona, type TraitId } from './persona';
import { tr } from '../../../../shared/i18n';
import type { PatioLayout } from '../layout/patios';

export type GatherKind = 'tv' | 'videogame' | 'arcade' | 'pingpong' | 'kitchen' | 'talk' | 'rps' | 'mirror' | 'meeting' | 'board' | 'review' | 'patio';
export type Role = 'player' | 'watcher' | 'talker';
export type Program = 'football' | 'soapOpera' | 'cartoons';
export type ReviewProgramme = 'dance' | 'wave';
export type Gesture = 'rock' | 'paper' | 'scissors';

/** TV Program -> drawScreen Seed ('show') (Art Contract: Seed % 3 ). */
export const PROGRAM_SEED: Readonly<Record<Program, number>> = { football: 0, soapOpera: 1, cartoons: 2 };

export interface KindInfo {
  /** "Vendo TV" — for the interface ("Vendo TV with Rafaela"). */
  label: string;
  emoji: string;
  /** Minimum of participants for the wheel to happen. */
  min: number;
  /** Maximum (players + fans). */
  max: number;
  /** It also applies alone (only to those who are idle; those who wait for shell only enter into a group). */
  solo?: boolean;
  /** Game with winner (may have bet). */
  match?: boolean;
}

export const KINDS: Readonly<Record<GatherKind, KindInfo>> = {
  tv: { label: tr("Watching TV"), emoji: '📺', min: 2, max: 5 },
  videogame: { label: tr("Playing video games"), emoji: '🎮', min: 2, max: 5, match: true },
  arcade: { label: tr("Arcade showdown"), emoji: '👾', min: 2, max: 2, match: true },
  pingpong: { label: tr("Playing ping-pong"), emoji: '🏓', min: 2, max: 4, match: true },
  kitchen: { label: tr("Kitchen chat"), emoji: '☕', min: 2, max: 4 },
  talk: { label: tr("Chatting"), emoji: '💬', min: 2, max: 2 },
  meeting: { label: tr("In a meeting"), emoji: '🗓️', min: 2, max: 4 },
  board: { label: tr("Talking by the board"), emoji: '💡', min: 2, max: 2 },
  review: { label: tr("Watching a delivery"), emoji: '📺', min: 2, max: 2 },
  rps: { label: tr("Rock-paper-scissors"), emoji: '✊', min: 2, max: 4, match: true },
  mirror: { label: tr("Getting ready in the washroom"), emoji: '💄', min: 1, max: 2, solo: true },
  patio: { label: tr("Taking a break outside"), emoji: '🌿', min: 1, max: 2, solo: true },
};

export interface Member {
  id: string;
  role: Role;
  /** Spot reserved by the wheel (seat, point of use, point of the crowd) or null (standing on a tile). */
  spot: string | null;
  /** On foot without spot (twisted rock-paper-scissors). */
  tile?: { x: number; y: number; dir: Dir };
  arrived: boolean;
  left: boolean;
  /** He entered with the already formed wheel (or graduating): no one waits for him to begin. */
  late?: boolean;
  /** Base pose while you're in it. */
  pose: Pose;
  held: HeldItem;
  /** Short action over the base pose (commemorate, laugh, gesture...). */
  actPose: Pose | null;
  actHeld: HeldItem;
  actUntil: number;
  /** The one that holds when returning to the table (the cup coffee). */
  carry: 'none' | 'coffee' | 'water';
}

export interface Gathering {
  id: number;
  kind: GatherKind;
  host: string;
  members: Member[];
  /** gather: going to the places; run: rolling; final: commemoration/dismissed; ended: finished. */
  phase: 'gather' | 'run' | 'final' | 'ended';
  createdAt: number;
  startAt: number;
  /** Expected end (activities without scoreboard). */
  until: number;
  /** Next beat of the script. */
  nextAt: number;
  /** Beat counter (free use by script). */
  step: number;
  seed: number;
  rng: () => number;
  program: Program | null;
  /** Coins at stake (0 = only for honor). */
  bet: number;
  /** Score [0 player, 1 player]. */
  score: [number, number];
  gestures: [Gesture, Gesture] | null;
  ties: number;
  rematches: number;
  winner: string | null;
  loser: string | null;
  /** Spots reserved by the wheel ( owner `g:<id>` ), returned when it ends. */
  pool: string[];
  lastLine: string | null;
  lastSpeaker: string | null;
  /** Scheduled speeches (e.g. the "go!" of whom was invited, shortly after the invitation). */
  pending: { id: string; at: number; text: string }[];
  review?: { delivery: ReviewDelivery; version: number };
  reviewTv?: { programme: ReviewProgramme; startedAt: number };
  patio?: PatioLayout;
}

export interface ReviewDelivery {
  id: string;
  agentId?: string;
  /** Each position represents an attachment. A previous HTML uses the screen wait image. */
  images: readonly (string | null)[];
}

export function ownerTag(g: Pick<Gathering, 'id'>): string {
  return `g:${g.id}`;
}

export function players(g: Gathering): Member[] {
  return g.members.filter((m) => m.role === 'player' && !m.left);
}

export function active(g: Gathering): Member[] {
  return g.members.filter((m) => !m.left);
}

type Affinity = readonly [baseline: number, traits?: Readonly<Partial<Record<TraitId, number>>>];

// Activity order and trait multiplication order are part of the seeded office scene.
const activities: Readonly<Record<GatherKind, Affinity>> = {
  tv: [10, { series: 3, esporte: 1.3, sonecas: 1.5, leitura: 0.8 }],
  videogame: [9, { games: 3, competicao: 1.8, timidez: 0.8 }],
  arcade: [5, { games: 2.5, competicao: 1.5 }],
  pingpong: [9, { esporte: 3, competicao: 1.8, timidez: 0.7, sonecas: 0.6, calma: 0.7 }],
  kitchen: [12, { fofoca: 2.5, cafeina: 2.2, piadas: 1.5, timidez: 0.7, calma: 1.2 }],
  talk: [8, { fofoca: 1.8, piadas: 1.5, timidez: 0.6, calma: 1.3 }],
  meeting: [7],
  board: [6],
  review: [5],
  rps: [8, { competicao: 1.8, apostas: 3.5, timidez: 0.6, economia: 0.4, calma: 0.5 }],
  mirror: [2, { vaidade: 5 }],
  patio: [6],
};
const activityOrder = Object.keys(activities) as GatherKind[];

export function kindWeight(kind: GatherKind, persona: Persona): number {
  const [baseline, affinities] = activities[kind];
  return affinities ? persona.traits.reduce((weight, trait) => weight * (affinities[trait] ?? 1), baseline) : baseline;
}

/** Issue one ticket per eligible activity, then spend the draw in office order. */
export function pickKind(draw: () => number, persona: Persona, available: Partial<Record<GatherKind, boolean>>): GatherKind | null {
  const tickets: { activity: GatherKind; weight: number }[] = [];
  let capacity = 0;
  for (const activity of activityOrder) {
    if (!available[activity]) continue;
    const weight = kindWeight(activity, persona);
    tickets.push({ activity, weight });
    capacity += weight;
  }
  if (!tickets.length) return null;
  let credit = draw() * capacity;
  return (tickets.find(ticket => (credit -= ticket.weight) < 0) ?? tickets[tickets.length - 1]).activity;
}

export function partnerScore(kind: GatherKind, persona: Persona, bond: Bond | null, draw: () => number): number {
  const ordinary = kindWeight(kind, persona) / activities[kind][0] + persona.sociability;
  const score = bond === 'amizade' ? ordinary + 1.2
    : bond === 'rivalidade' ? ordinary + (KINDS[kind].match ? 1.6 : -0.8) : ordinary;
  return score + draw() * 1.2;
}

const televisionPreferences: readonly [TraitId, number, Program][] = [
  ['esporte', 0.7, 'football'],
  ['series', 0.6, 'soapOpera'],
];
const televisionSchedule: readonly [number, Program][] = [[0.4, 'football'], [0.75, 'soapOpera']];

export function pickProgram(draw: () => number, persona: Persona): Program {
  for (const [trait, chance, programme] of televisionPreferences) {
    if (hasTrait(persona, trait) && draw() < chance) return programme;
  }
  const position = draw();
  return televisionSchedule.find(([until]) => position < until)?.[1] ?? 'cartoons';
}

export const MAX_BET = 50;

/** Quote the stakes before applying the players' thrift and available balances. */
function proposedStake(handGame: boolean, rivals: boolean, betting: boolean, competitiveHost: boolean, draw: () => number): number | undefined {
  if (handGame) return (betting ? 20 : 10) + (competitiveHost ? 5 : 0);
  if (rivals || betting) return draw() < 0.3 ? undefined : rivals ? 15 : 10;
  return competitiveHost && draw() < 0.35 ? 10 : undefined;
}

export function betFor(kind: GatherKind, host: Persona, guest: Persona, hostCoins: number, guestCoins: number,
  bond: Bond | null, draw: () => number): number {
  const affordable = Math.min(MAX_BET, hostCoins, guestCoins);
  if (affordable < 1 || !KINDS[kind].match) return 0;
  const eitherHas = (trait: TraitId) => hasTrait(host, trait) || hasTrait(guest, trait);
  const offer = proposedStake(kind === 'rps', bond === 'rivalidade', eitherHas('apostas'), hasTrait(host, 'competicao'), draw);
  return offer === undefined ? 0 : Math.max(1, Math.min(affordable, eitherHas('economia') ? 5 : offer));
}

export const GESTURES: readonly Gesture[] = ['rock', 'paper', 'scissors'];
const gestureIndex: Readonly<Record<Gesture, number>> = { rock: 0, paper: 1, scissors: 2 };

export function rpsResult(first: Gesture, second: Gesture): 0 | 1 | 2 {
  const offset = (gestureIndex[second] - gestureIndex[first] + GESTURES.length) % GESTURES.length;
  return offset === 0 ? 0 : offset === 2 ? 1 : 2;
}

export function pickGesture(draw: () => number, persona: Persona): Gesture {
  if (hasTrait(persona, 'competicao') && draw() < 0.2) return GESTURES[0];
  const count = GESTURES.length;
  return GESTURES[Math.floor(draw() * count) % count];
}

/** Probability of winning a ponto/rodada against B by skill ( 0,15–0,85 ). */
export function winChance(skillA: number, skillB: number): number {
  return Math.max(0.15, Math.min(0.85, 0.5 + (skillA - skillB) * 0.6));
}

/** Points to win every game. */
export const TARGET: Readonly<Partial<Record<GatherKind, number>>> = { pingpong: 5, videogame: 2, arcade: 1 };

/** Icon of each gesture above the head (art contract). */
export const GESTURE_ICON = { rock: 'hand_rock', paper: 'hand_paper', scissors: 'hand_scissors' } as const;
