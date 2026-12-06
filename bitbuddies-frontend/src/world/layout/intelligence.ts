import { COL_W, DOOR_W, DOOR_X, ROOM_H, SOUTH_Y, TILE } from '../constants';
import type { WallStyle } from '../../art/api';
import { AreaBuilder } from './builder';
import { INTELLIGENCE_SLOT, slotRect } from './geometry';
import type { AreaLayout } from './types';

export const INTELLIGENCE_ID = 'core:inteligencia';

/**
 * The Intelligence room takes the first southern project slot, beside Planning, so it never covers a project.
 * It is built only from approved office fixtures: a briefing table, a monitor wall and the archive shelves.
 */
export function layoutIntelligence(): AreaLayout {
  const rect = slotRect(INTELLIGENCE_SLOT);
  const b = new AreaBuilder(INTELLIGENCE_ID, 'intelligence', rect);
  const wall: WallStyle = { base: '#cbd5d6', trim: '#4f6b78', pattern: 'wood_panel' };
  b.floor('wood', 0, 0, COL_W, ROOM_H, 610);
  b.rug(4.55, 5.6, 6.9, 4.9, '#3f5f73', 829);
  b.face(.5, COL_W - 1, wall, [{ lx: DOOR_X, w: DOOR_W }]);
  b.south(.5, COL_W - 1, ROOM_H - 1, { ...wall, exterior: true });
  b.cap(0, 0, .5, ROOM_H, wall);
  b.cap(COL_W - .5, 0, .5, ROOM_H, wall);
  b.wall('window', 3.2);
  b.wall('tv', 5.6);
  b.wall('door_frame', DOOR_X + DOOR_W / 2);
  b.wall('whiteboard', 11.75, 'standard');
  b.furn('binder_shelf', 1, 2);
  b.furn('filing_cabinet', 14, 2);
  b.furn('floor_lamp', 14, 6);
  b.furn('plant_tall', 1, 6, 'monstera');
  b.furn('meeting_table', 6, 7, 'standard', { dx: TILE / 2 });
  b.block(9, 7, 1, 2);
  for (const x of [6, 8]) {
    b.seat('meeting_seat', 'office_chair_front', x, 6, 'down', 'blue', { dx: TILE / 2 });
    b.seat('meeting_seat', 'office_chair', x, 9, 'up', 'blue', { dx: TILE / 2 });
  }
  b.furn('desk_back', 1, 9, 'dark');
  b.furn('desk_back', 12, 9, 'dark');
  b.furn('printer', 14, 9);
  b.furn('plant_small', 3, 9, 'succulent');
  b.spot('shelf', 1, 3, 'up');
  b.spot('window', 3, 2, 'up');
  b.walk(1, 2, COL_W - 2, ROOM_H - 3);
  b.walk(DOOR_X, 0, DOOR_W, 2);
  b.area.door = { x: rect.x + DOOR_X, y: SOUTH_Y, w: DOOR_W, h: 2 };
  return b.build();
}
