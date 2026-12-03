// Personality generation is deterministic. Traits influence idle activities, conversations and relationships.
import { mulberry32 } from '../../../../shared/hash';
import { IDLE_WEIGHTS, type IdleActivity } from '../sim/behavior';
import { tr } from '../../../../shared/i18n';
// Give each trait a position in the deterministic draw and a mask for exclusions.
export const TRAIT_IDS = [
  'competicao', 'apostas', 'games', 'series', 'fofoca', 'vaidade', 'cafeina', 'piadas', 'esporte', 'timidez',
  'economia', 'sonecas', 'calma', 'leitura',
] as const;
export type TraitId = (typeof TRAIT_IDS)[number];

const traitBit = Object.fromEntries(TRAIT_IDS.map((id, i) => [id, 1 << i])) as Record<TraitId, number>;
const exclusion = [
  ['timidez', 'piadas'], ['timidez', 'fofoca'], ['apostas', 'economia'],
  ['esporte', 'sonecas'], ['calma', 'competicao'],
] as const;
const unavailableWith = TRAIT_IDS.map(id =>
  exclusion.reduce((mask, [a, b]) => mask | (id === a ? traitBit[b] : id === b ? traitBit[a] : 0), traitBit[id]));

export interface Trait {
  id: TraitId;
  emoji: string;
  label: string;
  /** A phrase explaining the effect on the office (shown as a tooltip). */
  desc: string;
}

/** Local presentation data. Trait IDs stay stable for the office behaviors. */
export const TRAITS: Readonly<Record<TraitId, Trait>> = {
  competicao: { id: 'competicao', emoji: '🏆', label: tr("Competition"), desc: tr("Makes a friendly contest out of the office breaks.") },
  apostas: { id: 'apostas', emoji: '🎲', label: tr("Betting"), desc: tr("Keeps an eye on the stakes when a game starts.") },
  games: { id: 'games', emoji: '🎮', label: tr("Games"), desc: tr("Looks for a free controller on the way through the lounge.") },
  series: { id: 'series', emoji: '📺', label: tr("TV & shows"), desc: tr("Makes time to sit down and see what's on.") },
  fofoca: { id: 'fofoca', emoji: '🗣️', label: tr("Gossip"), desc: tr("Finds out what's new by talking to people between tasks.") },
  vaidade: { id: 'vaidade', emoji: '💄', label: tr("Vanity"), desc: tr("Makes a quick mirror stop before heading back to work.") },
  cafeina: { id: 'cafeina', emoji: '☕', label: tr("Caffeine"), desc: tr("Takes a coffee break when the kitchen has room.") },
  piadas: { id: 'piadas', emoji: '😂', label: tr("Jokes"), desc: tr("Has a one-liner ready for an office chat.") },
  esporte: { id: 'esporte', emoji: '🏓', label: tr("Sports"), desc: tr("Prefers moving around to sitting through the whole break.") },
  timidez: { id: 'timidez', emoji: '🙈', label: tr("Shyness"), desc: tr("Usually picks a quiet spot over a crowded table.") },
  economia: { id: 'economia', emoji: '📊', label: tr("Thrift"), desc: tr("Would rather save the coins than raise the stake.") },
  sonecas: { id: 'sonecas', emoji: '😴', label: tr("Naps"), desc: tr("Uses a free seat to close their eyes for a moment.") },
  calma: { id: 'calma', emoji: '🧘', label: tr("Calm"), desc: tr("Unwinds at their own pace, away from the busiest spots.") },
  leitura: { id: 'leitura', emoji: '📚', label: tr("Reading"), desc: tr("Looks for something to read when there is time to spare.") },
};

/** A character occasionally uses its assigned catchphrase in conversation. */
export const CATCHPHRASES = [
  tr("I know a shortcut through the office."),
  tr("First stop, the corridor."),
  tr("That's another tile in place."),
  tr("New day, fresh screen."),
  tr("One small move gets us onto the board."),
  tr("Time to give those pixels a job."),
  tr("That's a good line to end on."),
  tr("Meet you at the next tile."),
  tr("That gets a sticker on my desk."),
  tr("Our desks face the same way."),
  tr("We've got space to try again."),
  tr("Leave room for a better idea."),
] as const;

export interface Persona {
  traits: TraitId[];
  /** Affects how often the character joins group activities. */
  sociability: number;
  /** Affects the character's odds when playing games. */
  skill: number;
  catchphrase: string;
}

/** Keep the same social profiles and pair scores for existing office seeds. */
function mix(seed: number): number {
  const multiplyWord = (word: number, factor: number) => {
    const low = (word & 0xffff) * factor;
    const high = ((word >>> 16) * (factor & 0xffff)) << 16;
    return (low + high) | 0;
  };
  const keyed = seed ^ 0x5bd1e995;
  const spread = multiplyWord(keyed ^ (keyed >>> 15), 0x2c1b3c6d);
  const folded = multiplyWord(spread ^ (spread >>> 12), 0x297a2d39);
  return (folded ^ (folded >>> 15)) >>> 0;
}

const cache = new Map<number, Persona>();

type Influence = readonly [trait: TraitId, delta: number];
const socialInfluence: readonly Influence[] = [['timidez', -0.3], ['fofoca', 0.2], ['piadas', 0.12]];
const gameInfluence: readonly Influence[] = [['games', 0.2], ['esporte', 0.15], ['sonecas', -0.1]];

function drawTraits(draw: () => number): TraitId[] {
  const count = draw() < 0.55 ? 2 : 3;
  const hand: TraitId[] = [];
  let blocked = 0;
  for (let attempt = 0; attempt < 40 && hand.length < count; attempt++) {
    const index = Math.floor(draw() * TRAIT_IDS.length);
    if ((blocked & (1 << index)) === 0) {
      hand.push(TRAIT_IDS[index]);
      blocked |= unavailableWith[index];
    }
  }
  return hand;
}

function profileFor(draw: () => number): Persona {
  const traits = drawTraits(draw);
  const measure = (base: number, spread: number, influences: readonly Influence[]) =>
    clamp01(influences.reduce((value, [trait, delta]) => traits.includes(trait) ? value + delta : value, base + draw() * spread));
  const sociability = measure(0.45, 0.3, socialInfluence);
  const skill = measure(0.3, 0.4, gameInfluence);
  const index = Math.floor(draw() * CATCHPHRASES.length) % CATCHPHRASES.length;
  return { traits, sociability, skill, catchphrase: CATCHPHRASES[index] };
}

export function personaFor(seed: number): Persona {
  const hit = cache.get(seed);
  if (hit) return hit;
  const profile = profileFor(mulberry32(mix(seed)));
  if (cache.size > 500) cache.clear();
  cache.set(seed, profile);
  return profile;
}

function clamp01(v: number): number {
  return Math.max(0.05, Math.min(0.95, v));
}

export function hasTrait(p: Persona, t: TraitId): boolean {
  return p.traits.includes(t);
}

export type Bond = 'amizade' | 'rivalidade';

const gregarious = (persona: Persona) => hasTrait(persona, 'fofoca') || hasTrait(persona, 'piadas');

/** Give each unordered pair one draw. Rivalry is considered before friendship. */
export function bondBetween(seedA: number, seedB: number): Bond | null {
  if (seedA === seedB) return null;
  const left = seedA >>> 0, right = seedB >>> 0;
  const pairSeed = left < right ? left ^ Math.imul(right, 0x9e3779b1) : right ^ Math.imul(left, 0x9e3779b1);
  const value = mulberry32(mix(pairSeed))();
  const pair = [personaFor(seedA), personaFor(seedB)] as const;
  const rivalBand = 0.12 + (pair.every(persona => hasTrait(persona, 'competicao')) ? 0.18 : 0);
  const friendlyBand = 0.22 + (pair.some(gregarious) ? 0.08 : 0);
  return value < rivalBand ? 'rivalidade' : value < rivalBand + friendlyBand ? 'amizade' : null;
}

const breakAffinity: Partial<Record<IdleActivity, Partial<Record<TraitId, number>>>> = {
  coffee: { cafeina: 3, fofoca: 1.4 },
  mirror: { vaidade: 5 },
  bathroom: { vaidade: 1.3 },
  shelf: { leitura: 3, timidez: 1.5 },
  phone: { leitura: 1.6, games: 1.4, timidez: 1.5, fofoca: 1.4, series: 1.5 },
  window: { leitura: 1.2, calma: 2.5, timidez: 1.5 },
  lounge: { sonecas: 2.5, series: 1.3 },
  stretch: { esporte: 2.5, calma: 1.5 },
  water: { esporte: 1.5, economia: 1.6 },
  arcade: { games: 3 },
  snack: { economia: 0.4 },
};
const breakActivities = Object.keys(breakAffinity) as IdleActivity[];

export function soloWeights(persona: Persona): Record<IdleActivity, number> {
  const weights = { ...IDLE_WEIGHTS };
  for (const activity of breakActivities) {
    const affinity = breakAffinity[activity]!;
    weights[activity] = persona.traits.reduce((weight, trait) => weight * (affinity[trait] ?? 1), weights[activity]);
  }
  return weights;
}
