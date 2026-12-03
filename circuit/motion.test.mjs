import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { addresses, atDoor, clearPath, footprint, reachableStep, spawnFor, walkable } from './geometry.mjs';
import {
  CircuitMover,
  FOOTPRINT,
  RUN_PX,
  WALK_PX,
  canStand,
  facingWithHysteresis,
  nearestStandable,
  slideMove,
  smoothPath,
} from './motion-core.mjs';
import { createCircuit } from './service.mjs';

function makeTempDir(t) {
  const dir = mkdtempSync(join(resolve(tmpdir()), 'bitbuddies-circuit-motion-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

test('footprint walkability keeps all 38 doors and spawns valid while preventing wall clipping', () => {
  assert.deepEqual(footprint, FOOTPRINT);
  for (const addressId of addresses) {
    const spawn = spawnFor(addressId);
    assert.ok(walkable(spawn.x, spawn.y), `spawn for ${addressId} must be walkable`);
  }
  // West floor starts at x = 0. With rx = 5, x = 5 is flush inside and x = 4 clips the west edge.
  assert.ok(walkable(5, 244));
  assert.ok(!walkable(4, 244));
  // Open sidewalk right below every Rua-oficina building base (stonework ends at y = 191, walkable starts at y = 192).
  // With ry = 2.5, y = 194.5 is flush inside and y = 194 clips the building base.
  for (const x of [60, 115, 180, 220, 264, 305, 380, 480, 538, 590]) {
    assert.ok(walkable(x, 194.5), `open pavement below building base at x=${x} must be walkable`);
    assert.ok(!walkable(x, 194), `building base at x=${x}, y=194 must block`);
    assert.ok(!walkable(x, 188), `building facade at x=${x}, y=188 must block`);
  }
  // Open southern stone gaps between planters and foreground bench are walkable down to the bottom curb (y = 320),
  // while the planters and foreground bench remain blocked.
  for (const x of [200, 440, 555]) {
    assert.ok(walkable(x, 305), `open southern stone gap at x=${x} must be walkable`);
    assert.ok(walkable(x, 317), `open southern stone near curb at x=${x} must be walkable`);
    assert.ok(!walkable(x, 318), `southern curb at x=${x} must block`);
  }
  for (const [x, y, label] of [[50, 296, 'left planter'], [380, 296, 'middle planter'], [500, 296, 'foreground bench'], [600, 296, 'right planter']]) {
    assert.ok(!walkable(x, y), `${label} at (${x}, ${y}) must block`);
  }
  assert.ok(atDoor('home', { x: 115, y: 202 }));
});

test('diagonal wall sliding moves cleanly at full projected speed along the unobstructed axis', () => {
  // Position flush against north wall of west floor (y = 194.5) at x = 180.
  const startX = 180;
  const startY = 194.5;
  const dx = 4;
  const dy = -4;
  const moved = slideMove(startX, startY, dx, dy, walkable);
  assert.ok(Math.abs(moved.x - (startX + dx)) < 1e-6, 'should slide full projected dx along X');
  assert.ok(Math.abs(moved.y - startY) < 1e-6, 'should remain flush on Y');
  assert.equal(moved.blockedX, false);
  assert.equal(moved.blockedY, true);
  assert.ok(walkable(moved.x, moved.y));
});

test('cardinal corner nudging smoothly steers around a doorway edge instead of snagging', () => {
  // Rui doorway walk rect on south street is x in [499, 541), y in [444, 460); south floor starts at y = 456.
  // Stand at x = 501, y = 458.5: x - rx = 496 < 499, so moving straight up clips the left doorframe by 3px.
  let x = 501;
  let y = 458.5;
  assert.ok(walkable(x, y));
  assert.ok(!walkable(x, y - 2));

  for (let i = 0; i < 12; i++) {
    const moved = slideMove(x, y, 0, -1.6, walkable);
    x = moved.x;
    y = moved.y;
    assert.ok(walkable(x, y), `step ${i} must stay walkable`);
  }
  assert.ok(x >= 504, `expected corner nudge to steer right into doorway, got x=${x}`);
  assert.ok(y < 453, `expected avatar to enter doorway recess, got y=${y}`);
});

test('cardinal movement into the middle of a wide wall stops flush without oscillating', () => {
  let x = 180;
  let y = 198;
  for (let i = 0; i < 10; i++) {
    const moved = slideMove(x, y, 0, -2, walkable);
    x = moved.x;
    y = moved.y;
    assert.ok(walkable(x, y));
  }
  assert.equal(x, 180);
  assert.ok(y >= 194.5 && y <= 194.7, `expected flush stop near y=194.5, got y=${y}`);
});

test('CircuitMover accelerates crisply, normalizes diagonals, decelerates cleanly, and preserves facing hysteresis', () => {
  const mover = new CircuitMover(180, 244, walkable);
  mover.dir = 'down';

  // Pressing down + right while facing down keeps facing down (hysteresis).
  assert.equal(facingWithHysteresis(0.707, 0.707, 'down'), 'down');
  assert.equal(facingWithHysteresis(0.707, 0.707, 'right'), 'right');

  // Run diagonally for 100ms (past 70ms accel ramp).
  for (let i = 0; i < 6; i++) {
    mover.update(1 / 60, { dx: 1, dy: 1, run: true });
  }
  assert.equal(mover.dir, 'down');
  assert.equal(mover.moving, true);
  assert.equal(mover.running, true);
  const speed = Math.hypot(mover.vx, mover.vy);
  assert.ok(speed <= RUN_PX + 1e-6 && speed >= RUN_PX - 1, `expected normalized RUN_PX speed, got ${speed}`);

  // Release keys: decelerates cleanly to 0 within ~80ms without changing facing direction.
  for (let i = 0; i < 6; i++) {
    mover.update(1 / 60, { dx: 0, dy: 0, run: false });
  }
  assert.equal(mover.moving, false);
  assert.equal(mover.vx, 0);
  assert.equal(mover.vy, 0);
  assert.equal(mover.dir, 'down');

  // Walk speed check.
  for (let i = 0; i < 6; i++) {
    mover.update(1 / 60, { dx: 1, dy: 0, run: false });
  }
  assert.ok(Math.abs(mover.vx - WALK_PX) < 1e-3);
  assert.equal(mover.running, false);
});

test('a street route ends at the click and yields to the keyboard or a server correction', () => {
  const player = new CircuitMover(180, 244, walkable);
  const destination = { x: 200, y: 244 };
  const route = [{ x: 190, y: 244 }, destination];
  const idle = { dx: 0, dy: 0, run: false };
  player.follow(route, false);
  for (let frame = 0; frame < 60 && player.hasPath; frame++) player.update(1 / 60, idle);
  assert.equal(player.hasPath, false);
  assert.equal(player.moving, false);
  assert.ok(Math.hypot(player.x - destination.x, player.y - destination.y) < 1);

  player.follow(route, false);
  player.update(1 / 60, { dx: -1, dy: 0, run: false });
  assert.equal(player.hasPath, false);
  assert.ok(player.x < destination.x);

  player.follow(route, true);
  player.correct(180, 244, 'down');
  assert.deepEqual([player.x, player.y, player.dir, player.hasPath, player.moving], [180, 244, 'down', false, false]);
});

test('nearestStandable resolves clicks near walls and smoothPath string-pulls staircase waypoints', () => {
  // Click 10px into the north facade at (180, 182): should snap to nearest standable pixel near y = 194.5.
  const snapped = nearestStandable(180, 182, walkable, 48, 2);
  assert.ok(snapped, 'should find standable point near facade');
  assert.ok(walkable(snapped.x, snapped.y));
  assert.ok(Math.abs(snapped.x - 180) <= 2);
  assert.ok(snapped.y >= 194 && snapped.y <= 198);

  // Click far out in non-walkable void (> 48px away): should return null.
  assert.equal(nearestStandable(180, 100, walkable, 48, 2), null);

  // Staircase A* points across open west floor should string-pull to a single straight segment.
  const staircase = [
    { x: 100, y: 240 },
    { x: 116, y: 240 },
    { x: 116, y: 256 },
    { x: 132, y: 256 },
    { x: 132, y: 272 },
    { x: 200, y: 272 },
  ];
  const smoothed = smoothPath(staircase, walkable);
  assert.deepEqual(smoothed, [{ x: 200, y: 272 }]);

  // Path around the L-corner from west floor (600, 240) to south passage (712, 400) must keep an intermediate corner.
  const aroundCorner = [
    { x: 600, y: 240 },
    { x: 656, y: 240 },
    { x: 712, y: 240 },
    { x: 712, y: 320 },
    { x: 712, y: 400 },
  ];
  const smoothedCorner = smoothPath(aroundCorner, walkable);
  assert.ok(smoothedCorner.length >= 2 && smoothedCorner.length < aroundCorner.length);
  assert.deepEqual(smoothedCorner.at(-1), { x: 712, y: 400 });
  // Every consecutive segment of smoothedCorner must be footprint-clear.
  let prev = aroundCorner[0];
  for (const next of smoothedCorner) {
    assert.ok(clearPath(prev, next));
    prev = next;
  }
});

test('server accepts 90-degree corner turns between polls while strictly rejecting wall clipping and teleports', t => {
  // Corner turn into Rui doorway on south street: a = (497, 459) -> elbow (505, 459) -> b = (505, 450).
  // Straight chord clips the corner at (501, 454.5) where x - 5 = 496 < 499, so clearPath is false,
  // but reachableStep accepts the valid L-turn within budget (8 + 9 = 17px <= 24.2px).
  const a = { x: 497, y: 459 };
  const b = { x: 505, y: 450 };
  assert.ok(walkable(a.x, a.y) && walkable(b.x, b.y));
  assert.equal(clearPath(a, b), false);
  assert.equal(reachableStep(a, b, 24.2), true);

  // Exceeding Manhattan budget or clipping through a solid wall must still be rejected.
  assert.equal(reachableStep(a, b, 12), false);
  assert.equal(reachableStep({ x: 180, y: 196 }, { x: 180, y: 170 }, 32), false);

  // End-to-end parity: run CircuitMover along west street and turn north into home doorway,
  // polling createCircuit every 200ms — zero server corrections!
  const credentials = { a: randomBytes(32).toString('base64url') };
  let time = 0;
  const circuit = createCircuit({ credentials, ledgerPath: join(makeTempDir(t), 'addresses.json'), clock: () => time });
  const initial = circuit.frame('a', { v: 1 }).self.position;
  const mover = new CircuitMover(initial.x, initial.y, walkable);

  const poll = () => {
    time += 200;
    const res = circuit.frame('a', {
      v: 1,
      position: { x: mover.x, y: mover.y, dir: mover.dir, moving: mover.moving },
    });
    assert.equal(res.corrected, false, `unexpected rubber-band at (${mover.x.toFixed(2)}, ${mover.y.toFixed(2)})`);
  };

  // Run east toward home doorway (x = 115) while hugging north wall, then turn north into doorway.
  for (let p = 0; p < 5; p++) {
    for (let f = 0; f < 12; f++) mover.update(1 / 60, { dx: 1, dy: -1, run: true });
    poll();
  }
  for (let p = 0; p < 3; p++) {
    for (let f = 0; f < 12; f++) mover.update(1 / 60, { dx: 0, dy: -1, run: true });
    poll();
  }
  assert.ok(atDoor('home', { x: mover.x, y: mover.y }), `expected to reach home door, ended at (${mover.x}, ${mover.y})`);
});

test('canStand rejects non-finite coordinates and out-of-bounds positions', () => {
  const always = () => true;
  const bounds = { width: 100, height: 100 };
  assert.equal(canStand(NaN, 50, always, bounds), false);
  assert.equal(canStand(50, Infinity, always, bounds), false);
  assert.equal(canStand(4, 50, always, bounds), false);
  assert.equal(canStand(5, 50, always, bounds), true);
  assert.equal(canStand(95, 50, always, bounds), false);
  assert.equal(canStand(94.9, 50, always, bounds), true);
});

test('full 60fps simulation near buildings, corners, planters and poll jitter produces zero false rollbacks', t => {
  const credentials = { a: randomBytes(32).toString('base64url') };
  let serverTime = 0;
  const circuit = createCircuit({
    credentials,
    ledgerPath: join(makeTempDir(t), 'addresses.json'),
    clock: () => serverTime,
  });
  const initial = circuit.frame('a', { v: 1 }).self.position;
  const mover = new CircuitMover(initial.x, initial.y, walkable);

  // Realistic latency profile (ms) including sharp localhost/event-loop jitter spikes.
  const latencies = [5, 8, 80, 5, 6, 130, 5, 5, 190, 5, 7, 65, 5, 5, 250, 5, 10, 95, 5, 5];
  let latIndex = 0;
  let clientTime = 0;
  let nextPollAt = 200;
  let movementSinceSend = 0;
  let totalPolls = 0;

  const drive = (durationMs, intent) => {
    const endTime = clientTime + durationMs;
    while (clientTime < endTime - 1e-6) {
      const target = Math.min(endTime, nextPollAt);
      while (clientTime < target - 1e-6) {
        const dt = Math.min(1 / 60, (target - clientTime) / 1000);
        const movementDt = Math.min(dt, Math.max(0, 0.23 - movementSinceSend));
        movementSinceSend += movementDt;
        mover.update(movementDt, intent);
        assert.ok(walkable(mover.x, mover.y), `mover stepped off walkable surface at (${mover.x}, ${mover.y})`);
        clientTime += dt * 1000;
      }
      if (clientTime >= nextPollAt - 1e-6) {
        const sendTime = clientTime;
        const reqPos = { x: mover.x, y: mover.y, dir: mover.dir, moving: mover.moving };
        movementSinceSend = 0;
        const reqLat = latencies[latIndex++ % latencies.length];
        const resLat = 5;
        serverTime = sendTime + reqLat;
        const replyAt = serverTime + resLat;
        const res = circuit.frame('a', { v: 1, position: reqPos });
        totalPolls++;
        assert.equal(
          res.corrected,
          false,
          `unexpected rollback at poll ${totalPolls} pos=(${reqPos.x.toFixed(2)}, ${reqPos.y.toFixed(2)}) reqLat=${reqLat}ms`,
        );
        const delay = Math.max(80, 200 - (replyAt - sendTime));
        nextPollAt = replyAt + delay;
      }
    }
  };

  // 1. Run straight north into Rua-oficina building base (y = 194.5) and slide east all the way to the east tree.
  drive(700, { dx: 0, dy: -1, run: true });
  assert.ok(mover.y >= 194.5 && mover.y <= 194.8, `expected flush north wall contact, got y=${mover.y}`);
  drive(6400, { dx: 1, dy: -1, run: true });
  // 2. Slide SE around the east tree corner (x = 633, y = 208) into the passage, then reverse NW back along buildings.
  drive(1000, { dx: 1, dy: 1, run: true });
  drive(1000, { dx: -1, dy: -1, run: true });
  // 3. Stop, reverse west along building base, then head south to hug planters and bench.
  drive(300, { dx: 0, dy: 0, run: false });
  drive(2000, { dx: -1, dy: -1, run: true });
  drive(1200, { dx: 0, dy: 1, run: true });
  drive(1600, { dx: 1, dy: 1, run: true });
  drive(1600, { dx: -1, dy: 1, run: true });
  assert.ok(totalPolls >= 70, `expected >= 70 polls, ran ${totalPolls}`);

  // Anti-cheat: sustained speed-hack (>96 px/s) and wall-clipping must still be rejected.
  serverTime += 200;
  const teleport = circuit.frame('a', {
    v: 1,
    position: { x: mover.x, y: 170, dir: 'up', moving: true },
  });
  assert.equal(teleport.corrected, true);
});

test('reachableStep accepts diagonal corner slides while rejecting wall clipping and over-budget steps', () => {
  const cases = [
    [627, 203, 1, 1],
    [636, 214, -1, -1],
    [465, 291, 1, -1],
  ];
  for (const [x, y, dx, dy] of cases) {
    const mover = new CircuitMover(x, y, walkable);
    const len = Math.hypot(dx, dy);
    mover.vx = (dx / len) * RUN_PX;
    mover.vy = (dy / len) * RUN_PX;
    const prev = { x: mover.x, y: mover.y };
    for (let f = 0; f < 14; f++) mover.update(1 / 60, { dx, dy, run: true });
    const cur = { x: mover.x, y: mover.y };
    assert.equal(reachableStep(prev, cur, 24.2), true, `expected corner slide from (${x},${y}) to be accepted`);
  }
  // Jumping across a solid planter or exceeding budget must remain rejected.
  assert.equal(reachableStep({ x: 50, y: 285 }, { x: 50, y: 305 }, 32), false);
  assert.equal(reachableStep({ x: 180, y: 244 }, { x: 220, y: 244 }, 24.2), false);
});
