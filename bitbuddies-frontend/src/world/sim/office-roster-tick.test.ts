import { describe, expect, it } from 'vitest';
import { OfficeRosterTick } from './office-roster-tick';

describe('office roster frame', () => {
  it('releases the departed agent after the player phase and before maintenance', () => {
    const lead = { missingSince: 7_000, leaving: false, gone: false };
    const guest = { missingSince: null, leaving: false, gone: false };
    const roster = new Map<string, typeof lead | typeof guest>([['lead', lead], ['guest', guest]]);
    const phases: string[] = [];
    new OfficeRosterTick<typeof lead | typeof guest>(3_000).run(roster, 10_000, .04, {
      refresh: actor => { phases.push('refresh'); actor.leaving = true; },
      advance: (actor, delta, at) => {
        phases.push(actor === lead ? 'lead' : 'guest');
        expect([delta, at]).toEqual([.04, 10_000]);
        if (actor.leaving) actor.gone = true;
      },
      advancePlayer: () => { phases.push('player'); expect(roster.has('lead')).toBe(true); },
      release: id => phases.push(`release ${id}`),
      maintain: () => { phases.push('maintenance'); expect([...roster.keys()]).toEqual(['guest']); },
    });
    expect(phases).toEqual(['refresh', 'lead', 'guest', 'player', 'release lead', 'maintenance']);
  });

  it('skips catch-up work and leaves near-deadline reports alone', () => {
    const first = { missingSince: 1, leaving: false, gone: false };
    const roster = new Map([['one', first]]);
    const tick = new OfficeRosterTick<typeof first>(3000);
    const refresh: number[] = [], maintenance: number[] = [];
    for (const now of [3000, 3001, 3999, 4000, 80_000, 80_001]) tick.run(roster, now, .02, {
      refresh: actor => { refresh.push(now); actor.leaving = true; },
      advance() {}, advancePlayer() {}, release() {},
      maintain: time => maintenance.push(time),
    });
    expect(refresh).toEqual([3001]);
    expect(maintenance).toEqual([3000, 4000, 80_000]);
  });
});
