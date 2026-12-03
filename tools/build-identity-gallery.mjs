import { cpSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const source = join(root, 'identity');
const output = join(root, 'dist', 'gallery');
const gallery = join(output, 'identity');
const excluded = new Set([
  // The Circuit prototype remains a standalone source archive.
  join(source, 'circuit'),
  join(source, 'escritorio', 'mundo'),
]);

rmSync(gallery, { recursive: true, force: true });
cpSync(source, gallery, { recursive: true, filter: path => !excluded.has(path) });
// Remove the notice left by older gallery builds. The application build owns its notice.
rmSync(join(output, 'HABBLAUD-LICENSE.txt'), { force: true });
