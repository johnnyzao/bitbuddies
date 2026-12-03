const test = require('node:test');
const assert = require('node:assert/strict');
const model = require('./motion-model.js');
const { timing, frameAt, scrollGeometry, dragPosition, studies } = model.frameAt ? model : globalThis.BitBuddiesMotionStudy;

test('thumb geometry maps viewport and scroll range without a tween', () => {
  const halfway = scrollGeometry(200, 600, 188, 200);
  assert.equal(halfway.fraction, .5);
  assert.equal(halfway.top, halfway.travel / 2);
  assert.equal(dragPosition(200, halfway.top, halfway), 400);
  assert.equal(dragPosition(200, -2 * halfway.top, halfway), 0);
  assert.equal(scrollGeometry(300, 240, 280, 0).range, 0);
  assert.equal(scrollGeometry(200, 2000, 100, 0).height, 28);
  assert.equal(scrollGeometry(200, 2000, 18, 0).height, 18);
});

test('grip compression never alters scroll position', () => {
  const moving = frameAt('scroll', 410);
  assert.equal(moving.position, .4);
  assert.equal(moving.face, .8);
  assert.equal(frameAt('scroll', 1000).face, 1);
  assert.equal(frameAt('scroll', 680).position, frameAt('scroll', 1000).position);
  assert.equal(frameAt('scroll', 0).position, 0);
});

test('menu returns to its origin on seek and selection does not wait for the exit', () => {
  const initial = frameAt('menu', 0);
  assert.equal(initial.show, false);
  const entering = frameAt('menu', 170);
  assert.equal(entering.show, true);
  assert(entering.pose.opacity > 0 && entering.pose.opacity < 1);
  assert.equal(frameAt('menu', 580).chosen, true);
  assert.equal(frameAt('menu', 580).show, true);
  assert.equal(frameAt('menu', 580 + timing.menuOut).show, false);
  assert.deepEqual(frameAt('menu', 0), initial);
});

test('button and toggle show their confirmed state before the animation settles', () => {
  assert.equal(frameAt('press', 200).down, 2);
  assert.equal(frameAt('press', 200).read, false);
  assert.equal(frameAt('press', 255).read, true);
  assert.equal(frameAt('press', 255).down, 2);
  assert.equal(frameAt('press', 440).pinned, true);
  assert.equal(frameAt('press', 440).pinPosition, 0);
  assert.equal(frameAt('press', studies.press.duration).pinPosition, 1);
  assert.equal(frameAt('press', 0).pinned, false);
});
