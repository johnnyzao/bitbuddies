import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createContext, runInContext } from 'node:vm';

test('all 100 nameplates anchor to their entrances, not to the roof or main frontage', () => {
  const context = createContext({ window: {} });
  for (const file of ['layout', 'environment-layout', 'blocks-layout', 'blocks-art']) {
    const url = new URL('./scene/' + file + '.js', import.meta.url);
    runInContext(readFileSync(url, 'utf8'), context, { filename: file + '.js' });
  }
  const { CircuitNetwork, CircuitBlockArt } = context.window;
  const { blocks, layout } = CircuitNetwork.all;
  const modular = new Map(blocks.flatMap(block => block.buildings.map((building, index) =>
    [building.id, CircuitBlockArt.doorSignAnchor(block, index)])));
  const points = new Map(layout.doors.map(door => [door.id, door.nameplate ?? modular.get(door.id)]));
  assert.equal(points.size, 100);
  for (const door of layout.doors) {
    const point = points.get(door.id);
    assert.ok(point && Math.abs(point.x - door.x) <= .5 && point.y < door.y && door.y - point.y < 80, door.id);
  }
  for (const [id, expected] of [['home', [115, 146]], ['lia', [264, 146]], ['noa', [538, 143]], ['rui', [520, 382]], ['a1', [968.5, 427]]]) {
    const { x, y } = points.get(id);
    assert.deepEqual([x, y], expected, id);
  }
});
