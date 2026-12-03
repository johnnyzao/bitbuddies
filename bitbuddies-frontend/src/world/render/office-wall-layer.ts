import type { ArtModule, Rect, ScreenMode, Sprite } from '../../art/api';
import type { SeasonalTheme } from '../api';
import { paintProjectWindow } from '../layout/project-rooms/pixel-art';
import type { Gathering } from '../social/gathering';
import { drawSeasonalWindow } from './seasonal';
import { opaqueBounds, wallItemOrigin, wallSprites, type AreaVis, type WallVis } from './scene';

type Board = Parameters<ArtModule['drawBoard']>[2];
type Broadcast = { mode: 'show' | 'game'; seed: number };
type Display = { kind: 'mirror' | 'clock' | 'board' | 'review'; region: Rect } |
  { kind: 'screen'; region: Rect; mode: ScreenMode; seed: number } |
  { kind: 'reviewTv'; region: Rect; programme: NonNullable<Gathering['reviewTv']> };
type WallState = { light: boolean; lift: number };

const IDLE_SCREEN: readonly ScreenMode[] = ['browser', 'idle', 'chat', 'code'];

export function wallAssembly(item: WallVis, state: WallState): { variant?: string; position: number } {
  if (item.kind === 'light_switch') return { variant: state.light ? 'on' : 'off', position: 0 };
  return { variant: item.variant, position: item.kind === 'elevator' ? state.lift : 0 };
}

export function officeWallDisplay(
  item: WallVis, mount: Sprite, x: number, y: number, now: number,
  broadcast: () => Broadcast | null, reviewTv: () => Gathering['reviewTv'],
): Display | undefined {
  const projections = mount.rects;
  if (!projections) return;
  const place = (bounds: Rect): Rect => ({ x: x + bounds.x, y: y + bounds.y, w: bounds.w, h: bounds.h });
  if (item.kind === 'mirror' && projections.glass) return { kind:'mirror', region:place(projections.glass) };
  if (item.kind === 'clock' && projections.face) return { kind:'clock', region:place(projections.face) };
  if (item.kind === 'tv' && projections.tv) {
    const channel = broadcast();
    return { kind:'screen', region:place(projections.tv),
      mode:channel?.mode ?? IDLE_SCREEN[Math.floor(now / 9000) % IDLE_SCREEN.length], seed:channel?.seed ?? item.seed };
  }
  if (item.kind === 'whiteboard') {
    if (item.variant === 'projection' && projections.screen) {
      const current = reviewTv();
      if (current && projections.tv) return { kind:'reviewTv', programme:current, region:place(projections.tv) };
      return { kind:'review', region:place(projections.screen) };
    }
    if (projections.board) return { kind:'board', region:place(projections.board) };
  }
}

interface Layers {
  broadcast(): Broadcast | null;
  reviewTv(): Gathering['reviewTv'];
  playback(area: Rect, programme: NonNullable<Gathering['reviewTv']>, time: number): void;
  review(area: Rect): void;
  mirror(item: WallVis, area: Rect): void;
  clock(): Date;
  season(): SeasonalTheme;
  dark(): number;
  lift(item: WallVis): number;
}

/** Mounting and projected contents are separate so a sprite never owns domain state. */
export class OfficeWallLayer {
  constructor(private readonly ctx: CanvasRenderingContext2D, private readonly art: ArtModule, private readonly parts: Layers) {}

  window(item: WallVis, hour: number, now: number, alpha: number, rise: number): void {
    const { ctx } = this;
    const base = item.baseY + rise;
    ctx.save();
    try {
      ctx.globalAlpha *= alpha;
      if (item.projectWindow) {
        const opening = item.projectWindow;
        paintProjectWindow(ctx, opening, item.cx, base, this.parts.dark());
        drawSeasonalWindow(ctx, this.parts.season(), { x:item.cx - opening.width / 2 + 2, y:base - 25, w:opening.width - 4, h:18 }, now, item.seed);
        return;
      }
      const window = wallSprites(this.art, item.kind, item.variant, 0, item.seed)?.base;
      if (!window) return;
      const origin = wallItemOrigin(item, window);
      const x = origin.x, y = origin.y + rise;
      const glass = window.rects?.glass ?? padded(opaqueBounds(window.canvas), 2);
      const region = { x:x + glass.x, y:y + glass.y, w:glass.w, h:glass.h };
      this.ink(() => this.art.drawWindowView(ctx, region, hour, now, item.seed));
      drawSeasonalWindow(ctx, this.parts.season(), region, now, item.seed);
      ctx.drawImage(window.canvas, x, y);
    } finally { ctx.restore(); }
  }

  paint(area: AreaVis, item: WallVis, now: number, hour: number, rise: number): void {
    if (item.kind === 'window') { this.window(item, hour, now, 1, rise); return; }
    const { ctx, art, parts } = this;
    const { variant, position } = wallAssembly(item, {
      light: area.room?.lightOn !== false, lift: item.kind === 'elevator' ? parts.lift(item) : 0,
    });
    const mounted = wallSprites(art,item.kind,variant,position,item.seed)?.base;
    if (!mounted) return;
    const origin = wallItemOrigin(item,mounted);
    const x = origin.x, y = origin.y + rise;
    ctx.drawImage(mounted.canvas,x,y);
    const display = officeWallDisplay(item,mounted,x,y,now,parts.broadcast,parts.reviewTv);
    if (!display) return;
    const target = display.region;
    if (display.kind === 'reviewTv') { parts.playback(target,display.programme,now); return; }
    if (display.kind === 'review') { parts.review(target); return; }
    if (display.kind === 'mirror') { parts.mirror(item,target); return; }
    this.ink(() => {
      if (display.kind === 'clock') art.drawClock(ctx,target,parts.clock());
      else if (display.kind === 'screen') art.drawScreen(ctx,target,display.mode,now,display.seed);
      else this.board(area.room?.board ?? [], target, now);
    });
  }

  private board(items: Board, bounds: Rect, now: number): void {
    const { x,y,w,h } = bounds;
    this.ctx.fillStyle = '#e1e2cd';
    this.ctx.fillRect(x,y,w,h);
    this.art.drawBoard(this.ctx,bounds,items,now);
  }

  private ink(draw: () => void): void {
    try { draw(); } catch { /* Leave the static prop visible if an optional projector cannot draw. */ }
  }
}

function padded(bounds: Rect, by: number): Rect {
  return { x:bounds.x + by, y:bounds.y + by, w:bounds.w - by * 2, h:bounds.h - by * 2 };
}
