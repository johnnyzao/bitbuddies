import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { basename, join } from 'node:path';
import { chromium } from 'playwright-core';

// Run against the local office with its history and timeline endpoints available.
const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5847/').origin;
const candidate = process.argv[3];
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const menuTrigger = '.on-call-menu__trigger';
const tools = [
  ['My day', '#ui-day'],
  ['Session history', '#ui-history'],
  ['Project Center', '#project-center'],
  ['Replay the day', '#ui-timelapse'],
  ['Settings', '#ui-settings'],
  ['Help', '#ui-help'],
];

async function openTool(page, label) {
  await page.locator(menuTrigger).click();
  await page.locator('#office-tools button').filter({ hasText: new RegExp(`^${label}$`) }).click();
}

async function scene(viewport, theme, reducedMotion, bundle) {
  const page = await browser.newPage({ viewport, locale: 'en-US', reducedMotion });
  if (bundle) {
    await page.route(url => url.origin === origin && (url.pathname === '/' || url.pathname.startsWith('/bundle/')), async route => {
      const { pathname } = new URL(route.request().url());
      const file = pathname === '/' ? join(bundle, 'index.html') : join(bundle, 'bundle', basename(pathname));
      if (existsSync(file)) await route.fulfill({ path: file });
      else await route.continue();
    });
  }
  await page.goto(origin);
  await page.locator(menuTrigger).waitFor();
  // Change daylight through the real settings UI, then check the reopened windows.
  if (theme) {
    await openTool(page, 'Settings');
    await page.locator('#ui-settings').getByRole('radio', { name: theme === 'dia' ? 'Always day' : 'Always night' }).click();
    await page.keyboard.press('Escape');
    await page.locator('#ui-settings').waitFor({ state: 'hidden' });
    await page.waitForFunction(theme => document.documentElement.dataset.theme === theme, theme);
  }
  return page;
}

try {
  if (candidate) {
    const baseline = await scene({ width: 1440, height: 900 }, null, 'no-preference');
    await openTool(baseline, 'Replay the day');
    const bar = baseline.locator('.ui-lapse');
    await bar.waitFor();
    const { gap } = await bar.evaluate(el => ({
      gap: innerHeight - el.getBoundingClientRect().bottom - parseFloat(getComputedStyle(el).getPropertyValue('--free-bottom')),
    }));
    assert.ok(Math.abs(gap - 2) <= 1, `Unexpected baseline offset: ${gap}px`);
    await baseline.close();
  }

  for (const [viewport, theme, reducedMotion] of [
    [{ width: 1440, height: 900 }, 'noite', 'no-preference'],
    [{ width: 390, height: 740 }, 'dia', 'reduce'],
  ]) {
    const page = await scene(viewport, theme, reducedMotion, candidate);
    for (const [label, selector] of tools) {
      const replay = label === 'Replay the day';
      await openTool(page, label);
      const popup = page.locator(selector);
      await popup.waitFor();
      await popup.evaluate(async el => {
        await Promise.all(el.getAnimations().map(motion => motion.finished.catch(() => {})));
      });
      const layout = await popup.evaluate(el => {
        const { x, y, width, height, bottom } = el.getBoundingClientRect();
        const css = getComputedStyle(el);
        const backdrop = getComputedStyle(el, '::backdrop');
        return {
          centerX: x + width / 2 - innerWidth / 2,
          centerY: y + height / 2 - innerHeight / 2,
          inside: x >= 0 && y >= 0 && x + width <= innerWidth && bottom <= innerHeight,
          surface: css.backgroundColor,
          expectedSurface: css.getPropertyValue('--bitbuddies-color-surface').trim(),
          radius: css.borderRadius,
          modal: el.matches(':modal'),
          backdrop: backdrop.backgroundColor,
          gapToFeed: innerHeight - bottom - parseFloat(css.getPropertyValue('--free-bottom')),
          hasFocus: el.contains(document.activeElement),
          mapUnblocked: [0.25, 0.5, 0.75].some(x => [0.3, 0.4, 0.5].some(y =>
            document.elementFromPoint(innerWidth * x, innerHeight * y)?.id === 'world')),
        };
      });
      assert.equal(layout.radius, '5px', label);
      const hex = layout.expectedSurface.match(/[a-f\d]{2}/gi);
      assert.equal(layout.surface, `rgb(${hex.map(pair => parseInt(pair, 16)).join(', ')})`, label);
      assert.ok(layout.inside && Math.abs(layout.centerX) <= 1, label);
      assert.ok(layout.hasFocus, `${label} should receive focus`);
      assert.equal(layout.modal, !replay, label);
      if (replay) {
        assert.ok(layout.centerY > 0 && layout.mapUnblocked, `Replay layout at ${viewport.width}px: ${JSON.stringify(layout)}`);
        assert.ok(Math.abs(layout.gapToFeed - 18) <= 1, `Replay offset was ${layout.gapToFeed}px`);
        await popup.getByRole('button', { name: 'Back to live' }).click();
      } else {
        assert.ok(Math.abs(layout.centerY) <= 1, `${label} is not vertically centered`);
        assert.equal(layout.backdrop, 'rgba(15, 25, 30, 0.816)', label);
        if (selector === '#ui-history') {
          const search = popup.getByRole('searchbox');
          await search.fill('popup regression query');
          await page.keyboard.press('Escape');
          assert.equal(await search.inputValue(), '');
          assert.ok(await popup.isVisible(), 'The first Escape should clear the filter');
        }
        if (selector === '#ui-help') await page.mouse.click(2, 2);
        else await page.keyboard.press('Escape');
      }
      await popup.waitFor({ state: 'hidden' });
      await page.waitForFunction(selector => document.activeElement?.matches(selector), menuTrigger);
    }
    console.log(`All six menu windows passed at ${viewport.width} × ${viewport.height} (${theme}).`);
    await page.close();
  }
} finally {
  await browser.close();
}
