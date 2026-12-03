// Dimensions and rhythms of the world. All in tiles (TILE px) unless otherwise specified.
import { TILE } from '../art/api';

export { TILE };

/** Width of a column of the building (a room to the north + one to the south). */
export const COL_W = 16;
/** Height of a room: 2 north wall face lines + 9 floor + 1 south wall. */
export const ROOM_H = 12;
/** Height of the corridor that cuts the building from east to west. */
export const CORRIDOR_H = 5;
/** Columns of the core, including the Review and Planning rooms at the source of the cup. */
export const CORE_COLS = 3;

export const NORTH_Y = 0;
export const CORRIDOR_Y = ROOM_H;
export const SOUTH_Y = ROOM_H + CORRIDOR_H;
export const BUILDING_H = ROOM_H * 2 + CORRIDOR_H;

/** First column (local) of the 2 door tiles of the rooms. */
export const DOOR_X = 7;
export const DOOR_W = 2;

/** Margins of outer area around the building (tiles). */
export const EXT_WEST = 20;
export const EXT_EAST = 20;
export const EXT_NORTH = 16;
export const EXT_SOUTH = 24;

/** Speeds in world px per second. */
export const WALK_SPEED = 3.2 * TILE;
export const RUN_SPEED = 6 * TILE;

/** Displacement of the feet inside the tile where the character is standing. */
export const FOOT_DX = TILE / 2;
export const FOOT_DY = 11;

/** Zoom allowed (CSS pixels per pixel of the world). */
export const ZOOM_MIN = 1;
export const ZOOM_MAX = 6;

/** Duration of the classroom animations (ms). */
export const BUILD_MS = 2600;
export const DISMANTLE_MS = 2200;
export const DISMANTLE_DELAY_MS = 1500;
/** A free space before the last room awaits this before the farthest room moves there. */
export const COMPACT_DELAY_MS = 1200;
/** Debounce for agents who disappear from the snapshot. */
export const MISSING_DEBOUNCE_MS = 3000;
