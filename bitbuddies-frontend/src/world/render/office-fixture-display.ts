import type { FurnitureKind, ScreenMode } from '../../art/api';
import type { ActivityKind } from '../../../../shared/types';
import type { Character } from '../sim/character';
import type { Sim } from '../sim/sim';

/** A device can be running while the worker is walking back to their seat. */
export function fixtureFrame(kind: FurnitureKind, id: string, time: number, office: Pick<Sim, 'machineUntil' | 'stallBusy'>): number {
  switch (kind) {
    case 'coffee_machine': return Number((office.machineUntil.get(id) ?? 0) > time);
    case 'toilet_stall': return Number(office.stallBusy.has(id));
    default: return 0;
  }
}

export function monitorMode(brightness: number, seat: string | undefined, actor: Character | undefined,
  activityScreen: (activity: ActivityKind | undefined) => ScreenMode): ScreenMode {
  if (brightness < .3 || !actor || actor.leaving) return 'off';
  // A request for approval lights the owner's monitor from anywhere in the room.
  switch (actor.mode) {
    case 'wait': return 'alert';
    case 'work': return actor.atSpot === seat ? activityScreen(actor.info.activity?.kind) : 'idle';
    case 'shell': return actor.atSpot === seat ? 'progress' : 'idle';
    default: return 'idle';
  }
}
