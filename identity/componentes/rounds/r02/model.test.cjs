const test = require('node:test');
const assert = require('node:assert/strict');
const model = require('./model.js');
const { timing, validCode, filterProjects, durationOf, frameAt, createRequester } = model.frameAt ? model : globalThis.BitBuddiesSearchStudy;

const initial = { outcome: 'success', indicator: 'skeleton', latency: 480 };

test('filter respects the native selection and ignores accents', () => {
  const project = { name: 'Arquivo das Marés', state: 'active', detail: 'BB-042' };
  assert.deepEqual(filterProjects([project], ' mares ', 'active'), [project]);
  assert.deepEqual(filterProjects([project], '042', 'all'), [project]);
  assert.deepEqual(filterProjects([project], 'mares', 'review'), []);
  assert(validCode(' bb-042 '));
  assert(!validCode('BB-42'));
  assert(!validCode('AA-042'));
});

test('both indicators share the grace window and the response instant', () => {
  const skeleton = frameAt(initial, timing.grace);
  const spinner = frameAt({ ...initial, indicator: 'spinner' }, timing.grace);
  assert.equal(frameAt(initial, timing.grace - 1).stage, 'waiting');
  assert.equal(skeleton.stage, 'skeleton');
  assert.equal(spinner.stage, 'spinner');
  assert.equal(frameAt(initial, initial.latency).stage, 'result');
  assert.equal(frameAt({ ...initial, indicator: 'spinner' }, initial.latency).stage, 'result');
  assert.equal(frameAt(initial, durationOf(initial)).alpha, 1);
});

test('immediate, empty and failed responses do not continue the waiting indicator', () => {
  assert.equal(frameAt({ ...initial, latency: 0 }, 0).stage, 'result');
  for (const outcome of ['empty', 'error']) {
    const config = { ...initial, outcome };
    assert.equal(frameAt(config, config.latency - 1).stage, 'skeleton');
    assert.equal(frameAt(config, config.latency).stage, 'message');
    assert.deepEqual(frameAt(config, 0), { phase: 'start', stage: 'waiting' });
  }
});

const harness = () => {
  const timers = new Map();
  let id = 0;
  const clock = {
    setTimeout(fn, ms) { timers.set(++id, { fn, ms }); return id; },
    clearTimeout(id) { timers.delete(id); },
  };
  const events = [];
  const hooks = { pending: () => events.push('pending'), indicator: ({ indicator }) => events.push(indicator), result: ({ outcome }) => events.push(outcome) };
  return { timers, events, hooks, requester: createRequester(clock) };
};

test('the requester shows feedback only past the grace window and resolves on the actual deadline', () => {
  const { requester, hooks, timers, events } = harness();
  requester.start(initial, hooks);
  const jobs = [...timers.values()];
  assert.deepEqual(jobs.map((job) => job.ms), [120, 480]);
  jobs[0].fn(); jobs[1].fn();
  assert.deepEqual(events, ['pending', 'skeleton', 'success']);
  assert.equal(timers.size, 0);
  requester.start({ ...initial, latency: 0 }, hooks);
  assert.deepEqual(events.slice(-1), ['success']);
  assert.equal(timers.size, 0);
});

test('late work cannot overwrite a newer response', () => {
  const { requester, hooks, timers, events } = harness();
  requester.start({ ...initial, outcome: 'error' }, hooks);
  const superseded = [...timers.values()];
  requester.start({ ...initial, latency: 0 }, hooks);
  superseded.forEach(({ fn }) => fn());
  assert.deepEqual(events, ['pending', 'success']);
  assert.equal(timers.size, 0);
});
