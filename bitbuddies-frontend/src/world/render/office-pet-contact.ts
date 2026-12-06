export const PET_FRAME_W = 80;
export const PET_FRAME_H = 64;

export interface FootBand { left: number; right: number }
export interface PetContact {
  /** Bottom edge, exclusive, in native sprite pixels. */
  bottom: number;
  bands: readonly FootBand[];
}

/**
 * Measure the solid part of the footprint without counting translucent stray
 * pixels. The two rows just above the lowest paw allow for perspective.
 */
export function measurePetContact(data: Uint8ClampedArray, stride: number, left: number, top: number): PetContact | undefined {
  const solid = (x: number, y: number) => data[((top + y) * stride + left + x) * 4 + 3] >= 128;
  let base = PET_FRAME_H - 1;
  while (base >= 0) {
    let hit = false;
    for (let x = 0; x < PET_FRAME_W && !hit; x++) hit = solid(x, base);
    if (hit) break;
    base--;
  }
  if (base < 0) return;
  const bands: FootBand[] = [];
  let band: FootBand | undefined;
  for (let x = 0; x < PET_FRAME_W; x++) {
    const touches = solid(x, base) || (base > 0 && solid(x, base - 1)) || (base > 1 && solid(x, base - 2));
    if (!touches) {
      band = undefined;
    } else if (band) {
      band.right = x + 1;
    } else {
      band = { left: x, right: x + 1 };
      bands.push(band);
    }
  }
  return { bottom: base + 1, bands };
}

/** Place the bottom of the drawn support at local floor y=0, without rounding away half a pixel. */
export function petFloorOrigin(scale: number, bottom: number): number {
  return -bottom * scale;
}

export function paintPetContact(
  ctx: CanvasRenderingContext2D,
  bands: readonly FootBand[],
  scale: number,
  originX: number,
): void {
  if (!bands.length) return;
  const ellipse = (left: number, right: number, depth: number, margin: number, opacity: number) => {
    ctx.beginPath();
    ctx.ellipse(originX + (left + right) * scale / 2, .15, (right - left) * scale / 2 + margin, depth, 0, 0, 2 * Math.PI);
    ctx.fillStyle = `rgba(21, 28, 31, ${opacity})`;
    ctx.fill();
  };
  ellipse(bands[0].left, bands[bands.length - 1].right, 1.35, 1.1, .17);
  for (const { left, right } of bands) ellipse(left, right, .78, .35, .29);
}
