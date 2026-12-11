import { COL_W, CORE_COLS, DOOR_W, DOOR_X, NORTH_Y, ROOM_H, SOUTH_Y, TILE } from '../constants';
import { AreaBuilder } from './builder';
import type { AreaLayout } from './types';
import type { WallStyle } from '../../art/api';

export const PLANNING_ID = 'core:reunioes';
export const REVIEW_ID = 'core:revisao';
const roomX = (CORE_COLS - 1) * COL_W;

export function layoutPlanning(): AreaLayout {
  const b = new AreaBuilder(PLANNING_ID, 'meeting', { x: roomX, y: SOUTH_Y, w: COL_W, h: ROOM_H });
  const wall: WallStyle = { base: '#deded0', trim: '#73909a', pattern: 'wood_panel' };
  b.floor('wood', 0, 0, COL_W, ROOM_H, 608);
  b.rug(5.05, 5.85, 5.9, 4.4, '#607f78', 827);
  b.face(.5, COL_W - 1, wall, [{ lx: DOOR_X, w: DOOR_W }]);
  b.south(.5, COL_W - 1, ROOM_H - 1, { ...wall, exterior: true });
  b.cap(0, 0, .5, ROOM_H, wall);
  b.cap(COL_W - .5, 0, .5, ROOM_H, wall);
  b.wall('window', 2.85);
  b.wall('clock', 5.45);
  b.wall('door_frame', DOOR_X + DOOR_W / 2);
  b.wall('whiteboard', 11.75, 'meeting');
  b.furn('plant_tall', 13, 6, 'ficus');
  b.furn('floor_lamp', 2, 6);
  b.furn('floor_lamp', 13, 3);
  b.furn('meeting_table', 6, 7, 'planning', { dx: TILE / 2 });
  b.block(9, 7, 1, 2);
  for (const x of [6, 8]) {
    b.seat('meeting_seat', 'office_chair_front', x, 6, 'down', 'green', { dx: TILE / 2 });
    b.seat('meeting_seat', 'office_chair', x, 9, 'up', 'green', { dx: TILE / 2 });
  }
  b.spot('board_talk', 11, 2, 'down');
  b.spot('board_talk', 12, 3, 'up');
  b.walk(1, 2, COL_W - 2, ROOM_H - 3);
  b.walk(DOOR_X, 0, DOOR_W, 2);
  b.area.door = { x: roomX + DOOR_X, y: SOUTH_Y, w: DOOR_W, h: 2 };
  return b.build();
}

export function layoutReview(): AreaLayout {
  const b = new AreaBuilder(REVIEW_ID, 'review', { x: roomX, y: NORTH_Y, w: COL_W, h: ROOM_H });
  const wall: WallStyle = { base: '#c4ccca', trim: '#677b82', pattern: 'wood_panel' };
  b.floor('wood', 0, 0, COL_W, ROOM_H, 609);
  b.rug(3.5, 4.65, 9, 4.25, '#476776', 828);
  b.face(.5, COL_W - 1, wall);
  b.cap(0, 0, .5, ROOM_H, wall);
  b.cap(COL_W - .5, 0, .5, ROOM_H, wall);
  b.wall('window', 2.4);
  b.wall('window', 13.6);
  b.wall('whiteboard', COL_W / 2, 'projection');
  b.spot('review_presenter', 11, 3, 'down');
  b.spot('review_closeup', 8, 3, 'up');
  b.furn('floor_lamp', 2, 5);
  b.furn('floor_lamp', 13, 5);
  b.furn('plant_small', 2, 9, 'fern');
  b.furn('plant_tall', 13, 9, 'ficus');
  for (let x = 1; x < COL_W - 1; x++) {
    if (x < DOOR_X || x >= DOOR_X + DOOR_W) b.furn('glass_partition', x, ROOM_H - 1, 'h');
  }
  for (const x of [4, 9]) {
    const bench = b.furn('bench', x, 7);
    for (let i = 0; i < 2; i++) b.seat('bench', 'bench', x + i, 7, 'up', undefined, { noFurniture: true, furnitureId: bench });
  }
  b.walk(1, 2, COL_W - 2, ROOM_H - 3);
  b.walk(DOOR_X, ROOM_H - 1, DOOR_W, 1);
  b.area.door = { x: roomX + DOOR_X, y: NORTH_Y + ROOM_H - 1, w: DOOR_W, h: 1 };
  return b.build();
}
