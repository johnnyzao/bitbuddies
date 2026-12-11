import type { Provider } from '../../../shared/types';
import antigravityAsset from '../ui/assets/antigravity-mark-pixel.png?url';
import { usagePortraitArt } from './engine-mark-art';

export const ENGINE_SPRITE_SIZE = 24;
export const antigravityMark = antigravityAsset;

export function paintEngineFrame(ctx: CanvasRenderingContext2D, provider: Exclude<Provider, 'antigravity'>, phase: number): void {
  const { frames, palette } = usagePortraitArt[provider];
  frames[phase].forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] === '.') continue;
      ctx.fillStyle = palette[row[x]];
      ctx.fillRect(x, y, 1, 1);
    }
  });
}

const restFrames = new Map<Provider, HTMLCanvasElement | HTMLImageElement>();

function engineRestFrame(provider: Provider): HTMLCanvasElement | HTMLImageElement {
  const cached = restFrames.get(provider);
  if (cached) return cached;
  if (provider === 'antigravity') {
    const img = new Image();
    img.src = antigravityMark;
    restFrames.set(provider, img);
    return img;
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ENGINE_SPRITE_SIZE;
  const ctx = canvas.getContext('2d');
  if (ctx) paintEngineFrame(ctx, provider, 0);
  restFrames.set(provider, canvas);
  return canvas;
}

export function drawEngineMark(ctx: CanvasRenderingContext2D, provider: Provider, x: number, y: number, size: number): void {
  const mark = engineRestFrame(provider);
  if ('naturalWidth' in mark && !mark.naturalWidth) return;
  const smoothing = ctx.imageSmoothingEnabled;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(mark, Math.round(x), Math.round(y), size, size);
  ctx.imageSmoothingEnabled = smoothing;
}
