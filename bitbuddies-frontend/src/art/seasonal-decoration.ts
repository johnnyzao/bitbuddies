import manifest from './seasonal-assets/manifest.json';

export type SeasonalProp = keyof typeof manifest.pieces;

const urls = import.meta.glob<string>('./seasonal-assets/*.png', { eager: true, query: '?url', import: 'default' });
const sheets = new Map<string, HTMLImageElement>();
const { frameWidth, frameHeight, frames, frameMs, anchor } = manifest;

export interface SeasonalFrame {
  light: 'day' | 'night';
  index: number;
}

export function seasonalFrame(now: number, night: boolean): SeasonalFrame {
  return { light: night ? 'night' : 'day', index: Math.floor(now / frameMs) % frames };
}

/** Draws at the native scale on the ground support or the wall anchorage point. */
export function drawSeasonalDecoration(ctx: CanvasRenderingContext2D, kind: SeasonalProp, x: number, y: number, frame: SeasonalFrame): boolean {
  const { mount, sheets: variants } = manifest.pieces[kind];
  const file = variants[frame.light];
  let sheet = sheets.get(file);
  if (!sheet) {
    sheet = new Image();
    sheet.src = urls[`./seasonal-assets/${file}`]!;
    sheets.set(file, sheet);
  }
  if (sheet.naturalWidth !== frames * frameWidth || sheet.naturalHeight !== frameHeight) return false;
  const support = mount ?? anchor;
  ctx.drawImage(sheet, frame.index * frameWidth, 0, frameWidth, frameHeight,
    Math.round(x - support.x), Math.round(y - support.y), frameWidth, frameHeight);
  return true;
}
