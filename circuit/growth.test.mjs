import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { addresses, atDoor, levelFor, walkable } from './geometry.mjs';
import { createCircuit } from './service.mjs';

globalThis.window = {};
for (const name of ['layout', 'environment-layout', 'blocks-layout', 'growth']) {
  await import('./scene/' + name + '.js');
}
const net = window.CircuitNetwork;
const growth = window.CircuitGrowth;
const { start, contains } = net.layout;

function paths(level) {
  const first = { x: 40, y: start.y + 4 }, key = ({ x, y }) => x + ',' + y;
  const queue = [first], seen = new Map([[key(first), null]]);
  for (const point of queue) {
    for (const [dx, dy] of [[16, 0], [0, 16], [-16, 0], [0, -16]]) {
      const next = { x: point.x + dx, y: point.y + dy };
      if (seen.has(key(next)) || !walkable(next.x, next.y, level)) continue;
      seen.set(key(next), point);
      queue.push(next);
    }
  }
  return predicate => {
    let point = queue.find(predicate);
    const route = [];
    while (point) { route.unshift(point); point = seen.get(key(point)); }
    return route;
  };
}

test('11 initial addresses grow to 100 reachable live doors without moving old lots', () => {
  const counts = [
    11, 15, 18, 21, 25, 28, 31, 35, 38,
    41, 45, 48, 52, 56, 60, 63, 67, 70, 74, 77, 81, 85, 89, 93, 96, 100,
  ];
  for (const [level, count] of counts.entries()) {
    const { layout } = net.at(level);
    assert.deepEqual(layout.doors.map(door => door.id), addresses.slice(0, count));
    const path = paths(level);
    for (const door of layout.doors) {
      assert.ok(path(point => atDoor(door.id, point, level)).length, door.id);
    }
    const next = net.growth[level];
    if (!next) continue;
    for (const door of next.block.doors) {
      assert.equal(walkable(door.x, door.y, level), false);
      assert.equal(levelFor([door.id]), level + 1);
    }
    const delta = next.direction === 'east' ? [10, 0]
      : next.direction === 'west' ? [-10, 0]
      : next.direction === 'north' ? [0, -10] : [0, 10];
    const { x, y } = next.port;
    assert.ok(walkable(x - delta[0], y - delta[1], level));
    assert.ok(walkable(x + delta[0], y + delta[1], level + 1));
  }
  assert.equal(net.layout.width, 1696);
  assert.equal(net.all.layout.width, 4384);
});

test('the 12th assignment opens its block on the server and stays open after a restart', t => {
  const root = mkdtempSync(join(tmpdir(), 'bitbuddies-circuit-growth-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const ids = Array.from({ length: 12 }, (_, i) => 'office-' + i);
  const credentials = Object.fromEntries(ids.map(id => [id, randomBytes(32).toString('base64url')]));
  let now = 0;
  const options = { credentials, ledgerPath: join(root, 'ledger.json'), clock: () => now };
  let server = createCircuit(options);
  const view = id => server.frame(id, { v: 1 });
  const move = point => {
    now += 250;
    return server.frame(ids[0], { v: 1, position: { ...point, dir: 'right', moving: true } });
  };
  for (const id of ids.slice(0, 11)) view(id);
  assert.equal(levelFor(view(ids[0]).offices.map(row => row.addressId)), 0);
  const { x, y } = net.growth[0].port;
  const route = paths(0)(p => Math.abs(p.x - x) <= 8 && Math.abs(p.y - (y + 16)) <= 8);
  assert.ok(route.length);
  for (const point of route) assert.equal(move(point).corrected, false);
  const across = { x, y: y - 8 };
  assert.equal(move(across).corrected, true);
  assert.equal(view(ids.at(-1)).self.addressId, 'd1');
  assert.equal(move(across).corrected, false);
  assert.equal(view(ids[0]).self.addressId, 'home');
  server = createCircuit(options);
  const restarted = view(ids[0]);
  assert.equal(restarted.self.addressId, 'home');
  assert.equal(levelFor(restarted.offices.map(row => row.addressId)), 1);
  assert.equal(restarted.peers.length, 0);
});

test('R09 reveals the seam, advances the paving and staggers the facades in all directions', () => {
  for (const event of net.growth) {
    const initial = growth.sample(event, 125);
    assert.ok(initial.signal > .9);
    assert.deepEqual(growth.roadMask(event, initial), []);
    const half = growth.sample(event, 600);
    const covers = (x, y) => growth.roadMask(event, half).some(rect => contains(rect, x, y));
    assert.ok(covers(event.port.x, event.port.y) || covers(event.port.x - 1, event.port.y) || covers(event.port.x, event.port.y - 1));
    const { ox, oy, width, height } = event.block;
    const far = event.direction === 'east' ? [ox + width - 8, event.port.y]
      : event.direction === 'west' ? [ox + 8, event.port.y]
      : event.direction === 'north' ? [event.port.x, oy + 8]
      : [event.port.x, oy + height - 8];
    assert.equal(covers(...far), false);
    const fronts = growth.sample(event, 950).offices;
    assert.ok(fronts.some(p => p > 0) && fronts.some(p => p < 1));
    assert.ok(growth.sample(event, growth.duration).offices.every(p => p === 1));
  }
});

test('existing blocks do not replay, and new successive blocks commit one at a time', () => {
  const reveal = growth.create();
  reveal.sync(2, false);
  assert.equal(reveal.state().level, 2);
  assert.equal(reveal.state().animating, false);
  reveal.sync(4, true);
  reveal.tick(growth.duration - 1);
  reveal.sync(4, true);
  assert.equal(reveal.state().level, 2);
  assert.equal(reveal.state().step, 3);
  reveal.tick(1);
  assert.equal(reveal.state().level, 3);
  assert.equal(reveal.state().step, 4);
  reveal.tick(growth.duration);
  assert.equal(reveal.state().level, 4);
  assert.equal(reveal.state().animating, false);
  reveal.sync(4, true);
  reveal.tick(growth.tail);
  assert.equal(reveal.state().step, 0);
});
