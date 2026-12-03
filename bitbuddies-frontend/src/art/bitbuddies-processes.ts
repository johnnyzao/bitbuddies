import art from '../../../identity/icones/processos.json';
import { PixelBuf } from './core/pixbuf';
import type { BufSprite } from './core/sprite';

type ProcessIcon = keyof typeof art.icons;

export const PROCESS_SWITCH_MS = 1_200;

export function isBitBuddiesProcessIcon(name: string): name is ProcessIcon {
  return Object.hasOwn(art.icons, name);
}

export function processIconFrame(name: ProcessIcon, elapsedMs: number): number {
  const elapsed = Number.isFinite(elapsedMs) ? Math.max(0, elapsedMs) : 0;
  const count = art.icons[name].length;
  const duration = name === 'hourglass' || name === 'hourglass_flip' ? PROCESS_SWITCH_MS / count : 380;
  return Math.floor(elapsed / duration) % count;
}

function render(rows: readonly string[], ax: number, ay: number): BufSprite {
  const buf = new PixelBuf(16, 16);
  buf.stamp(rows, 0, 0, art.colors);
  return { buf, ax, ay };
}

export function renderProcessIcon(name: ProcessIcon, frame: number): BufSprite {
  const frames = art.icons[name];
  return render(frames[frame] ?? frames[0], 8, 16);
}

export function processCountIndex(count: number): number {
  return Math.min(8, Math.max(0, Math.floor(count) - 2)) || 0;
}

export function renderProcessCount(index: number): BufSprite {
  return render(art.counts[index] ?? art.counts[0], 0, 15);
}
