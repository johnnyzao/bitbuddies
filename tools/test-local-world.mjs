import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

test('preserves cast customisation and ignores old robot assignments', async t => {
  const vite = await createServer({
    configFile: fileURLToPath(new URL('../bitbuddies-frontend/vite.config.ts', import.meta.url)),
    server: { middlewareMode: true, watch: null },
  });
  t.after(() => vite.close());
  const { createCast } = await vite.ssrLoadModule('/office-world/cast.js');
  const { robotFrameCount, robotFrameDuration, robotIndex } = await vite.ssrLoadModule('/src/art/bitbuddies-characters.ts');
  assert.ok(robotIndex('lume') >= 0);
  assert.equal(robotFrameCount('walk'), 8);
  assert.ok(robotFrameDuration('drink') > 0);
  const data = new Map();
  globalThis.localStorage = { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) };
  const session = { id: 'codex:example', parent: null, robot: 'lume' };
  const cast = createCast();
  cast.useDirectory({ [session.id]: { name: 'Bianca', look: 'f', seed: 42, parts: { eyes: '#142330' } } });
  cast.sync([session]);
  const person = cast.person(session);
  assert.equal(person.name, 'Bianca');
  assert.equal(person.appearance.eyes, '#142330');
  assert.equal(person.seed, 42);
  assert.equal(person.robot, undefined);
  cast.sync([session]);
  assert.strictEqual(cast.person(session), person);
  cast.useDirectory({});
  cast.sync([session]);
  assert.equal(cast.person(session).appearance.robot, undefined);
  assert.equal(cast.person(session).id, 'humano-bitbuddies');
});
