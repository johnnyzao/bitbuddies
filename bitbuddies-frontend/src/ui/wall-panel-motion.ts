import type { Rect } from '../art/api';

// One rhythm for every office surface that opens into a window: the planning board,
// the review room screen and the Intelligence Center open and close with the same timings.
export const WALL_PANEL_OPEN_MS = 1360;
export const WALL_PANEL_CLOSE_MS = 1100;
export const WALL_PANEL_EASING = 'cubic-bezier(.25,.72,.24,1)';

export function wallPanelFrames(source: Rect, target: DOMRectReadOnly): Keyframe[] {
  return [{ transform: wallPanelTransform(source, target) }, { transform: 'none' }];
}

export function wallPanelTransform(source: Rect, target: DOMRectReadOnly): string {
  const x = source.x + source.w / 2 - target.left - target.width / 2;
  const y = source.y + source.h / 2 - target.top - target.height / 2;
  return `translate(${x}px, ${y}px) scale(${source.w / Math.max(1, target.width)}, ${source.h / Math.max(1, target.height)})`;
}

// The Intelligence Center unfolds from its table: the camera dives into the table, then the window grows
// with a uniform scale out of a band as tall as the table, and the contents settle in the last third.
export const UNFOLD_DIVE = 3.2;
export const UNFOLD_PANEL_DELAY_MS = Math.round(WALL_PANEL_OPEN_MS * .25);
export const UNFOLD_PANEL_EASING = 'cubic-bezier(.3,.05,.15,1)';
// Leaving: the contents fade first, then the window shrinks into the table while the camera returns.
export const UNFOLD_FADE_MS = 280;
export const UNFOLD_SHRINK_MS = WALL_PANEL_CLOSE_MS - UNFOLD_FADE_MS;

export function unfoldFrames(source: Rect, target: DOMRectReadOnly, dive = UNFOLD_DIVE): Keyframe[] {
  const scale = Math.min(1, Math.max(.02, (source.w * dive) / Math.max(1, target.width)));
  const band = Math.max(0, 50 - ((source.h * dive) / scale / Math.max(1, target.height)) * 50);
  return [
    { transform: `scale(${scale})`, clipPath: `inset(${band}% 0 ${band}% 0)`, opacity: 0 },
    { offset: .18, opacity: 1 },
    { offset: .62, transform: 'scale(.985)', clipPath: 'inset(0% 0 0% 0)' },
    { transform: 'none', clipPath: 'inset(0% 0 0% 0)', opacity: 1 },
  ];
}

export const UNFOLD_CONTENT_FRAMES: Keyframe[] = [
  { opacity: 0, transform: 'translateY(6px)' },
  { offset: .62, opacity: 0, transform: 'translateY(6px)' },
  { opacity: 1, transform: 'none' },
];

/** Cubic bezier easing as a function, for motion that is sampled frame by frame. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const at = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (at(x1, x2, mid) < x) lo = mid;
      else hi = mid;
    }
    return at(y1, y2, (lo + hi) / 2);
  };
}

export const shrinkEase = cubicBezier(.25, .72, .24, 1);

/**
 * One frame of the shrink toward the table. `table` is where the table is on screen right now, so the
 * window follows it while the camera returns; the window melts into it during the last 30 %.
 */
export function shrinkFrame(panel: DOMRectReadOnly, table: Rect, progress: number): { transform: string; opacity: number } {
  const e = shrinkEase(progress);
  const w = panel.width + (table.w - panel.width) * e;
  const h = panel.height + (table.h - panel.height) * e;
  const dx = (table.x + table.w / 2 - panel.left - panel.width / 2) * e;
  const dy = (table.y + table.h / 2 - panel.top - panel.height / 2) * e;
  const sx = w / Math.max(1, panel.width);
  const sy = h / Math.max(1, panel.height);
  return {
    transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`,
    opacity: progress < .7 ? 1 : Math.max(0, 1 - (progress - .7) / .3),
  };
}
