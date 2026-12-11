import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { usagePortraitArt } from '../bitbuddies-frontend/src/art/engine-mark-art.ts';

const root = new URL('../', import.meta.url);
const output = new URL('identity/icones/motores/', root);
const frontend = new URL('bitbuddies-frontend/', root);
const readFrontend = (path, encoding) => readFile(new URL(path, frontend), encoding);
const check = process.argv.includes('--check');

function renderRestSvg({ frames, palette }) {
  const rows = frames[0];
  const colors = new Map();
  for (const [y, row] of rows.entries()) for (const [x, pixel] of [...row].entries()) {
    if (pixel === '.') continue;
    const color = palette[pixel];
    assert.ok(color, `${x},${y}`);
    colors.set(color, (colors.get(color) ?? '') + `M${x} ${y}h1v1h-1z`);
  }
  const paths = [...colors].map(([fill, d]) => `  <path fill="${fill}" d="${d}"/>`).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${rows[0].length} ${rows.length}" shape-rendering="crispEdges">\n${paths}\n</svg>\n`;
}

const notices = await Promise.all(['usage-provider-marks.txt', 'antigravity-brand.txt'].map(file =>
  readFrontend(`public/THIRD-PARTY-NOTICES/${file}`, 'utf8')));
const files = [
  ...Object.entries(usagePortraitArt).map(([name, art]) => [`${name}.svg`, Buffer.from(renderRestSvg(art))]),
  ['antigravity.png', await readFrontend('src/ui/assets/antigravity-mark-pixel.png')],
  ['NOTICE.txt', Buffer.from(notices.map(text => text.trim().replaceAll('\r\n', '\n')).join('\n\n') + '\n')],
];
if (!check) await mkdir(output, { recursive: true });
for (const [name, content] of files) {
  const file = new URL(name, output);
  if (check) assert.ok((await readFile(file)).equals(content), `${name} no longer matches the frontend engine art`);
  else await writeFile(file, content);
}
