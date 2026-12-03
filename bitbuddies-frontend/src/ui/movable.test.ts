import { describe, expect, it } from 'vitest';
import { CanvasFocusGesture } from './canvas-focus-gesture';
import { adjustWindowBox, limitWindowBox } from './movable';

describe('window placement', () => {
  const box = { x: 200, y: 120, w: 440, h: 320 };

  it('uses the opposite edge as the anchor during north and west resizing', () => {
    expect(adjustWindowBox(box, 'nw', { x: 30, y: -70 }, 100)).toEqual({ x: 230, y: 100, w: 410, h: 340 });
    expect(adjustWindowBox(box, 'sw', { x: 300, y: -900 }, 100)).toEqual({ x: 340, y: 120, w: 300, h: 160 });
    expect(adjustWindowBox(box, 'e', { x: 20, y: 300 }, 100)).toEqual({ ...box, w: 460 });
  });

  it('leaves some grip visible and keeps the upper strip reachable on a short viewport', () => {
    expect(limitWindowBox({ x: -1_000, y: -1_000, w: 2_000, h: 2_000 }, 800, 600, 70))
      .toEqual({ x: -720, y: 70, w: 800, h: 522 });
    expect(limitWindowBox({ ...box, x: 1_000, y: 1_000 }, 800, 230, 110))
      .toEqual({ x: 720, y: 110, w: 440, h: 160 });
  });
});

describe('canvas focus gesture', () => {
  it('distinguishes a double tap from camera takeover by dragging', () => {
    const gesture = new CanvasFocusGesture();
    const anchor = {x: 100, y: 100};
    gesture.press(anchor);
    expect(gesture.release(anchor, 1_000)).toBe(false);
    gesture.press(anchor);
    expect(gesture.release({x: 104, y: 103}, 1_250)).toBe(true);
    gesture.press(anchor);
    expect(gesture.drag({x: 103, y: 104}, 1)).toBe(false);
    expect(gesture.drag({x: 113, y: 104}, 1)).toBe(true);
    expect(gesture.release(anchor, 1_300)).toBe(false);
  });
});
