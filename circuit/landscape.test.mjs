import assert from 'node:assert/strict';
import test from 'node:test';
import { walkable } from './geometry.mjs';

globalThis.window = {};
for (const name of ['layout', 'environment-layout', 'blocks-layout', 'landscape-art', 'ambience']) {
  await import('./scene/' + name + '.js');
}
const { CircuitLandscape: landscape, CircuitNetwork: net, CircuitLandscapeArt: art, CircuitAmbience: ambience } = window;

function raster(mode, area) {
  const { x, y, w, h } = area;
  const pixels = new Uint32Array(w * h);
  art.ground({
    fillRect(rx, ry, rw, rh) {
      const left = Math.max(x, rx), right = Math.min(x+w, rx+rw);
      if (right <= left) return;
      const color = parseInt(this.fillStyle.slice(1), 16);
      for (let row = Math.max(y, ry); row < Math.min(y+h, ry+rh); row++) {
        pixels.fill(color, (row-y)*w+left-x, (row-y)*w+right-x);
      }
    },
  }, mode, area);
  return pixels;
}

test('panoramic riverbanks and groves line up where independently cached terrain tiles meet', () => {
  for (const [mode, x] of [['day', -512], ['night', 1536]]) {
    const area = { x, y: 384, w: 1024, h: 768 };
    const panorama = raster(mode, area);
    assert.ok(new Set(panorama).size > 14);
    for (const dx of [0, 512]) for (const dy of [0, 384]) {
      const tile = raster(mode, { x: x+dx, y: area.y+dy, w: 512, h: 384 });
      for (let row = 0; row < 384; row++) {
        const start = (dy+row)*area.w+dx;
        const source = tile.subarray(row*512, (row+1)*512);
        assert.ok(source.every((color, i) => color === panorama[start+i]), `${mode} tile ${dx},${dy} row ${row}`);
      }
    }
  }
});

test('ripples continue past the old map edge and do not reset when the camera changes', () => {
  const time = 9750, search = [-400, 2200];
  const broad = ambience.ripplesAt(time, ...search);
  for (const [left, right] of [[-400, -1], [1696, 2199]]) {
    const visible = ambience.ripplesAt(time, left, right);
    assert.ok(visible.length > 5);
    assert.deepEqual(visible, broad.filter(ripple => ripple.x >= left && ripple.x <= right));
    for (const { x, y } of visible) {
      const { top, bottom } = landscape.riverAt(x);
      assert.ok(y > top && y < bottom);
      assert.equal(walkable(x, y), false);
    }
  }
  assert.equal(net.layout.doors.length, 11);
  assert.equal(net.all.layout.doors.length, 100);
});
