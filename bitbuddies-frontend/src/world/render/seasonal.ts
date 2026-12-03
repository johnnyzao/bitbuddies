import { TILE, type CharacterFrameRequest, type WallStyle } from '../../art/api';
import { mix } from '../../art/core/color';
import { hash32 } from '../../../../shared/hash';
import type { SeasonalProp } from '../../art/seasonal-decoration';
import type { SeasonalTheme } from '../api';
import type { AreaLayout, WallSegment } from '../layout/types';
import { seasonalGlowStamp } from './office-light-stamps';

export function seasonalCostume(theme: SeasonalTheme, seed: number): CharacterFrameRequest['costume'] {
  if (theme === 'christmas') return 'santa';
  if (theme === 'halloween') return (['witch', 'pumpkin', 'vampire'] as const)[(seed >>> 0) % 3];
  return undefined;
}

/** Re-use vessel supports, including approved reception and canopy seats. */
export function seasonalFurniture(theme: SeasonalTheme, area: AreaLayout): ReadonlyMap<string, SeasonalProp> {
  const props = new Map<string, SeasonalProp>();
  if (theme === 'none' || area.kind === 'restroom') return props;
  const tall = area.furniture.filter(f => f.kind === 'plant_tall');
  const small = area.furniture.filter(f => f.kind === 'plant_small');
  const reception = theme === 'christmas' && area.kind === 'reception';
  const cafe = theme === 'halloween' && area.kind === 'cafe';
  const main = (reception ? tall[1] : tall[0]) ?? tall[0];
  if (main) props.set(main.id, theme === 'christmas' ? 'tree' : cafe || hash32(main.id) % 3 === 0 ? 'ghost' : 'pumpkin');
  for (const plant of reception || cafe ? small.slice(0, 1) : small) {
    props.set(plant.id, theme === 'christmas' ? 'gift' : 'pumpkin');
  }
  return props;
}

export interface SeasonalWallProp { kind: 'wreath' | 'bat'; x: number; y: number }

export function seasonalWallProp(theme: SeasonalTheme, area: AreaLayout): SeasonalWallProp | undefined {
  const x = area.rect.x * TILE;
  const y = area.rect.y * TILE + 3;
  if (theme === 'christmas' && area.kind === 'reception') return { kind: 'wreath', x: x + 77, y };
  if (theme === 'halloween' && area.kind === 'cafe') return { kind: 'bat', x: x + 159, y };
}

function nearSeasonalMount(prop: SeasonalWallProp | undefined, wallY: number, x: number, padding: number): boolean {
  return Boolean(prop && wallY + 3 === prop.y && Math.abs(x - prop.x) <= padding);
}

const seasonalSurfaces = {
  christmas: { carpet: '#395e62', tint: '#d8efed', moulding: '#42675c' },
  halloween: { carpet: '#52394f', tint: '#dac2a0', moulding: '#6f504e' },
} as const;

export function seasonalRugColor(theme: SeasonalTheme, original: string): string {
  return theme === 'none' ? original : seasonalSurfaces[theme].carpet;
}

export function seasonalWallStyle(theme: SeasonalTheme, original: WallStyle): WallStyle {
  if (theme === 'none' || original.pattern === 'glass') return original;
  const { tint, moulding } = seasonalSurfaces[theme];
  return { ...original, base: mix(original.base, tint, .24), trim: moulding };
}

type Surface = { x: number; y: number; w: number; h: number };

const rugThread = {
  christmas: { light: '#b8e4df', dark: '#769f9d' },
  halloween: { light: '#f1b47d', dark: '#a66f6e' },
} as const;

/** A double weave of stepped lozenges (winter) or inlaid ember tiles (autumn). */
export function decorateSeasonalRug(ctx: CanvasRenderingContext2D, theme: SeasonalTheme, rug: Surface): void {
  if (theme === 'none') return;
  const left = Math.ceil(rug.x), top = Math.ceil(rug.y);
  const width = Math.floor(rug.x + rug.w) - left, height = Math.floor(rug.y + rug.h) - top;
  if (width < 18 || height < 9) return;
  const thread = rugThread[theme];
  const count = Math.max(1, Math.floor((width - 8) / 17));
  const across = (width - 16 * (count - 1)) / 2;
  const depth = height >= 24 ? 6 : 3;
  const bands = [top + depth, top + height - 1 - depth];
  ctx.save();
  for (let tile = 0; tile < count; tile++) {
    const x = Math.floor(left + across + 16 * tile);
    for (const [side, y] of bands.entries()) {
      if (side && y - bands[0] < 5) continue;
      ctx.fillStyle = thread.dark;
      ctx.fillRect(x - 5, y, 11, 1);
      ctx.fillStyle = thread.light;
      if (theme === 'christmas') {
        ctx.fillRect(x - 2, y - 1, 5, 3);
        ctx.fillRect(x, y - 2, 1, 5);
        ctx.fillStyle = thread.dark;
        ctx.fillRect(x, y, 1, 1);
      } else {
        const shift = side ? -1 : 1;
        ctx.fillRect(x - 3, y, 7, 2);
        ctx.fillRect(x - 2, y - shift, 5, 1);
        ctx.fillStyle = '#604153';
        ctx.fillRect(x - 1, y + 1, 3, 1);
      }
    }
  }
  ctx.restore();
}

const lanternInk = {
  christmas: { metal: '#53796b', glass: '#96afa3', wick: '#fcf2ce', halo: '#ffdfa2' },
  halloween: { metal: '#654958', glass: '#ab735d', wick: '#ffba78', halo: '#f29b67' },
} as const;

type Face = Exclude<WallSegment, { kind: 'cap' }>;

/** The mount and the glow share one anchor; no lamp or halo spills into an opening. */
function* wallLanterns(wall: Face, mount: SeasonalWallProp | undefined) {
  const count = Math.floor(wall.w / 34);
  const first = wall.x + (wall.w - (count - 1) * 34) / 2;
  for (let bay = 0; bay < count; bay++) {
    const x = Math.round(first + 34 * bay);
    if (nearSeasonalMount(mount, wall.y, x, 26)) continue;
    if (wall.doorways?.some(door => x + 17 > door.x && x - 17 < door.x + door.w)) continue;
    yield { x, y: Math.round(wall.y + 6 + (bay % 2) * 3) };
  }
}

/** Short lantern drops leave the header trim, doorways and plaques readable. */
export function decorateSeasonalWall(ctx: CanvasRenderingContext2D, theme: SeasonalTheme, wall: WallSegment, mount?: SeasonalWallProp): void {
  if (theme === 'none' || wall.kind !== 'face') return;
  const paint = lanternInk[theme];
  ctx.save();
  for (const { x, y } of wallLanterns(wall, mount)) {
    ctx.fillStyle = paint.metal;
    ctx.fillRect(x, Math.round(wall.y + 3), 1, 4 + y - Math.round(wall.y + 6));
    ctx.fillRect(x - 2, y + 2, 5, 5);
    ctx.fillStyle = paint.glass;
    ctx.fillRect(x - 1, y + 3, 3, 3);
    if (theme === 'halloween') {
      // The wings point out from the lantern instead of a web spanning each corner.
      ctx.fillRect(x - 5, y + 3, 2, 1);
      ctx.fillRect(x + 4, y + 3, 2, 1);
    }
  }
  ctx.restore();
}

export function drawSeasonalLights(ctx: CanvasRenderingContext2D, theme: SeasonalTheme, layout: AreaLayout,
  light: number, mount?: SeasonalWallProp, darkness = 0): void {
  if (theme === 'none' || light <= .01) return;
  const paint = lanternInk[theme];
  ctx.save();
  const baseAlpha = ctx.globalAlpha;
  for (const wall of layout.walls) {
    if (wall.kind !== 'face') continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(wall.x, wall.y + 3, wall.w, 24);
    ctx.clip();
    for (const { x, y } of wallLanterns(wall, mount)) {
      ctx.globalAlpha = baseAlpha * light * (.10 + .24 * darkness);
      ctx.drawImage(seasonalGlowStamp(paint.halo), x - 17, y - 12);
      ctx.globalAlpha = baseAlpha * light * (.76 + .22 * darkness);
      ctx.fillStyle = paint.wick;
      ctx.fillRect(x, y + 3, 1, 2);
    }
    ctx.restore();
  }
  ctx.restore();
}

const positiveMod = (value: number, span: number) => ((value % span) + span) % span;

/** Specks drift behind the frame and collect as small frost drifts in the lower corners. */
export function drawSeasonalWindow(ctx: CanvasRenderingContext2D, theme: SeasonalTheme, glass: Surface, now: number, seed: number): void {
  if (theme !== 'christmas') return;
  const left = Math.ceil(glass.x) + 1, top = Math.ceil(glass.y) + 1;
  const width = Math.floor(glass.x + glass.w) - 1 - left, height = Math.floor(glass.y + glass.h) - 1 - top;
  if (width < 4 || height < 4) return;
  ctx.save();
  const alpha = ctx.globalAlpha;
  ctx.globalAlpha = alpha * .65;
  ctx.fillStyle = '#c9e6ef';
  for (const x of [left, left + width - 3]) {
    ctx.fillRect(x, top + height - 1, 3, 1);
    ctx.fillRect(x === left ? x : x + 2, top + height - 2, 1, 1);
  }
  const flakes = Math.min(10, Math.max(2, Math.floor(width * height / 41)));
  for (let index = 0; index < flakes; index++) {
    const flake = hash32(`farol-snow:${seed}:${index}`) >>> 0;
    const age = Math.floor(now / (135 + (flake >>> 16) % 115));
    const dx = Math.round(2 * Math.sin((age + (flake >>> 24)) * .39));
    const x = left + positiveMod((flake & 255) + dx, width);
    const y = top + positiveMod((flake >>> 8) + age, height);
    ctx.fillStyle = index % 4 === 0 ? '#f2fbff' : '#b0d7e4';
    ctx.globalAlpha = alpha * (index % 4 === 0 ? .78 : .49);
    ctx.fillRect(x, y, 1, 1);
  }
  ctx.restore();
}
