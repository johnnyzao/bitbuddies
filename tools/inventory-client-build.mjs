import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const runtime = join(root, '.runtime');
mkdirSync(runtime, { recursive: true });
const reportDir = mkdtempSync(join(runtime, 'client-provenance-'));
const output = join(reportDir, 'dist');
const chunks = {};
const normalize = path => (isAbsolute(path) ? relative(root, path) : path).split(sep).join('/');

await build({
  configFile: join(root, 'bitbuddies-frontend', 'vite.config.ts'),
  build: { outDir: output, emptyOutDir: true },
  plugins: [{
    name: 'capture-distributed-modules',
    generateBundle(_, bundle) {
      for (const [file, item] of Object.entries(bundle)) {
        if (item.type !== 'chunk') continue;
        chunks[file] = Object.entries(item.modules).map(([id, module]) => ({
          source: normalize(id), renderedLength: module.renderedLength,
        }));
      }
    },
  }],
});

const files = readdirSync(output, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile())
  .map(entry => join(entry.parentPath, entry.name))
  .map(path => {
    const bytes = readFileSync(path);
    return {
      file: relative(output, path).split(sep).join('/'), bytes: bytes.length,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    };
  })
  .sort((left, right) => left.file.localeCompare(right.file));

writeFileSync(join(reportDir, 'inventory.json'), JSON.stringify({ chunks, files }, null, 2) + '\n');
console.log(reportDir);
