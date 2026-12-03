import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const config = new URL('../bitbuddies-frontend/package.json', import.meta.url);
const fromClient = createRequire(config);
const dist = resolve(process.env.BITBUDDIES_TEST_CLIENT_DIR ?? fileURLToPath(new URL('./dist', config)));
const read = file => readFileSync(file, 'utf8').replaceAll('\r\n', '\n');

for (const [dependency, notice] of [
  ['@fontsource/pixelify-sans', 'pixelify-sans-fontsource-OFL.txt'],
  ['@xterm/xterm', 'xterm-MIT.txt'],
  ['@xterm/addon-fit', 'xterm-addon-fit-MIT.txt'],
]) {
  test(`includes the full ${dependency} notice with the distributed browser bundle`, () => {
    const installed = dirname(fromClient.resolve(dependency + '/package.json'));
    assert.equal(read(join(dist, 'THIRD-PARTY-NOTICES', notice)), read(join(installed, 'LICENSE')));
  });
}

test('preserves the Microsoft MIT notice and the original terminal attribution inside xterm', () => {
  const installed = dirname(fromClient.resolve('@xterm/xterm/package.json'));
  const map = JSON.parse(read(join(installed, 'lib/xterm.mjs.map')));
  const fromMicrosoft = map.sourcesContent.filter(source => source?.includes('Copyright (c) Microsoft Corporation.'));
  assert(fromMicrosoft.length > 0, 'Re-evaluate xterm embedded notices against the installed package');
  assert(fromMicrosoft.every(source => source.includes('Licensed under the MIT License.')));
  assert(map.sourcesContent.some(source => source?.includes('Copyright (c) 2011 Fabrice Bellard')));
  const notices = join(dist, 'THIRD-PARTY-NOTICES');
  const mit = read(join(notices, 'vscode-microsoft-MIT.txt'));
  assert.equal(createHash('sha256').update(mit).digest('hex'),
    '9480271317925265e806a9a196aaa33410a962fa9d4d1e248a4a5187bc8c9df9');
  const attribution = read(join(notices, 'xterm-embedded-sources.txt'));
  assert(attribution.includes('Copyright (c) 2011 Fabrice Bellard'));
  assert(attribution.includes('vscode-microsoft-MIT.txt'));
});

test('preserves the licenses for emitted Vite and Rolldown helpers', () => {
  const vite = fromClient.resolve('vite/package.json');
  const notices = join(dist, 'THIRD-PARTY-NOTICES');
  const [viteCore, dependencies] = read(join(dirname(vite), 'LICENSE.md')).split('# Licenses of bundled dependencies');
  assert(dependencies, 'Vite package no longer separates the core license');
  assert.equal(read(join(notices, 'vite-runtime-MIT.txt')).trimEnd(), viteCore.trimEnd());
  const rolldown = createRequire(vite).resolve('rolldown/package.json');
  assert.equal(read(join(notices, 'rolldown-runtime-MIT.txt')), read(join(dirname(rolldown), 'LICENSE')));
});
