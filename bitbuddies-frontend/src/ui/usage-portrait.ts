import type { Provider } from '../../../shared/types';
import antigravityMark from './assets/antigravity-mark-pixel.png?url';

import { h } from './dom';
import { usagePortraitArt } from './usage-portrait-art';

const spriteSize = 24;
const spriteTiming = [680, 130, 120, 160, 140, 180];

const portraits = new WeakMap<HTMLElement, { update: (provider: Provider) => void }>();

export function createChatEngineMark(provider: Provider): HTMLElement {
  const mark = h('span', { class: 'ui-chat__engine', attrs: { 'aria-hidden': 'true' } });
  updateUsagePortrait(mark, mark, provider);
  return mark;
}

export function updateUsagePortrait(card: HTMLElement, tile: HTMLElement, provider: Provider): void {
  if (provider === 'antigravity') {
    if (!tile.querySelector('img')) {
      const mark = new Image();
      mark.src = antigravityMark;
      mark.alt = '';
      tile.replaceChildren(mark);
    }
    return;
  }
  let portrait = portraits.get(tile);
  if (!portrait) {
    portrait = mountPortrait(card, tile);
    portraits.set(tile, portrait);
  }
  portrait.update(provider);
}

function mountPortrait(card: HTMLElement, tile: HTMLElement): { update: (provider: Provider) => void } {
  const canvas = document.createElement('canvas');
  canvas.width = spriteSize;
  canvas.height = spriteSize;
  tile.append(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) return { update: () => {} };

  let provider: keyof typeof usagePortraitArt | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const draw = (phase: number) => {
    if (!provider) return;
    ctx.clearRect(0, 0, spriteSize, spriteSize);
    const { frames, palette } = usagePortraitArt[provider];
    frames[phase].forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        if (row[x] === '.') continue;
        ctx.fillStyle = palette[row[x]];
        ctx.fillRect(x, y, 1, 1);
      }
    });
  };
  const play = (phase = 1) => {
    if (!card.isConnected || phase === spriteTiming.length) {
      timer = undefined;
      draw(0);
      return;
    }
    draw(phase);
    timer = setTimeout(() => play(phase + 1), spriteTiming[phase]);
  };
  card.addEventListener('pointerenter', (event) => {
    if (event.pointerType !== 'touch' && timer === undefined) play();
  });
  card.addEventListener('focusin', (event) => {
    if (timer === undefined && event.target instanceof Element && event.target.matches(':focus-visible')) play();
  });
  return { update(next) {
    if (next === 'antigravity') return;
    if (next === provider) return;
    clearTimeout(timer);
    timer = undefined;
    provider = next;
    draw(0);
  } };
}
