import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';
import { createCircuitServer } from '../circuit/service.mjs';
import { circuitGoogle } from '../circuit/google.mjs';

const execute = promisify(execFile);
const backend = resolve(process.argv[2] ?? 'target/debug/bitbuddies-backend.exe');
const client = resolve(process.argv[3] ?? 'bitbuddies-frontend/dist');
const runtime = fileURLToPath(new URL('../.runtime/', import.meta.url));
await mkdir(runtime, { recursive: true });
const scratch = await mkdtemp(join(runtime, 'remote-preview-chrome-'));
const tls = join(scratch, 'tls');
const site = join(scratch, '.runtime', 'previews', 'fixture');
const email = 'fixture-owner@gmail.com';
const loginPath = '/circuit/login/';
const sent = [];
let clock = Date.now(), server, authority, browser, log = '';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function freePorts() {
  const sockets = Array.from({ length: 3 }, () => createServer());
  try {
    for (const socket of sockets) {
      socket.listen(0, '127.0.0.1');
      await once(socket, 'listening');
    }
    return sockets.map(socket => socket.address().port);
  } finally {
    await Promise.all(sockets.map(socket => new Promise(resolve => socket.close(resolve))));
  }
}

try {
  await mkdir(tls);
  await mkdir(join(site, 'assets'), { recursive: true });
  const setRevision = n => writeFile(join(site, 'index.html'), `<!doctype html>
    <link rel="stylesheet" href="assets/office.css"><h1>Static revision ${n}</h1>`);
  await setRevision(1);
  await writeFile(join(site, 'assets', 'office.css'), 'h1 { color: rgb(1, 42, 87) }');
  await execute(process.env.BITBUDDIES_FIXTURE_OPENSSL ?? 'openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost',
    '-keyout', join(tls, 'server.key'), '-out', join(tls, 'server.crt'),
  ], { cwd: scratch, windowsHide: true });
  await copyFile(join(tls, 'server.crt'), join(tls, 'ca.crt'));
  const [officePort, remotePort, previewPort] = await freePorts();
  const office = `http://127.0.0.1:${officePort}`;
  const remote = `https://127.0.0.1:${remotePort}`;
  authority = createCircuitServer({
    accountPath: join(scratch, 'accounts.json'), ledgerPath: join(scratch, 'addresses.json'),
    sendCode: message => sent.push(message),
    now: () => clock,
    google: circuitGoogle({
      clientId: 'circuit-fixture.apps.googleusercontent.com', clientSecret: 'synthetic', origins: remote,
      exchange: ({ code }) => ({ nonce: code, sub: 'circuit-fixture-owner', email, email_verified: true }),
    }),
  });
  authority.listen(0, '127.0.0.1');
  await once(authority, 'listening');
  const env = { ...process.env, TEMP: scratch, TMP: scratch, TMPDIR: scratch,
    BITBUDDIES_HOST: '127.0.0.1', BITBUDDIES_PORT: String(officePort), BITBUDDIES_DATA_DIR: join(scratch, 'data'),
    BITBUDDIES_CLIENT_DIR: client, BITBUDDIES_IN_DOCKER: '0', BITBUDDIES_CODEX: '0', BITBUDDIES_ACCOUNTS: '[]',
    BITBUDDIES_UPDATE_CHECK: '0', BITBUDDIES_CI_WATCH: '0', BITBUDDIES_TIMELINE: '0',
    BITBUDDIES_CIRCUIT_URL: `http://127.0.0.1:${authority.address().port}`,
    BITBUDDIES_REMOTE_ENABLED: '1',
    BITBUDDIES_REMOTE_HOST: '127.0.0.1', BITBUDDIES_REMOTE_PORT: String(remotePort),
    BITBUDDIES_REMOTE_PUBLIC_PORT: String(remotePort), BITBUDDIES_REMOTE_HTTP_PORT: '0',
    BITBUDDIES_REMOTE_TLS_DIR: tls, BITBUDDIES_REMOTE_ALLOW: 'full', BITBUDDIES_PREVIEW_PORTS: `${previewPort}-${previewPort}`,
  };
  server = spawn(backend, [], { cwd: scratch, env, windowsHide: true });
  server.once('error', error => { log = error.message; });
  server.stdout.on('data', data => { log = (log + data).slice(-3000); });
  server.stderr.on('data', data => { log = (log + data).slice(-3000); });
  let ready = false;
  for (let attempt = 0; attempt < 50 && !ready; attempt++) {
    ready = await fetch(office + '/api/health', { signal: AbortSignal.timeout(600) }).then(response => response.ok, () => false);
    if (!ready) await sleep(100);
  }
  assert.ok(ready, log);
  const publish = () => execute(backend, ['preview', 'open', '--dir', site, '--label', 'Static fixture', '--session', 'fixture-session',
    '--office', String(officePort)], { cwd: scratch, env, windowsHide: true });
  await publish();
  const registry = await (await fetch(office + '/api/previews')).json();
  const preview = registry.previews.at(0);
  assert.equal(preview.port, previewPort);
  assert.equal(preview.target, undefined);
  assert.equal(preview.state, 'ready');
  assert.equal(preview.session, 'fixture-session');

  browser = await chromium.launch({ channel: 'chrome', headless: true, downloadsPath: scratch, env });
  async function profile(google = false) {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    if (google) {
      await page.route('https://accounts.google.com/o/oauth2/v2/auth?**', route => {
        const target = new URL(route.request().url());
        const callback = new URL(target.searchParams.get('redirect_uri'));
        assert.equal(callback.href, remote + '/circuit/google/');
        callback.searchParams.set('state', target.searchParams.get('state'));
        callback.searchParams.set('code', target.searchParams.get('nonce'));
        return route.fulfill({ status: 303, headers: { location: callback.href } });
      });
      await page.goto(remote + loginPath);
      await Promise.all([page.waitForURL(remote + '/'), page.getByRole('button', { name: 'Continuar com Google' }).click()]);
    }
    return page;
  }
  const owner = await profile(false);
  const streetLogin = await owner.request.get(office + '/circuit/login/');
  const remoteLogin = await owner.request.get(remote + loginPath);
  assert.equal(streetLogin.status(), 200);
  assert.equal(remoteLogin.status(), 200);
  assert.equal(await remoteLogin.text(), await streetLogin.text(), 'Both entries serve the same Circuit document');
  for (const origin of [office, remote]) {
    const retired = await owner.request.get(origin + '/login', { maxRedirects: 0 });
    assert.equal(retired.status(), 404);
    assert.equal(retired.headers().location, undefined);
  }
  const localPage = await profile();
  await localPage.goto(office + '/?lang=pt-PT');
  if (!await localPage.locator('.on-call-circuit-entry').isVisible()) {
    await localPage.locator('.on-call-menu__trigger').click();
  }
  await localPage.locator('.ui-btn-circuit:visible').click();
  await localPage.waitForURL(url => url.pathname === loginPath);
  await owner.goto(remote + '/');
  await owner.getByText('Liga uma conta Circuit no próprio escritório para ativares a entrada remota.').waitFor();
  const preLink = await owner.request.post(remote + '/api/remote/login', { data: { action: 'request_code', email } });
  assert.equal(preLink.status(), 403);
  assert.equal(sent.length, 0);

  const hostAccount = (action, data = {}) => localPage.request.post(office + '/api/circuit/account', { data: { action, ...data } });
  assert.equal((await hostAccount('request_code', { email })).status(), 200);
  assert.equal((await hostAccount('verify_code', { code: sent.at(-1).code })).status(), 200);
  const enrollment = await hostAccount('choose_name', { name: 'CircuitOwner' });
  assert.equal(enrollment.status(), 200);
  const originalProfile = (await enrollment.json()).profile;
  assert.equal(originalProfile.name, 'CircuitOwner');
  const stateBeforeRemote = await readFile(join(scratch, 'data', 'circuit-session.json'), 'utf8');
  clock += 35_000;

  const signInErrors = [];
  const signInRequests = [];
  owner.on('pageerror', cause => signInErrors.push(cause.message));
  owner.on('response', response => {
    if (response.status() >= 400 && !response.url().endsWith('/api/remote/login')) {
      signInErrors.push(`${response.status()} ${new URL(response.url()).pathname}`);
    }
  });
  owner.on('request', request => signInRequests.push(new URL(request.url()).pathname));
  await owner.setViewportSize({ width: 390, height: 840 });
  await owner.goto(remote + '/?view=circuit');
  assert.equal(owner.url(), remote + loginPath);
  await owner.getByRole('heading', { name: 'Entrar no Circuit' }).waitFor();
  await owner.locator('#street-canvas').waitFor();
  await owner.getByRole('button', { name: 'Noite', exact: true }).click();
  assert.equal(await owner.locator('html').getAttribute('data-mode'), 'night');
  assert.equal(await owner.getByRole('link', { name: 'Criar conta' }).isVisible(), false);
  assert.equal((await owner.request.get(remote + '/remote/ca.crt')).status(), 200);
  const wrongAccount = await profile();
  const count = sent.length;
  assert.equal((await wrongAccount.request.post(remote + '/api/remote/login', {
    data: { action: 'request_code', email: 'other@circuit.test' },
  })).status(), 200);
  assert.equal(sent.length, count, 'Do not send a remote code to a different address');
  const circuitAccount = await owner.request.post(remote + '/api/circuit/account', { data: { action: 'status' } });
  assert.equal(circuitAccount.status(), 401);
  await owner.getByLabel('E-mail', { exact: true }).fill(email);
  await owner.getByRole('button', { name: 'Enviar código' }).click();
  const code = owner.getByLabel('Código de entrada', { exact: true });
  await code.waitFor();
  const actual = sent.at(-1).code;
  const wrongBrowser = await wrongAccount.request.post(remote + '/api/remote/login', {
    data: { action: 'verify_code', code: actual },
  });
  assert.equal(wrongBrowser.status(), 401);
  assert.ok(!(await wrongAccount.context().cookies()).some(row => row.name === 'bitbuddies_remote'));
  await code.fill(actual === '123456' ? '123457' : '123456');
  const confirm = owner.getByRole('button', { name: 'Confirmar código' });
  await confirm.click();
  await owner.getByText('O código não é válido. Confirma os seis dígitos ou pede outro código.').waitFor();
  assert.deepEqual(signInErrors, []);
  assert.ok(!signInRequests.some(path => path.startsWith('/api/circuit/')));
  await code.fill(actual);
  await Promise.all([owner.waitForURL(remote + '/'), confirm.click()]);
  const remoteCookie = (await owner.context().cookies()).find(cookie => cookie.name === 'bitbuddies_remote');
  assert.ok(remoteCookie?.secure && remoteCookie.httpOnly && remoteCookie.sameSite === 'Strict');
  const access = await (await owner.request.get(remote + '/api/access')).json();
  assert.equal(access.owner, true);
  assert.equal(access.onHost, false);
  assert.equal((await owner.request.post(remote + '/api/circuit/account', { data: { action: 'logout' } })).status(), 403);
  assert.deepEqual((await (await hostAccount('status')).json()).profile, originalProfile);
  assert.equal(await readFile(join(scratch, 'data', 'circuit-session.json'), 'utf8'), stateBeforeRemote);
  await owner.setViewportSize({ width: 1440, height: 900 });
  const browserErrors = [];
  owner.on('pageerror', cause => browserErrors.push(cause.message));
  owner.on('response', response => {
    const url = new URL(response.url());
    if (response.status() >= 400) browserErrors.push(`${response.status()} ${url.pathname}`);
  });
  const epoch = Date.now();
  const room = { id: 'fixture-room', name: 'Preview fixture', path: scratch, slot: 0, seed: 1, createdAt: epoch };
  const agent = { id: 'fixture-agent', sessionId: 'fixture-session', name: 'Preview fixture', provider: 'codex',
    account: 'fixture', kind: 'main', roomId: room.id, look: 'm', status: 'idle',
    startedAt: epoch, statusSince: epoch, lastEventAt: epoch, recent: [], tasks: [], stats: {}, seed: 1 };
  const snapshot = { rev: 1, serverTime: epoch, rooms: [room], agents: [agent], accounts: [], ptys: [],
    meta: { demo: false, messages: true, terminal: true, version: 'test', sources: [], startedAt: epoch } };
  await owner.route('**/api/snapshot', route => route.fulfill({ json: snapshot }));
  await owner.addInitScript(snapshot => {
    const Native = window.EventSource;
    window.EventSource = class extends EventTarget {
      constructor(url, options) {
        super();
        const path = new URL(url, location.href).pathname;
        if (path !== '/api/stream' && path !== '/api/agents/fixture-agent/terminal') return new Native(url, options);
        this.readyState = 1;
        queueMicrotask(() => {
          this.dispatchEvent(new Event('open'));
          this.dispatchEvent(new MessageEvent(path === '/api/stream' ? 'snapshot' : 'init', { data: JSON.stringify(
            path === '/api/stream' ? snapshot : { agentId: 'fixture-agent', entries: [], truncated: false },
          ) }));
        });
      }
      close() { this.readyState = 2; }
    };
  }, snapshot);
  await owner.goto(remote + '/?view=chat&agent=fixture-agent&lang=en');
  const address = await owner.evaluate(async id => {
    const response = await fetch(`/api/previews/${id}/link`, { method: 'POST',
      headers: { 'Content-Type': 'application/json' }, body: '{}' });
    return (await response.json()).url;
  }, preview.id);
  const other = await profile(true);
  await other.goto(address);
  assert.equal(new URL(other.url()).origin, remote);
  const guest = await profile(false);
  await guest.goto(address);
  assert.equal(guest.url(), remote + loginPath);
  const admitted = await owner.context().newPage();
  await admitted.goto(address);
  await admitted.getByRole('heading', { name: 'Static revision 1' }).waitFor();

  await owner.bringToFront();
  const card = owner.locator('.ui-chat-preview__card').filter({ hasText: 'Static fixture' });
  await card.getByRole('button', { name: /^(Open|Abrir)$/ }).click().catch(async cause => {
    const view = (await owner.locator('body').innerText()).slice(0, 1000).trim();
    throw new Error(`${cause.message}\n${view}\n${browserErrors.slice(0, 12).join('\n')}`);
  });
  const panel = owner.locator('.ui-chat-preview');
  const frame = panel.frameLocator('iframe');
  const first = frame.getByRole('heading', { name: 'Static revision 1' });
  await first.waitFor();
  assert.equal(await first.evaluate(el => getComputedStyle(el).color), 'rgb(1, 42, 87)');
  const [external] = await Promise.all([
    owner.context().waitForEvent('page'),
    card.getByRole('button', { name: /^(Open in the browser|Abrir no browser)$/ }).click(),
  ]);
  await external.getByRole('heading', { name: 'Static revision 1' }).waitFor();
  assert.equal(new URL(external.url()).port, String(previewPort));
  await external.close();
  await owner.bringToFront();
  await setRevision(2);
  await publish();
  await frame.getByRole('heading', { name: 'Static revision 2' }).waitFor();

  const logout = await owner.context().request.post(remote + '/api/remote/logout', { data: {} });
  assert.equal(logout.status(), 200);
  await admitted.reload();
  assert.equal(admitted.url(), remote + loginPath);
  await admitted.getByRole('heading', { name: 'Entrar no Circuit' }).waitFor();
  assert.deepEqual((await (await hostAccount('status')).json()).profile, originalProfile);
  assert.equal((await hostAccount('logout')).status(), 200);
  assert.equal((await other.request.get(remote + '/api/access')).status(), 401);
  console.log('Chrome verified local-first Circuit enrollment, remote email and Google sign-in, account isolation, preview sessions, and both logout paths.');
} catch (error) {
  // Keep the first failure visible if Windows is still releasing a fixture process.
  console.error(error);
  throw error;
} finally {
  await browser?.close();
  if (server?.pid && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'close');
    server.kill();
    await exited;
  }
  if (authority?.listening) await new Promise(resolve => authority.close(resolve));
  await rm(scratch, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
