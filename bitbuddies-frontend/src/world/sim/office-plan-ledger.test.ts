import { describe, expect, it } from 'vitest';
import type { SpotDef } from '../layout/types';
import type { Character } from './character';
import { OfficePlanLedger } from './office-plan-ledger';
import type { Step } from './steps';

function actor(step: Step | null = null) {
  return {
    id: 'dev', roomId: 'desk', step, queue: [{ t: 'exit' }] as Step[], replan: false,
    stallUntil: 3200, homeSpot: 'desk.chair', tempSpots: ['desk.chair', 'lounge.sofa'],
    gathering: {} as Character['gathering'], thinkAt: 3400, chatUntil: 5600,
  };
}

describe('local office plan ledger', () => {
  it('lets a cancelled actor leave and cancels pending work before yielding the room and group', () => {
    const calls: unknown[] = [];
    const owner = actor({ t: 'go', tx: 2, ty: 3 });
    const ledger = new OfficePlanLedger<ReturnType<typeof actor>>({
      claim: () => false,
      free: (spot, id) => calls.push(['seat', spot, id, owner.step, owner.queue.length]),
      yieldSwitch: (room, id) => calls.push(['switch', room, id]),
      exitGroup: (who, at) => calls.push(['group', who.id, at, who.thinkAt]),
    });
    ledger.interrupt(owner, 999);
    expect(calls).toEqual([
      ['seat', 'lounge.sofa', 'dev', null, 0],
      ['switch', 'desk', 'dev'],
      ['group', 'dev', 999, 0],
    ]);
    expect(owner).toMatchObject({ step: null, queue: [], tempSpots: [], chatUntil: 0, homeSpot: 'desk.chair' });
  });

  it('defers thresholds, capping only an unfinished stall hold and preserving all resources', () => {
    const ledger = new OfficePlanLedger({
      claim: () => { throw Error('unexpected claim'); },
      free: () => { throw Error('unexpected release'); },
      yieldSwitch: () => { throw Error('unexpected switch release'); },
      exitGroup: () => { throw Error('unexpected group departure'); },
    });
    for (const phase of [0, 1, 2, 3]) for (const hold of [0, 1000, 4000, 6300]) {
      const owner = actor({ t: 'stall', spot: 'stall', ms: 5000, phase });
      owner.stallUntil = hold;
      ledger.interrupt(owner, 99);
      expect(owner).toMatchObject({ replan: true, stallUntil: phase <= 1 ? Math.min(hold, 2099) : hold, chatUntil: 5600 });
      expect(owner.tempSpots).toEqual(['desk.chair', 'lounge.sofa']);
      expect(owner.step?.t).toBe('stall');
    }
    for (const step of [{ t: 'elevIn', elev: 0, phase: 1 }, { t: 'enter', spot: 'seat' }, { t: 'remove' }] satisfies Step[]) {
      const owner = actor(step);
      ledger.interrupt(owner, 99);
      expect(owner).toMatchObject({ replan: true, stallUntil: 3200, step });
    }
  });

  it('never records a denied claim or releases the permanent seat', () => {
    const released: string[] = [];
    const owner = actor();
    const ledger = new OfficePlanLedger({
      claim: spot => spot === 'balcony',
      free: spot => released.push(spot),
      yieldSwitch() {},
      exitGroup() {},
    });
    expect(ledger.claim(owner, {id:'occupied'} as SpotDef)).toBe(false);
    expect(ledger.claim(owner, {id:'balcony'} as SpotDef)).toBe(true);
    ledger.unclaim(owner);
    ledger.unclaim(owner);
    expect(released).toEqual(['lounge.sofa','balcony']);
  });
});
