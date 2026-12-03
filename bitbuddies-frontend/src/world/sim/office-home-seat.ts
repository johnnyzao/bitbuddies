import type { SpotDef } from '../layout/types';
import type { Character } from './character';
import type { RoomState } from './room-state';
import type { SpotRegistry } from './spots';
import type { chooseSeat } from './behavior';

/** Query and booking share the same ranking of free desks, stools and standing places. */
export function availableHome(actor: Character, room: RoomState, spots: SpotRegistry, rank: typeof chooseSeat): SpotDef | null {
  return rank(room.layout.spots, id => spots.isFree(id, actor.id), actor.info.kind);
}

export function bookOfficeHome(actor: Character, room: RoomState | undefined, spots: SpotRegistry, rank: typeof chooseSeat): string | null {
  const existing = spots.get(actor.homeSpot);
  if (existing && spots.ownerOf(existing.id) === actor.id) return existing.id;
  const preferred = room?.present && availableHome(actor, room, spots, rank);
  return preferred && spots.reserve(preferred.id, actor.id) ? preferred.id : null;
}
