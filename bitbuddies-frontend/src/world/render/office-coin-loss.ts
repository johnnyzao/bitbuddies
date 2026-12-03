import { drawCoin } from '../../art/coin';
import type { Floater } from '../social/social';
import { TINY_ZOOM } from './office-bubble-policy';

const coinSize = 14;
const textOffset = coinSize + 4;
const fadeIn = .12;
const holdUntil = .6;
const fadeOut = .4;
const rise = 24;

type Head = { x: number; y: number; visible: boolean };
type View = { zoom: number; x: (world: number) => number; y: (world: number) => number };

export function coinLossFrame(at: number, until: number, now: number) {
  const progress = Math.min(1, (now - at) / (until - at));
  // The leading and trailing ramps bound the opacity over the full rise.
  const alpha = Math.max(0, Math.min(progress / fadeIn, 1, 1 - (progress - holdUntil) / fadeOut));
  return { alpha, rise: progress * rise };
}

/** Loss markers are painted over the labels without reserving any of their space. */
export function paintOfficeCoinLosses(ctx: CanvasRenderingContext2D, entries: readonly Floater[],
  heads: ReadonlyMap<string, Head>, view: View, now: number, font: string): void {
  if (!entries.length || view.zoom < TINY_ZOOM) return;
  ctx.save();
  ctx.font = font;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(20,24,36,0.85)';
  for (const entry of entries) {
    if (entry.delta > 0 || entry.at > now) continue;
    const head = heads.get(entry.charId);
    if (!head?.visible) continue;
    const frame = coinLossFrame(entry.at, entry.until, now);
    const width = textOffset + ctx.measureText(entry.text).width;
    const left = Math.round(view.x(head.x) + 10 * view.zoom + 12 - width / 2);
    const baseline = Math.round(view.y(head.y) + 4 * view.zoom - frame.rise);
    ctx.globalAlpha = frame.alpha;
    ctx.fillStyle = entry.color;
    drawCoin(ctx, left, baseline - 12, coinSize);
    ctx.strokeText(entry.text, left + textOffset, baseline);
    ctx.fillText(entry.text, left + textOffset, baseline);
  }
  ctx.restore();
}
