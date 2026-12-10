import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5847').origin;
const candidate = process.argv[3];
const runtime = fileURLToPath(new URL('../.runtime/', import.meta.url));
await mkdir(runtime, { recursive: true });
const scratch = await mkdtemp(join(runtime, 'check-intelligence-terminal-'));
const previous = { TMPDIR: process.env.TMPDIR, TEMP: process.env.TEMP, TMP: process.env.TMP };
Object.assign(process.env, { TMPDIR: scratch, TEMP: scratch, TMP: scratch });
let browser;

const cameraPose = page => page.evaluate(() => {
  const { x, y, zoom } = window.bitbuddies.world.debug.camera;
  return { x, y, zoom };
});
// First southern room beside Planning. Common rooms are not simulation sessions.
const frameTerminal = page => page.evaluate(() => window.bitbuddies.world.debug.lookAt(56, 24, 2));

try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const [viewport, hasTouch] of [[{ width: 1440, height: 900 }, false], [{ width: 390, height: 740 }, true]]) {
    const page = await browser.newPage({ viewport, hasTouch, locale: 'en-US' });
    if (candidate) {
      await page.route(url => url.origin === origin && (url.pathname === '/' || url.pathname.startsWith('/bundle/')), async route => {
        const { pathname } = new URL(route.request().url());
        await route.fulfill({ path: pathname === '/' ? join(candidate, 'index.html') : join(candidate, 'bundle', basename(pathname)) });
      });
    }
    await page.goto(origin);
    await page.waitForFunction(() => window.bitbuddies?.store.liveSnapshot);
    await frameTerminal(page);
    const terminal = page.locator('.ic-terminal-launch');
    const dialog = page.locator('#intelligence-center');
    await terminal.waitFor();
    const world = page.locator('#world');
    const bounds = await terminal.boundingBox();
    assert.ok(bounds && bounds.x > 0 && bounds.y > 0 && bounds.x + bounds.width < viewport.width, 'Terminal is inside the viewport');
    assert.ok(Math.abs(bounds.width / bounds.height - 28 / 26) < .02, 'The launch target follows the glass cube');
    assert.equal(await terminal.getAttribute('aria-controls'), 'intelligence-center');
    if (hasTouch) assert.ok(bounds.width >= 44 && bounds.height >= 44, 'The terminal has a touch-sized target');
    else {
      const bareTable = { x: bounds.x - 12, y: bounds.y + bounds.height - 4 };
      assert.equal(await world.evaluate((canvas, { x, y }) => document.elementFromPoint(x, y) === canvas, bareTable), true);
      await page.mouse.click(bareTable.x, bareTable.y);
      assert.equal(await dialog.isVisible(), false, 'The table beside the terminal does not open the panel');
      await frameTerminal(page);
      await terminal.hover();
      assert.equal(await terminal.evaluate(el => getComputedStyle(el, '::before').opacity), '1', 'Hover outlines the terminal');
    }
    const start = await cameraPose(page);
    if (hasTouch) await terminal.tap();
    else await terminal.click();

    await dialog.waitFor();
    assert.equal(await dialog.getAttribute('data-surface'), '', 'The terminal uses the map-to-window transition');
    await dialog.evaluate(el => Promise.allSettled(el.getAnimations().map(anim => anim.finished)));
    assert.ok((await cameraPose(page)).zoom > start.zoom, 'The camera dives toward the terminal');
    assert.equal(await dialog.evaluate(el => el.matches(':modal') && el.contains(document.activeElement)), true);

    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(before => {
      const { x, y, zoom } = window.bitbuddies.world.debug.camera;
      return Math.abs(x - before.x) < 0.1 && Math.abs(y - before.y) < 0.1 && Math.abs(zoom - before.zoom) < 0.01;
    }, start, { timeout: 3000 }).catch(async () => {
      assert.fail(`Camera did not return from ${JSON.stringify(await cameraPose(page))} to ${JSON.stringify(start)} (${viewport.width}px)`);
    });
    if (!hasTouch) {
      await terminal.focus();
      await page.keyboard.press('Enter');
      await dialog.waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      await page.locator('.on-call-menu__trigger').click();
      await page.locator('#office-tools button[aria-controls="intelligence-center"]').click();
      await dialog.waitFor();
      assert.equal(await dialog.getAttribute('data-surface'), null, 'The menu remains a separate shortcut');
    }
    await page.close();
  }
  console.log('Chrome verified the Intelligence cube, its camera transition and return, keyboard, touch and the menu shortcut.');
} finally {
  try { await browser?.close(); }
  finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(scratch, { recursive: true, force: true });
  }
}
