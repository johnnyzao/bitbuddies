import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5847/').origin;
const playerKey = 'bitbuddies:circuit:own-office';
const overlay = process.argv[3];
const position = { x: 264, y: 202, dir: 'up', moving: false };
const self = { id: 'standalone-smoke', addressId: 'lia', position };
const name = 'Standalone smoke';
const office = { id: self.id, addressId: self.addressId, name, visitsOpen: true };
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'pt-PT' });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  if (overlay) await page.route(origin + '/**', async route => {
    const path = new URL(route.request().url()).pathname;
    const file = path === '/' ? 'index.html' : path === '/circuit/' ? 'circuit/index.html'
      : /^\/(?:bundle|circuit)\/[\w.-]+\.js$/.test(path) ? path.slice(1) : null;
    if (!file) return route.fallback();
    try {
      const body = await readFile(join(overlay, file));
      await route.fulfill({ body, contentType: file.endsWith('.html') ? 'text/html' : 'text/javascript' });
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await route.fallback();
    }
  });
  await page.route(origin + '/api/circuit/account', route => route.fulfill({ json: {
    state: 'signed_in', officeShared: true, profile: { id: self.id, name },
  } }));
  let parked = false;
  await page.route(origin + '/api/circuit/frame', route => {
    const type = route.request().postDataJSON()?.command?.type;
    if (type === 'enter_own') parked = true;
    if (type === 'return_own') parked = false;
    return route.fulfill({ json: {
      v: 1, self, offices: [office], peers: [], corrected: true, ...(parked && { ownOffice: true }),
    } });
  });
  await page.goto(origin + '/circuit/', { waitUntil: 'commit', timeout: 30000 });
  await page.locator('#door-target').click({ timeout: 25000 });
  await page.waitForURL(origin + '/?from=circuit', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.bitbuddies?.world.screenPositionOf('visita:eu'), null, { timeout: 25000 });
  assert.ok(parked);
  assert.equal(await page.evaluate(key => JSON.parse(sessionStorage.getItem(key)).name, playerKey), name);
  await page.reload({ waitUntil: 'commit' });
  await page.waitForFunction(() => window.bitbuddies?.world.screenPositionOf('visita:eu'), null, { timeout: 25000 });
  await page.getByRole('button', { name: 'Menu de perfil', exact: true }).click();
  await page.getByRole('button', { name: 'Voltar ao Circuit', exact: true }).click();
  await page.waitForURL(origin + '/circuit/');
  await page.waitForFunction(key => sessionStorage.getItem(key) === null, playerKey);
  assert.equal(parked, false);
  assert.deepEqual(errors, []);
  console.log('Chrome verified standalone door entry, avatar restoration after reload, and return to the street.');
} finally {
  await browser.close();
}
