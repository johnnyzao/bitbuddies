import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5847/').origin;
const candidate = process.argv[3];
const runtime = fileURLToPath(new URL('../.runtime/', import.meta.url));
await mkdir(runtime, { recursive: true });
const scratch = await mkdtemp(join(runtime, 'check-planning-book-'));
const previous = { TMP: process.env.TMP, TEMP: process.env.TEMP, TMPDIR: process.env.TMPDIR };
Object.assign(process.env, { TMP: scratch, TEMP: scratch, TMPDIR: scratch });
let browser;

const pose = page => page.evaluate(() => {
  const { x, y, zoom } = window.bitbuddies.world.debug.camera;
  return { x, y, zoom };
});

async function settled(dialog) {
  await dialog.evaluate(el => Promise.allSettled(el.getAnimations().map(motion => motion.finished)));
}

async function duration(dialog) {
  return dialog.evaluate(el => el.getAnimations().find(motion => motion.effect.getKeyframes().some(frame => frame.transform))?.effect.getTiming().duration);
}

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
    await page.evaluate(() => window.bitbuddies.world.debug.lookAt(40, 23, 2.5));
    const book = page.locator('.cp-book-launch');
    const dialog = page.locator('#project-center');
    await book.waitFor();
    const start = await pose(page);
    const bounds = await book.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width < viewport.width, 'Book is inside the viewport');

    if (!hasTouch) {
      await page.mouse.click(bounds.x - 6, bounds.y + bounds.height / 2);
      assert.equal(await dialog.isVisible(), false, 'The wood beside the book is not a launcher');
      await book.click();
    } else await book.tap();
    assert.equal(await duration(dialog), 540, 'The book uses the board entrance timing');
    await settled(dialog);
    assert.ok((await pose(page)).zoom > start.zoom, 'The camera moves closer to the book');
    assert.equal(await dialog.evaluate(el => el.matches(':modal') && el.contains(document.activeElement)), true);

    await page.keyboard.press('Escape');
    assert.equal(await duration(dialog), 410, 'The book uses the board return timing');
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(before => {
      const { x, y, zoom } = window.bitbuddies.world.debug.camera;
      return Math.abs(x - before.x) < 0.1 && Math.abs(y - before.y) < 0.1 && zoom === before.zoom;
    }, start);
    if (!hasTouch) {
      assert.equal(await book.evaluate(el => el === document.activeElement), true, 'Focus returns to the book');
      await page.keyboard.press('Enter');
      await dialog.waitFor({ state: 'visible' });
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      assert.deepEqual(await pose(page), start, 'Closing during approach restores the camera immediately');

      const board = page.locator('[aria-controls="meeting-board"]');
      await board.click();
      await page.locator('#meeting-board[data-phase="open"]').waitFor();
      assert.equal(await dialog.isVisible(), false, 'The board still opens notes instead');
      await page.keyboard.press('Escape');
      await page.locator('#meeting-board').waitFor({ state: 'hidden' });

      await page.locator('.on-call-menu__trigger').click();
      assert.equal(await page.locator('#office-tools').getByRole('button', { name: 'New agent', exact: true, includeHidden: true }).count(), 0);
      assert.equal(await page.locator('#ui-spawn').count(), 0, 'The legacy launcher is not mounted');
      await page.locator('#office-tools button[aria-controls="project-center"]').click();
      assert.equal(await duration(dialog), 230, 'The toolbar keeps its normal entrance');
      assert.equal(await dialog.getAttribute('data-surface'), null);
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
    }
    await page.evaluate(() => window.bitbuddies.world.setSuspended(true));
    assert.equal(await book.isVisible(), false, 'The launcher cannot cover another scene');
    await page.close();
  }
  console.log('Chrome verified the book, camera return, keyboard, touch, planning board, and toolbar.');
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
