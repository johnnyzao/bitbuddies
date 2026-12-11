import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { atDoor, clearPath, walkable } from './geometry.mjs';
import { StreetCamera } from './scene/street-camera.ts';
import { StreetRoutes } from './scene/street-route.ts';
import { streetDaylight } from './scene/street-light.ts';

const context = createContext({ window: {} });
for (const file of ['layout.js', 'environment-layout.js', 'blocks-layout.js']) {
  runInContext(readFileSync(new URL('./scene/' + file, import.meta.url), 'utf8'), context);
}
const network = context.window.CircuitNetwork;

test('hosted street movement continues through ordinary relay delays and preserves the authority step limit', () => {
  runInContext(readFileSync(new URL('./scene/circuit.js', import.meta.url), 'utf8'), context);
  const hosted = context.window.CircuitScene.timing(true);
  const local = context.window.CircuitScene.timing(false);
  for (const latency of [159, 211, 269]) {
    assert.ok(latency + hosted.pollDelay(true, latency) <= 1000 * hosted.movementWindow);
  }
  assert.ok(hosted.movementWindow * 96 < 32);
  assert.equal(hosted.pollDelay(true, 159), 41);
  assert.equal(local.pollDelay(true, 159), 80);
  assert.equal(hosted.pollDelay(false, 159), 441);
  assert.equal(hosted.peerDuration(282), 282);
  assert.equal(hosted.peerDuration(1000), 320);
  assert.equal(local.peerDuration(282), 200);
  assert.equal(hosted.retainSnapshot(true, 500), true);
  assert.equal(hosted.retainSnapshot(true, 1999), true);
  assert.equal(hosted.retainSnapshot(true, 2000), false);
  assert.equal(hosted.retainSnapshot(false, 500), false);
  assert.equal(local.retainSnapshot(true, 500), false);
});

test('street routes reach every available door at each expansion without clipping', () => {
  let level = 0;
  const { width, height, start } = network.all.layout;
  const routes = new StreetRoutes(width, height, (x, y) => walkable(x, y, level));
  for (; level <= network.growth.length; level++) {
    routes.refresh();
    for (const door of network.at(level).layout.doors) {
      const points = routes.find(start, door);
      assert.ok(points?.length, door.id);
      assert.ok(atDoor(door.id, points.at(-1), level), door.id);
      assert.ok(points.every((point, index) => clearPath(points[index - 1] ?? start, point, level)), door.id);
    }
  }
});

test('routing does not jump a wall, but can use a newly available opening', () => {
  let opened = false;
  const stand = (x, y) => x >= 0 && x < 128 && y >= 0 && y < 96
    && (x < 60 || x >= 68 || (opened && y > 64 && y < 80));
  const routes = new StreetRoutes(128, 96, stand);
  const start = { x: 24, y: 24 }, end = { x: 104, y: 24 };
  assert.equal(routes.find(start, end), null);
  opened = true;
  routes.refresh();
  const around = routes.find(start, end);
  assert.deepEqual(around.at(-1), end);
  assert.ok(around.some(point => point.y > 64));
});

test('camera fits an expanded street and preserves a free cursor anchor across zoom', () => {
  const camera = new StreetCamera(1000, 1000);
  camera.measure(480, 360, 2);
  camera.moveTo(500, 500, 2);
  const atCursor = camera.screenToWorld(120, 90);
  camera.zoomAt(3, 120, 90, 0);
  camera.update(160, null, 0);
  assert.deepEqual(camera.screenToWorld(120, 90), atCursor);
  camera.pan(5000, 5000);
  assert.deepEqual(camera.worldToScreen(0, 0), { x: 0, y: 0 });
  camera.measureMap(2000, 1000);
  assert.equal(camera.fit, .24);
  assert.equal(camera.levels()[0], .24);
});

test('street daylight follows the local clock and eases between forced day and night', () => {
  const light = streetDaylight();
  assert.equal(light(0, 'day'), 0);
  assert.equal(light(100, 'night'), 0);
  assert.ok(Math.abs(light(666.4, 'night') - .24) < 1e-8);
  assert.equal(light(1300, 'night'), 1);
  assert.equal(light(1400, 'day'), 1);
  assert.equal(light(2600, 'day'), 0);
  const local = (h, m) => new Date(2026, 11, 2, h, m);
  assert.equal(streetDaylight()(0, 'auto', local(12, 0)), 0);
  assert.equal(streetDaylight()(0, 'auto', local(23, 55)), 1);
  assert.ok(Math.abs(streetDaylight()(0, 'auto', local(18, 36)) - .55) < 1e-8);
});
