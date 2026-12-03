import { TILE, type ArtModule, type FurnitureKind, type FurnitureSprites, type Rect, type Sprite } from '../../art/api';
import { FURNITURE } from '../../art/office-fixture-catalog';
import type { SeasonalProp } from '../../art/seasonal-decoration';
import { hash32 } from '../../../../shared/hash';
import type { SeasonalTheme } from '../api';
import type { WorldAssets } from '../assets';
import type { AreaLayout, WallItemPlacement } from '../layout/types';
import { projectFurnitureArt } from '../layout/project-rooms/pixel-art';
import { deskSeatIndex, opaqueBounds } from './office-scene-index';
import { fitPainting, paintMountedArt, pickWallArt } from './office-wall-art';
import { seasonalFurniture } from './seasonal';

type SpriteSpec = { kind: FurnitureKind; variant?: string; seed: number };
type Mount = SpriteSpec & {
  id: string;
  areaId: string;
  order: number;
};

export type WallVis = Mount & Pick<WallItemPlacement, 'cx' | 'baseY' | 'on' | 'projectWindow'>;
export type FurnVis = Mount & {
  ax: number;
  ay: number;
  seatSpot?: string;
  screens?: { rect: Rect; spot: string }[];
  seasonal?: SeasonalProp;
  frames: Map<number, FurnitureSprites | null>;
};

function atlasFrame(art: ArtModule, frame: SpriteSpec, state: number): FurnitureSprites | null {
  try {
    const texture = art.furnitureSprites(frame.kind, frame.variant, state, { seed: frame.seed });
    if (texture?.base?.canvas) return texture;
  } catch { /* Optional art is allowed to be absent on a particular theme or state. */ }
  return null;
}

export function furnitureSprites(art: ArtModule, item: FurnVis, state = 0): FurnitureSprites | null {
  const cached = item.frames.get(state);
  if (cached !== undefined) return cached;
  const resolved = atlasFrame(art, item, state);
  item.frames.set(state, resolved);
  return resolved;
}

export function wallSprites(art: ArtModule, kind: FurnitureKind, variant: string | undefined, state: number, seed: number): FurnitureSprites | null {
  return atlasFrame(art, { kind, variant, seed }, state);
}

/** Project a mount through its wall plane using the sprite's approved anchor or opaque centre. */
export function wallItemOrigin(wall: WallVis, sprite: Sprite): { x: number; y: number } {
  let u = sprite.ax, v = sprite.ay;
  if (wall.on === 'south') {
    const texture = opaqueBounds(sprite.canvas);
    u = texture.x + texture.w * .5;
    v = texture.y + texture.h * .5 + TILE - 9;
  }
  return { x: Math.round(wall.cx - u), y: Math.round(wall.baseY - v) };
}

export function toWallVis(placement: WallItemPlacement, areaId: string): WallVis {
  const { id, kind, variant, cx, baseY, on, order, projectWindow } = placement;
  return { id, kind, variant, cx, baseY, on, order, projectWindow, areaId, seed: hash32(id) };
}

const projectedWall = new Set<FurnitureKind>(['window', 'clock', 'whiteboard', 'tv', 'elevator', 'light_switch', 'mirror']);

function frameArtwork(art: ArtModule, ink: CanvasRenderingContext2D, mount: WallVis, assets: WorldAssets | null): void {
  const { kind, variant, seed } = mount;
  const slots = kind === 'poster' ? 1 : kind === 'painting' ? (variant === 'wide' ? 4 : 2) : 0;
  const print = kind === 'poster' || kind === 'painting' ? pickWallArt(assets, kind, slots, variant, seed) : null;
  if (print && mount.on === 'face' && paintMountedArt(ink, mount, print)) return;
  const frame = wallSprites(art, kind, variant === 'wide' ? undefined : variant, 0, seed)?.base;
  if (!frame) return;
  const { x, y } = wallItemOrigin(mount, frame);
  ink.drawImage(frame.canvas, x, y);
  if (print && kind === 'painting') fitPainting(ink, frame, x, y, print, opaqueBounds);
}

/** Bake static wall mounts once and return the mounts that need a live projection. */
export function mountOfficeWalls(art: ArtModule, ink: CanvasRenderingContext2D, layout: AreaLayout, assets: WorldAssets | null) {
  const wallItems: WallVis[] = [];
  let sign: WallVis | undefined;
  for (const mount of layout.wallItems) {
    const wall = toWallVis(mount, layout.id);
    if (wall.kind === 'sign') sign = wall;
    else if (projectedWall.has(wall.kind)) wallItems.push(wall);
    else frameArtwork(art, ink, wall, assets);
  }
  return { wallItems, sign };
}

export function seatOfficeFixtures(layout: AreaLayout, theme: SeasonalTheme): FurnVis[] {
  const seats = deskSeatIndex(layout.spots);
  const ornaments = seasonalFurniture(theme, layout);
  const placed: FurnVis[] = [];
  for (const piece of layout.furniture) {
    const { id, kind, variant, order, projectFurniture } = piece;
    const size = projectFurniture && 'w' in projectFurniture ? projectFurniture : FURNITURE[kind].footprint;
    const custom = projectFurniture && layout.projectRoom ? projectFurnitureArt(projectFurniture, layout.projectRoom) : undefined;
    const chairs = seats.get(id) ?? [];
    const screens = custom?.screens.slice(0, chairs.length).map((rect, index) => ({ rect, spot: chairs[index].id }));
    placed.push({
      id, kind, variant, order, areaId: layout.id, seed: hash32(id),
      ax: (piece.tx + size.w * .5) * TILE + (piece.dx ?? 0),
      ay: (piece.ty + size.h) * TILE + (piece.dy ?? 0),
      seatSpot: chairs[0]?.id, screens, seasonal: ornaments.get(id),
      frames: new Map(custom ? [[0, custom.sprites]] : []),
    });
  }
  return placed;
}
