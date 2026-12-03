const { before, test } = require('node:test');
const assert = require('node:assert/strict');
let model;
before(async () => {
  await import('./model.js');
  model = globalThis.BitBuddiesControlsStudy;
});

test('one choice can wrap in both directions', () => {
  assert.equal(model.nextChoice(0, 3, -1), 2);
  assert.equal(model.nextChoice(2, 3, 1), 0);
});

test('a range renders linear values and replay seconds have a clock format', () => {
  assert.equal(model.fraction(35, 100), .35);
  assert.equal(model.fraction(120, 120), 1);
  assert.equal(model.fraction(4, 0), 0);
  assert.equal(model.clock(65), '01:05');
});

test('progress reports completed tasks and distinguishes empty from complete', () => {
  assert.deepEqual(model.taskState(3, 5), { done: 3, total: 5, value: .6, state: 'working' });
  assert.deepEqual(model.taskState(9, 5), { done: 5, total: 5, value: 1, state: 'complete' });
  assert.deepEqual(model.taskState(0, 0), { done: 0, total: 0, value: 0, state: 'empty' });
});

test('a selected option commits before its decorative plate arrives', () => {
  const { frameAt, steps } = model;
  assert.equal(frameAt('segment', 0).active, 0);
  assert.equal(frameAt('segment', steps.segment.phases[1]).active, 1);
  assert.equal(frameAt('segment', steps.segment.phases[1]).plate, 0);
  assert.equal(frameAt('segment', steps.segment.phases[2]).plate, 1);
});

test('a slider settles its readout without moving the committed thumb', () => {
  const { frameAt, steps, timing } = model;
  const commit = steps.slider.phases[2];
  assert.equal(frameAt('slider', commit).value, 80);
  assert.equal(frameAt('slider', commit + timing.commit / 2).value, 80);
  assert.ok(frameAt('slider', commit + timing.commit / 2).scale > 1);
  assert.equal(frameAt('slider', steps.slider.length).scale, 1);
});

test('progress changes only on confirmation and the timeline is reversible', () => {
  const { frameAt, steps } = model;
  const initial = frameAt('progress', 0);
  const confirmed = frameAt('progress', steps.progress.phases[1]);
  assert.deepEqual([initial.done, initial.fill], [3, .6]);
  assert.deepEqual([confirmed.done, confirmed.fill], [4, .6]);
  assert.equal(frameAt('progress', steps.progress.length).fill, .8);
  assert.deepEqual(frameAt('progress', 0), initial);
});
