import { describe, expect, it } from 'vitest';
import {
  cubicBezier, shrinkFrame, UNFOLD_FADE_MS, UNFOLD_SHRINK_MS, unfoldFrames, WALL_PANEL_CLOSE_MS, WALL_PANEL_OPEN_MS,
} from './wall-panel-motion';

const panel = { left: 240, top: 135, width: 1440, height: 810 } as DOMRectReadOnly;

describe('wall panel motion', () => {
  it('shares one rhythm across the office surfaces', () => {
    expect(WALL_PANEL_OPEN_MS).toBe(1360);
    expect(WALL_PANEL_CLOSE_MS).toBe(1100);
    expect(UNFOLD_FADE_MS + UNFOLD_SHRINK_MS).toBe(WALL_PANEL_CLOSE_MS);
  });

  it('unfolds with a uniform scale out of a band as tall as the table', () => {
    const [first, , , last] = unfoldFrames({ x: 900, y: 500, w: 46, h: 17 }, panel);
    expect(first.transform).toMatch(/^scale\([\d.]+\)$/);
    expect(first.opacity).toBe(0);
    expect(String(first.clipPath)).toMatch(/^inset\(\d/);
    expect(last.transform).toBe('none');
  });

  it('starts the shrink on the window and ends it on the table where it is now', () => {
    const table = { x: 1100, y: 600, w: 46, h: 17 };
    expect(shrinkFrame(panel, table, 0)).toEqual({ transform: 'translate(0px, 0px) scale(1, 1)', opacity: 1 });
    const end = shrinkFrame(panel, table, 1);
    const dx = table.x + table.w / 2 - (panel.left + panel.width / 2);
    const dy = table.y + table.h / 2 - (panel.top + panel.height / 2);
    expect(end.transform).toBe(`translate(${dx}px, ${dy}px) scale(${46 / 1440}, ${17 / 810})`);
    expect(end.opacity).toBe(0);
  });

  it('keeps the window opaque until it melts into the table in the last 30 %', () => {
    const table = { x: 1100, y: 600, w: 46, h: 17 };
    expect(shrinkFrame(panel, table, .69).opacity).toBe(1);
    expect(shrinkFrame(panel, table, .85).opacity).toBeCloseTo(.5);
  });

  it('samples a cubic bezier at its ends', () => {
    const ease = cubicBezier(.25, .72, .24, 1);
    expect(ease(0)).toBe(0);
    expect(ease(1)).toBe(1);
    expect(ease(.5)).toBeGreaterThan(.5);
  });
});
