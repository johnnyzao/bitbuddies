import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5847').origin;
const live = process.argv.includes('--live');
const scratch = await mkdtemp(fileURLToPath(new URL('../.runtime/project-changes-browser-', import.meta.url)));
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    env: { ...process.env, TMP: scratch, TEMP: scratch, TMPDIR: scratch } });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(20_000);
  await page.addInitScript(() => {
    localStorage.setItem('bitbuddies:locale', 'en');
    localStorage.setItem('bitbuddies:prefs', JSON.stringify({ sidebarOpen: false, feedOpen: false }));
  });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));

  await page.goto(origin + '/?mock=1&lang=en');
  await page.waitForFunction(() => window.bitbuddies?.store.snapshot?.rooms.some(room => room.slot === 0));
  const firstRoom = await page.evaluate(() => {
    const room = window.bitbuddies.store.snapshot.rooms.find(room => room.slot === 0);
    window.bitbuddies.world.debug.lookAtRoom(room.id, 2);
    return room;
  });
  const badge = page.locator('.ui-git-badge').filter({ hasText: '2' }).and(page.getByRole('button',
    { name: firstRoom.name + ' · Project changes · 2 changed files · 1 outgoing commit', exact: true }));
  const dialog = page.getByRole('dialog', { name: 'Project changes · ' + firstRoom.name });
  await badge.click();
  await dialog.waitFor();
  await dialog.locator('.ui-git__hunk').first().waitFor();
  assert.ok((await dialog.boundingBox()).width > 1250, 'The approved larger window uses most of a desktop viewport');
  const svg = '.ui-git__glyph svg';
  const mapPath = await badge.locator(svg + ' path').getAttribute('d');
  assert.ok(mapPath && mapPath === await dialog.locator(svg + ' path').getAttribute('d'));
  assert.equal(await badge.locator(svg).evaluate(el => el.clientWidth), 16);
  assert.equal(await dialog.locator(svg).evaluate(el => el.clientWidth), 32);
  const filter = dialog.getByRole('searchbox', { name: 'Filter files by path' });
  await filter.fill('src/');
  await dialog.getByRole('button', { name: 'docs/notes.md · Untracked' }).waitFor({ state: 'hidden' });
  await dialog.getByRole('button', { name: 'src/limits.ts · Modified' }).click();
  const patch = dialog.locator('.ui-git__patch');
  const addition = patch.locator('.ui-git__line--add').filter({ hasText: 'export const limit = 15;' });
  await addition.waitFor();
  assert.deepEqual(await addition.locator('.ui-git__line-number').allTextContents(), ['', '1']);
  await dialog.getByRole('button', { name: 'View in next commit' }).click();
  await patch.locator('.ui-git__line--add').filter({ hasText: 'export const limit = 12;' }).waitFor();
  assert.equal(await filter.inputValue(), 'src/');
  assert.equal(await dialog.getByRole('button', { name: 'src/limits.ts · Modified' }).getAttribute('aria-current'), 'true');
  await dialog.getByRole('button', { name: 'Not pushed · 1' }).click();
  await dialog.getByText('Add an invoice check', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(await badge.evaluate(node => document.activeElement === node), true, 'Focus returns to the room badge');

  await page.setViewportSize({ width: 420, height: 770 });
  await page.keyboard.press('Escape'); // A sidebar open on desktop becomes an overlay at this width.
  await page.evaluate(room => window.bitbuddies.world.debug.lookAtRoom(room.id, 1.5), firstRoom);
  await badge.click();
  await dialog.getByRole('button', { name: 'docs/notes.md · Untracked' }).click();
  await patch.getByText('# Review notes', { exact: true }).waitFor();
  const mobile = await dialog.boundingBox();
  assert.ok(mobile.x >= 0 && mobile.x + mobile.width <= 420);
  console.log('Chrome · Room badge, unstaged/staged diff, outgoing commits, focus return and narrow viewport.');

  if (live) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(origin + '/?lang=en');
    await page.waitForFunction(() => window.bitbuddies?.store.snapshot?.rooms.some(room => room.name.toLowerCase() === 'bitbuddies'));
    const room = await page.evaluate(() => {
      const room = window.bitbuddies.store.snapshot.rooms.find(item => item.name.toLowerCase() === 'bitbuddies');
      window.bitbuddies.world.debug.lookAtRoom(room.id, 2);
      return room;
    });
    const result = await page.request.get(origin + '/api/project-changes?' + new URLSearchParams({ room: room.id, scope: 'details' }));
    assert.equal(result.status(), 200, 'The live API reaches Git on the project host');
    const data = await result.json();
    assert.equal(data.repository, true);
    const liveBadge = page.getByRole('button', { name: new RegExp('^' + room.name + ' · Project changes ·') });
    await liveBadge.click();
    const liveDialog = page.getByRole('dialog', { name: 'Project changes · ' + room.name });
    await liveDialog.getByRole('button', { name: /^Unstaged/ }).click();
    const file = data.status.files.find(file => file.working && !file.protected);
    if (file) {
      await liveDialog.getByRole('searchbox', { name: 'Filter files by path' }).fill(file.path);
      await liveDialog.locator('.ui-git__file').first().click();
      const livePatch = liveDialog.locator('.ui-git__patch').or(liveDialog.getByText('No text diff for this file.', { exact: true }))
        .or(liveDialog.getByText('The diff is unavailable. Refresh to check the file again.', { exact: true }));
      await livePatch.waitFor();
      console.log('Chrome · Live office opens a changed file from the host.');
    } else if (!data.status.files.some(file => file.working)) {
      await liveDialog.getByText('No unstaged changes.', { exact: true }).waitFor();
    }
    await liveDialog.getByRole('button', { name: /^Not pushed/ }).click();
    await liveDialog.getByText(data.status.ahead != null ? /Compared with the local reference for/ :
      data.status.upstream ? /upstream reference is not available/ : /no upstream configured/).waitFor();
    console.log('Chrome · Live office identifies the upstream state on the host.');
  }
  assert.deepEqual(pageErrors, []);
} finally {
  try { await browser?.close(); }
  finally { await rm(scratch, { recursive: true, force: true }); }
}
