import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { scryptSync } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const repo = fileURLToPath(new URL('../..', import.meta.url));
const binary = resolve(process.env.BITBUDDIES_TEST_BINARY ?? join(repo, 'target/debug',
  process.platform === 'win32' ? 'bitbuddies-backend.exe' : 'bitbuddies-backend'));

async function unusedPort() {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise((ok, fail) => listener.close((err) => err ? fail(err) : ok()));
  return port;
}

test('embedded HTTPS sign-in preserves the form, access policy and persisted logout', { timeout: 45_000 }, async () => {
  const scratch = join(repo, '.runtime');
  await mkdir(scratch, { recursive: true });
  const root = await mkdtemp(join(scratch, 'remote-login-'));
  const client = join(root, 'client');
  const state = join(root, 'state');
  const tls = join(root, 'tls');
  let browser, backend;
  let serverOutput = '';

  async function stop() {
    if (!backend?.pid || backend.exitCode !== null || backend.signalCode !== null) return;
    const closed = once(backend, 'exit');
    backend.kill();
    await closed;
  }

  try {
    await mkdir(client);
    await mkdir(tls);
    await writeFile(join(client, 'index.html'), '<main>Isolated office fixture</main>');
    await writeFile(join(tls, 'openssl.cnf'), '[req]\ndistinguished_name=dn\n[dn]\n');
    execFileSync(process.env.BITBUDDIES_TEST_OPENSSL ?? 'openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost',
      '-addext', 'subjectAltName=IP:127.0.0.1', '-config', join(tls, 'openssl.cnf'),
      '-keyout', join(tls, 'server.key'), '-out', join(tls, 'server.crt'),
    ], { cwd: root, stdio: 'pipe', windowsHide: true });
    const ca = await readFile(join(tls, 'server.crt'));
    await writeFile(join(tls, 'ca.crt'), ca);

    const port = await unusedPort();
    const base = `https://127.0.0.1:${port}`;
    const user = 'fixture-user';
    const password = 'Synthetic pássword ';
    const salt = Buffer.alloc(16, 29);
    const hash = scryptSync(password, salt, 32, { N: 1024, r: 8, p: 1 });
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^BITBUDDIES_/i.test(name)));

    browser = await chromium.launch({ channel: 'chrome', downloadsPath: root });
    const context = await browser.newContext({ baseURL: base, ignoreHTTPSErrors: true, viewport: { width: 390, height: 844 } });
    const api = context.request;
    const page = await context.newPage();
    async function start() {
      backend = spawn(binary, [], { cwd: root, windowsHide: true, env: {
        ...env, HOME: root, USERPROFILE: root, BITBUDDIES_PORT: '0', BITBUDDIES_IN_DOCKER: '0',
        BITBUDDIES_CLIENT_DIR: client, BITBUDDIES_DATA_DIR: state, BITBUDDIES_USAGE_DIR: join(root, 'usage'),
        BITBUDDIES_CLAUDE_DIRS: join(root, 'claude'), BITBUDDIES_CODEX_DIRS: join(root, 'codex'),
        BITBUDDIES_DEMO: '0', BITBUDDIES_UPDATE_CHECK: '0', BITBUDDIES_REMOTE_HOST: '127.0.0.1',
        BITBUDDIES_REMOTE_PORT: String(port), BITBUDDIES_REMOTE_TLS_DIR: tls, BITBUDDIES_REMOTE_USER: user,
        BITBUDDIES_REMOTE_ALLOW: 'none',
        BITBUDDIES_REMOTE_PASSWORD_HASH: `scrypt:10:8:1:${salt.toString('base64url')}:${hash.toString('base64url')}`,
      } });
      backend.stdout.on('data', (data) => { serverOutput += data; });
      backend.stderr.on('data', (data) => { serverOutput += data; });
      backend.on('error', (err) => { serverOutput += err.message; });
      for (let attempt = 0; attempt < 50; attempt += 1) {
        const status = await api.get('/login', { timeout: 500, maxRedirects: 0 }).then((response) => response.status(), () => 0);
        if (status === 200 || status === 303) return;
        await delay(100);
      }
      assert.fail(`Isolated server did not start: ${serverOutput}`);
    }

    await start();
    assert.equal((await api.get('/api/snapshot')).status(), 401);
    const response = await page.goto('/');
    assert.equal(new URL(page.url()).pathname, '/login');
    assert.equal(response.headers()['cache-control'], 'no-store');
    assert.equal(response.headers()['x-frame-options'], 'DENY');
    const cert = await api.get('/remote/ca.crt');
    assert.equal(cert.headers()['content-disposition'], 'attachment; filename=bitbuddies-ca.crt');
    assert.deepEqual(await cert.body(), ca);
    assert.equal(await page.getByRole('link', { name: 'Install the local certificate' }).getAttribute('href'), '/remote/ca.crt');
    assert.equal((await api.post('/api/remote/login', {
      data: { user, password }, headers: { origin: 'https://other.invalid' },
    })).status(), 403);

    const submit = page.getByRole('button', { name: 'Sign in' });
    const alert = page.getByRole('alert');
    const secret = page.getByLabel('Password');
    await page.getByLabel('Username').fill(` ${user} `);
    await secret.fill('incorrect fixture password');
    await submit.click();
    await alert.filter({ hasText: 'incorrect username or password' }).waitFor();
    assert.equal(await submit.isEnabled(), true);

    const releaseResponse = Promise.withResolvers();
    const injectedRequests = [];
    await page.route('**/api/remote/login', async (route) => {
      injectedRequests.push([route.request().method(), route.request().postDataJSON()]);
      await releaseResponse.promise;
      await route.fulfill({ status: 502, body: '<b>Not JSON</b>' });
    });
    await secret.fill(password);
    try {
      await secret.press('Enter');
      assert.equal(await submit.isDisabled(), true);
      await page.locator('form').evaluate((form) => form.requestSubmit());
    } finally {
      releaseResponse.resolve();
    }
    await alert.filter({ hasText: 'Could not sign in.' }).waitFor();
    assert.deepEqual(injectedRequests, [['POST', { user: ` ${user} `, password }]]);
    await page.unroute('**/api/remote/login');
    const untrusted = '<img src=x onerror=alert(1)>';
    await page.route('**/api/remote/login', (route) => route.fulfill({ status: 401, json: { error: untrusted } }));
    await submit.click();
    await alert.filter({ hasText: untrusted }).waitFor();
    assert.equal(await alert.locator('img').count(), 0);
    await page.unroute('**/api/remote/login');
    await page.route('**/api/remote/login', (route) => route.abort());
    await submit.click();
    await alert.filter({ hasText: 'Could not connect to BitBuddies.' }).waitFor();
    await page.unroute('**/api/remote/login');

    await secret.press('Enter');
    await page.waitForURL(`${base}/`);
    await page.getByText('Isolated office fixture').waitFor();
    const session = (await context.cookies()).find(({ name }) => name === 'bitbuddies_remote');
    assert.ok(session?.secure && session.httpOnly && session.sameSite === 'Strict');
    assert.equal((await api.get('/api/snapshot')).status(), 200);
    assert.equal((await api.get('/api/sessions/recent')).status(), 403);
    const access = await (await api.get('/api/access')).json();
    assert.equal(access.remote, true);
    assert.equal(access.permissions, false);

    const retained = await browser.newContext({ baseURL: base, ignoreHTTPSErrors: true });
    assert.equal((await retained.request.post('/api/remote/login', { data: { user, password } })).status(), 200);
    assert.notEqual((await retained.cookies()).find(({ name }) => name === session.name).value, session.value);
    assert.equal(await page.evaluate(async () => (await fetch('/api/remote/logout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    })).status), 200);
    assert.equal((await context.cookies()).some(({ name }) => name === session.name), false);
    assert.equal((await api.get('/api/snapshot')).status(), 401);
    assert.equal(Object.keys(JSON.parse(await readFile(join(state, 'remote-revoked.json'), 'utf8'))).length, 1);

    await stop();
    await start();
    assert.equal((await retained.request.get('/api/snapshot')).status(), 200);
    await context.addCookies([session]);
    assert.equal((await api.get('/api/snapshot')).status(), 401);
  } finally {
    try { await browser?.close(); } finally {
      await stop();
      await rm(root, { force: true, recursive: true, maxRetries: 5, retryDelay: 100 });
    }
  }
});
