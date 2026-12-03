import type { SeasonalTheme } from '../api';
import type { AreaLayout } from '../layout/types';
import type { RoomState } from '../sim/room-state';

type LightableArea = { layout: Pick<AreaLayout, 'kind'>; room?: Pick<RoomState, 'phase' | 'light'> };

/** A wall lamp needs the same camera admission as its wall, plus a completed, lit room. */
export function* litSeasonalRooms<T extends LightableArea>(theme: SeasonalTheme, onScreen: Iterable<{ view: T }>, at: number) {
  if (theme === 'none') return;
  for (const { view: area } of onScreen) {
    if (area.layout.kind === 'meeting') continue; // This room deliberately uses its default wall art.
    const room = area.room;
    if (room && room.phase !== 'ready') continue;
    const light = room ? room.light(at) : 1;
    if (light > .01) yield { area, light };
  }
}
