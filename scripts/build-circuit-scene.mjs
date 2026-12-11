import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const repo = fileURLToPath(new URL('../', import.meta.url));
const scene = join(repo, 'circuit/scene');
const legacy = /\/(?:art\/character\/(?:human-render|hair|character-compositor)|shared\/world\/appearance-flat|world\/(?:camera|modal-open|city\/[^/]+|path\/(?:grid|astar)|render\/daylight))\.ts$/;

export async function buildCircuitScript(entry, { format = 'iife', stylesheet = false } = {}) {
  const result = await build({
    configFile: false, root: repo, publicDir: false, logLevel: 'error',
    ...(stylesheet && { resolve: { alias: [{ find: /^\.\/locales\/all$/, replacement: join(repo, 'shared/locales/none.ts') }] } }),
    build: {
      write: false,
      lib: { entry, name: 'CircuitScript', formats: [format], ...(stylesheet && { cssFileName: 'wardrobe' }) },
    },
  });
  const output = [result].flat().flatMap(bundle => bundle.output);
  const chunks = output.filter(item => item.type === 'chunk');
  assert.equal(chunks.length, 1, 'Expected one self-contained Circuit script');
  const css = output.filter(item => item.type === 'asset');
  assert.equal(css.length, stylesheet ? 1 : 0, 'Unexpected Circuit stylesheet output');
  if (stylesheet) assert.equal(css[0].fileName, 'wardrobe.css');
  const [chunk] = chunks;
  assert.equal(chunk.type, 'chunk');
  assert.deepEqual([...chunk.imports, ...chunk.dynamicImports], [], 'Unexpected import in a Circuit script');
  const paths = Object.keys(chunk.modules).map(path => path.replaceAll('\\', '/'));
  assert.deepEqual(paths.filter(path => legacy.test(path)), [], 'Legacy runtime code in Circuit');
  return {
    code: '// Generated from Circuit TypeScript. Run node scripts/build-circuit-scene.mjs.\n' + chunk.code,
    stylesheet: css[0]?.source,
    modules: paths.map(path => relative(repo, path).split(sep).join('/')).sort(),
  };
}

export async function writeCircuitScene(output, check = false) {
  return Promise.all(['actors', 'motion', 'wardrobe'].map(async name => {
    const result = await buildCircuitScript(join(scene, name + '-source.ts'), { stylesheet: name === 'wardrobe' });
    for (const [extension, content] of [['js', result.code], ['css', result.stylesheet]]) {
      if (content === undefined) continue;
      const file = join(output, name + '.' + extension);
      if (check) assert.equal(readFileSync(file, 'utf8'), content, file + ' is stale');
      else writeFileSync(file, content);
    }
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
