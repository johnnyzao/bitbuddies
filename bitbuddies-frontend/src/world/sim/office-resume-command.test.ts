import { describe, expect, it, vi } from 'vitest';
import type { Character } from './character';
import type { SpotDef } from '../layout/types';
import { finishOfficeCommand } from './office-resume-command';

const chair = { id: 'seat', tx: 3, ty: 4, x: 56, y: 76 } as SpotDef;
const lift = { id: 'lift', tx: 0, ty: 2 } as SpotDef;
function fixture() {
  const actor = {
    x: 0, y: 0, tx: 0, ty: 0, dir: 'down', atSpot: 'seat', seated: true, sortY: 72, gone: false,
    placeAtTile(this: Character, tx: number, ty: number) {
      this.tx = tx; this.ty = ty; this.x = tx * 16 + 8; this.y = ty * 16 + 12;
    },
  } as Character;
  const office = {
    fixture: (id: string | null) => id === chair.id ? chair : undefined,
    elevator: () => lift,
    occupy: vi.fn(),
    light: vi.fn(),
  };
  return { actor, office };
}

describe('office recovery command outcomes', () => {
  it('resolves feet and facing without replaying walking frames', () => {
    const { actor, office } = fixture();
    finishOfficeCommand(actor, { t: 'go', tx: 4, ty: 5, fx: 71, fy: 92, dir: 'right' }, office);
    expect(actor).toMatchObject({ tx: 4, ty: 5, x: 71, y: 92, dir: 'right' });
    finishOfficeCommand(actor, { t: 'elevOut', elev: 0, phase: 1 }, office);
    expect(actor).toMatchObject({ tx: 0, ty: 2, x: 8, y: 44 });
  });

  it('docks at a valid seat and clears seat depth on exit even if a fixture was removed', () => {
    const { actor, office } = fixture();
    finishOfficeCommand(actor, { t: 'enter', spot: 'seat' }, office);
    expect(office.occupy).toHaveBeenCalledWith(actor, chair);
    finishOfficeCommand(actor, { t: 'exit' }, office);
    expect(actor).toMatchObject({ atSpot: null, seated: false, sortY: null, tx: 3, ty: 4 });
    Object.assign(actor, { atSpot: 'missing', seated: true, sortY: 50 });
    finishOfficeCommand(actor, { t: 'exit' }, office);
    expect(actor).toMatchObject({ atSpot: null, seated: false, sortY: null, tx: 3, ty: 4 });
  });

  it('applies callbacks and lighting, discarding waits and removing lift departures', () => {
    const { actor, office } = fixture();
    const fn = vi.fn();
    const condition = vi.fn();
    finishOfficeCommand(actor, {t:'until', cond:condition, minMs:100, maxMs:200}, office);
    expect(condition).not.toHaveBeenCalled();
    const light = {t: 'switch', room: 'west', on: false, phase: 0, onlyIfLast: true} as const;
    finishOfficeCommand(actor, light, office);
    expect(office.light).toHaveBeenCalledWith(light, actor);
    finishOfficeCommand(actor, { t:'do', fn }, office);
    expect(fn).toHaveBeenCalledOnce();
    finishOfficeCommand(actor, { t:'elevIn', elev:0, phase:1 }, office);
    expect(actor.gone).toBe(true);
  });
});
