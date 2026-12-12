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

// First southern room beside Planning. Common rooms are not simulation sessions.
const frameTerminal = page => page.evaluate(() => window.bitbuddies.world.debug.lookAt(56, 24, 2));

try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const [viewport, hasTouch] of [[{ width: 1440, height: 900 }, false], [{ width: 390, height: 740 }, true]]) {
    const page = await browser.newPage({ viewport, hasTouch, locale: 'en-US' });
    const context = page.context();
    const failures = [];
    context.on('page', child => child.on('pageerror', e => failures.push(e.message)));
    if (candidate) {
      await context.route(url => url.origin === origin && (url.pathname === '/' || url.pathname.startsWith('/bundle/')), async route => {
        const { pathname } = new URL(route.request().url());
        await route.fulfill({ path: pathname === '/' ? join(candidate, 'index.html') : join(candidate, 'bundle', basename(pathname)) });
      });
    }
    await page.goto(origin + '/?mock=1');
    await page.waitForFunction(() => window.bitbuddies?.store.liveSnapshot);
    await frameTerminal(page);
    const terminal = page.locator('.ic-terminal-launch');
    const dialog = page.locator('#intelligence-center');
    await terminal.waitFor();
    const world = page.locator('#world');
    const bounds = await terminal.boundingBox();
    assert.ok(bounds && bounds.x > 0 && bounds.y > 0 && bounds.x + bounds.width < viewport.width, 'Terminal is inside the viewport');
    assert.ok(Math.abs(bounds.width / bounds.height - 28 / 26) < .02, 'The launch target follows the glass cube');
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
    const [chat] = await Promise.all([page.waitForEvent('popup'), hasTouch ? terminal.tap() : terminal.click()]);
    chat.setDefaultTimeout(15000);
    await chat.locator('.ic-make-leader').first().waitFor();
    assert.equal(new URL(chat.url()).searchParams.get('intelligence'), '1');
    assert.equal(await chat.locator('.ic-reel').count(), 5);
    assert.equal(await dialog.isVisible(), false);
    await chat.locator('#ic-project').selectOption({ index: 1 });
    await chat.locator('.ic-make-leader').first().click();
    const windows = chat.locator('.ic-slot');
    const lever = chat.locator('.ic-lever');
    const cards = chat.locator('.ic-reel');
    assert.equal(await windows.count(), 5);
    assert.ok(await windows.evaluateAll(nodes => new Set(nodes.map(n => n.offsetTop)).size === 1));
    const first = await cards.first().getAttribute('data-seed');
    const selectedEngine = await cards.first().locator('select').first().inputValue();
    await windows.first().click();
    await lever.click();
    assert.equal(await lever.isDisabled(), true);
    assert.equal(await chat.locator('.ic-draw-actions .ic-send-btn').isDisabled(), true);
    await chat.locator('.ic-reels[data-rolling="false"]').waitFor();
    assert.equal(await windows.first().getAttribute('aria-pressed'), 'true');
    assert.equal(await cards.first().getAttribute('data-seed'), first);
    assert.equal(await cards.first().locator('select').first().inputValue(), selectedEngine);
    assert.equal(await cards.first().locator('.ic-make-leader').getAttribute('aria-pressed'), 'true');
    assert.equal(await cards.evaluateAll(nodes => new Set(nodes.map(n => n.dataset.seed)).size), 5);
    for (let i = 1; i < 5; i++) await windows.nth(i).click();
    assert.equal(await lever.isDisabled(), true);
    await windows.last().click();
    assert.equal(await lever.isEnabled(), true);
    await cards.nth(2).locator('.ic-make-leader').click();
    await chat.locator('.ic-draw-actions .ic-send-btn').click();
    await chat.locator('#ic-prompt').fill('Review the sample.');
    await chat.locator('.ic-composer .ic-send-btn').click();
    await chat.locator('.ui-term__who .ui-role--orchestrator').waitFor();
    await chat.getByText('Review the sample.', { exact: true }).waitFor();
    const field = chat.locator('#chat-center-message');
    await field.fill('Keep this draft.');
    await chat.locator('.ic-show-team').click();
    await chat.locator('.ic-side .ic-entry').first().waitFor();
    const roster = chat.locator('.ic-team-list .ic-agent-card');
    assert.equal(await roster.first().locator('.ic-coord-badge').count(), 1);
    const names = await roster.locator('.ic-agent-name').allTextContents();
    assert.equal(names.length, 5);
    assert.equal(await chat.locator('.ic-team-list .ic-agent-card--worker').count(), 4);
    const teamRows = chat.locator('.ui-chat-window__group:not(.is-attention) .ui-chat-window__row[data-team="open"]');
    assert.equal(await teamRows.count(), 5);
    assert.equal(await teamRows.first().evaluate(el => el.classList.contains('is-sub')), false);
    assert.equal(await teamRows.first().locator('.ui-chat-window__meta').textContent().then(s => s.includes('Orchestrator')), true);
    assert.deepEqual((await teamRows.locator('.ui-chat-window__title').allTextContents()).slice(1).sort(), names.slice(1).sort());
    assert.equal(await teamRows.first().locator('.ui-chat-window__title').textContent(), names[0]);
    assert.equal(await chat.locator('.ui-chat-window__row.is-sub[data-team="open"]').count(), 4);
    const circuit = chat.locator('#ui-sidebar .ui-node').filter({ has: chat.locator('.ui-node__head .ui-role--orchestrator') });
    assert.equal(await circuit.locator('.ui-node__head .ui-agent__name').textContent(), names[0]);
    assert.deepEqual((await circuit.locator('.ui-subs__item .ui-agent__name').allTextContents()).sort(), names.slice(1).sort());
    assert.deepEqual(await circuit.locator('.ui-subs__item .ui-role').allTextContents(), Array(4).fill('Agent'));
    assert.equal(await circuit.locator('.ui-subs__caption').textContent(), '4 agents');
    await chat.locator('.ic-close').click();
    assert.equal(await field.inputValue(), 'Keep this draft.');
    await field.press('Enter');
    await chat.locator('.ui-term__pre').filter({ hasText: 'Keep this draft.' }).waitFor();
    assert.equal(await field.inputValue(), '');
    if (hasTouch) await chat.locator('.ui-term__bar .ui-chat-launch__sessions:visible').click();
    await chat.locator('.ui-chat-window__nav-item').first().click();
    await chat.locator('.ui-chat-launch').waitFor();
    if (hasTouch) await chat.locator('.ui-chat-launch__sessions:visible').first().click();
    await teamRows.first().click();
    await chat.getByText('Review the sample.', { exact: true }).waitFor();
    if (hasTouch) await chat.locator('.ui-term__bar .ui-chat-launch__sessions:visible').click();
    await chat.locator('.ui-chat-window__nav-item').first().click();
    await chat.locator('.ui-chat-launch').waitFor();
    if (!hasTouch) {
      await page.locator('.on-call-menu__trigger').click();
      await page.locator('#office-tools button:has(.ic-brain)').click();
    } else await terminal.tap();
    await chat.locator('.ui-term__who .ui-role--orchestrator').waitFor();
    await chat.getByText('Review the sample.', { exact: true }).waitFor();
    assert.deepEqual(failures, []);
    await chat.close();
    await page.close();
  }
  console.log('Chrome verified Intelligence entry, team selection, Bit Circuit and chat hierarchy, follow-up, team messages and returning to the same conversation.');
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
