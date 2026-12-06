import type { Rect } from '../art/api';

export const WALL_PANEL_OPEN_MS = 540;
export const WALL_PANEL_CLOSE_MS = 410;
export const WALL_PANEL_EASING = 'cubic-bezier(.25,.72,.24,1)';

export function wallPanelFrames(source: Rect, target: DOMRectReadOnly): Keyframe[] {
  return [{ transform: wallPanelTransform(source, target) }, { transform: 'none' }];
}

export function wallPanelTransform(source: Rect, target: DOMRectReadOnly): string {
  const x = source.x + source.w / 2 - target.left - target.width / 2;
  const y = source.y + source.h / 2 - target.top - target.height / 2;
  return `translate(${x}px, ${y}px) scale(${source.w / Math.max(1, target.width)}, ${source.h / Math.max(1, target.height)})`;
}
