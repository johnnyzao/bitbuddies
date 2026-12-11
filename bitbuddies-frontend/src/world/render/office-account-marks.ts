const cutCornerField = '#161b26';
type Account = { color: string; provider?: string };

function disk(x: number, y: number, radius: number): Path2D {
  const shape = new Path2D();
  shape.arc(x, y, radius, 0, 2 * Math.PI);
  return shape;
}

/** Room plates use a filled dot for Claude and a colored ring for Codex. */
export function paintOfficeAccountDot(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, account: Account): void {
  const ringWidth = account.provider === 'codex' ? Math.max(1.2, r * .55) : 0;
  ctx.fillStyle = ringWidth ? cutCornerField : account.color;
  ctx.fill(disk(x, y, r));
  if (!ringWidth) return;
  ctx.lineWidth = ringWidth;
  ctx.strokeStyle = account.color;
  ctx.stroke(disk(x, y, r - ringWidth / 2));
}
