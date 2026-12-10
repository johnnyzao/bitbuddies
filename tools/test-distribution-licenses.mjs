import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path) => readFileSync(resolve(root, path), 'utf8').replaceAll('\r\n', '\n');
const client = resolve(process.env.BITBUDDIES_TEST_CLIENT_DIR ?? resolve(root, 'bitbuddies-frontend/dist'));
const notice = read('LICENSE');
const marketplace = JSON.parse(read('.claude-plugin/marketplace.json'));
const historicalCopyright = Buffer.from('Copyright (c) 2026 M\u00e1rcio Junior');

test('the office and Circuit include the BitBuddies MIT license without the historical notice', () => {
  assert.match(notice, /^MIT License\n\nCopyright \(c\) 2026 BitBuddies contributors\n/);
  assert.equal(read(resolve(client, 'BITBUDDIES-LICENSE.txt')), notice);
  assert.equal(read(resolve(client, 'circuit/assets/BITBUDDIES-LICENSE.txt')), notice);
  for (const entry of readdirSync(client, { recursive: true, withFileTypes: true })) {
    const path = resolve(entry.parentPath, entry.name);
    assert.notEqual(entry.name.toLowerCase(), 'habblaud-license.txt', path);
    if (entry.isFile()) assert.equal(readFileSync(path).includes(historicalCopyright), false, path);
  }
  assert.equal(existsSync(resolve(client, 'identity/index.html')), false);
});

function pluginFiles(source) {
  const dir = source.replace(/^\.\//, '');
  const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', dir], { cwd: root, encoding: 'utf8' });
  return tracked.split('\0').filter(file => file && existsSync(resolve(root, file)))
    .map(file => file.slice(dir.length + 1))
    .sort();
}

for (const plugin of marketplace.plugins) {
  test(`${plugin.name} ships its own MIT notice and the reviewed package payload`, () => {
    const manifest = JSON.parse(read(plugin.source + '/.claude-plugin/plugin.json'));
    const declarations = JSON.parse(read(plugin.source + '/hooks/hooks.json'));
    const files = ['.claude-plugin/plugin.json', 'LICENSE', 'hooks/hooks.json'];
    assert.equal(manifest.license, 'MIT');
    assert.equal(read(plugin.source + '/LICENSE'), notice);
    if (plugin.name === 'bitbuddies-permissions') {
      const command = '"${BITBUDDIES_INTEGRATION_BIN:-bitbuddies-backend}" bitbuddies-claude-permission-hook';
      assert.deepEqual(Object.keys(declarations.hooks).sort(), ['PermissionRequest', 'SessionStart']);
      assert.deepEqual(declarations.hooks.SessionStart, [{
        hooks: [{ type: 'command', command, timeout: 5 }],
      }]);
      const [handler] = declarations.hooks.PermissionRequest;
      assert.equal(handler.matcher, '*');
      assert.equal(handler.hooks.length, 1);
      assert.equal(handler.hooks[0].command, command);
    } else {
      files.push('hooks/register.ts', `tests/${plugin.name}.test.ts`);
      assert.deepEqual(declarations.modules, ['./register.ts']);
    }
    assert.deepEqual(pluginFiles(plugin.source), files);
  });
}

test('the standalone executable prints the full notice without starting the server', () => {
  const name = process.platform === 'win32' ? 'bitbuddies-backend.exe' : 'bitbuddies-backend';
  const binary = resolve(process.env.BITBUDDIES_TEST_BACKEND ?? resolve(root, process.env.CARGO_TARGET_DIR ?? 'target', 'debug', name));
  const output = execFileSync(binary, ['--license'], { encoding: 'utf8', timeout: 5000 });
  assert.equal(output.replaceAll('\r\n', '\n'), notice);
  assert.equal(readFileSync(binary).includes(historicalCopyright), false);
});
