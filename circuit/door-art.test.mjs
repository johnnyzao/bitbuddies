import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createContext, runInContext } from 'node:vm';

const makeCanvas = () => ({ getContext: () => ({ fillRect() {}, translate() {}, drawImage() {}, save() {}, restore() {} }) });
const vm = createContext({ window: {}, document: { createElement: makeCanvas } });
for (const name of ['map-art', 'layout', 'environment-layout', 'blocks-layout', 'blocks-art', 'hinged-door', 'door-art']) {
  runInContext(readFileSync(new URL(`./scene/${name}.js`, import.meta.url), 'utf8'), vm, { filename: `${name}.js` });
}
const { CircuitDoorArt: art, CircuitNetwork: network } = vm.window;
const recorder = () => ({ rects: [], images: [], fillRect(...v) { this.rects.push(v); }, drawImage(...v) { this.images.push(v); } });

test('all 100 addresses preserve their aperture and choose an art mechanism independently of access', () => {
  const counts = {};
  for (const door of network.all.layout.doors) {
    const e = art.geometry(door.id);
    assert.ok(e && Math.abs(e.x + (e.w - 1) / 2 - door.x) <= 1, door.id);
    assert.ok(e.y < e.bottom && e.bottom <= e.sill && e.sill <= door.y, door.id);
    assert.equal(art.duration(door.id), e.type === 'shutter' ? 650 : 364, door.id);
    counts[e.type] = (counts[e.type] ?? 0) + 1;
  }
  assert.equal(Object.values(counts).reduce((a, b) => a + b, 0), 100);
  for (const kind of ['original', 'teal', 'shutter', 'wood', 'steel']) {
    assert.ok(counts[kind] > 0, kind);
  }
});

test('animated shutters lift the original slats inside the exact opening', () => {
  for (const door of network.all.layout.doors) {
    const e = art.geometry(door.id);
    if (e.type !== 'shutter') continue;
    // The test observes the crop of the cached leaf sprite, not the outdoor drawing.
    const source = vm.window.CircuitBlockArt.draw, west = vm.window.CircuitMap.draw;
    try {
      vm.window.CircuitBlockArt.draw = vm.window.CircuitMap.draw = () => {};
      let priorLift = 0;
      for (const age of [85,180,285,390,510,650]) {
        const g = recorder(); art.draw(g, door.id, 'night', age);
        const [[, sx, lift, sw, sh, dx, dy, dw, dh]] = g.images;
        assert.ok(lift > priorLift, door.id); priorLift = lift;
        assert.deepEqual([sx, sw, sh, dx, dy, dw, dh], [0, e.w, e.bottom - e.y - lift, e.x, e.y, e.w, e.bottom - e.y - lift]);
        assert.ok(g.rects.every(([x,y,w,h]) => x >= e.x && x+w <= e.x+e.w && y >= e.y && y+h <= e.bottom));
      }
    } finally { vm.window.CircuitBlockArt.draw = source; vm.window.CircuitMap.draw = west; }
  }
});

test('the rebuilt Lia leaf is frontal at rest and foreshortens on the right hinge', () => {
  const e = art.geometry('lia');
  const rest = recorder(); art.drawRest(rest, 'lia', 'day');
  assert.deepEqual(rest.images[0].slice(1), [e.x,e.y]);
  const open = recorder(); art.draw(open, 'lia', 'day', art.duration('lia'));
  const [[, , , , , hx, hy, , hh], ...remaining] = open.images;
  assert.deepEqual([hx,hy,hh],[e.x+e.w-1,e.y,e.bottom-e.y]);
  const [, , , , , dx, dy, , dh] = remaining.at(-1);
  assert.ok(dx > e.x && dy > e.y && dy+dh < e.bottom);
});
