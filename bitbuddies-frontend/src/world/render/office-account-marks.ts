const cutCornerField = '#161b26';
type Account = { color: string; provider?: string };

function disk(x: number, y: number, radius: number): Path2D {
  const shape = new Path2D();
  shape.arc(x, y, radius, 0, 2 * Math.PI);
  return shape;
}

function cutCorner(x: number, y: number, size: number, inset: number): Path2D {
  const path = new Path2D();
  const right = x + size, bottom = y + size;
  const vertices = [
    [x + inset, y], [right - inset, y], [right, y + inset], [right, bottom - inset],
    [right - inset, bottom], [x + inset, bottom], [x, bottom - inset], [x, y + inset],
  ];
  vertices.forEach(([px, py], index) => {
    if (index === 0) path.moveTo(px, py);
    else path.lineTo(px, py);
  });
  path.closePath();
  return path;
}

function letterColor(color: string): string {
  const rgb = /^#?([0-9a-f]{6})$/i.exec(color)?.[1];
  if (!rgb) return '#ffffff';
  const [red, green, blue] = [0, 2, 4].map(start => parseInt(rgb.slice(start, start + 2), 16));
  const weighted = red * .2126 + green * .7152 + blue * .0722;
  return weighted / 255 > .62 ? '#1d2330' : '#ffffff';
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

/** Paint the approved badge geometry and the account's initial on the same baseline. */
export function paintOfficeAccountChip(ctx: CanvasRenderingContext2D, x: number, center: number,
  account: Account & { short: string }, codex: boolean, font: string): void {
  const chipX = x + 5;
  const surface = codex ? cutCorner(x, center - 5, 10, 2) : disk(chipX, center, 5);
  ctx.fillStyle = codex ? cutCornerField : account.color;
  ctx.fill(surface);
  if (codex) {
    ctx.strokeStyle = account.color;
    ctx.lineWidth = 1.5;
    ctx.stroke(cutCorner(x + .75, center - 4.25, 8.5, 1.6));
  }
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.fillStyle = codex ? account.color : letterColor(account.color);
  ctx.fillText(account.short.charAt(0), chipX, center + .5);
  ctx.textAlign = 'left';
}
