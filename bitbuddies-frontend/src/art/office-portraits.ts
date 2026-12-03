import { partsKey, type AppearanceParts } from '../../../shared/appearance';
import type { Appearance, CharacterFrameRequest, Pose, Sprite } from './api';
import { appearanceKey } from './character/appearance';
import { bitbuddiesAppearance } from './character/cast';
import { isSeated, POSE_DURATION, POSE_FRAMES, renderOfficeHuman } from './character/office-human-render';
import type { PixelBuf } from './core/pixbuf';
import type { BufSprite } from './core/sprite';

class RecentFrames<T> {
  private readonly frames = new Map<string, T>();
  constructor(private readonly max: number) {}
  read(key: string, render: () => T): T {
    const cached = this.frames.get(key);
    if (cached !== undefined) return cached;
    if (this.frames.size >= this.max) {
      const oldest = this.frames.keys().next();
      if (!oldest.done) this.frames.delete(oldest.value);
    }
    const value = render();
    this.frames.set(key, value);
    return value;
  }
}

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function raster(buf: PixelBuf): HTMLCanvasElement {
  const c = canvas(buf.w, buf.h);
  c.getContext('2d')?.putImageData(new ImageData(buf.data, buf.w, buf.h), 0, 0);
  return c;
}

export function officeSprite(source: BufSprite): Sprite {
  return { canvas: raster(source.buf), ax: source.ax, ay: source.ay, rects: source.rects };
}

const sprites = new RecentFrames<Sprite>(12_000);
const portraits = new RecentFrames<HTMLCanvasElement>(1200);
const profiles = new WeakMap<Appearance, string>();
export const officePoseFrames = (pose: Pose): number => POSE_FRAMES[pose] ?? 1;
export const officePoseDuration = (pose: Pose): number => POSE_DURATION[pose] ?? 500;

export function officeCharacterSprite(req: CharacterFrameRequest): Sprite {
  let style = profiles.get(req.appearance);
  if (style === undefined) {
    style = appearanceKey(req.appearance);
    profiles.set(req.appearance, style);
  }
  const count = officePoseFrames(req.pose);
  const requested = Math.floor(req.frame);
  const frame = Number.isFinite(requested) ? ((requested % count) + count) % count : 0;
  const seated = isSeated(req.pose, req.seated);
  const key = [style, req.dir, req.pose, frame, req.held ?? 'none', Number(seated), req.costume ?? 'none'].join('|');
  return sprites.read(key, () => officeSprite(renderOfficeHuman({ ...req, frame, seated })));
}

type AvatarOptions = { look?: 'f' | 'm'; sub?: boolean; scale?: number; parts?: AppearanceParts };
export function officeAvatarCanvas(seed: number, opts: AvatarOptions = {}): HTMLCanvasElement {
  const size = Math.max(1, Math.round(opts.scale ?? 3)) * 20;
  const id = [seed, opts.look, !!opts.sub, size, partsKey(opts.parts)].join('|');
  return portraits.read(id, () => {
    const appearance = bitbuddiesAppearance(seed, opts);
    const figure = officeCharacterSprite({ appearance, dir: 'down', pose: 'stand', frame: 0 });
    const headshot = canvas(size, size);
    const ctx = headshot.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(figure.canvas, 2, 2, 20, 20, 0, 0, size, size);
    }
    return headshot;
  });
}
