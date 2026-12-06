import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createCircuit } from '../circuit/service.mjs';
import { atDoor } from '../circuit/geometry.mjs';

// Run against a built client. All API traffic is isolated to the scripted fixture.
const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5847').origin;
const runtime = fileURLToPath(new URL('../.runtime/', import.meta.url));
mkdirSync(runtime, { recursive: true });
const root = mkdtempSync(join(runtime, 'circuit-visit-ui-'));
let browser;
try {
  let time = 0;
  // Use the address ordering and the route exercised by service.test.mjs.
  const street = createCircuit({ accounts: { name: id => id === 'a' ? 'Aurora' : 'Boreal' },
    ledgerPath: join(root, 'street.json'), clock: () => time });
  street.frame('a', { v: 1 });
  const hostAddress = street.frame('b', { v: 1 }).self.addressId;
  assert.ok(street.setOfficeSharing('b', true));
  let frame;
  for (const [x, y] of [64, 84, 104, 124, 144, 164, 184, 204, 224, 244, 264].map(x => [x, 244])
    .concat([[264, 224], [264, 203]])) {
    time += 250;
    frame = street.frame('a', { v: 1, position: { x, y, dir: 'up', moving: false } });
    assert.equal(frame.corrected, false);
  }
  assert.ok(atDoor(hostAddress, frame.self.position));

  const launch = process.env.BITBUDDIES_CIRCUIT_CHROME
    ? { executablePath: process.env.BITBUDDIES_CIRCUIT_CHROME } : { channel: 'chrome' };
  browser = await chromium.launch({ ...launch, headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'en-US' });
  page.setDefaultTimeout(12_000);
  const errors = [], privateCalls = [], interiors = [], commands = [];
  let kind = 'edit';
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('bitbuddies:prefs', JSON.stringify({
      daylight: 'day', sidebarOpen: true, feedOpen: true, hiddenAccounts: ['PRIVATE_LOCAL_ACCOUNT'],
    }));
    const fillText = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
      if (text === 'Boreal') window.__visitPeerPainted = true;
      return fillText.call(this, text, ...args);
    };
  });
  await page.route(origin + '/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/circuit/frame') {
      const { command, interior, ...body } = request.postDataJSON();
      if (command) commands.push(command.type);
      if (interior) interiors.push(interior);
      time += 350;
      street.publish('b', {
        rooms: [{ name: 'Public Studio', slot: 2, seed: 230 }],
        agents: [{ room: 0, name: 'Public Builder', status: 'working', provider: 'codex', seed: 77, activityKind: kind }],
      });
      const data = street.frame('a', { ...body, command, interior });
      if (data.visit && interior) data.interiorPeers = [{
        id: 'b', name: 'Boreal', owner: true, position: { ...interior, x: interior.x + 28, moving: false },
      }];
      return route.fulfill({ json: data });
    }
    if (path === '/api/circuit/account') return route.fulfill({ json: { state: 'signed_in', id: 'a', name: 'Aurora', officeShared: true } });
    if (path === '/api/access') return route.fulfill({ json: { local: true, remote: false, permissions: true, terminal: true, messages: true, spawn: true } });
    if (request.resourceType() === 'eventsource') return route.fulfill({ contentType: 'text/event-stream', body: ': fixture\n\n' });
    if (/^\/api\/(agents|permissions|messages|pty|history|spawn|rooms|banked-resets)(\/|$)/.test(path)) privateCalls.push(path);
    return route.fulfill({ status: 404, json: {} });
  });

  await page.goto(origin + '/?view=circuit');
  const map = page.locator('#bitbuddies-circuit');
  const visit = page.locator('#ui.layout-on-call[data-office-visit]');
  await map.waitFor();
  await page.evaluate(() => { window.__homeUi = document.getElementById('ui'); });
  const enter = async () => {
    await map.locator('#door-target').click();
    await visit.waitFor();
    await page.locator('canvas[data-circuit-transition]').waitFor({ state: 'detached' });
    assert.equal(await page.locator('#ui').count(), 1);
    assert.equal(await page.locator('#world').count(), 1);
    assert.equal(await map.isVisible(), false);
  };
  const returned = async () => {
    await visit.waitFor({ state: 'detached' });
    await map.waitFor();
    await page.locator('canvas[data-circuit-transition]').waitFor({ state: 'detached' });
    assert.equal(await page.locator('#world').isVisible(), false);
  };
  await enter();
  await visit.locator('.ui-topbar .ui-brand').waitFor();
  await visit.locator('.on-call-camera').waitFor();
  await visit.locator('.on-call-counter-toggle').click();
  assert.match(await visit.locator('#office-summary').innerText(), /1\s*room/i);
  await visit.locator('.on-call-counter-toggle').click();
  await visit.getByRole('heading', { name: 'Bit Circuit', exact: true }).waitFor();
  const feed = visit.locator('#ui-feed');
  await feed.getByText('Editing', { exact: true }).waitFor();
  await visit.locator('.ui-room__head').filter({ hasText: 'Public Studio' }).click();
  const drawer = visit.locator('#ui-drawer');
  await drawer.getByRole('heading', { name: 'Public Studio' }).waitFor();
  await drawer.getByRole('button', { name: /Public Builder/ }).click();
  await drawer.getByRole('heading', { name: 'Public Builder' }).waitFor();
  assert.match(await drawer.innerText(), /Codex/i);
  assert.equal(await drawer.getByRole('button', { name: /terminal|rename|send message|new session|copy path/i }).count(), 0);
  assert.equal(await visit.getByRole('button', { name: /session replay|session history|new session/i }).count(), 0);
  await page.keyboard.press('t');
  await page.keyboard.press('p');
  await page.keyboard.press('Alt+j');
  await page.keyboard.press('l');
  await page.keyboard.press('m');
  assert.deepEqual(privateCalls, []);
  assert.equal(await visit.locator('dialog[open]').count(), 0);
  assert.equal(await visit.getByText('PRIVATE_LOCAL_ACCOUNT').count(), 0);

  kind = 'test';
  await feed.getByText('Testing', { exact: true }).waitFor();
  await drawer.locator('.ui-timeline').getByText('Testing', { exact: true }).waitFor();
  await page.keyboard.press('Escape');
  await visit.locator('#ui-drawer[aria-hidden="true"]').waitFor({ state: 'attached' });
  assert.equal(await visit.isVisible(), true);
  await visit.getByRole('button', { name: 'Center on my avatar (C)' }).click();
  await page.keyboard.press('+');
  await page.keyboard.press('+');
  await page.waitForFunction(() => window.__visitPeerPainted);
  const profile = visit.getByRole('button', { name: 'Profile menu' });
  await profile.click();
  await visit.getByRole('button', { name: 'Settings', exact: true }).click();
  await visit.getByRole('radio', { name: 'Always night' }).click();
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'noite');
  await page.keyboard.press('Escape');
  await visit.locator('#ui-settings').waitFor({ state: 'hidden' });
  await page.keyboard.press('o');
  await page.keyboard.press('c');
  await page.keyboard.press('+');
  await page.keyboard.press('-');
  await profile.click();
  await visit.getByRole('button', { name: 'Return to street' }).click();
  await returned();
  assert.equal(commands.filter(cmd => cmd === 'leave').length, 1);

  await enter();
  const before = interiors.length;
  const down = page.waitForRequest(req => req.url() === origin + '/api/circuit/frame' && req.postDataJSON()?.interior?.moving);
  await page.keyboard.down('ArrowDown');
  try { await down; } finally { await page.keyboard.up('ArrowDown'); }
  await page.keyboard.down('ArrowUp');
  try { await returned(); } finally { await page.keyboard.up('ArrowUp'); }
  assert.ok(interiors.length > before);
  assert.equal(commands.filter(cmd => cmd === 'leave').length, 2);
  assert.deepEqual(privateCalls, []);
  await map.locator('#map').focus();
  await page.keyboard.press('Escape');
  await page.locator('#world').waitFor();
  await page.locator('canvas[data-circuit-transition]').waitFor({ state: 'detached' });
  assert.ok(await page.evaluate(() => document.getElementById('ui') === window.__homeUi));
  const ownerDock = page.locator('#ui .on-call-launch[aria-controls="ui-sidebar"]');
  const dockWasOpen = await ownerDock.getAttribute('aria-expanded');
  await page.keyboard.press('[');
  assert.notEqual(await ownerDock.getAttribute('aria-expanded'), dockWasOpen);
  assert.deepEqual(errors, []);
  console.log('Chrome passed: shared office chrome, private controls absent, live activity and peers, daylight, and return by profile and reception.');
} finally {
  try { await browser?.close(); }
  finally { rmSync(root, { recursive: true, force: true, maxRetries: 3 }); }
}
