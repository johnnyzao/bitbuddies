import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5847').origin;
const candidate = process.argv[3];
const scratch = await mkdtemp(fileURLToPath(new URL('../.runtime/surface-overlap-', import.meta.url)));
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    env: { ...process.env, TEMP: scratch, TMP: scratch, TMPDIR: scratch } });
  const page = await browser.newPage({ viewport: { width: 1265, height: 850 }, hasTouch: true });
  page.setDefaultTimeout(10_000);
  if (candidate) {
    await page.route(url => url.origin === origin && (url.pathname === '/' || url.pathname.startsWith('/bundle/')), async route => {
      const { pathname } = new URL(route.request().url());
      await route.fulfill({ path: join(candidate, pathname === '/' ? 'index.html' : pathname.slice(1)) });
    });
  }
  const at = Date.now();
  const agent = {
    id: 'overlap-agent', sessionId: 'overlap-session', account: '.codex', kind: 'main', provider: 'codex',
    roomId: 'overlap-room', name: 'Overlap fixture', look: 'm', role: 'Developer', status: 'idle',
    startedAt: at, statusSince: at, lastEventAt: at, recent: [], tasks: [], stats: {}, seed: 1,
  };
  const snapshot = {
    rev: 1, serverTime: at, agents: [agent], accounts: [], ptys: [],
    rooms: [{ id: agent.roomId, name: 'Overlap room', path: '/fixtures/overlap', slot: 0, seed: 1, createdAt: at }],
    meta: { demo: false, messages: true, terminal: true, version: 'test', sources: [], startedAt: at },
  };
  await page.route('**/api/snapshot', route => route.fulfill({ json: snapshot }));
  await page.addInitScript(snapshot => {
    localStorage.setItem('bitbuddies:prefs', JSON.stringify({ sidebarOpen: false, feedOpen: false }));
    const Native = window.EventSource;
    window.EventSource = class extends EventTarget {
      constructor(url, options) {
        super();
        const path = new URL(url, location.href).pathname;
        if (path !== '/api/stream' && path !== '/api/agents/overlap-agent/terminal') return new Native(url, options);
        this.readyState = 1;
        queueMicrotask(() => {
          this.dispatchEvent(new Event('open'));
          this.dispatchEvent(new MessageEvent(path === '/api/stream' ? 'snapshot' : 'init', {
            data: JSON.stringify(path === '/api/stream' ? snapshot : { agentId: 'overlap-agent', entries: [], truncated: false }),
          }));
        });
      }
      close() {}
    };
  }, snapshot);
  await page.goto(`${origin}/?lang=en`);
  await page.waitForFunction(() => window.bitbuddies?.store.liveSnapshot?.agents.some(a => a.id === 'overlap-agent'));
  await page.evaluate(() => window.bitbuddies.world.select({ type: 'agent', id: 'overlap-agent' }));
  await page.locator('#ui-drawer .ui-term-cta').click();
  const chat = page.locator('.ui-chat-center');
  await chat.waitFor();
  await page.evaluate(() => window.bitbuddies.world.debug.lookAtRoom('core:revisao', 2));
  const screen = page.locator('.ui-review-launch');
  const dialog = page.locator('#review-room');
  await screen.waitFor();

  // Place the real chat over the bottom half of the review screen, as in the
  // expanded chat layout when the camera is high enough.
  const b = await screen.boundingBox();
  assert.ok(b);
  const x = Math.round(b.x + b.width / 2);
  const edge = Math.round(b.y + b.height / 2);
  const covered = [x, Math.round(edge + b.height / 4)];
  const exposed = [x, Math.round(edge - b.height / 4)];
  await chat.evaluate((el, { left, top }) => {
    el.style.setProperty('inset', `${top}px auto auto ${left}px`, 'important');
    el.style.setProperty('width', '400px', 'important');
    el.style.setProperty('height', '320px', 'important');
  }, { left: b.x - 20, top: edge });
  const hit = ([x, y], selector) => page.evaluate(({ x, y, selector }) =>
    Boolean(document.elementFromPoint(x, y)?.closest(selector)), { x, y, selector });
  assert.equal(await hit(covered, '.ui-chat-center'), true, 'The chat receives the pointer on its covered side');
  assert.equal(await hit(exposed, '.ui-review-launch'), true, 'The other half of the asset remains visible');
  await page.mouse.click(...covered);
  assert.equal(await dialog.isVisible(), false, 'A click on the chat must not open the review screen');
  await page.mouse.click(...exposed);
  assert.equal(await dialog.isVisible(), false, 'A partially covered asset cannot be clicked from its exposed side');
  await page.touchscreen.tap(...exposed);
  assert.equal(await dialog.isVisible(), false, 'A partially covered asset cannot be tapped');
  await screen.press('Enter');
  assert.equal(await dialog.isVisible(), false, 'A partially covered asset cannot be activated with the keyboard');

  await chat.locator('.ui-term__close').click();
  await chat.waitFor({ state: 'hidden' });
  await page.evaluate(() => window.bitbuddies.world.select(null));
  await page.locator('#ui-drawer').waitFor({ state: 'hidden' });
  await page.evaluate(() => window.bitbuddies.world.debug.lookAtRoom('core:revisao', 2));
  await screen.click({ trial: true });
  // An outside press can dismiss a floating menu before click reaches the asset.
  const dismissAt = await screen.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.style.cssText = `position:fixed;left:${rect.left}px;top:${rect.top + rect.height / 2}px;width:${rect.width}px;height:40px`;
    document.getElementById('ui').append(menu);
    document.addEventListener('pointerdown', () => menu.remove(), { once: true });
    return [rect.left + rect.width / 2, rect.top + rect.height / 4];
  });
  await page.mouse.click(...dismissAt);
  assert.equal(await dialog.isVisible(), false, 'Dismissing an overlapping menu is not an asset activation');
  await screen.click();
  await dialog.waitFor();
  console.log('Chrome verified chat stacking and mouse, touch and keyboard activation of the review screen.');
} finally {
  try { await browser?.close(); }
  finally { await rm(scratch, { recursive: true, force: true, maxRetries: 3 }); }
}
