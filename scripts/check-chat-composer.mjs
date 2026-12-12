import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const runtime = fileURLToPath(new URL('../.runtime/', import.meta.url));
await mkdir(runtime, { recursive: true });
const scratch = await mkdtemp(join(runtime, 'chat-composer-'));
const previous = { TMP: process.env.TMP, TEMP: process.env.TEMP, TMPDIR: process.env.TMPDIR };
Object.assign(process.env, { TMP: scratch, TEMP: scratch, TMPDIR: scratch });
const paragraphs = Array.from({ length: 10 }, (_, index) => `Paragraph ${index + 1} with enough text to wrap on a narrow screen.`).join('\n\n');
const last = 'Last line.';

async function fixture(context) {
  const at = Date.now();
  const room = { id: 'fixture', name: 'Fixture', path: '/fixture/Fixture', slot: 0, seed: 1, createdAt: at };
  const agent = {
    id: 'fixture-agent', name: 'Fixture agent', sessionId: 'fixture-session', roomId: room.id, account: 'fixture',
    kind: 'main', look: 'f', role: 'Developer', status: 'working', provider: 'codex', canMessage: false,
    startedAt: at, lastEventAt: at, statusSince: at, seed: 1, recent: [], stats: {}, tasks: [],
  };
  const access = { remote: false, local: true, terminal: true, messages: true, permissions: true };
  const workspace = { root: '/fixture', projects: ['Fixture'], tabs: [], ready: true, attachments: true };
  const snapshot = { rev: 1, serverTime: at, agents: [agent], rooms: [room], accounts: [], ptys: [],
    meta: { terminal: true, messages: true, demo: false, version: 'test', startedAt: at, sources: [] } };
  await context.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/access') return route.fulfill({ json: access });
    if (path === '/api/snapshot') return route.fulfill({ json: snapshot });
    if (path.endsWith('/codex/overview')) return route.fulfill({ json: workspace });
    return route.fulfill({ status: 404 });
  });
  await context.addInitScript(initial => {
    localStorage.setItem('bitbuddies:locale', 'en');
    window.EventSource = class extends EventTarget {
      readyState = 1;
      constructor(url) {
        super();
        queueMicrotask(() => {
          this.dispatchEvent(new Event('open'));
          if (new URL(url, location.href).pathname !== '/api/stream') return;
          const send = snapshot => this.dispatchEvent(new MessageEvent('snapshot', { data: JSON.stringify(snapshot) }));
          send(initial);
          window.completeFixture = () => {
            const at = initial.serverTime + 1;
            const recent = [{ id: 'reply', at, kind: 'respond', text: 'Finished.' }];
            const agents = initial.agents.map(agent => ({ ...agent, status: 'idle', statusSince: at, lastEventAt: at, recent }));
            send({ ...initial, agents, rev: 2, serverTime: at });
          };
        });
      }
      close() { this.readyState = 2; }
    };
  }, snapshot);
}

async function checkEnd(field) {
  const layout = await field.evaluate(input => {
    const toolbar = input.form.querySelector('.cp-compose-bar');
    const field = input.getBoundingClientRect();
    const style = getComputedStyle(input);
    return {
      selection: input.selectionEnd,
      length: input.value.length,
      overflow: input.scrollHeight - input.clientHeight,
      distanceFromEnd: input.scrollHeight - input.clientHeight - input.scrollTop,
      padding: parseFloat(style.paddingBottom),
      bottom: field.bottom,
      toolbarTop: toolbar.getBoundingClientRect().top,
    };
  });
  assert.equal(layout.selection, layout.length, 'The caret stays at the end');
  assert.ok(layout.overflow > 0, 'The textarea scrolls independently');
  assert.ok(layout.distanceFromEnd <= layout.padding + 1, `The last line and caret are inside the scrollable field (${JSON.stringify(layout)})`);
  assert.ok(layout.bottom <= layout.toolbarTop, 'The send controls are below the textarea');
}

let server, browser;
try {
  server = await createServer({
    configFile: fileURLToPath(new URL('../bitbuddies-frontend/vite.config.ts', import.meta.url)),
    cacheDir: join(scratch, 'vite'),
    server: { host: '127.0.0.1', port: 0, watch: null, ws: false },
  });
  await server.listen();
  const { port } = server.httpServer.address();
  const origin = `http://127.0.0.1:${port}`;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const viewport of [{ width: 1200, height: 760 }, { width: 390, height: 620 }]) {
    const context = await browser.newContext({ viewport, permissions: ['clipboard-read', 'clipboard-write'] });
    try {
      await fixture(context);
      const page = await context.newPage();
      page.setDefaultTimeout(7_000);
      await page.goto(origin + '/?view=chat&new=1');
      const field = page.locator('.ui-chat-launch .cp-compose textarea');
      await field.waitFor({ timeout: 10_000 });
      await field.focus();
      await page.evaluate(text => navigator.clipboard.writeText(text), paragraphs + '\n' + last);
      await field.press('Control+v');
      assert.equal(await field.inputValue(), paragraphs + '\n' + last);
      await checkEnd(field);
      await field.fill('');
      for (const paragraph of paragraphs.split('\n\n')) {
        await page.keyboard.insertText(paragraph);
        await field.press('Shift+Enter');
        await field.press('Shift+Enter');
      }
      await page.keyboard.insertText(last);
      await checkEnd(field);
      await field.press('Control+Home');
      await field.press('Control+End');
      await checkEnd(field);
      const mobile = viewport.width < 700;
      const sessions = page.locator('.ui-chat-launch').getByRole('button', { name: 'Sessions', exact: true });
      if (mobile) await sessions.click();
      const bell = page.getByRole('button', { name: 'Completion alerts', exact: true });
      assert.equal(await bell.isVisible(), true, `The completion bell is visible at ${viewport.width}px`);
      await bell.click();
      await page.getByRole('checkbox', { name: 'Enable completion alerts' }).check();
      await bell.press('Escape');
      if (mobile) await page.locator('.ui-chat-window').getByRole('button', { name: 'Close', exact: true }).click();
      await page.evaluate(() => window.completeFixture());
      if (mobile) {
        await page.waitForFunction(() => document.querySelector('.ui-root')?.classList.contains('has-unread-chat-completions'));
        assert.equal(await sessions.evaluate(el => getComputedStyle(el).animationName), 'chat-bell-flash');
        await sessions.click();
      }
      const unread = page.getByRole('button', { name: 'Completion alerts (1)', exact: true });
      await unread.click();
      assert.equal(await unread.evaluate(el => getComputedStyle(el).animationName), 'chat-bell-flash');
      await page.locator('.ui-chat-bell__list').getByRole('button', { name: 'Fixture agent' }).click();
      const chat = page.locator('.ui-chat-center.is-window:not(.ui-chat-launch)');
      await chat.waitFor({ timeout: 10_000 });
      assert.match(await chat.locator('.ui-chat__heading').textContent(), /Fixture agent/);
    } finally { await context.close(); }
  }
  console.log('Chrome verified the last composer line and opening a finished chat from the bell on desktop and mobile.');
} finally {
  try { await browser?.close(); }
  finally {
    try { await server?.close(); }
    finally {
      for (const [name, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      await rm(scratch, { recursive: true, force: true });
    }
  }
}
