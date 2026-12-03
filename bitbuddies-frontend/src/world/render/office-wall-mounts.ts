import type { ArtModule, Rect, Sprite } from '../../art/api';
import { RECEPTION_ID } from '../layout/core';
import { receptionSign } from './props';
import { opaqueBounds, wallItemOrigin, wallSprites, type AreaVis, type WallVis } from './scene';

type Mounted = { source: CanvasImageSource; sprite?: Sprite; x: number; y: number };

function mountedSprite(art: ArtModule, item: WallVis): Mounted | undefined {
  const sprite = wallSprites(art, item.kind, item.variant, 0, item.seed)?.base;
  return sprite && { source: sprite.canvas, sprite, ...wallItemOrigin(item, sprite) };
}

function plaque(art: ArtModule, area: AreaVis): Mounted | undefined {
  const item = area.sign;
  if (!item) return;
  if (area.id !== RECEPTION_ID || area.room) return mountedSprite(art, item);
  const source = receptionSign();
  // The reception lettering is already part of its approved image.
  return { source, x: Math.round(item.cx - source.width / 2), y: Math.round(item.baseY - 8 - source.height) };
}

function projected(mount: Mounted, { x, y, w, h }: Rect): Rect {
  return { x: mount.x + x, y: mount.y + y, w, h };
}

export function paintOfficePlaque(ctx: CanvasRenderingContext2D, art: ArtModule, area: AreaVis, slide: number): void {
  if (area.room) return;
  const paint = plaque(art, area);
  if (paint) ctx.drawImage(paint.source, paint.x, paint.y + slide);
}

export function officePlaqueTextRect(art: ArtModule, area: AreaVis): Rect | null {
  if (area.room || area.id === RECEPTION_ID) return null;
  const mount = plaque(art, area);
  if (!mount?.sprite) return null;
  const bounds = mount.sprite.rects?.sign;
  if (bounds) return projected(mount, bounds);
  const { x, y, w, h } = opaqueBounds(mount.sprite.canvas);
  const inset = 3;
  return projected(mount, { x: x + inset, y: y + inset, w: w - inset * 2, h: h - inset * 2 });
}

export function officeBoardFrame(art: ArtModule, area: AreaVis | undefined): Rect | null {
  const board = area?.wallItems.find(item => item.kind === 'whiteboard');
  if (!board) return null;
  const mount = mountedSprite(art, board);
  const frame = mount?.sprite?.rects?.frame;
  return mount && frame ? projected(mount, frame) : null;
}
