import { describe, expect, it } from 'vitest';
import { Camera } from './camera';
import { OfficeCameraDirector } from './office-camera-director';
import type { Sim } from './sim/sim';

function fixture() {
  const camera = new Camera();
  camera.setView(1024, 600, 1);
  const people = new Map([['agent', { x: 200, y: 120 }]]);
  const rooms = new Map([['room', { layout: { rect: { x: 6, y: 4, w: 6, h: 6 } } }]]);
  const world = { building: { cols: 2 }, initialized: true, person: (id: string) => people.get(id), rooms };
  const lens = new OfficeCameraDirector(camera, () => world as unknown as Sim, () => 10_000);
  return { camera, lens, world, people };
}

describe('office camera director', () => {
  it('only reframes automatically when movement has not taken control', () => {
    const { camera, lens, world } = fixture();
    lens.refreshLayout();
    expect(camera.animating).toBe(false);
    lens.insets({ left: 80, top: -5, right: NaN });
    expect(camera.insets).toEqual({ left: 80, top: 0, right: 0, bottom: 0 });
    expect(camera.animating).toBe(true);
    lens.beginManualMotion();
    expect(lens.moved).toBe(true);
    world.building.cols = 3;
    lens.refreshLayout();
    expect(camera.animating).toBe(false);
    lens.restoreOverview();
    expect(lens.moved).toBe(false);
    expect(camera.animating).toBe(true);
  });

  it('tracks a live agent, keeps focus through a frame, and drops a disappeared target', () => {
    const { camera, lens, people } = fixture();
    lens.refreshLayout();
    lens.focusAgent('agent', { follow: true });
    expect(camera.follow).toBe('agent');
    expect(camera.animating).toBe(true);
    lens.advance(10_420, 1 / 60);
    expect(camera.zoom).toBeGreaterThanOrEqual(3);
    expect(camera.follow).toBe('agent');
    people.delete('agent');
    lens.advance(10_460, 1 / 60);
    expect(camera.follow).toBeNull();
    lens.focusRoom('room');
    expect(camera.animating).toBe(true);
    expect(camera.follow).toBeNull();
  });
});
