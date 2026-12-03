import { readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, resolve, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const directory = fileURLToPath(new URL('.', import.meta.url));
const args = process.argv.slice(2);
const check = args.includes('--check');
if (args.length > 1 || args.some(arg => arg !== '--check')) throw new Error('Usage: node build.mjs [--check]');

const result = await build({
  absWorkingDir: directory,
  entryPoints: { motion: 'motion-source.ts', actors: 'actors-source.ts' },
  outdir: directory,
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  charset: 'utf8',
  legalComments: 'inline',
  metafile: true,
  write: false,
});

for (const input of Object.keys(result.metafile.inputs)) {
  const local = relative(directory, resolve(directory, input));
  if (isAbsolute(local) || local === '..' || local.startsWith('..' + sep) || local.includes(sep) || !local.endsWith('.ts')) {
    throw new Error(`Unexpected preview bundle input: ${input}`);
  }
}
for (const output of Object.values(result.metafile.outputs)) {
  if (output.imports.length) throw new Error('The preview bundles must not have runtime imports');
}
for (const output of result.outputFiles) {
  if (!check) await writeFile(output.path, output.contents);
  else if ((await readFile(output.path, 'utf8')).replaceAll('\r\n', '\n') !== output.text) {
    throw new Error(`Stale preview bundle: ${relative(directory, output.path)}. Run node build.mjs.`);
  }
}
