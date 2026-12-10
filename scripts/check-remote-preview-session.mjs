import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { randomBytes, scryptSync } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';

const execute = promisify(execFile);
const backend = resolve(process.argv[2] ?? 'target/debug/bitbuddies-backend.exe');
const client = resolve(process.argv[3] ?? 'bitbuddies-frontend/dist');
const runtime = fileURLToPath(new URL('../.runtime/', import.meta.url));
await mkdir(runtime, { recursive: true });
const scratch = await mkdtemp(join(runtime, 'remote-preview-chrome-'));
const tls = join(scratch, 'tls');
const site = join(scratch, '.runtime', 'previews', 'fixture');
const user = 'fixture';
const password = randomBytes(18).toString('base64url');
const salt = randomBytes(16);
const hash = scryptSync(password, salt, 32, { N: 2 ** 10, r: 8, p: 1 });
let server, browser, log = '';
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
  const [officePort, remotePort, previewPort] = await freePorts();
  const office = `http://127.0.0.1:${officePort}`;
  const remote = `https://127.0.0.1:${remotePort}`;
  const env = { ...process.env, TEMP: scratch, TMP: scratch, TMPDIR: scratch,
    BITBUDDIES_HOST: '127.0.0.1', BITBUDDIES_PORT: String(officePort), BITBUDDIES_DATA_DIR: join(scratch, 'data'),
    BITBUDDIES_CLIENT_DIR: client, BITBUDDIES_IN_DOCKER: '0', BITBUDDIES_CODEX: '0', BITBUDDIES_ACCOUNTS: '[]',
    BITBUDDIES_UPDATE_CHECK: '0', BITBUDDIES_CI_WATCH: '0', BITBUDDIES_TIMELINE: '0',
    BITBUDDIES_REMOTE_USER: user, BITBUDDIES_REMOTE_PASSWORD_HASH: `scrypt:10:8:1:${salt.toString('base64url')}:${hash.toString('base64url')}`,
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
  async function profile(login) {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    if (login) {
      const response = await context.request.post(remote + '/api/remote/login', { data: { user, password } });
      assert.equal(response.status(), 200);
    }
    return page;
  }
  const owner = await profile(true);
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
  assert.equal(guest.url(), remote + '/login');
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
  assert.equal(admitted.url(), remote + '/login');
  console.log('Chrome verified HTTPS, separate browser sessions, relative assets, static republication, and logout.');
} finally {
  await browser?.close();
  if (server?.pid && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'exit');
    server.kill();
    await exited;
  }
  await rm(scratch, { recursive: true, force: true });
}
