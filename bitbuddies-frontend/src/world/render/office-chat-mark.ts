type ChatMark = { symbol: string; until: number; left: boolean; headX: number; headY: number };
const radius = 12;

export function paintOfficeChatMark(ctx: CanvasRenderingContext2D, mark: ChatMark, now: number, font: string): void {
  const remaining = mark.until - now;
  const fade = Math.min(1, remaining / 300, 1 - (remaining - 1000) / 200);
  const side = mark.left ? -1 : 1;
  const x = Math.round(mark.headX + side * radius);
  const y = Math.round(mark.headY - 16 - 4 * (1 - fade));
  ctx.save();
  ctx.globalAlpha = Math.max(0, fade);
  for (const [ink, offset] of [['rgba(16,20,32,0.2)', 1.5], ['#ffffff', 0]] as const) {
    ctx.fillStyle = ink;
    ctx.beginPath();
    ctx.arc(x, y + offset, radius, 0, 2 * Math.PI);
    if (!offset) {
      const tail = [[4, 2], [9, -4], [1, 1]] as const;
      ctx.moveTo(x - side * tail[0][0], y + radius - tail[0][1]);
      for (const [dx, dy] of tail.slice(1)) ctx.lineTo(x - side * dx, y + radius - dy);
    }
    ctx.fill();
  }
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.fillText(mark.symbol, x, y + 1);
  ctx.restore();
}
