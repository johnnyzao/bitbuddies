import { expect, it } from 'vitest';
import portuguese from '../../../../shared/locales/pt-PT.json' with { type: 'json' };
import { IDLE_WEIGHTS } from '../sim/behavior';
import { betFor, kindWeight, pickKind, rpsResult, winChance } from './gathering';
import { timeLine } from './lines';
import { bondBetween, personaFor, soloWeights, TRAITS, type Persona } from './persona';

const profile = (...traits: Persona['traits']): Persona => ({ traits, sociability: .48, skill: .52, catchphrase: 'Ready.' });

it('keeps a unique, compatible personality with neutral labels on a broad cast', () => {
  const seeds = Array.from({ length: 270 }, (_, index) => 83 * index + 29 * index * index + 15);
  const cast = seeds.map(personaFor).map(actor => structuredClone(actor));
  for (const [index, actor] of cast.entries()) {
    expect(actor.traits.length).toBeGreaterThanOrEqual(2);
    expect(actor.traits.length).toBeLessThanOrEqual(3);
    const traits = new Set(actor.traits);
    expect(traits.size).toBe(actor.traits.length);
    expect(actor.sociability).toBeGreaterThan(0);
    expect(actor.sociability).toBeLessThan(1);
    expect(actor.skill).toBeGreaterThan(0);
    expect(actor.skill).toBeLessThan(1);
    for (const [lhs, rhs] of [
      ['fofoca', 'timidez'], ['piadas', 'timidez'], ['economia', 'apostas'], ['sonecas', 'esporte'], ['competicao', 'calma'],
    ] as const) {
      expect(traits.has(lhs) && traits.has(rhs)).toBe(false);
    }
    expect(personaFor(seeds[index])).toEqual(actor);
  }
  for (const { emoji, label, desc } of Object.values(TRAITS)) {
    const translated = portuguese[label as keyof typeof portuguese];
    expect(translated).toBeTruthy();
    expect(translated).not.toMatch(/(?:iv[oa]|os[oa]|ad[oa]|eir[oa])$/i);
    expect([...emoji]).not.toHaveLength(0);
    expect(desc.length).toBeGreaterThan(20);
  }
});

it('keeps friendship more frequent than rivalry without making a relationship inevitable', () => {
  const cast = Array.from({ length: 47 }, (_, i) => 31 + 33_367 * i);
  let rivalries = 0, friendships = 0, unpaired = 0;
  for (let i = 0; i < cast.length; i++) {
    expect(bondBetween(cast[i], cast[i])).toBeNull();
    for (let j = 0; j < i; j++) {
      const pair = bondBetween(cast[i], cast[j]);
      expect(bondBetween(cast[j], cast[i])).toBe(pair);
      if (pair === null) unpaired++;
      else if (pair === 'amizade') friendships++;
      else rivalries++;
    }
  }
  const total = rivalries + friendships + unpaired;
  expect(rivalries / total).toBeGreaterThan(.04);
  expect(friendships / total).toBeGreaterThan(.12);
  expect(friendships / total).toBeLessThan(.45);
  expect(friendships).toBeGreaterThan(rivalries);
  expect(unpaired).toBeGreaterThan(friendships);
});

it.each([
  [23, 8, /Monday/], [27, 13, /Friday/], [24, 12, /lunch/], [24, 15, null],
  [24, 3, /hour/], [24, 8, /morning/],
] as const)('uses the local day and hour for conversational remarks on day %s at %s', (date, hour, caption) => {
  const line = timeLine(new Date(2028, 9, date, hour, 17));
  if (caption) expect(line).toMatch(caption);
  else expect(line).toBeNull();
});

it('biases social and individual choices without ignoring availability or funds', () => {
  expect(soloWeights(profile('vaidade')).mirror).toBeGreaterThan(3 * IDLE_WEIGHTS.mirror);
  expect(soloWeights(profile('cafeina')).coffee).toBeGreaterThan(2 * IDLE_WEIGHTS.coffee);
  expect(soloWeights(profile('calma')).coffee).toBe(IDLE_WEIGHTS.coffee);
  expect(kindWeight('tv', profile('series'))).toBeGreaterThan(kindWeight('tv', profile()));
  const available = { videogame: true, kitchen: true, talk: true, mirror: false };
  const draws = Array.from({ length: 160 }, (_, i) => pickKind(() => (i + .5) / 160, profile('games'), available));
  expect(new Set(draws)).toEqual(new Set(['videogame', 'talk', 'kitchen']));
  expect(draws.filter(pick => pick === 'videogame').length).toBeGreaterThan(draws.filter(pick => pick === 'talk').length);

  const offer = (kind: Parameters<typeof betFor>[0], host: Persona, coins: number, rivals = false) =>
    betFor(kind, host, profile('calma'), 80, coins, rivals ? 'rivalidade' : null, () => .48);
  const normal = offer('rps', profile(), 66);
  expect(normal).toBeGreaterThan(0);
  expect(offer('rps', profile('apostas'), 66)).toBeGreaterThan(normal);
  expect(offer('rps', profile('economia'), 66)).toBeLessThan(normal);
  expect(offer('rps', profile('apostas'), 2)).toBe(2);
  expect(offer('rps', profile('apostas'), 0)).toBe(0);
  expect(offer('kitchen', profile('apostas'), 66)).toBe(0);
  expect(offer('pingpong', profile(), 66)).toBe(0);
  expect(offer('pingpong', profile(), 66, true)).toBeGreaterThan(0);

  expect(winChance(.27, .27)).toBe(.5);
  expect(winChance(.99, .01)).toBe(.85);
  expect(winChance(.01, .99)).toBe(.15);
  expect([rpsResult('paper', 'rock'), rpsResult('rock', 'scissors'), rpsResult('scissors', 'paper')]).toEqual([1, 1, 1]);
});
