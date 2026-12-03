import type { IconName, Sprite } from './api';
import { bitbuddiesPixels, bitbuddiesReactionFrame, isBitBuddiesReaction, renderBitBuddiesReaction } from './bitbuddies-icons';
import { isBitBuddiesProcessIcon, processCountIndex, processIconFrame, renderProcessCount, renderProcessIcon } from './bitbuddies-processes';
import { PixelBuf } from './core/pixbuf';
import type { BufSprite } from './core/sprite';
import { officeSprite } from './office-portraits';

const icons = new Map<string, Sprite>();

function memo(key: string, draw: () => BufSprite): Sprite {
  const prev = icons.get(key);
  if (prev) return prev;
  const next = officeSprite(draw());
  icons.set(key, next);
  return next;
}

function idle(name: 'check' | 'coffee' | 'hourglass' | 'hourglass_flip' | 'cobweb' | 'storm'): BufSprite {
  const buf = new PixelBuf(16, 16);
  if (name === 'check' || name === 'coffee') {
    for (const { x, y, color } of bitbuddiesPixels(name === 'check' ? 'concluido' : 'pausa')) buf.set(x, y, color);
  } else if (name === 'hourglass' || name === 'hourglass_flip') {
    const rows = ['########', '.weeesw.', '..wssw..', '...ww...', '..w..w..', '.wesssw.', '########'];
    buf.stamp(name === 'hourglass_flip' ? rows.toReversed() : rows, 4, 5, {
      '#': '#6d533a', w: '#a47a54', s: '#d9af67', e: '#efd69a',
    });
  } else if (name === 'cobweb') {
    const cobweb = '#91b5bd', anchor = '#436673';
    buf.line(4, 5, 12, 12, cobweb);
    buf.line(4, 5, 4, 13, anchor);
    buf.line(4, 5, 13, 5, anchor);
    buf.line(4, 12, 9, 9, cobweb);
    buf.line(9, 9, 11, 5, cobweb);
    buf.line(4, 9, 7, 7, cobweb);
    buf.line(7, 7, 7, 5, cobweb);
  } else {
    buf.stamp(['...cc.....', '.ccwhcc...', 'cwwhhwhcc.', 'ccccccccc.', '...Bl.....', '..lll.....', '...B......'],
      3, 5, { c: '#436574', w: '#80a4ad', h: '#aacbd0', B: '#a6653e', l: '#e6b568' });
  }
  return { buf, ax: 8, ay: 16 };
}

export function officeIconSprite(name: Exclude<IconName, 'coin'>, elapsed = 0): Sprite {
  if (isBitBuddiesProcessIcon(name)) {
    const frame = processIconFrame(name, elapsed);
    return memo(`${name}/${frame}`, () => renderProcessIcon(name, frame));
  }
  if (isBitBuddiesReaction(name)) {
    const frame = bitbuddiesReactionFrame(name, elapsed);
    return memo(`${name}/${frame}`, () => renderBitBuddiesReaction(name, frame));
  }
  return memo(name, () => idle(name));
}

export function officeProcessCountSprite(count: number): Sprite {
  const size = processCountIndex(count);
  return memo('count/' + size, () => renderProcessCount(size));
}
