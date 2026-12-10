import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { resolve, join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer as createVite, createLogger } from 'vite';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5847/').origin;
const at = Date.now();
const room = { id: 'preview-fixture-room', name: 'Preview fixture', path: '/fixtures/chat-preview', slot: 0, seed: 1, createdAt: at };
const agents = ['writer', 'reader'].map((role, i) => ({
  id: `preview-fixture-${role}`, sessionId: `preview-fixture-session-${role}`, name: `Preview ${role}`,
  provider: 'codex', account: 'preview-fixture-account', kind: 'main', roomId: room.id, look: 'm', role: 'Developer',
  status: 'idle', canMessage: i === 0, startedAt: at, statusSince: at, lastEventAt: at, recent: [], tasks: [], stats: {}, seed: i + 1,
}));
const snapshot = { rev: 1, serverTime: at, rooms: [room], agents, accounts: [], ptys: [],
  meta: { demo: false, messages: true, terminal: true, version: 'test', sources: [], startedAt: at } };
const runtime = resolve(fileURLToPath(new URL('../.runtime/', import.meta.url)));
await mkdir(runtime, { recursive: true });
const scratch = await mkdtemp(join(runtime, 'chat-preview-request-'));
const scratchRelative = relative(runtime, scratch);
assert.ok(scratchRelative.startsWith('chat-preview-request-') && !isAbsolute(scratchRelative));
let revision = 'rev-one';
const fixture = createServer((request, response) => {
  const { pathname } = new URL(request.url, 'http://localhost');
  if (pathname === '/revision') {
    response.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' }).end(revision);
    return;
  }
  if (pathname === '/unbridged') response.setHeader('Content-Security-Policy', "script-src 'none'");
  response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(`<!doctype html>
    <meta name="bitbuddies-preview-revision" content="${revision}">
    <meta name="bitbuddies-preview-state" content="camera=overview">
    <button id="siren" aria-label="Siren" style="width: 90px; height: 36px">0</button>
    <a href="/unbridged">Unbridged page</a>
    <div><canvas width="170" height="90" style="background: #369"></canvas></div>
    <output>${revision}</output>
    <script>
      const siren = document.getElementById('siren');
      siren.onclick = () => siren.textContent = Number(siren.textContent) + 1;
      setInterval(async () => { document.querySelector('output').value = await (await fetch('/revision')).text(); }, 180);
      if (location.pathname === '/') history.replaceState(null, '', '/effects?light=day#rocket');
    </script>`);
});
let browser;
let vite;
const registrations = [];
const host = { 'x-bitbuddies-preview': '1' };
const selections = [];
const registerPreview = async (data) => {
  const response = await fetch(origin + '/api/host/previews', { method: 'POST',
    headers: { ...host, 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
  assert.equal(response.status, 201);
  registrations.push(await response.json());
};
try {
  fixture.listen(0, '127.0.0.1');
  await once(fixture, 'listening');
  await registerPreview({ port: fixture.address().port, project: room.path, label: 'Siren fixture' });
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    env: { ...process.env, TEMP: scratch, TMP: scratch, TMPDIR: scratch } });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  page.setDefaultTimeout(12_000);
  await page.addInitScript(snapshot => {
    const Native = window.EventSource;
    window.EventSource = class extends EventTarget {
      constructor(url, options) {
        super();
        const path = new URL(url, location.href).pathname;
        if (path !== '/api/stream' && !path.includes('/preview-fixture-')) return new Native(url, options);
        this.readyState = 1;
        queueMicrotask(() => {
          this.dispatchEvent(new Event('open'));
          this.dispatchEvent(new MessageEvent(path === '/api/stream' ? 'snapshot' : 'init', { data: JSON.stringify(path === '/api/stream'
            ? snapshot : { agentId: path.split('/')[3], entries: [], truncated: false }) }));
        });
      }
      close() { this.readyState = 2; }
    };
  }, snapshot);
  await page.route('**/api/access', route => route.fulfill({ json: {
    local: true, remote: false, permissions: true, messages: true, terminal: true,
  } }));
  await page.route('**/api/snapshot', route => route.fulfill({ json: snapshot }));
  await page.route('**/api/messages/*/skills', route => route.fulfill({ json: { skills: [] } }));
  await page.route('**/api/messages/*/image-input', route => route.fulfill({ json: { native: true, maxBytes: 32_000 } }));
  await page.route('**/api/messages', async route => {
    const payload = route.request().postDataJSON();
    selections.push(payload);
    await route.fulfill({ status: 201, json: { id: 'preview-fixture-message', agentId: payload.agentId,
      status: 'delivered', createdAt: at, updatedAt: at } });
  });
  await page.goto(`${origin}/?view=chat&agent=${agents[0].id}&lang=en`);
  const chat = page.locator('.ui-chat-center');
  const panel = chat.locator('.ui-chat-preview');
  const card = chat.locator('.ui-chat-preview__card').filter({ hasText: 'Siren fixture' });
  const open = () => card.getByRole('button', { name: 'Open', exact: true }).click();
  const review = () => panel.getByRole('button', { name: 'Request changes' }).click();
  const comment = number => panel.locator(`[data-mark="${number}"] textarea`);
  const mode = name => panel.getByRole('button', { name, exact: true });
  const frame = panel.frameLocator('iframe');
  const siren = frame.getByRole('button', { name: 'Siren' });
  const switchTo = id => page.evaluate(agent => {
    const channel = new BroadcastChannel('bitbuddies-chat-window');
    channel.postMessage({ kind: 'open-chat', agent });
    channel.close();
  }, id);

  await open();
  await siren.click();
  assert.equal(await siren.textContent(), '1');
  await review();
  await mode('Element').click();
  const button = await siren.boundingBox();
  await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
  await comment(1).fill('Make the siren flare brighter.');
  assert.equal(await panel.locator('.ui-preview-request__outline span').textContent(), '1');
  assert.equal(await siren.textContent(), '1', 'marking must not click the underlying control');
  await panel.getByText('Adjust', { exact: true }).click();
  const adjust = panel.locator('.ui-preview-adjustment');
  const originalColour = await siren.evaluate(node => getComputedStyle(node).color);
  const originalOpacity = await siren.evaluate(node => getComputedStyle(node).opacity);
  await adjust.getByLabel('Text', { exact: true }).fill('Temporary siren');
  await adjust.getByLabel('Font size (px)').fill('27');
  await adjust.getByLabel('Text colour (hex)').fill('#1199ff');
  await mode('Apply temporarily').click();
  await adjust.getByText('Temporary changes are visible in this page.').waitFor();
  assert.equal(await siren.textContent(), 'Temporary siren');
  assert.equal(await siren.evaluate(node => getComputedStyle(node).fontSize), '27px');
  assert.equal(await siren.evaluate(node => getComputedStyle(node).color), 'rgb(17, 153, 255)');
  await mode('Undo changes').click();
  await adjust.getByText('Temporary changes undone.').waitFor();
  assert.equal(await siren.textContent(), '1');
  assert.equal(await siren.evaluate(node => getComputedStyle(node).color), originalColour);
  await adjust.getByLabel('Opacity (0–1)').fill('0.45');
  await mode('Apply temporarily').click();
  await adjust.getByText('Temporary changes are visible in this page.').waitFor();
  assert.equal(await siren.evaluate(node => getComputedStyle(node).opacity), '0.45');
  await panel.getByText('Adjust', { exact: true }).click();
  await mode('Area').click();
  const canvas = await frame.locator('canvas').boundingBox();
  await page.mouse.move(canvas.x + 5, canvas.y + 5);
  await page.mouse.down();
  await page.mouse.move(canvas.x + 90, canvas.y + 55, { steps: 4 });
  await page.mouse.up();
  await comment(2).fill('Put the rocket in this area.');
  await panel.getByRole('button', { name: 'Close the preview' }).click();
  await open();
  await review();
  assert.equal(await comment(1).inputValue(), 'Make the siren flare brighter.');
  assert.equal(await comment(2).inputValue(), 'Put the rocket in this area.');

  await switchTo(agents[1].id);
  await open();
  await frame.getByRole('link', { name: 'Unbridged page' }).click();
  await review();
  await page.waitForFunction(() => document.querySelectorAll('.ui-preview-request__bar button')[0]?.disabled);
  assert.equal(await comment(1).count(), 0, 'project previews must not share session drafts');
  await mode('Whole view').click();
  await comment(1).fill('This page can be described manually.');
  assert.equal(await mode('Add to message').isEnabled(), false);
  assert.equal(await mode('Copy summary').isEnabled(), true);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin });
  await mode('Copy summary').click();
  await panel.getByText('Preview request copied.').waitFor();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /This page can be described manually\./);

  await switchTo(agents[0].id);
  await open();
  await review();
  assert.equal(await comment(1).inputValue(), 'Make the siren flare brighter.');
  const field = chat.locator('.ui-msg__input');
  await field.fill('Keep the camera steady.');
  await mode('Add to message').click();
  assert.equal(selections.length, 0, 'adding the context must not send it');
  assert.ok((await field.inputValue()).startsWith('Keep the camera steady.\n\n'));
  await page.waitForFunction(() => document.querySelector('.ui-msg__attach')?.title === 'Attach images');
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1]);
  await chat.locator('.ui-msg__attach + input[type=file], input[type=file][accept*="image/png"]').setInputFiles({
    name: 'fixture-capture.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
  });
  await chat.getByRole('img', { name: 'fixture-capture.png' }).waitFor();
  await chat.getByRole('button', { name: 'Remove fixture-capture.png' }).click();
  const sent = page.waitForResponse(response => response.url() === origin + '/api/messages' && response.status() === 201);
  await field.press('Enter');
  await sent;
  assert.equal(selections.length, 1);
  assert.equal(selections[0].agentId, agents[0].id);
  assert.ok(!selections[0].images?.length);
  const contexts = selections[0].text.split('\n').filter(line => line.startsWith('Page context')).map(line => JSON.parse(line.slice(line.indexOf('{'))));
  assert.equal(contexts.length, 2);
  assert.equal(contexts[0].element.id, 'siren');
  assert.deepEqual(contexts[0].adjustments, { opacity: { before: originalOpacity, after: '0.45' } });
  assert.equal(contexts[1].area.width, 85);
  for (const context of contexts) {
    assert.equal(context.route, '/effects?light=day#rocket');
    assert.equal(context.revision, 'rev-one');
    assert.equal(context.state, 'camera=overview');
    assert.ok(context.viewport.width > 100 && context.viewport.height > 100);
    assert.deepEqual(context.scroll, { x: 0, y: 0 });
  }
  await siren.click();
  const current = await siren.textContent();
  revision = 'rev-two';
  await frame.getByText('rev-two', { exact: true }).waitFor();
  assert.equal(await siren.textContent(), current, 'the open page retained its runtime state');
  assert.equal(await siren.evaluate(node => getComputedStyle(node).opacity), originalOpacity);
  await mode('Compare revisions').click();
  const comparison = panel.getByRole('region', { name: 'Compare revisions' });
  await comparison.getByText('Make the siren flare brighter.').waitFor();
  await comparison.getByRole('checkbox', { name: 'Mark point 1 as reviewed' }).check();
  const picture = async (colour, name) => ({
    name, mimeType: 'image/png', buffer: Buffer.from(await page.evaluate(colour => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 12;
      const paint = canvas.getContext('2d');
      paint.fillStyle = colour;
      paint.fillRect(0, 0, 12, 12);
      return canvas.toDataURL().split(',')[1];
    }, colour), 'base64'),
  });
  await comparison.getByLabel('Before screenshot', { exact: true }).setInputFiles(await picture('#ff0000', 'before.png'));
  await comparison.getByLabel('After screenshot', { exact: true }).setInputFiles(await picture('#00ff00', 'after.png'));
  await comparison.getByRole('button', { name: 'Overlay', exact: true }).click();
  await comparison.getByRole('slider').fill('65');
  await comparison.getByRole('button', { name: 'Changed pixels', exact: true }).click();
  await comparison.getByText('144 of 144 pixels changed.').waitFor();
  await comparison.getByRole('button', { name: 'Close comparison' }).click();
  await mode('Compare revisions').click();
  assert.equal(await comparison.getByRole('checkbox', { name: 'Mark point 1 as reviewed' }).isChecked(), true);
  await comparison.getByRole('button', { name: 'Close comparison' }).click();
  await page.setViewportSize({ width: 760, height: 900 });
  const tabs = chat.getByRole('navigation', { name: 'Conversation and page' });
  await tabs.getByRole('button', { name: 'Conversation' }).click();
  await field.fill('Keep this narrow-layout draft.');
  await tabs.getByRole('button', { name: 'Page' }).click();
  await review();
  await mode('Whole view').click();
  await comment(1).fill('Move this in the narrow layout.');
  await mode('Add to message').click();
  assert.match(await field.inputValue(), /^Keep this narrow-layout draft\.[\s\S]+Move this in the narrow layout\./);
  assert.equal(await field.evaluate(node => node === document.activeElement), true);

  await page.setViewportSize({ width: 1440, height: 900 });
  await mode('Compare revisions').click();
  await comparison.getByLabel('Before screenshot', { exact: true }).setInputFiles(await picture('#ff0000', 'before.png'));
  await comparison.getByRole('button', { name: 'Save in this browser' }).first().click();
  await comparison.getByText('Screenshot saved in this browser.').waitFor();
  const before = comparison.getByLabel('Saved before screenshot');
  await before.waitFor();
  const first = await before.locator('option').nth(1).getAttribute('value');
  await comparison.getByLabel('After screenshot', { exact: true }).setInputFiles(await picture('#00ff00', 'after.png'));
  await comparison.getByRole('button', { name: 'Save in this browser' }).last().click();
  await comparison.getByText('Screenshot saved in this browser.').waitFor();
  await before.locator('option').nth(2).waitFor({ state: 'attached' });
  await switchTo(agents[1].id);
  await open();
  await mode('Compare revisions').click();
  await before.waitFor({ state: 'hidden' });
  await switchTo(agents[0].id);
  await page.reload();
  const launch = async (url) => {
    const urlField = chat.getByRole('textbox', { name: 'Preview URL' });
    if (!await urlField.isVisible()) await chat.getByRole('button', { name: 'Open preview URL' }).click();
    await urlField.fill(url);
    await urlField.press('Enter');
  };
  await launch('https://outside.example:5173/nope');
  await chat.getByText('Paste the URL of a preview registered for this conversation.').waitFor();
  await launch(`http://localhost:${fixture.address().port}/from-paste?light=night#canvas`);
  await siren.waitFor();
  assert.equal(await siren.evaluate(() => location.pathname + location.search + location.hash), '/from-paste?light=night#canvas');
  await mode('Compare revisions').click();
  await before.locator('option').nth(2).waitFor({ state: 'attached' });
  const saved = await before.locator('option').evaluateAll(options => options.map(option => option.value).filter(Boolean));
  assert.ok(saved.includes(first));
  await before.selectOption(first);
  await comparison.getByLabel('Saved after screenshot').selectOption(saved.find(id => id !== first));
  await comparison.getByRole('button', { name: 'Changed pixels', exact: true }).click();
  await comparison.getByText('144 of 144 pixels changed.').waitFor();
  await comparison.getByRole('button', { name: 'Close comparison' }).click();

  const viteRoot = join(scratch, 'vite');
  await mkdir(viteRoot);
  const component = join(viteRoot, 'caption.ts');
  const good = value => `export const caption: string = ${JSON.stringify(value)};`;
  await writeFile(component, good('Build ready'));
  await writeFile(join(viteRoot, 'index.html'), '<button id="counter">0</button><output></output><script type="module" src="/main.js"></script>');
  await writeFile(join(viteRoot, 'main.js'), `import { caption } from './caption.ts';
    const label = document.querySelector('output'); label.textContent = caption;
    document.querySelector('button').onclick = event => event.currentTarget.textContent = +event.currentTarget.textContent + 1;
    if (import.meta.hot) import.meta.hot.accept('./caption.ts', next => { if (next) label.textContent = next.caption; });`);
  vite = await createVite({ configFile: false, root: viteRoot, cacheDir: join(viteRoot, 'cache'), customLogger: createLogger('silent'),
    server: { host: '127.0.0.1', port: 0, allowedHosts: true }, optimizeDeps: { noDiscovery: true, include: [] } });
  await vite.listen();
  const vitePort = vite.httpServer.address().port;
  await registerPreview({ port: vitePort, session: agents[0].sessionId, project: room.path, label: 'Vite fixture' });
  await switchTo(agents[1].id);
  await panel.waitFor({ state: 'hidden' });
  await launch(`http://localhost:${vitePort}/?fixture=1`);
  await chat.getByText('Paste the URL of a preview registered for this conversation.').waitFor();
  assert.equal(await panel.isVisible(), false, 'a pasted address cannot open another session’s preview');
  await switchTo(agents[0].id);
  await chat.locator('.ui-chat-preview__card').filter({ hasText: 'Vite fixture' }).waitFor();
  await launch(`http://localhost:${vitePort}/?fixture=1`);
  const buildPanel = panel.locator('.ui-chat-preview__diagnostic');
  const counter = frame.getByRole('button', { name: '0' });
  await frame.getByText('Build ready', { exact: true }).waitFor();
  await counter.evaluate(() => console.error('Fixture runtime error, not a build diagnostic'));
  assert.equal(await panel.getAttribute('data-state'), 'ready');
  await counter.click();
  await mode('Compare revisions').click();
  await before.waitFor({ state: 'hidden' });
  await comparison.getByRole('button', { name: 'Close comparison' }).click();
  await writeFile(component, 'export const caption: string = ;');
  await buildPanel.waitFor();
  assert.match(await buildPanel.textContent(), /expression|syntax|unexpected|parse/i);
  await frame.locator('vite-error-overlay').waitFor();
  assert.equal(await panel.getAttribute('data-state'), 'compile-error');
  await frame.locator('vite-error-overlay').evaluate(overlay => overlay.click());
  await frame.locator('vite-error-overlay').waitFor({ state: 'detached' });
  await panel.waitFor();
  assert.equal(await panel.getAttribute('data-state'), 'compile-error', 'dismissing the overlay does not repair the build');
  await writeFile(component, good('Build recovered'));
  await frame.getByText('Build recovered', { exact: true }).waitFor();
  await buildPanel.waitFor({ state: 'hidden' });
  assert.equal(await frame.locator('#counter').textContent(), '1', 'Vite hot recovery must not reload the page');
  await vite.close();
  vite = undefined;
  await panel.getByText('The server stopped', { exact: true }).waitFor({ timeout: 20_000 });
  assert.equal(await panel.getAttribute('data-state'), 'offline');
  assert.equal(await buildPanel.isVisible(), false);
  console.log('Preview review passed: scoped requests, comparison and browser history, eligible URLs, Vite diagnosis and hot recovery, and a stopped server.');
} finally {
  try { await browser?.close(); }
  finally {
    try {
      await vite?.close();
      for (const registration of registrations) {
        const closed = await fetch(`${origin}/api/host/previews/${encodeURIComponent(registration.id)}/close`,
          { method: 'POST', headers: { ...host, 'Content-Type': 'application/json' }, body: '{}' });
        assert.ok(closed.status === 204 || closed.status === 404, 'fixture preview teardown must succeed');
      }
    } finally {
      if (fixture.listening) await new Promise(resolve => fixture.close(resolve));
      await rm(scratch, { recursive: true, force: true, maxRetries: 3 });
    }
  }
}
