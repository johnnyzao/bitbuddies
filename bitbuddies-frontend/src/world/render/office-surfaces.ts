import { TILE, type ArtModule, type Rect } from '../../art/api';
import { parseColor } from '../../art/core/color';
import type { SeasonalTheme } from '../api';
import type { AreaLayout, FloorPatch, WallSegment } from '../layout/types';
import { paintProjectFloor, paintProjectWalls } from '../layout/project-rooms/pixel-art';
import { decorateSeasonalRug, decorateSeasonalWall, seasonalRugColor, seasonalWallProp, seasonalWallStyle } from './seasonal';

export const WALL_MARGIN = TILE;
const layerOrder = ['face', 'south', 'cap'] as const;
const faceHeights = { face: 2 * TILE, south: TILE };

/** Place independent wall runs into raster layers without disturbing the order within each run. */
export function wallRuns(walls: readonly WallSegment[]): WallSegment[] {
  const runs: Record<WallSegment['kind'], WallSegment[]> = { face: [], south: [], cap: [] };
  for (const wall of walls) runs[wall.kind].push(wall);
  return layerOrder.flatMap(layer => runs[layer]);
}

export function canvasLayer(area: Rect, bleed = 0): { canvas: HTMLCanvasElement; ink: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(area.w));
  canvas.height = Math.max(1, Math.ceil(area.h + bleed));
  const ink = canvas.getContext('2d')!;
  ink.imageSmoothingEnabled = false;
  ink.setTransform(1, 0, 0, 1, -area.x, bleed - area.y);
  return { canvas, ink };
}

function underlay(ink: CanvasRenderingContext2D, color: string, area: Rect): void {
  ink.fillStyle = color;
  ink.fillRect(area.x, area.y, area.w, area.h);
}

function tintPass(ink: CanvasRenderingContext2D, area: Rect, tint: string | undefined): void {
  if (!tint || !/^#?[\da-f]{6}$/i.test(tint.trim())) return;
  const hex = tint.trim();
  const [red, green, blue] = parseColor(hex.startsWith('#') ? hex : '#' + hex);
  const wash = [red, green, blue].map(channel => Math.round(255 + (channel - 255) * .1));
  ink.save();
  try {
    ink.globalCompositeOperation = 'multiply';
    underlay(ink, 'rgb(' + wash.join(',') + ')', area);
  } finally { ink.restore(); }
}

export class OfficeSurfacePainter {
  constructor(private readonly art: ArtModule, private readonly ink: CanvasRenderingContext2D) {}

  floor(patch: FloorPatch, fallback: string): void {
    const { kind, x, y, w, h, seed, tint, tint2 } = patch;
    try { this.art.drawFloor(this.ink, kind, x, y, w, h, { seed, tint, tint2 }); }
    catch { underlay(this.ink, fallback, patch); }
  }

  wall(segment: WallSegment, theme?: SeasonalTheme): void {
    const { art, ink } = this;
    const { x, y, w, kind } = segment;
    const style = theme === undefined ? segment.style : seasonalWallStyle(theme, segment.style);
    try {
      if (kind === 'cap') {
        art.drawWallTop(ink, x, y, w, segment.h, style);
        return;
      }
      const doors = segment.doorways && { doorways: segment.doorways };
      if (kind === 'face') art.drawWallFace(ink, x, y, w, style, doors);
      else art.drawSouthWall(ink, x, y, w, style, doors);
    } catch { underlay(ink, style.base, { x, y, w, h: kind === 'cap' ? segment.h : faceHeights[kind] }); }
  }

  tiles(layout: AreaLayout, area: Rect, theme: SeasonalTheme): void {
    const { ink, art } = this;
    if (layout.projectRoom && layout.side) paintProjectFloor(ink, layout.projectRoom, layout.side, area.x, area.y);
    for (const floor of layout.floors) this.floor(floor, '#d9dde2');
    tintPass(ink, area, layout.floorTint);
    for (const rug of layout.rugs) {
      const color = seasonalRugColor(theme, rug.color);
      try { art.drawRug(ink, rug.x, rug.y, rug.w, rug.h, color, rug.seed); }
      catch { underlay(ink, color, rug); }
      decorateSeasonalRug(ink, theme, rug);
    }
  }

  elevation(layout: AreaLayout, area: Rect, theme: SeasonalTheme) {
    const { projectRoom, side, walls } = layout;
    if (projectRoom && side) paintProjectWalls(this.ink, projectRoom, side, area.x, area.y);
    if (!projectRoom) for (const segment of wallRuns(walls)) this.wall(segment, theme);
    const ornaments = seasonalWallProp(theme, layout);
    for (const segment of walls) decorateSeasonalWall(this.ink, theme, segment, ornaments);
    return ornaments;
  }
}
