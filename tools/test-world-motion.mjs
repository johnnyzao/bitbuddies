import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentMotion, coffeeApproach, facing, followPath, walkDirect, walkGrid, walkSpeed } from '../bitbuddies-frontend/office-world/motion.js';

const geometry = JSON.parse(readFileSync(new URL('../bitbuddies-backend/src/assets/bitbuddies-world-geometry.json', import.meta.url)));
const office = walkGrid({ ...geometry, ...geometry.office });
const north = facing(0, -1);

test('holding a direction stops at the building, and changing direction keeps the same position', () => {
  const street = walkGrid({ ...geometry, ...geometry.street });
  let at = geometry.street.spawn;
  for (let frame = 0; frame < 90; frame++) at = walkDirect(street, at, 0, -1, walkSpeed / 60);
  assert.ok(at[1] < geometry.street.spawn[1] - 20);
  assert.ok(street.free(at));
  assert.equal(street.free([at[0], at[1] - walkSpeed / 60]), false);
  const turn = walkDirect(street, at, 1, 0, walkSpeed / 60);
  assert.ok(turn[0] > at[0]);
  assert.equal(turn[1], at[1]);
});

test('winding paths preserve stride and stay on free cells', () => {
  const actor = { at: geometry.office.spawn, direction: north, stride: 0 };
  const end = [420, 150];
  const trail = office.route(actor.at, end);
  assert.ok(trail && trail.length > 20);
  let previous = actor.stride;
  while (trail.length) {
    followPath(actor, trail, 1.7);
    assert.ok(office.free(actor.at));
    assert.ok(actor.stride > previous);
    previous = actor.stride;
  }
  assert.deepEqual(actor.at, end);
});

test('live snapshots preserve a walking agent, and work brings it back to a valid desk', () => {
  const actors = agentMotion(office);
  const session = { key: 'session-1', project: 'BitBuddies', status: 'idle', home: [449, 95], homeDirection: north };
  const [agent] = actors.sync([session], 0);
  assert.ok(office.free(agent.home));
  assert.notDeepEqual(agent.home, session.home);
  actors.update(1500, 16);
  for (let now = 1516; now < 2200; now += 16) actors.update(now, 16);
  assert.notDeepEqual(agent.at, agent.home);
  const at = agent.at;
  const [updated] = actors.sync([session], 2200);
  assert.strictEqual(updated, agent);
  assert.deepEqual(updated.at, at);
  actors.sync([{ ...session, status: 'working' }], 2300);
  assert.ok(agent.steps.length);
  for (let now = 2320; now < 10_000 && agent.steps.length; now += 20) actors.update(now, 20);
  assert.deepEqual(agent.at, agent.home);
  assert.equal(agent.steps.length, 0);
  actors.sync([], 10_000, geometry.office.exit, new Set(['BitBuddies']));
  assert.equal(agent.status, 'departing');
  assert.ok(agent.steps.length);
  for (let now = 10_016; now < 20_000 && !agent.hidden; now += 16) actors.update(now, 16);
  assert.ok(agent.hidden);
  assert.deepEqual(agent.at, geometry.office.exit);
});

test('an idle agent reaches the coffee machine and releases it on a new turn', () => {
  const actors = agentMotion(office);
  const session = { key: 'c', project: 'BitBuddies', status: 'idle', home: [123, 129], homeDirection: north };
  const [agent] = actors.sync([session], 0);
  for (let now = 100; now < 20_000 && !(agent.goal?.activity === 'coffee' && !agent.steps.length); now += 100) {
    actors.update(now, 100);
  }
  assert.equal(agent.goal?.activity, 'coffee');
  assert.deepEqual(agent.at, office.nearest(coffeeApproach));
  actors.sync([{ ...session, status: 'working' }], 20_000);
  assert.equal(agent.goal, null);
  for (let now = 20_016; now < 30_000 && agent.steps.length; now += 16) actors.update(now, 16);
  assert.deepEqual(agent.at, agent.home);
});
