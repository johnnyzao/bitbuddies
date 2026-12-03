import { describe, expect, it, vi } from 'vitest';
import type { SpotDef } from '../layout/types';
import type { Character } from '../sim/character';
import type { Gathering } from './gathering';
import { assignMember } from './office-roster';
import { enrolWalkIn, planWalkIn } from './office-social-choice';

const member = { id: 'visitor', info: { seed: 42 } } as Character;
const group = (kind: Gathering['kind'], phase: Gathering['phase'] = 'run') =>
  ({ kind, phase, pool: ['alpha', 'beta'], members: [assignMember('host', 'player', 'alpha')], rng: () => .9 }) as Gathering;

describe('office walk-ins', () => {
  it('resolves a place once, preserves the match roles, and prevents duplicate membership', () => {
    const current = group('videogame');
    const seat = vi.fn((id: string) => ({ id }) as SpotDef);
    const standing = vi.fn(() => null);
    const place = planWalkIn(current, member.id, seat, standing)!;
    const arrival = enrolWalkIn(current, member, place);
    expect(arrival).toMatchObject({ id: 'visitor', role: 'watcher', spot: 'beta', pose: 'sit', late: true });
    expect(seat).toHaveBeenCalledExactlyOnceWith('beta');
    expect(standing).not.toHaveBeenCalled();
    expect(planWalkIn(current, member.id, seat, standing)).toBeUndefined();
  });

  it('assigns the standing tile only at the hand game and stops admitting after the finish', () => {
    const current = group('rps');
    current.pool.pop();
    const tile = { x: 3, y: 4, dir: 'up' as const };
    const place = planWalkIn(current, member.id, () => undefined, () => tile)!;
    expect(enrolWalkIn(current, member, place)).toMatchObject({ role: 'watcher', spot: null, tile });
    current.phase = 'final';
    expect(planWalkIn(current, 'another', () => undefined, () => tile)).toBeUndefined();
    expect(planWalkIn(group('meeting'), 'another', () => undefined, () => tile)).toBeUndefined();
  });
});
