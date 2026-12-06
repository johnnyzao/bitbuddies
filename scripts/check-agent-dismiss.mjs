import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5847/').origin;
const bundle = process.argv[3] && resolve(process.argv[3]);
const scratch = await mkdtemp(fileURLToPath(new URL('../.runtime/check-agent-dismiss-', import.meta.url)));
const env = { ...process.env, TMP: scratch, TEMP: scratch, TMPDIR: scratch };
let browser;

try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, env });
  const scenarios = ['codex', 'antigravity', 'claude'].flatMap(provider => [
    { provider, hour: '12h', absenceFirst: false },
    { provider, hour: '03h', absenceFirst: true },
  ]);
  for (const { provider, hour, absenceFirst } of scenarios) {
    const id = 'dismiss-fixture-' + provider;
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(6000);
    if (bundle) await page.route(url => url.origin === origin && (url.pathname === '/' || url.pathname.startsWith('/bundle/')), route => {
      const { pathname } = new URL(route.request().url());
      const file = resolve(bundle, pathname === '/' ? 'index.html' : '.' + pathname);
      return file.startsWith(bundle + sep) && existsSync(file) ? route.fulfill({ path: file }) : route.continue();
    });

    await page.route(url => url.origin === origin && url.pathname.startsWith('/api/agents/'), route =>
      route.request().method() === 'GET' ? route.fulfill({ json: { history: [] } }) : route.abort());
    await page.addInitScript(() => {
      const NativeEventSource = window.EventSource;
      window.EventSource = class extends EventTarget {
        constructor(url, options) {
          super();
          if (url !== '/api/stream') return new NativeEventSource(url, options);
          this.readyState = 1;
          window.pushDismissFixture = frame => this.dispatchEvent(new MessageEvent('snapshot', { data: JSON.stringify(frame) }));
          queueMicrotask(() => this.dispatchEvent(new Event('open')));
        }
        close() {}
      };
    });

    const now = Date.now();
    const room = { id: 'dismiss-project', name: 'Dismiss test', path: '/fixtures/dismiss', slot: 0, seed: 1, createdAt: now };
    const agent = {
      id, kind: 'main', provider, roomId: room.id, name: 'Dismiss fixture',
      look: 'm', role: 'Developer', sessionId: id, account: '.' + provider, status: 'idle',
      startedAt: now, statusSince: now, lastEventAt: now, recent: [], tasks: [], stats: { subagents: 0 }, seed: 2,
    };
    let rev = 0;
    const frame = agents => ({
      rev: ++rev, serverTime: Date.now(), rooms: [room], agents, accounts: [],
      meta: { demo: false, sources: [], startedAt: now, version: 'test' },
    });
    const show = agents => page.evaluate(snapshot => window.pushDismissFixture(snapshot), frame(agents));
    const button = page.locator('#ui-drawer .ui-btn--dismiss');
    const gone = page.locator('#ui-drawer .ui-gone');
    const waitForButton = (text, disabled) => page.waitForFunction(({ text, disabled }) => {
      const button = document.querySelector('#ui-drawer .ui-btn--dismiss');
      return button && !button.hidden && button.textContent.trim() === text && button.disabled === disabled;
    }, { text, disabled });

    await page.goto(`${origin}/?lang=pt-PT&hora=${hour}`);
    await page.waitForFunction(() => window.pushDismissFixture && window.bitbuddies?.world);
    await show([agent]);
    await page.evaluate(id => window.bitbuddies.world.select({ type: 'agent', id }), id);
    await waitForButton('Dispensar', false);

    async function requestDismiss() {
      const { promise, resolve } = Promise.withResolvers();
      const path = `**/api/agents/${id}/dismiss`;
      await page.route(path, route => { resolve(route); }, { times: 1 });
      await button.click();
      await waitForButton('Confirmar?', false);
      await button.click();
      await waitForButton('A dispensar…', true);
      return promise;
    }

    if (!absenceFirst) {
      const failed = await requestDismiss();
      await failed.fulfill({ status: 500, json: { error: 'Fixture failure' } });
      await waitForButton('Dispensar', false);
    }

    const request = await requestDismiss();
    if (absenceFirst) {
      await show([]);
      await gone.waitFor();
      await waitForButton('A dispensar…', true);
    }
    await request.fulfill({ status: 204 });
    await waitForButton('Dispensado', true);
    if (!absenceFirst) {
      await show([]);
      await gone.waitFor();
      await waitForButton('Dispensado', true);
    }
    await button.hover();
    assert.equal(await button.getAttribute('aria-busy'), null);
    assert.equal(await button.evaluate(button => getComputedStyle(button).filter), 'grayscale(1)');

    await show([agent]);
    await waitForButton('Dispensar', false);
    await gone.waitFor({ state: 'hidden' });
    await show([]);
    await gone.waitFor();
    await button.waitFor({ state: 'hidden' });
    await page.close();
  }
  console.log('Codex, Antigravity and Claude dismiss passed in day and night: pending, failure, success in both event orders, resume, and ordinary departure.');
} finally {
  try { await browser?.close(); }
  finally { await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}
