import { DOT_PAPER_MS, type DotPass } from '../sim/office-dot';

/** Approved mock paper, projected between the resident and the real session. */
export function paintOfficeDotPass(ctx: CanvasRenderingContext2D, pass: DotPass | null, now: number): void {
  if (!pass || now < pass.at || now >= pass.at + DOT_PAPER_MS) return;
  const t = (now - pass.at) / DOT_PAPER_MS;
  const q = t * t * (3 - 2 * t);
  const x = Math.round(pass.from.x + (pass.to.x - pass.from.x) * q);
  const y = Math.round(pass.from.y + (pass.to.y - pass.from.y) * q - Math.sin(Math.PI * q) * 8);
  ctx.fillStyle = '#13232a';
  ctx.fillRect(x - 4, y - 5, 8, 10);
  ctx.fillStyle = '#e8f4dc';
  ctx.fillRect(x - 3, y - 4, 6, 8);
  ctx.fillStyle = '#5d7d71';
  ctx.fillRect(x - 2, y - 2, 4, 1);
  ctx.fillRect(x - 2, y, 3, 1);
}
