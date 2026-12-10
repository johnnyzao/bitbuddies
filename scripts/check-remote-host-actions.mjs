import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer, request as httpRequest } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5847').origin;
const scratch = await mkdtemp(join(fileURLToPath(new URL('../.runtime/', import.meta.url)), 'remote-host-browser-'));
const fixture = createServer((_request, response) => {
  response.writeHead(200, { 'Content-Type': 'text/html' }).end('<h1>Office preview fixture</h1>');
});
// Serve the download over real HTTP. Browser request interception can cancel a download.
const office = createServer((incoming, response) => {
  if (incoming.url === '/api/deliveries/file/a0000001') {
    response.writeHead(200, { 'Content-Type': 'text/plain' }).end('Synthetic office notes');
    return;
  }
  const headers = { ...incoming.headers, host: new URL(origin).host };
  if (headers.origin === `http://${incoming.headers.host}`) headers.origin = origin;
  const upstream = httpRequest(origin, { path: incoming.url, method: incoming.method, headers }, result => {
    response.writeHead(result.statusCode, result.headers);
    result.pipe(response);
  });
  upstream.on('error', () => response.destroy());
  incoming.pipe(upstream);
});
const privateHeaders = { 'x-bitbuddies-preview': '1' };
const at = Date.now();
const room = { id: 'remote-fixture-room', name: 'Remote fixture', path: '/fixtures/remote-office', slot: 0, seed: 1, createdAt: at };
const agent = { id: 'remote-fixture-agent', sessionId: 'remote-fixture-session', name: 'Remote fixture',
  provider: 'codex', account: 'fixture', kind: 'main', roomId: room.id, look: 'm', status: 'idle',
  startedAt: at, statusSince: at, lastEventAt: at, recent: [], tasks: [], stats: {}, seed: 1 };
const snapshot = { rev: 1, serverTime: at, rooms: [room], agents: [agent], accounts: [], ptys: [],
  meta: { demo: false, messages: true, terminal: true, version: 'test', sources: [], startedAt: at } };
const attachments = [{ id: 'a0000001', name: 'notes.txt', kind: 'text' }, { id: 'a0000002', name: 'page.html', kind: 'page' }];
let browser, registration;
try {
  fixture.listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  office.listen(0, '127.0.0.1');
  await once(office, 'listening');
  const viewerOrigin = `http://127.0.0.1:${office.address().port}`;
  const port = fixture.address().port;
  const register = await fetch(origin + '/api/host/previews', { method: 'POST',
    headers: { ...privateHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ port, project: room.path, label: 'Remote host fixture' }),
  });
  assert.equal(register.status, 201);
  registration = await register.json();
  const devUrl = `http://localhost:${port}/effects?light=day#rocket`;
  const text = `[Recorded preview](${devUrl}) · [Unregistered service](http://127.0.0.1:1024/private) · [Public example](https://example.test/)`;
  const entries = [{ kind: 'assistant', id: 'remote-fixture-message', text, at }];
  const delivery = { id: 'remote-fixture-delivery', headline: 'Remote delivery fixture', text,
    sessionId: agent.sessionId, request: 'Test host actions', attachments,
    startedAt: at - 1000, finishedAt: at, tools: 1, edited: 0 };
  browser = await chromium.launch({ channel: 'chrome', headless: true, downloadsPath: scratch,
    env: { ...process.env, TEMP: scratch, TMP: scratch, TMPDIR: scratch } });

  async function session(remote, owner = true) {
    const page = await browser.newPage({ acceptDownloads: true, locale: 'en-US' });
    page.setDefaultTimeout(10_000);
    await page.route('**/api/access', route => route.fulfill({ json: {
      remote, local: !remote, owner, onHost: !remote, permissions: true, messages: true, terminal: true, spawn: true,
    } }));
    await page.route('**/api/snapshot', route => route.fulfill({ json: snapshot }));
    await page.route('**/api/deliveries', route => route.fulfill({ json: { deliveries: [delivery] } }));
    await page.route('**/api/deliveries/file/a0000002', route => route.fulfill({ body: '<title>Office page</title>', contentType: 'text/html' }));
    await page.addInitScript(({ snapshot, entries, id }) => {
      const Native = window.EventSource;
      window.EventSource = class extends EventTarget {
        constructor(url, options) {
          super();
          const path = new URL(url, location.href).pathname;
          if (path !== '/api/stream' && path !== `/api/agents/${id}/terminal`) return new Native(url, options);
          this.readyState = 1;
          queueMicrotask(() => {
            this.dispatchEvent(new Event('open'));
            this.dispatchEvent(new MessageEvent(path === '/api/stream' ? 'snapshot' : 'init', { data: JSON.stringify(
              path === '/api/stream' ? snapshot : { agentId: id, entries, truncated: false },
            ) }));
          });
        }
        close() { this.readyState = 2; }
      };
    }, { snapshot, entries, id: agent.id });
    return page;
  }

  const local = await session(false);
  const chat = `${viewerOrigin}/?view=chat&agent=${agent.id}&lang=en`;
  await local.goto(chat);
  const direct = local.getByRole('link', { name: 'Recorded preview' });
  await direct.waitFor();
  assert.equal(await direct.getAttribute('href'), devUrl);
  await local.context().close();

  const remote = await session(true);
  await remote.goto(chat);
  const tracked = remote.getByRole('button', { name: 'Recorded preview' });
  await tracked.waitFor();
  const [popup] = await Promise.all([remote.context().waitForEvent('page'), tracked.press('Enter')]);
  await popup.getByRole('heading', { name: 'Office preview fixture' }).waitFor();
  assert.equal(popup.url(), `http://${new URL(origin).hostname}:${registration.port}/effects?light=day#rocket`);
  assert.equal(await popup.evaluate(() => window.opener), null);
  await popup.close();

  const requests = [];
  remote.on('request', request => { if (request.method() === 'POST') requests.push(new URL(request.url()).pathname); });
  await remote.getByRole('button', { name: 'Unregistered service' }).click();
  await remote.getByText('This address only opens on the office computer unless it is registered as a preview.').waitFor();
  assert.ok(!requests.some(path => path.startsWith('/api/previews/')));
  assert.equal(await remote.getByRole('link', { name: 'Public example' }).getAttribute('href'), 'https://example.test/');

  await remote.goto(`${viewerOrigin}/?lang=en`);
  await remote.locator('.on-call-menu__trigger').click();
  await remote.getByRole('button', { name: 'Completed work and its files' }).click();
  await remote.getByRole('button', { name: /Remote delivery fixture/ }).click();
  await remote.getByRole('button', { name: 'View notes.txt' }).click();
  const viewer = remote.getByRole('dialog', { name: 'Attachment' });
  const downloadLink = viewer.getByRole('link', { name: 'Download' });
  const [download] = await Promise.all([remote.waitForEvent('download'), downloadLink.click()]);
  assert.equal(download.suggestedFilename(), 'notes.txt');
  assert.equal(await readFile(await download.path(), 'utf8'), 'Synthetic office notes');
  await viewer.getByRole('button', { name: 'Next' }).click();
  assert.equal(await viewer.getByRole('link', { name: 'Open' }).getAttribute('href'), '/api/deliveries/file/a0000002');
  assert.equal(await downloadLink.count(), 0, 'HTML pages should not be offered as standalone downloads');
  await remote.context().close();

  const reader = await session(true, false);
  const forbidden = [];
  reader.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/previews')) forbidden.push(request.url()); });
  await reader.goto(chat);
  await reader.getByRole('button', { name: 'Recorded preview' }).click();
  await reader.getByText('This address only opens on the office computer unless it is registered as a preview.').waitFor();
  assert.equal(reader.context().pages().length, 1);
  assert.deepEqual(forbidden, []);
  console.log('Chrome verified local links, remote preview grants, rejected unregistered/reader links, and file downloads.');
} finally {
  await browser?.close();
  if (registration) await fetch(`${origin}/api/host/previews/${registration.id}`, { method: 'DELETE', headers: privateHeaders });
  fixture.closeAllConnections();
  office.closeAllConnections();
  await new Promise(resolve => fixture.close(resolve));
  await new Promise(resolve => office.close(resolve));
  await rm(scratch, { recursive: true, force: true });
}
