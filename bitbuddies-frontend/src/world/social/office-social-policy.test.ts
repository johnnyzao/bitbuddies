import { describe, expect, it, vi } from 'vitest';
import { betFor, pickKind, pickProgram } from './gathering';
import { fill, pick } from './lines';
import { bondBetween, personaFor, type Persona } from './persona';

const profile = (...traits: Persona['traits']): Persona => ({ traits, sociability: 0.5, skill: 0.5, catchphrase: '' });

describe('seeded office social policy', () => {
  it('does not draw for an empty office and keeps the seeded activity order', () => {
    const draw = vi.fn(() => 0.5);
    expect(pickKind(draw, profile(), {})).toBeNull();
    expect(draw).not.toHaveBeenCalled();
    expect(pickKind(draw, profile('series'), { talk: true, tv: true })).toBe('tv');
    expect(pickKind(draw, profile(), { talk: true, tv: false })).toBe('talk');
    expect(draw).toHaveBeenCalledTimes(2);
  });

  it('only spends a programme draw for an eligible preference and stops on a hit', () => {
    const draw = vi.fn().mockReturnValueOnce(0.7).mockReturnValueOnce(0.59);
    expect(pickProgram(draw, profile('esporte', 'series'))).toBe('soapOpera');
    expect(draw).toHaveBeenCalledTimes(2);
  });

  it('checks funds and a game offer before narrowing the stake, without an extra draw', () => {
    const draw = vi.fn(() => 0.3);
    expect(betFor('pingpong', profile(), profile(), 0, 100, 'rivalidade', draw)).toBe(0);
    expect(betFor('rps', profile('apostas', 'competicao'), profile(), 18, 30, null, draw)).toBe(18);
    expect(draw).not.toHaveBeenCalled();
    expect(betFor('pingpong', profile(), profile('economia'), 30, 30, 'rivalidade', draw)).toBe(5);
    expect(draw).toHaveBeenCalledTimes(1);
  });

  it('keeps a persona stable and pairs symmetric without self relationships', () => {
    const seed = 0xcafe;
    expect(personaFor(seed)).toEqual(personaFor(seed));
    expect(bondBetween(seed, seed)).toBeNull();
    expect(bondBetween(seed, 0xfffffff0)).toEqual(bondBetween(0xfffffff0, seed));
  });

  it('skips missing caption fields and repeats a usable line only if no alternative fits', () => {
    const draw = vi.fn(() => 0);
    expect(fill('{name} {a}-{b} {room}', { name: 'Otilina', room: 'Copa', a: 0, b: 5 })).toBe('Otilina 0-5 Copa');
    expect(pick(['{name}', '{room}', 'Hello'], draw, {}, 'Hello')).toBe('Hello');
    expect(pick(['{name}', 'Hello', '{room}'], draw, { room: 'Copa' }, 'Hello')).toBe('Copa');
    expect(draw).toHaveBeenCalledTimes(2);
  });
});
