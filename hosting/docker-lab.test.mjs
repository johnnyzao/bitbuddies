import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { once } from 'node:events';
import http from 'node:http';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import test from 'node:test';

const run = promisify(execFile);
const image = process.env.BITBUDDIES_FIXTURE_IMAGE;

async function ports() {
  const sockets = [];
  try {
    const start = randomInt(32000, 54000);
    for (let port = start; port < start + 24; port++) {
      const server = http.createServer();
      sockets.push(server);
      server.listen(port, '127.0.0.1');
      await once(server, 'listening');
    }
    return start;
  } finally {
    await Promise.all(sockets.map(server => new Promise(resolve => server.close(resolve))));
  }
}

function ingress(port, host, key) {
  return new Promise((ok, reject) => {
    http.get({
      host: '127.0.0.1', port, path: '/api/access', signal: AbortSignal.timeout(1800),
      headers: { host, 'x-bitbuddies-office-key': key, 'x-bitbuddies-browser-proof': '1'.repeat(64) },
    }, res => { res.resume(); ok(res.statusCode); }).on('error', reject);
  });
}

test('container workspaces survive sleep and wake without sharing a runtime key or disk', { skip: !image, timeout: 95000 }, async () => {
  const name = 'bb-hosted-check-' + randomBytes(5).toString('hex');
  const base = await ports();
  const root = resolve('.runtime');
  await mkdir(root, { recursive: true });
  const scratch = await mkdtemp(join(root, name + '-'));
  const alice = randomBytes(32).toString('hex');
  const bob = randomBytes(32).toString('hex');
  const aFile = join(scratch, 'alice.key');
  const bFile = join(scratch, 'bob.key');
  const aHost = 'alice-office.localhost:' + base;
  const bHost = 'bob-office.localhost:' + base;
  const env = {
    ...process.env, BITBUDDIES_PERSONAL_IMAGE: image, BITBUDDIES_ALICE_KEY: aFile, BITBUDDIES_BOB_KEY: bFile,
    BITBUDDIES_ALICE_PORT: String(base + 1), BITBUDDIES_BOB_PORT: String(base + 2),
    BITBUDDIES_ALICE_ORIGIN: 'http://' + aHost, BITBUDDIES_BOB_ORIGIN: 'http://' + bHost,
    BITBUDDIES_ALICE_PREVIEWS: (base + 4) + '-' + (base + 13),
    BITBUDDIES_BOB_PREVIEWS: (base + 14) + '-' + (base + 23), BITBUDDIES_COMPANY_CIRCUIT: '',
  };
  const compose = (...args) => run('docker', ['compose', '-p', name, '-f', 'hosting/compose.lab.yml', ...args],
    { env, windowsHide: true, timeout: 45000 });
  await Promise.all([writeFile(aFile, alice, { mode: 0o600 }), writeFile(bFile, bob, { mode: 0o600 })]);
  // Docker Desktop's bind-mounted test files are exposed to the user mapped inside each container.
  if (process.platform !== 'win32' && process.getuid?.() !== 1000) {
    await run('chmod', ['0444', aFile, bFile], { windowsHide: true });
  }
  try {
    await compose('up', '-d', '--wait', '--wait-timeout', '30');
    assert.equal(await ingress(base + 1, aHost, alice), 200);
    assert.equal(await ingress(base + 2, bHost, bob), 200);
    assert.equal(await ingress(base + 1, aHost, bob), 403);
    assert.equal(await ingress(base + 2, bHost, alice), 403);
    await compose('exec', '-T', 'alice', 'touch', '/data/alice-private-fixture');
    await compose('exec', '-T', 'bob', 'test', '!', '-e', '/data/alice-private-fixture');
    await compose('stop', 'alice');
    await assert.rejects(ingress(base + 1, aHost, alice));
    assert.equal(await ingress(base + 2, bHost, bob), 200);
    await compose('start', 'alice');
    let response;
    for (let i = 0; i < 30; i++) {
      response = await ingress(base + 1, aHost, alice).catch(() => undefined);
      if (response === 200) break;
      await delay(150);
    }
    assert.equal(response, 200);
    await compose('exec', '-T', 'alice', 'test', '-f', '/data/alice-private-fixture');
  } finally {
    try { await compose('down', '--volumes', '--remove-orphans'); }
    finally { await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
  }
});
