import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { request } from 'playwright-core';
import { createCircuitServer } from '../../circuit/service.mjs';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const binary = resolve(process.env.BITBUDDIES_TEST_BINARY ?? join(repo, 'target/debug',
  process.platform === 'win32' ? 'bitbuddies-backend.exe' : 'bitbuddies-backend'));
const login = '/circuit/login/';

async function freePorts() {
  const sockets = [createServer(), createServer()];
  try {
    await Promise.all(sockets.map(socket => once(socket.listen(0, '127.0.0.1'), 'listening')));
    return sockets.map(socket => socket.address().port);
  } finally {
    await Promise.all(sockets.map(socket => new Promise(resolve => socket.close(resolve))));
  }
}

test('the Circuit owner signs in to the restricted HTTPS office and logout persists after restart', { timeout: 45_000 }, async () => {
  const scratch = join(repo, '.runtime');
  await mkdir(scratch, { recursive: true });
  const root = await mkdtemp(join(scratch, 'remote-login-'));
  const client = join(root, 'client'), data = join(root, 'state'), tls = join(root, 'tls');
  let backend, authority, first, second;
  let output = '';
  async function stop() {
    if (!backend?.pid || backend.exitCode !== null || backend.signalCode !== null) return;
    const exited = once(backend, 'close');
    backend.kill();
    await exited;
  }
  try {
    await mkdir(join(client, 'circuit', 'login'), { recursive: true });
    await mkdir(tls);
    await writeFile(join(client, 'index.html'), '<main>Isolated office fixture</main>');
    await writeFile(join(client, 'circuit', 'login', 'index.html'), '<main>Circuit login fixture</main>');
    await writeFile(join(tls, 'openssl.cnf'), '[req]\ndistinguished_name=dn\n[dn]\n');
    execFileSync(process.env.BITBUDDIES_TEST_OPENSSL ?? 'openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost',
      '-addext', 'subjectAltName=IP:127.0.0.1', '-config', join(tls, 'openssl.cnf'),
      '-keyout', join(tls, 'server.key'), '-out', join(tls, 'server.crt'),
    ], { cwd: root, stdio: 'pipe', windowsHide: true });
    const ca = await readFile(join(tls, 'server.crt'));
    await writeFile(join(tls, 'ca.crt'), ca);
    const messages = [];
    let clock = Date.now();
    authority = createCircuitServer({
      accountPath: join(root, 'accounts.json'), ledgerPath: join(root, 'ledger.json'),
      sendCode: message => messages.push(message), now: () => clock,
    });
    await once(authority.listen(0, '127.0.0.1'), 'listening');
    const [officePort, port] = await freePorts();
    const office = `http://127.0.0.1:${officePort}`, baseURL = `https://127.0.0.1:${port}`;
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^BITBUDDIES_/i.test(name)));
    first = await request.newContext({ baseURL, ignoreHTTPSErrors: true });
    second = await request.newContext({ baseURL, ignoreHTTPSErrors: true });
    async function start() {
      output = '';
      backend = spawn(binary, [], { cwd: root, windowsHide: true, env: {
        ...env, TEMP: root, TMP: root, TMPDIR: root, BITBUDDIES_HOST: '127.0.0.1',
        BITBUDDIES_PORT: String(officePort), BITBUDDIES_IN_DOCKER: '0',
        BITBUDDIES_CLIENT_DIR: client, BITBUDDIES_DATA_DIR: data, BITBUDDIES_USAGE_DIR: join(root, 'usage'),
        BITBUDDIES_CLAUDE_DIRS: join(root, 'claude'), BITBUDDIES_CODEX_DIRS: join(root, 'codex'),
        BITBUDDIES_CIRCUIT_URL: `http://127.0.0.1:${authority.address().port}`,
        BITBUDDIES_DEMO: '0', BITBUDDIES_UPDATE_CHECK: '0', BITBUDDIES_CI_WATCH: '0',
        BITBUDDIES_TERMINAL: '0', BITBUDDIES_CODEX: '0', BITBUDDIES_REMOTE_HOST: '127.0.0.1',
        BITBUDDIES_REMOTE_PORT: String(port), BITBUDDIES_REMOTE_TLS_DIR: tls,
        BITBUDDIES_REMOTE_ENABLED: '1', BITBUDDIES_REMOTE_ALLOW: 'none',
      } });
      for (const stream of [backend.stdout, backend.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-2000); });
      backend.on('error', err => { output += err.message; });
      for (let attempt = 0; attempt < 50; attempt++) {
        if (output.includes('BitBuddies Rust remote access at')) return;
        await delay(100);
      }
      assert.fail(`Isolated server did not start: ${output}`);
    }

    await start();
    assert.equal((await first.get('/api/snapshot')).status(), 401);
    const page = await first.get('/');
    assert.equal(new URL(page.url()).pathname, login);
    assert.equal(page.headers()['cache-control'], 'no-store');
    assert.equal(page.headers()['x-frame-options'], 'DENY');
    assert.match(await page.text(), /Circuit login fixture/u);
    assert.deepEqual(await (await first.get('/api/remote/login')).json(), { remote: true, localCertificate: true });
    const cert = await first.get('/remote/ca.crt');
    assert.equal(cert.headers()['content-disposition'], 'attachment; filename=bitbuddies-ca.crt');
    assert.deepEqual(await cert.body(), ca);
    const email = 'owner@circuit.test';
    const trySignIn = (context, action, body = {}, headers) =>
      context.post('/api/remote/login', { data: { action, ...body }, ...(headers && { headers }) });
    assert.equal((await trySignIn(first, 'request_code', { email }, { origin: 'https://other.invalid' })).status(), 403);
    assert.deepEqual(await (await trySignIn(first, 'status')).json(), { state: 'remote_unlinked' });
    assert.equal((await trySignIn(first, 'request_code', { email })).status(), 403);
    assert.equal(messages.length, 0);
    const hostAccount = (action, body = {}) => fetch(office + '/api/circuit/account', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, ...body }),
    });
    assert.ok((await hostAccount('request_code', { email })).ok);
    assert.ok((await hostAccount('verify_code', { code: messages.at(-1).code })).ok);
    assert.ok((await hostAccount('choose_name', { name: 'Owner' })).ok);
    for (const context of [first, second]) {
      clock += 31_000;
      assert.equal((await trySignIn(context, 'request_code', { email })).status(), 200);
      const verified = await trySignIn(context, 'verify_code', { code: messages.at(-1).code });
      assert.deepEqual(await verified.json(), { state: 'signed_in' });
    }
    const session = (await first.storageState()).cookies.find(({ name }) => name === 'bitbuddies_remote');
    assert.ok(session?.secure && session.httpOnly && session.sameSite === 'Strict');
    assert.notEqual((await second.storageState()).cookies.find(({ name }) => name === session.name).value, session.value);
    assert.equal((await first.get('/api/snapshot')).status(), 200);
    assert.equal((await first.get('/api/sessions/recent')).status(), 403);
    const access = await (await first.get('/api/access')).json();
    assert.equal(access.remote, true);
    assert.equal(access.permissions, false);
    assert.equal((await first.post('/api/remote/logout', { data: {} })).status(), 200);
    assert.equal((await first.get('/api/snapshot', { headers: { cookie: `${session.name}=${session.value}` } })).status(), 401);
    assert.equal(Object.keys(JSON.parse(await readFile(join(data, 'remote-revoked.json'), 'utf8'))).length, 1);

    await stop();
    await start();
    for (let i = 0; i < 25; i++) {
      const response = await second.get('/api/snapshot', { timeout: 800 }).catch(() => null);
      if (response?.ok()) break;
      await delay(100);
    }
    assert.equal((await second.get('/api/snapshot')).status(), 200);
    assert.equal((await first.get('/api/snapshot', { headers: { cookie: `${session.name}=${session.value}` } })).status(), 401);
    assert.equal((await hostAccount('logout')).status, 200);
    assert.equal((await second.get('/api/snapshot')).status(), 401);
  } finally {
    await Promise.all([first?.dispose(), second?.dispose()]);
    await stop();
    if (authority?.listening) await new Promise(resolve => authority.close(resolve));
    await rm(root, { force: true, recursive: true, maxRetries: 5, retryDelay: 100 });
  }
});
