import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5847/').origin;
const at = Date.now();
const room = { id: 'image-fixture-room', name: 'Image fixture', path: '/fixtures/chat-images', slot: 0, seed: 1, createdAt: at };
const providers = ['claude', 'codex', 'antigravity'];
const agents = providers.map((provider, i) => ({
  id: `image-fixture-${provider}`, provider, name: `Image ${provider}`, sessionId: `fixture-${provider}`,
  account: `fixture-${provider}`, kind: 'main', roomId: room.id, look: 'm', role: 'Developer', status: 'idle',
  canMessage: true, startedAt: at, statusSince: at, lastEventAt: at, recent: [], tasks: [], stats: {}, seed: i + 1,
}));
const snapshot = { rev: 1, serverTime: at, rooms: [room], agents, accounts: [], ptys: [],
  meta: { demo: false, messages: true, terminal: true, version: 'test', sources: [], startedAt: at } };
const runtime = fileURLToPath(new URL('../.runtime/', import.meta.url));
await mkdir(runtime, { recursive: true });
const scratch = await mkdtemp(join(runtime, 'chat-images-browser-'));
let browser;

try {
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    env: { ...process.env, TEMP: scratch, TMP: scratch, TMPDIR: scratch } });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  page.setDefaultTimeout(10_000);
  await page.addInitScript(snapshot => {
    const Native = window.EventSource;
    window.EventSource = class extends EventTarget {
      constructor(url, options) {
        super();
        const path = new URL(url, location.href).pathname;
        if (path !== '/api/stream' && !path.includes('/image-fixture-')) return new Native(url, options);
        this.readyState = 1;
        queueMicrotask(() => {
          this.dispatchEvent(new Event('open'));
          const stream = path === '/api/stream';
          this.dispatchEvent(new MessageEvent(stream ? 'snapshot' : 'init', { data: JSON.stringify(stream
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
  await page.route('**/api/messages/*/image-input', route => {
    const native = !route.request().url().includes('image-fixture-claude');
    return route.fulfill({ json: { native, maxBytes: native ? 64 * 1024 * 1024 : null } });
  });
  const submissions = [];
  await page.route('**/api/messages', async route => {
    const payload = route.request().postDataJSON();
    submissions.push(payload);
    return route.fulfill({ status: 201, json: { id: `fixture-${submissions.length}`, agentId: payload.agentId,
      status: 'delivered', createdAt: at, updatedAt: at } });
  });
  await page.goto(origin + '/?lang=en');
  await page.waitForFunction(id => window.bitbuddies?.store.liveSnapshot?.agents.some(agent => agent.id === id), agents[0].id);
  await page.evaluate(id => window.bitbuddies.world.select({ type: 'agent', id }), agents[0].id);
  await page.locator('#ui-drawer .ui-term-cta').click();

  const chat = page.locator('.ui-chat-center');
  const field = chat.locator('.ui-msg__input');
  const attach = chat.getByRole('button', { name: 'Attach images' });
  const thumbs = chat.locator('.ui-msg__images img');
  const choose = provider => chat.getByRole('tab', { name: new RegExp(`Image ${provider}`, 'i') }).click();
  const transfer = (target, event) => target.evaluate((element, event) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 2;
    return new Promise(resolve => canvas.toBlob(blob => {
      const data = new DataTransfer();
      data.items.add(new File([blob], `${event}.png`, { type: 'image/png' }));
      element.dispatchEvent(event === 'paste'
        ? new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true })
        : new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
      resolve();
    }));
  }, event);
  const send = async (agent, text, count = 1) => {
    const request = page.waitForRequest(req => req.method() === 'POST' && new URL(req.url()).pathname === '/api/messages');
    await field.press('Enter');
    const payload = (await request).postDataJSON();
    assert.equal(payload.text, text);
    assert.equal(payload.agentId, agent.id);
    assert.equal(payload.images.length, count);
    assert.equal(payload.images[0].mime, 'image/png');
    assert.ok(payload.images[0].data.startsWith('iVBORw0KGgo'));
    await thumbs.first().waitFor({ state: 'detached' });
  };

  await attach.waitFor();
  await attach.click();
  await chat.getByText('Attach images in the session terminal.').waitFor();
  await transfer(field, 'paste');
  assert.equal(await thumbs.count(), 0);
  assert.equal(submissions.length, 0);

  await choose('codex');
  await page.waitForFunction(() => document.querySelector('.ui-msg__attach')?.title === 'Attach images');
  const chooser = page.waitForEvent('filechooser');
  await attach.click();
  const png = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1]);
  await (await chooser).setFiles({ name: 'picked.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await thumbs.first().waitFor();
  assert.equal(await thumbs.first().getAttribute('alt'), 'picked.png');
  await page.waitForFunction(() => document.querySelector('.ui-msg__images img')?.naturalWidth > 0);

  await choose('antigravity');
  await page.waitForFunction(() => document.querySelector('.ui-msg__attach')?.title === 'Attach images');
  assert.equal(await thumbs.count(), 0);
  await transfer(field, 'paste');
  await thumbs.first().waitFor();
  await choose('codex');
  assert.equal(await thumbs.first().getAttribute('alt'), 'picked.png');
  await send(agents[1], '');
  await choose('antigravity');
  assert.equal(await thumbs.first().getAttribute('alt'), 'paste.png');
  await chat.getByRole('button', { name: 'Remove paste.png' }).click();
  assert.equal(await thumbs.count(), 0);
  for (let i = 0; i < 4; i++) await transfer(field, 'paste');
  await transfer(field, 'drop');
  await field.fill('Look at this');
  await send(agents[2], 'Look at this', 5);
  assert.equal(submissions.length, 2);
  console.log('Chat images: native Codex and Antigravity drafts, five-image send and terminal handoff for Claude passed.');
} finally {
  try { await browser?.close(); }
  finally { await rm(scratch, { recursive: true, force: true, maxRetries: 3 }); }
}
