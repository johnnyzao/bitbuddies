import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5847/').origin;
const candidate = process.argv[3] === '-' ? undefined : process.argv[3];
const screenshot = process.argv[4];
const runtime = fileURLToPath(new URL('../.runtime/', import.meta.url));
await mkdir(runtime, { recursive: true });
const scratch = await mkdtemp(join(runtime, 'check-planning-chat-'));
const previous = { TMP: process.env.TMP, TEMP: process.env.TEMP, TMPDIR: process.env.TMPDIR };
Object.assign(process.env, { TMP: scratch, TEMP: scratch, TMPDIR: scratch });
let browser;

const levels = ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
async function routeCandidate(context) {
  if (!candidate) return;
  await context.route(url => url.origin === origin && (url.pathname === '/' || url.pathname.startsWith('/bundle/')), async route => {
    const { pathname } = new URL(route.request().url());
    const path = pathname === '/' ? join(candidate, 'index.html') : join(candidate, 'bundle', basename(pathname));
    if (existsSync(path)) await route.fulfill({ path });
    else await route.fallback();
  });
}
const feature = async (browser, mobile) => {
  const viewport = mobile ? { width: 390, height: 740 } : { width: 1440, height: 900 };
  const context = await browser.newContext({ viewport, hasTouch: mobile, locale: 'en-US' });
  try {
    await context.addInitScript(() => {
      window.planningChatOpenings = [];
      window.planningChatHandoffs = [];
      window.planningChatIgnitions = [];
      let lastComputerClick = null;
      document.addEventListener('click', event => {
        lastComputerClick = event.target instanceof Element && event.target.closest('.ui-planning-chat-launch') ? performance.now() : null;
      }, true);
      document.addEventListener('click', event => {
        const screen = event.target instanceof Element && event.target.closest('.ui-planning-chat-launch')?.querySelector('.ui-planning-chat-screen');
        if (screen) window.planningChatIgnitions.push({
          duration: screen.getAnimations()[0]?.effect.getTiming().duration,
          width: screen.getBoundingClientRect().width,
        });
      });
      const open = window.open;
      window.open = function (...args) {
        if (args[1] === 'bitbuddies-chat' && lastComputerClick !== null) {
          window.planningChatHandoffs.push(performance.now() - lastComputerClick);
          if (window.blockPlanningChatOnce) { window.blockPlanningChatOnce = false; return null; }
        }
        return open.apply(this, args);
      };
      new MutationObserver(records => {
        for (const record of records) for (const node of record.addedNodes) {
          if (!(node instanceof HTMLElement) || !node.classList.contains('ui-chat-crt-opening')) continue;
          window.planningChatOpenings.push({
            interactive: getComputedStyle(node).pointerEvents !== 'none',
            durations: node.getAnimations({ subtree: true }).map(animation => animation.effect.getTiming().duration),
          });
        }
      }).observe(document, { childList: true, subtree: true });
    });
    await routeCandidate(context);
    const page = await context.newPage();
    await page.goto(origin + '/?mock=1&lang=en');
    await page.waitForFunction(() => window.bitbuddies?.store.snapshot);
    await page.evaluate(() => window.bitbuddies.world.debug.lookAt(40, 23, 2.5));
    const computer = page.locator('.ui-planning-chat-launch');
    await computer.waitFor();
    assert.equal(await page.locator('#project-center,.cp-book-launch').count(), 0, 'Legacy Project Center is not mounted');
    assert.equal(await page.locator('.ui-topbar__right').getByRole('button', { name: 'Chat center', exact: true }).count(), 0,
      'There is no duplicate Chat center button outside the profile menu');
    const bounds = await computer.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width < viewport.width, 'The computer is inside the viewport');
    if (mobile) assert.ok(bounds.height >= 44 && bounds.width >= 44);
    const opened = context.waitForEvent('page');
    if (mobile) await computer.tap();
    else { await computer.focus(); await page.keyboard.press('Enter'); }
    const chat = await opened;
    await chat.waitForURL(/view=chat/);
    await chat.locator('.ui-chat-window').waitFor({ state: 'attached' });
    await chat.waitForFunction(() => window.planningChatOpenings.length === 1);
    assert.deepEqual(await chat.evaluate(() => window.planningChatOpenings[0]), { interactive: false, durations: [620, 620, 620] });
    const ignition = await page.evaluate(() => window.planningChatIgnitions[0]);
    assert.ok(ignition?.width > 0 && ignition.duration === 420, 'The monitor screen animates in the office for 420 ms');
    assert.ok((await page.evaluate(() => window.planningChatHandoffs[0])) >= 390, 'The office animation starts before opening the tab');
    assert.equal(new URL(chat.url()).searchParams.has('chat-entry'), false, 'Reloading does not repeat the one-shot effect');
    await chat.locator('.ui-chat-crt-opening').waitFor({ state: 'detached' });
    await chat.evaluate(() => { window.planningChatMarker = 'retained'; });
    await page.locator('.on-call-menu__trigger').click();
    const profileEntry = page.locator('#office-tools .on-call-chat-entry');
    assert.equal(await page.locator('#office-tools .on-call-tool').first().evaluate(el => el.classList.contains('on-call-chat-entry')), true);
    assert.equal(await page.locator('#office-tools').getByRole('button', { name: 'Chat center', exact: true }).count(), 1);
    await profileEntry.click();
    assert.equal(context.pages().length, 2);
    assert.equal(await chat.evaluate(() => window.planningChatMarker), 'retained', 'Profile uses the already-open tab without reloading it');
    await chat.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await chat.evaluate(() => window.planningChatOpenings.length), 1, 'Opening through the profile has no CRT effect');
    if (mobile) await computer.tap();
    else { await computer.focus(); await page.keyboard.press('Enter'); }
    await chat.waitForFunction(() => window.planningChatOpenings.length === 2);
    assert.ok((await page.evaluate(() => window.planningChatHandoffs[1])) >= 390, 'The office animation also precedes tab reuse');
    assert.equal(context.pages().length, 2);
    assert.equal(await chat.evaluate(() => window.planningChatMarker), 'retained', 'The CRT replays without reloading the chat');
    await chat.locator('.ui-chat-crt-opening').waitFor({ state: 'detached' });
    if (!mobile) {
      await page.evaluate(() => { window.blockPlanningChatOnce = true; });
      await computer.click();
      await computer.getByText('Open in a window', { exact: true }).waitFor();
      assert.equal(await chat.evaluate(() => window.planningChatOpenings.length), 2);
      await computer.click();
      await chat.waitForFunction(() => window.planningChatOpenings.length === 3);
      assert.ok((await page.evaluate(() => window.planningChatHandoffs[3])) < 300, 'A blocked tab retries on the user gesture');
      await chat.locator('.ui-chat-crt-opening').waitFor({ state: 'detached' });
      await page.locator('[aria-controls="meeting-board"]').click();
      await page.locator('#meeting-board[data-phase="open"]').waitFor();
      await page.keyboard.press('Escape');
      await page.locator('#meeting-board').waitFor({ state: 'hidden' });
      if (screenshot) {
        await page.evaluate(() => { window.bitbuddies.world.debug.lookAt(40, 22.8, 2); });
        const fixed = await computer.boundingBox();
        await page.mouse.move(8, 100);
        assert.ok(fixed);
        await page.screenshot({ path: screenshot, clip: {
          x: Math.round(fixed.x + fixed.width / 2 - 254), y: Math.round(fixed.y + fixed.height / 2 - 260),
          width: 512, height: 356,
        } });
      }
    }
    await page.evaluate(() => window.bitbuddies.world.setSuspended(true));
    assert.equal(await computer.isVisible(), false, 'The launcher cannot cover another scene');
  } finally { await context.close(); }
};

async function effort(browser) {
  const context = await browser.newContext({ viewport: { width: 390, height: 740 }, hasTouch: true, locale: 'en-US' });
  try {
    await routeCandidate(context);
    const workspace = { root: '/fixture', projects: ['Fixture'], tabs: [], ready: true, attachments: true, effort: true };
    const catalog = { model: 'Sol', default: 'high', models: [
      { id: 'sol', label: 'Sol', levels }, { id: 'short', label: 'Short', levels: ['low', 'high'] },
      { id: 'model-only', label: 'Model only', levels: [] }, { id: 'other', label: 'Other', levels: ['adaptive'] },
    ] };
    await context.route('**/api/bitbuddies/codex/overview*', route => route.fulfill({ json: workspace }));
    await context.route('**/api/bitbuddies/codex/effort*', route => route.fulfill({ json: catalog }));
    await context.route('**/api/**', route => route.request().method() === 'GET'
      || ['/overview', '/effort', '/skills'].some(path => new URL(route.request().url()).pathname.endsWith(path)) ? route.fallback() : route.abort());
    const snapshot = await (await fetch(origin + '/api/snapshot')).json();
    const at = Date.now();
    const room = { id: 'fixture', name: 'Fixture', path: '/fixture/Fixture', slot: 0, seed: 1, createdAt: at };
    const agent = { id: 'test-chat', sessionId: 'test-chat-session', name: 'Test agent', roomId: room.id, account: 'fixture',
      kind: 'main', look: 'f', role: 'Developer', status: 'idle', provider: 'codex', canMessage: false,
      startedAt: at, lastEventAt: at, statusSince: at, seed: 1, recent: [], stats: {}, tasks: [] };
    await context.addInitScript(initial => {
      const Native = window.EventSource;
      window.EventSource = class extends EventTarget {
        readyState = 1;
        constructor(url, options) {
          super();
          const path = new URL(url, location.href).pathname;
          if (path !== '/api/stream' && !path.includes('/test-chat/')) return new Native(url, options);
          queueMicrotask(() => {
            this.dispatchEvent(new Event('open'));
            if (path === '/api/stream') this.dispatchEvent(new MessageEvent('snapshot', { data: JSON.stringify(initial) }));
          });
        }
        close() { this.readyState = 2; }
      };
    }, { ...snapshot, rev: 1, serverTime: at, agents: [agent], rooms: [room], accounts: [], ptys: [],
      meta: { ...snapshot.meta, terminal: true, messages: true, demo: false } });
    const page = await context.newPage();
    await page.goto(origin + '/?view=chat&lang=en');
    const launch = page.locator('.ui-chat-launch');
    const terminal = page.locator('.ui-chat-center.is-window:not(.ui-chat-launch)');
    await terminal.waitFor();
    await terminal.getByRole('button', { name: 'Sessions', exact: true }).click();
    await page.getByRole('button', { name: 'New chat', exact: true }).click();
    const trigger = launch.getByRole('button', { name: 'Model and effort', exact: true });
    await trigger.click();
    const panel = launch.locator('.chat-options');
    const rail = panel.getByRole('slider');
    const model = panel.getByLabel('Model', { exact: true });
    const levelIds = () => panel.locator('[data-level]').evaluateAll(els => els.map(el => el.dataset.level));
    assert.deepEqual(await levelIds(), levels);
    await rail.press('Home');
    await page.waitForFunction(() => {
      const node = document.querySelector('#new-chat-options .effort-thumb');
      return getComputedStyle(node).opacity > .98 && getComputedStyle(node).borderTopLeftRadius === '50%';
    });
    await rail.press('End');
    await page.waitForFunction(() => {
      const panel = document.querySelector('#new-chat-options');
      const thumb = panel.querySelector('.effort-thumb');
      const canvas = panel.querySelector('canvas');
      return getComputedStyle(thumb).opacity === '0' && canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height)
        .data.some((value, i) => i % 4 === 3 && value > 32);
    });
    assert.equal(await panel.locator('.effort-summary span').textContent(), 'Bits');
    await model.selectOption('short');
    assert.deepEqual(await levelIds(), ['low', 'high']);
    await model.selectOption('model-only');
    assert.equal(await rail.isVisible(), false);
    await model.selectOption('other');
    assert.deepEqual(await levelIds(), ['adaptive']);
    await panel.locator('[data-level="adaptive"]').click();
    assert.match(await trigger.textContent(), /adaptive/);
    const bounds = await panel.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390 && bounds.y >= 0 && bounds.y + bounds.height <= 740);
    await rail.press('Escape');
    assert.equal(await panel.isVisible(), false);
    assert.equal(await trigger.evaluate(el => document.activeElement === el), true);
  } finally { await context.close(); }
}

try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  await feature(browser, false);
  await feature(browser, true);
  await effort(browser);
  console.log('Chrome verified the office ignition before switching, the 620 ms reveal on new and reused tabs, the blocked-tab retry, and no effect from the profile.');
} finally {
  try { await browser?.close(); }
  finally {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(scratch, { recursive: true, force: true });
  }
}
