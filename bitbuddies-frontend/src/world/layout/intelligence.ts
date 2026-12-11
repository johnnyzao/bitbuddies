import { COL_W, DOOR_W, DOOR_X, ROOM_H, SOUTH_Y, TILE } from '../constants';
import type { WallStyle } from '../../art/api';
import { INTELLIGENCE_STATIONS } from '../../art/intelligence-table-spec';
import { AreaBuilder } from './builder';
import { INTELLIGENCE_SLOT, slotRect } from './geometry';
import type { AreaLayout } from './types';

export const INTELLIGENCE_ID = 'core:inteligencia';

/**
 * The Intelligence room takes the first southern project slot, beside Planning, so it never covers a project.
 * The briefing table carries the Intelligence Center's glass cube.
 */
export function layoutIntelligence(): AreaLayout {
  const rect = slotRect(INTELLIGENCE_SLOT);
  const b = new AreaBuilder(INTELLIGENCE_ID, 'intelligence', rect);
  const wall: WallStyle = { base: '#cbd5d6', trim: '#4f6b78', pattern: 'wood_panel' };
  b.floor('wood', 0, 0, COL_W, ROOM_H, 610);
  b.rug(2.8, 4.4, 10.4, 6.3, '#3f5f73', 829);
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
  b.furn('meeting_table', 6, 7, 'intelligence', { dx: TILE / 2 });
  b.block(5, 6, 6, 1).block(4, 7, 8, 2);
  INTELLIGENCE_STATIONS.forEach(({x, y, dx, dy, direction}, index) => {
    const chair = direction === 'down' ? 'office_chair_front' : 'office_chair';
    const fixture = b.furn(chair, x, y, 'blue', { dx, dy });
    const seat = b.seat('meeting_seat', chair, x, y, direction, 'blue', {
      dx, dy, group: INTELLIGENCE_ID, rank: index, noFurniture: true, furnitureId: fixture,
    });
    seat.sortY = b.py(y + 1) + dy + .25;
  });
  b.furn('plant_small', 1, 9, 'succulent');
  b.furn('plant_small', 14, 9, 'fern');
  b.spot('shelf', 1, 3, 'up');
  b.spot('window', 3, 2, 'up');
  b.walk(1, 2, COL_W - 2, ROOM_H - 3);
  b.walk(DOOR_X, 0, DOOR_W, 2);
  b.area.door = { x: rect.x + DOOR_X, y: SOUTH_Y, w: DOOR_W, h: 2 };
  return b.build();
}
