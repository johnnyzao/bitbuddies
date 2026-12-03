import grids from '../../../identity/icones/repouso.json';
import reactions from '../../../identity/icones/reacoes.json';
import { PixelBuf } from './core/pixbuf';
import type { BufSprite } from './core/sprite';

type BitBuddiesIcon = keyof typeof grids;
type BitBuddiesReaction = keyof typeof reactions;

export function isBitBuddiesReaction(id: string): id is BitBuddiesReaction {
  return Object.hasOwn(reactions, id);
}

export function bitbuddiesReactionFrame(id: BitBuddiesReaction, elapsedMs: number): number {
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  return Math.floor(elapsed / 380) % reactions[id].frames.length;
}

export function renderBitBuddiesReaction(id: BitBuddiesReaction, frame: number): BufSprite {
  const { colors, frames } = reactions[id];
  const buf = new PixelBuf(16, 16);
  buf.stamp(frames[frame] ?? frames[0], 0, 0, colors);
  return { buf, ax: 8, ay: 16 };
}

export function bitbuddiesPixels(id: BitBuddiesIcon): { x: number; y: number; color: string }[] {
  const { rows, x, y, colors: palette } = grids[id];
  const colors: Record<string, string> | null = palette;
  return rows.flatMap((row, dy) => Array.from(row).flatMap((pixel, dx) =>
    pixel === '.' ? [] : [{ x: x + dx, y: y + dy, color: colors?.[pixel] ?? 'currentColor' }],
  ));
}

export function bitbuddiesIcon(id: BitBuddiesIcon): string {
  const pixels = bitbuddiesPixels(id).map(({ x, y, color }) => `<rect x="${x}" y="${y}" width="1" height="1" fill="${color}"/>`).join('');
  return `<svg class="ui-px-icon" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" shape-rendering="crispEdges" data-bitbuddies-icon="${id}">${pixels}</svg>`;
}
