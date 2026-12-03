type Point = { ax: number; ay: number };
type TransformPort = Pick<CanvasRenderingContext2D, 'save' | 'transform' | 'restore'>;

/** Place a sprite on the pixel grid, with optional growth around its floor anchor. */
export function withOfficeFixture(
  context: TransformPort, anchor: Point, sprite: Point, zoom: number,
  paint: (x: number, y: number) => void,
): void {
  const left = Math.round(anchor.ax - sprite.ax);
  const top = Math.round(anchor.ay - sprite.ay);
  if (zoom === 1) {
    paint(left, top);
    return;
  }
  const pushX = anchor.ax - anchor.ax * zoom;
  const pushY = anchor.ay - anchor.ay * zoom;
  context.save();
  try {
    context.transform(zoom, 0, 0, zoom, pushX, pushY);
    paint(left, top);
  } finally {
    context.restore();
  }
}
