import { describe, expect, it, vi } from 'vitest';
import type { SpotDef } from '../layout/types';
import type { Social } from '../social/social';
import type { Character } from './character';
import { scheduleOfficeBreak } from './office-breaks';
import { SpotRegistry } from './spots';

const spot = (id: string, kind: SpotDef['kind']): SpotDef =>
  ({ id, kind, tx: 3, ty: 4, x: 52, y: 58, dir: 'left', furnitureId: id + '-furniture' }) as SpotDef;

function fixture(choices: number[]) {
  const actor = {
    id: 'guest', roomId: 'project', tx: 1, ty: 2, info: { seed: 1 },
    homeSpot: 'desk', atSpot: 'desk', rng: () => choices.shift() ?? 0, queue: [],
  } as unknown as Character;
  const spots = new SpotRegistry();
  const social = {
    hasCompany: () => false, plan: () => null, hasPatioFor: () => false,
    startSolo: vi.fn(), tryInitiate: vi.fn(), tryPatio: vi.fn(),
  } satisfies Pick<Social, 'hasCompany' | 'plan' | 'hasPatioFor' | 'startSolo' | 'tryInitiate' | 'tryPatio'>;
  return {
    actor, scene: {
      spots, social, reserve: vi.fn((place: SpotDef) => spots.reserve(place.id, actor.id)),
      returnHome: vi.fn(), resetDelay: vi.fn(),
    },
  };
}

describe('office break itineraries', () => {
  it('leases the counter and optional chair, then releases each fixture in queue order', () => {
    const { actor, scene } = fixture([0, 0, 0, 0, 0, 0.5]);
    scene.spots.setSpots([spot('espresso', 'coffee'), spot('chair', 'cafe_seat')]);
    expect(scheduleOfficeBreak(scene, actor, 2000)).toBe(true);
    expect(scene.spots.reservedBy(actor.id)).toEqual(['espresso', 'chair']);
    expect(actor.queue.map(step => step.t)).toEqual(['exit', 'go', 'act', 'act', 'do', 'go', 'enter', 'act', 'exit', 'do']);
    expect(actor.queue[2]).toMatchObject({ pose: 'use', machine: 'espresso-furniture' });
    const firstRelease = actor.queue[4];
    if (firstRelease.t === 'do') firstRelease.fn();
    expect(scene.spots.reservedBy(actor.id)).toEqual(['chair']);
    const secondRelease = actor.queue[9];
    if (secondRelease.t === 'do') secondRelease.fn();
    expect(scene.spots.reservedBy(actor.id)).toEqual([]);
    expect(scene.returnHome).toHaveBeenCalledWith('coffee');
  });

  it('stretches at the original desk without leasing a shared fixture or planning another route', () => {
    const { actor, scene } = fixture([0]);
    expect(scheduleOfficeBreak(scene, actor, 2000)).toBe(true);
    expect(actor.queue).toMatchObject([{ t: 'exit' }, { t: 'act', pose: 'stretch' }, { t: 'enter', spot: 'desk' }, { t: 'do' }]);
    const atHome = actor.queue[3];
    if (atHome.t === 'do') atHome.fn();
    expect(scene.resetDelay).toHaveBeenCalledOnce();
    expect(scene.reserve).not.toHaveBeenCalled();
    expect(scene.returnHome).not.toHaveBeenCalled();
  });

  it('leaves the actor seated when the selected fixture cannot be reserved', () => {
    const { actor, scene } = fixture([0]);
    scene.spots.setSpots([spot('vending', 'water')]);
    scene.reserve.mockReturnValue(false);
    expect(scheduleOfficeBreak(scene, actor, 2000)).toBe(false);
    expect(actor.queue).toEqual([]);
    expect(scene.returnHome).not.toHaveBeenCalled();
  });
});
