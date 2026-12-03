import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { drawReturnOffice, FOOT_Y, RETURN_HEIGHT, RETURN_POSES, RETURN_WIDTH } from './scene/return-office.js';

function raster(frame, night) {
  const pixels = Array.from({ length: RETURN_HEIGHT }, () => Array(RETURN_WIDTH).fill(null));
  const calls = [];
  const ctx = {
    fillRect(x, y, w, h) {
      assert.match(this.fillStyle, /^#[0-9a-f]{6}$/u);
      assert.ok([x, y, w, h].every(Number.isInteger));
      assert.ok(x >= 0 && y >= 0 && x + w <= RETURN_WIDTH && y + h <= RETURN_HEIGHT);
      for (let row = y; row < y + h; row++) pixels[row].fill(this.fillStyle, x, x + w);
    },
    drawImage(...args) { calls.push(args); },
  };
  const seal = {};
  drawReturnOffice(ctx, seal, frame, night);
  assert.deepEqual(calls, [[seal, 6, 8]]);
  assert.equal(ctx.imageSmoothingEnabled, false);
  return pixels;
}

test('all walk poses make progress and keep a shoe in contact with the same ground row', () => {
  for (const night of [false, true]) {
    let previous;
    for (const [index, pose] of RETURN_POSES.entries()) {
      const pixels = raster(index, night);
      assert.ok(pixels[FOOT_Y].slice(pose.x - 7, pose.x + 8).includes('#10191d'));
      assert.ok(!pixels[FOOT_Y + 1].slice(pose.x - 7, pose.x + 8).includes('#10191d'));
      assert.equal(pixels[5][4], index === RETURN_POSES.length - 1 ? '#a9e9e9' : night ? '#687e9a' : '#8fa7b4');
      if (previous) assert.ok(pose.x < previous.x);
      previous = pose;
    }
  }
});

test('all account views retain the same native return link and sanctioned 01 mark', () => {
  const read = path => readFileSync(new URL(path, import.meta.url));
  for (const page of ['login', 'register', 'google']) {
    const html = read(`./scene/${page}/index.html`).toString('utf8');
    assert.match(html, /<a class="account-office-link" href="\/">\s*<span[^>]*aria-hidden="true"><canvas width="64" height="36"><\/canvas><\/span>\s*<span>Voltar ao escritório<\/span>/u);
    assert.match(html, /<script type="module" src="..\/return-office.js"><\/script>/u);
  }
  assert.deepEqual(read('./scene/assets/return-office-01.png'), read('../identity/assets/brand/bitbuddies/icon-16.png'));
});
