import { describe, expect, it } from 'vitest';
import { Camera } from './camera';

describe('Camera', () => {
  it('centers a small room in the part of the canvas left by the panels', () => {
    const camera = new Camera();
    camera.setView(800, 600, 2);
    camera.insets = { left: 200, right: 0, top: 50, bottom: 150 };
    camera.bounds = { x: 16, y: 32, w: 80, h: 60 };
    camera.clamp();

    expect(camera.worldToScreen(56, 62)).toEqual({ x: 500, y: 250 });
    expect(camera.screenToWorld(500, 250)).toEqual({ x: 56, y: 62 });
  });

  it('anchors pinch zoom and settles to an available level', () => {
    const camera = new Camera();
    camera.setView(800, 600, 2);
    camera.bounds = { x: -1000, y: -1000, w: 2000, h: 2000 };
    const point = camera.screenToWorld(600, 200);
    camera.zoomAt(2.4, 600, 200, 0, false);

    expect(camera.screenToWorld(600, 200).x).toBeCloseTo(point.x, 1);
    expect(camera.screenToWorld(600, 200).y).toBeCloseTo(point.y, 1);
    camera.settle(500);
    expect(camera.animating).toBe(true);
    camera.update(660, null, 0);
    expect(camera.zoom).toBe(camera.snapZoom(2.4));
    expect(camera.animating).toBe(false);
  });
});
