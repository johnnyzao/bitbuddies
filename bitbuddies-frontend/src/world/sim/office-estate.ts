import { COL_W, TILE } from '../constants';
import { columnsFor } from '../layout/geometry';
import type { BuildingLayout } from '../layout/building';
import type { Character } from './character';
import type { RoomState } from './room-state';
import type { SpotRegistry } from './spots';

/** Keep the old grid width while an agent still occupies a column about to be retired. */
export function chooseOfficeSize(rooms: Iterable<RoomState>, people: Iterable<Character>, before: number, force: boolean) {
  const floor = [...rooms].filter(room => room.present);
  const width = columnsFor(floor.map(room => room.slot));
  if (width < before && !force) {
    const border = (width * COL_W - 1) * TILE;
    for (const actor of people) {
      if (!actor.gone && actor.x >= border) return { floor, width: before, deferred: true };
    }
  }
  return { floor, width, deferred: false };
}

export function repairOfficeRoutes(
  grid: BuildingLayout['grid'],
  people: ReadonlyMap<string, Character>,
  spots: SpotRegistry,
  displaced: Iterable<{ owner: string }>,
  discard: (person: Character) => void,
): void {
  const inspect = (owner: string) => {
    const actor = people.get(owner);
    if (!actor) return;
    if (actor.homeSpot && !spots.get(actor.homeSpot)) actor.homeSpot = null;
    actor.tempSpots = actor.tempSpots.filter(key => spots.get(key));
  };
  for (const owner of new Set(Array.from(displaced, entry => entry.owner))) inspect(owner);
  for (const actor of people.values()) {
    if (actor.atSpot && !spots.get(actor.atSpot)) {
      actor.atSpot = null;
      actor.seated = false;
      actor.sortY = null;
    }
    let reroute = false;
    const inspect = (step: Character['step']) => {
      if (step?.t !== 'go') return;
      step.route = undefined;
      if (!grid.nearestWalkable(step.tx, step.ty, 4)) reroute = true;
    };
    inspect(actor.step);
    for (const step of actor.queue) inspect(step);
    if (reroute) discard(actor);
    if (actor.atSpot || actor.inside || grid.walkable(actor.tx, actor.ty)) continue;
    const rescue = grid.nearestWalkable(actor.tx, actor.ty);
    if (rescue) {
      actor.tx = rescue.x;
      actor.ty = rescue.y;
    }
  }
}
