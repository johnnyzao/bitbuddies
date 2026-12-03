import type { ArtModule, Rect } from '../../art/api';
import type { SeasonalTheme } from '../api';
import type { WorldAssets } from '../assets';
import { rectPx } from '../layout/geometry';
import type { AreaLayout, WallSegment } from '../layout/types';
import type { RoomState } from '../sim/room-state';
import { mountOfficeWalls, seatOfficeFixtures, type FurnVis, type WallVis } from './office-fixture-plan';
import { canvasLayer, OfficeSurfacePainter, WALL_MARGIN } from './office-surfaces';
import type { SeasonalWallProp } from './seasonal';

export { furnitureSprites, toWallVis, wallItemOrigin, wallSprites, type FurnVis, type WallVis } from './office-fixture-plan';
export { opaqueBounds } from './office-scene-index';
export { WALL_MARGIN } from './office-surfaces';

export interface AreaVis {
  id: string;
  layout: AreaLayout;
  room?: RoomState;
  px: Rect;
  floor: HTMLCanvasElement;
  walls: HTMLCanvasElement;
  furniture: FurnVis[];
  wallItems: WallVis[];
  sign?: WallVis;
  seasonalWall?: SeasonalWallProp;
  version: number;
}

export function buildAreaVis(art: ArtModule, layout: AreaLayout, room: RoomState | undefined, assets: WorldAssets | null, theme: SeasonalTheme = 'none'): AreaVis {
  const px = rectPx(layout.rect);
  const ground = canvasLayer(px);
  const wallSheet = canvasLayer(px, WALL_MARGIN);
  new OfficeSurfacePainter(art, ground.ink).tiles(layout, px, theme);
  const seasonalWall = new OfficeSurfacePainter(art, wallSheet.ink).elevation(layout, px, theme);
  const mounts = mountOfficeWalls(art, wallSheet.ink, layout, assets);
  const furniture = seatOfficeFixtures(layout, theme);
  return {
    id: layout.id, layout, room, px, floor: ground.canvas, walls: wallSheet.canvas,
    furniture, ...mounts, seasonalWall, version: room?.version ?? 0,
  };
}

export function paintShell(art: ArtModule, ctx: CanvasRenderingContext2D, floors: AreaLayout['floors'], walls: WallSegment[]): void {
  const shell = new OfficeSurfacePainter(art, ctx);
  for (const patch of floors) shell.floor(patch, '#9fc77f');
  for (const segment of walls) shell.wall(segment);
}
