import assert from 'node:assert/strict';
import test from 'node:test';
import { createNavigation, createWalker, ground, idleIntent } from './navigation.ts';
import { createViewport } from './viewport.ts';
import { daylight } from './motion-source.ts';

globalThis.window = {};
for (const name of ['layout', 'environment-layout', 'blocks-layout']) await import('./' + name + '.js');
const network = window.CircuitNetwork;
const navigationAt = level => {
  const { width, height, surfaces } = network.at(level).layout;
  return createNavigation(width, height, surfaces);
};

test('a straight segment cannot cross a gap or an excluded corner', () => {
  const road = ground([{ x: 0, y: 0, w: 16, h: 16 }, { x: 16, y: 16, w: 16, h: 16 }]);
  assert.equal(road.canTravel({ x: 8, y: 8 }, { x: 24, y: 24 }), true);
  const corners = ground([{ x: 16, y: 0, w: 16, h: 16 }, { x: 0, y: 16, w: 16, h: 16 }]);
  assert.equal(corners.canTravel({ x: 24, y: 8 }, { x: 8, y: 24 }), false);
  const gap = ground([{ x: 0, y: 0, w: 16, h: 16 }, { x: 16.1, y: 0, w: 16, h: 16 }]);
  assert.equal(gap.canTravel({ x: 8, y: 8 }, { x: 24, y: 8 }), false);
});

test('all 38, 41 and 45 doors have click routes on the actual unlocked ground', () => {
  for (const [level, count] of [38, 41, 45].entries()) {
    const { layout } = network.at(level), nav = navigationAt(level);
    assert.equal(layout.doors.length, count);
    for (const { id, x, y } of [...layout.doors, window.CircuitLandscape.overlook]) {
      const target = { x, y };
      const path = nav.route(layout.start, target);
      assert.deepEqual(path?.at(-1), target, id);
      const points = [layout.start, ...path];
      assert.ok(path.every((point, index) => nav.canTravel(points[index], point)), id);
    }
    for (const later of network.growth.slice(level)) {
      assert.equal(nav.route(layout.start, later.block.doors[0]), null);
    }
  }
});

test('keys override the active route, normalize speed and stop at the edge of the road', () => {
  const nav = navigationAt(0), walker = createWalker(network.layout.start, nav);
  assert.equal(walker.follow({ x: 500, y: 244 }, false), true);
  walker.update(.1, { dx: -1, dy: -1, run: false });
  assert.equal(walker.hasPath, false);
  assert.ok(Math.abs(Math.hypot(walker.frame.x - 44, walker.frame.y - 244) - 5.12) < 1e-8);
  for (let i = 0; i < 10; i++) walker.update(.1, { dx: 0, dy: -1, run: true });
  assert.ok(walker.frame.y >= 208 && walker.frame.y < 209);
  assert.equal(walker.frame.moving, false);
  assert.equal(walker.frame.dir, 'up');
  assert.equal(nav.contains(walker.frame), true);
});

test('revealing ground preserves an active route, but closing a route segment is rejected', () => {
  const initial = navigationAt(0), expanded = navigationAt(2);
  const walker = createWalker(network.layout.start, initial);
  const goal = { x: 600, y: 250 };
  assert.ok(walker.follow(goal, true));
  walker.update(.1, idleIntent);
  assert.equal(walker.frame.running, true);
  walker.setGround(expanded);
  assert.equal(walker.hasPath, true);
  assert.deepEqual(walker.remaining().at(-1), goal);
  for (let i = 0; i < 80; i++) walker.update(.1, idleIntent);
  assert.deepEqual({ x: walker.frame.x, y: walker.frame.y }, goal);
  assert.equal(walker.frame.moving, false);
  assert.ok(walker.follow(network.growth[1].block.doors[0], false));
  assert.equal(walker.routeFits(initial), false);

  const full = createNavigation(48, 16, [{ x: 0, y: 0, w: 48, h: 16 }]);
  const split = ground([{ x: 0, y: 0, w: 16, h: 16 }, { x: 32, y: 0, w: 16, h: 16 }]);
  const crossing = createWalker({ x: 8, y: 8 }, full);
  assert.ok(crossing.follow({ x: 40, y: 8 }, false));
  assert.equal(split.contains(crossing.remaining()[0]), true);
  assert.equal(crossing.routeFits(split), false);
});

test('zoom retains the pointer anchor away from map edges and is bounded by the map fit', () => {
  const view = createViewport(2000, 1000);
  view.resize(900, 600, 2, { x: 1000, y: 500, zoom: 2 });
  const before = view.world(300, 240);
  view.step(1, 300, 240, 0);
  view.tick(160, .1, null);
  assert.equal(view.zoom, 2.5);
  const after = view.world(300, 240);
  assert.ok(Math.hypot(before.x - after.x, before.y - after.y) < .3);
  view.zoomAt(.01, 450, 300, 160, false);
  assert.equal(view.zoom, .45);
  assert.deepEqual(view.world(450, 300), { x: 1000, y: 500 });
});

test('day and night use fixed endpoints with no jump on mid-transition reversal', () => {
  const light = daylight();
  assert.equal(light(0, 'night'), 1);
  assert.equal(light(10, 'day'), 1);
  const midpoint = light(610, 'day');
  assert.equal(midpoint, .5);
  assert.equal(light(610, 'night'), midpoint);
  assert.equal(light(1810, 'night'), 1);
  assert.equal(light(1810, 'day'), 1);
  assert.equal(light(3010, 'day'), 0);
});
