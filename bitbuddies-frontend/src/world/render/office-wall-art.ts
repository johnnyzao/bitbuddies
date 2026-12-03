import type { Rect, Sprite } from '../../art/api';
import type { WallArtAsset, WorldAssets } from '../assets';

export function pickWallArt(assets: WorldAssets | null, kind: WallArtAsset['kind'], tiles: number,
  variant: string | undefined, seed: number): WallArtAsset | null {
  const sizeMatches: WallArtAsset[] = [];
  const variantMatches: WallArtAsset[] = [];
  for (const piece of assets?.wallArt ?? []) {
    if (piece.tiles !== tiles || piece.kind !== kind) continue;
    sizeMatches.push(piece);
    if (kind === 'poster' && variant && piece.variant === variant) variantMatches.push(piece);
  }
  const available = variantMatches.length ? variantMatches : sizeMatches;
  return available.length ? available[(seed >>> 0) % available.length] : null;
}

export function paintMountedArt(ctx: CanvasRenderingContext2D, mount: { cx: number; baseY: number }, piece: WallArtAsset): boolean {
  const image = piece.framed || (piece.kind === 'poster' && piece);
  if (!image) return false;
  const left = Math.round(mount.cx - image.w / 2);
  const top = mount.baseY - 28;
  // Extend the lower and right edges one pixel from the image. Keep the corner overlap.
  ctx.fillStyle = 'rgba(30,34,52,0.16)';
  ctx.fillRect(left + 1, top + image.h, image.w, 1);
  ctx.fillRect(left + image.w, top + 1, 1, image.h);
  ctx.drawImage(image.img, left, top);
  return true;
}

function centeredSpan(source: number, target: number) {
  const visible = Math.min(source, target);
  return { from: Math.floor((source - visible) / 2), into: Math.floor((target - visible) / 2), visible };
}

export function fitPainting(ctx: CanvasRenderingContext2D, sprite: Sprite, x: number, y: number, piece: WallArtAsset,
  measure: (canvas: HTMLCanvasElement) => Rect): void {
  let aperture = sprite.rects?.art;
  if (!aperture) {
    const bounds = measure(sprite.canvas);
    aperture = { x: bounds.x + 2, y: bounds.y + 2, w: bounds.w - 4, h: bounds.h - 4 };
  }
  if (Math.min(aperture.w, aperture.h) <= 2) return;
  const col = centeredSpan(piece.w, aperture.w);
  const row = centeredSpan(piece.h, aperture.h);
  ctx.drawImage(piece.img, col.from, row.from, col.visible, row.visible,
    x + aperture.x + col.into, y + aperture.y + row.into, col.visible, row.visible);
}
