// Office layout types. Layout modules are PUROS (without DOM): generate descriptions
// that render turns into pixels and the simulation uses for paths and points of interest.
import type { Dir, FloorKind, FurnitureKind, WallStyle } from '../../art/api';
import type { Finish } from './project-rooms/finishes';
import type { RoomConfiguration } from './project-rooms/room-configurations';
import type { Chair, Piece, Rug } from './project-rooms/rooms';

export type AreaKind = 'reception' | 'restroom' | 'cafe' | 'lounge' | 'meeting' | 'review' | 'intelligence' | 'room' | 'corridor';

/** Rectangle in tiles (absolute coordinates of the world). */
export interface TileRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Ground mobile in position. */
export interface FurniturePlacement {
  id: string;
  kind: FurnitureKind;
  variant?: string;
  /** Top left corner of footprint, in absolute tiles. */
  tx: number;
  ty: number;
  /** Displacement of the drawing in px (e.g. chair centered on a 2 tiles table). It does not affect the footprint. */
  dx?: number;
  dy?: number;
  /** Relative order in the mounting animation ( 0 .. 1 ). */
  order: number;
  /** For tables: index of the place (the screen follows the activity of those who sit there). */
  seat?: string;
  projectFurniture?: Piece | Chair;
}

/** Item mounted on wall. `cx` = center in world px; `baseY` = footer line in px. */
export interface WallItemPlacement {
  id: string;
  kind: FurnitureKind;
  variant?: string;
  cx: number;
  baseY: number;
  /** 'face' = face of the north wall; 'south' = over the wall of the south wall. */
  on: 'face' | 'south';
  order: number;
  projectWindow?: { family: number; width: number; finish: Finish };
}

export interface Doorway {
  x: number;
  w: number;
}

/** Excerpt of wall in px of world. */
export type WallSegment =
  | { kind: 'face'; x: number; y: number; w: number; style: WallStyle; doorways?: Doorway[] }
  | { kind: 'south'; x: number; y: number; w: number; style: WallStyle; doorways?: Doorway[] }
  | { kind: 'cap'; x: number; y: number; w: number; h: number; style: WallStyle };

export interface FloorPatch {
  kind: FloorKind;
  /** world px */
  x: number;
  y: number;
  w: number;
  h: number;
  seed: number;
  tint?: string;
  tint2?: string;
}

export interface RugPatch {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  seed: number;
}

export type SpotKind =
  | 'desk' // Workplace (table + chair)
  | 'stool' // meeting table stool
  | 'nook' // poltrona/puff inside the design room (extra place of work, with notebook)
  | 'stand' // standing point inside the room (work without table)
  | 'switch' // light switch
  | 'whiteboard'
  | 'coffee'
  | 'water'
  | 'snack'
  | 'fridge'
  | 'cafe_seat'
  | 'meeting_seat'
  | 'board_talk'
  | 'review_presenter'
  | 'review_closeup'
  | 'sofa'
  | 'armchair'
  | 'beanbag'
  | 'bench'
  | 'pingpong'
  | 'arcade'
  | 'shelf'
  | 'window'
  | 'stall'
  | 'sink'
  | 'elevator'
  | 'talk'
  | 'patio'
  | 'watch'; // cheerleader's stand point (watch a match)

/**
 * Point of interest. The character walks up to the approximation (tx, ty), walkable, and then "box" in the final
 * position (x, y) in px, facing `dir`.
 */
export interface SpotDef {
  id: string;
  kind: SpotKind;
  areaId: string;
  tx: number;
  ty: number;
  x: number;
  y: number;
  dir: Dir;
  seated?: boolean;
  /** Associated furniture, such as a chair, machine or stall. */
  furnitureId?: string;
  /** Depth to use when busy (seats: right after the mobile). */
  sortY?: number;
  /** Pair spots (ping-pong, chat) share the group. */
  group?: string;
  /** Table whose screen accompanies those who are sitting here. */
  deskId?: string;
  /** Order of preference (tables). */
  rank?: number;
  /** Side of the island: 'S' = back (visible screen), 'N' = front ( desk_back ). */
  side?: 'S' | 'N';
}

export interface AreaLayout {
  id: string;
  kind: AreaKind;
  /** Area rectangle in absolute tiles. */
  rect: TileRect;
  floors: FloorPatch[];
  rugs: RugPatch[];
  walls: WallSegment[];
  wallItems: WallItemPlacement[];
  furniture: FurniturePlacement[];
  spots: SpotDef[];
  /** Walkable tiles (absolute), in addition to those that are blocked by furniture. */
  walkable: TileRect[];
  /** Explicitly blocked tiles (divisions drawn as floor, etc.). */
  blocked?: TileRect[];
  /** Tiles of the door (absolute). */
  door?: TileRect;
  /** For design rooms: the side of the corridor you're in. */
  side?: 'north' | 'south';
  /** Tom (hex color) applied light on the floor, for each room to have own identity. */
  floorTint?: string;
  /** Rectangle (px) darkened when the light is out. */
  shade?: { x: number; y: number; w: number; h: number };
  /** Rectangle (px) of the plate with the name. */
  signId?: string;
  projectRoom?: { configuration: RoomConfiguration; finish: Finish; rugs: Rug[] };
}

/** External decorative element (tree, bush, pole...) designed by the world itself. */
export interface ExteriorProp {
  kind: 'tree' | 'pine' | 'bush' | 'flowers' | 'lamp' | 'bench' | 'bench-path' | 'rock' | 'hedge' | 'totem' | 'bitbuddies-sign' | 'paving' | 'fountain' | 'patio-planter';
  /** world px: bottom central point (base). */
  x: number;
  y: number;
  seed: number;
  /** Slot to which it belongs (only when there is room there). */
  slot?: number;
  /** The opposite: it only appears when there is room in this slot (e.g. live fence that closes the way to the garden). */
  whenRoom?: number;
}
