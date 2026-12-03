import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const repo = fileURLToPath(new URL('../', import.meta.url));
const scene = join(repo, 'circuit/scene');
const legacy = /\/(?:art\/character\/(?:human-render|hair|character-compositor)|shared\/world\/appearance-flat|world\/(?:camera|modal-open|city\/[^/]+|path\/(?:grid|astar)|render\/daylight))\.ts$/;

export async function buildCircuitScript(entry, { format = 'iife' } = {}) {
  const result = await build({
    configFile: false, root: repo, publicDir: false, logLevel: 'error',
    build: {
      write: false,
      lib: { entry, name: 'CircuitScript', formats: [format] },
    },
  });
  const chunks = [result].flat().flatMap(bundle => bundle.output);
  assert.equal(chunks.length, 1, 'Expected one self-contained Circuit script');
  const [chunk] = chunks;
  assert.equal(chunk.type, 'chunk');
  assert.deepEqual([...chunk.imports, ...chunk.dynamicImports], [], 'Unexpected import in a Circuit script');
  const paths = Object.keys(chunk.modules).map(path => path.replaceAll('\\', '/'));
  assert.deepEqual(paths.filter(path => legacy.test(path)), [], 'Legacy runtime code in Circuit');
  return {
    code: '// Generated from Circuit TypeScript. Run node scripts/build-circuit-scene.mjs.\n' + chunk.code,
    modules: paths.map(path => relative(repo, path).split(sep).join('/')).sort(),
  };
}

export async function writeCircuitScene(output, check = false) {
  return Promise.all(['actors', 'motion'].map(async name => {
    const result = await buildCircuitScript(join(scene, name + '-source.ts'));
    const file = join(output, name + '.js');
    if (check) assert.equal(readFileSync(file, 'utf8'), result.code, file + ' is stale');
    else writeFileSync(file, result.code);
    return [name, result.modules];
  }));
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const modules = await writeCircuitScene(scene, check);
  if (check) {
    const integrated = join(repo, 'bitbuddies-frontend/src/ui/circuit-view.ts');
    const result = await buildCircuitScript(integrated, { format: 'es' });
    assert.deepEqual(result.modules.filter(id => id.startsWith('bitbuddies-frontend/src/ui/') && !id.endsWith('/circuit-view.ts')), [],
      'The integrated street must receive office settings from its host');
    modules.push(['integrated', result.modules]);
  }
  console.log(Object.fromEntries(modules));
}
