import type { ArtModule, FurnitureKind } from '../art/api';

/** Reuse the room's native sprites if the optional empty-office illustration cannot load. */
export function emptyOfficeFallback(container: HTMLElement, furniture: ArtModule['furnitureSprites']): void {
  const canvas = container.ownerDocument.createElement('canvas');
  canvas.width = 100;
  canvas.height = 60;
  const ctx = canvas.getContext('2d');
  if (!ctx) { container.hidden = true; return; }
  const pieces: readonly [FurnitureKind, string | undefined, number, number][] = [
    ['floor_lamp', undefined, 13, 46], ['plant_tall', 'ficus', 84, 47],
    ['desk', 'wood', 48, 47], ['office_chair_front', 'blue', 47, 55],
  ];
  ctx.imageSmoothingEnabled = false;
  for (const [kind, variant, x, y] of pieces) {
    const { base, front } = furniture(kind, variant, 0, { seed: 1 });
    ctx.drawImage(base.canvas, x - base.ax, y - base.ay);
    if (front) ctx.drawImage(front.canvas, x - front.ax, y - front.ay);
  }
  container.replaceChildren(canvas);
}
