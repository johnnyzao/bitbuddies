import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { labCredentials, prepareClient, startBackend, startService } from './circuit-lab.mjs';
import { presenceTtl } from '../circuit/service.mjs';

const temporary = resolve(tmpdir());
const root = mkdtempSync(join(temporary, 'bitbuddies-circuit-smoke-'));
const children = [];
const form = (url, body, headers = {}) => fetch(url, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body), signal: AbortSignal.timeout(4_000),
});
const frame = async (instance, position) => {
  const response = await form(instance.url + '/api/circuit/frame', { v: 1, ...(position && { position }) });
  assert.equal(response.status, 200, await (response.ok ? '' : response.text()));
  return response.json();
};

try {
  const credentials = labCredentials(root), client = prepareClient(root);
  const service = await startService({ root, credentials, port: 0 });
  children.push(service);
  const start = async (id, port) => {
    const backend = await startBackend({
      root, id, client, port, url: service.url, token: credentials.tokens[id],
      ...(process.argv[2] && { binary: resolve(process.argv[2]) }),
    });
    children.push(backend);
    return backend;
  };
  let a = await start('a'), b = await start('b');
  assert.notEqual(a.url, b.url);
  for (const instance of [a, b]) {
    assert.ok((await fetch(instance.url + '/api/health')).ok);
    const page = await fetch(instance.url + '/circuit/');
    assert.equal(page.status, 200);
    assert.match(await page.text(), /BitBuddies Circuit/);
  }
  const upstream = service.url + '/v1/circuit/frame';
  assert.equal((await form(upstream, { v: 1 })).status, 401);
  assert.equal((await form(upstream, { v: 1 }, { Origin: 'https://example.test', Authorization: 'Bearer ' + credentials.tokens.a })).status, 403);
  assert.equal((await form(a.url + '/api/circuit/frame', { v: 1 }, { Origin: 'https://example.test' })).status, 403);
  const rejected = await form(a.url + '/api/circuit/frame', { v: 1, office: { cwd: 'private' } });
  assert.equal(rejected.status, 422);

  const firstA = await frame(a), firstB = await frame(b);
  assert.notEqual(firstA.self.addressId, firstB.self.addressId);
  assert.deepEqual((await frame(a)).offices, firstB.offices);
  assert.deepEqual(firstB.peers.map(peer => peer.id), ['a']);
  await delay(200);
  const illegitimate = await frame(a, { ...firstA.self.position, x: -1 });
  assert.equal(illegitimate.corrected, true);
  assert.deepEqual(illegitimate.self.position, firstA.self.position);
  await delay(200);
  const moved = { ...firstA.self.position, x: firstA.self.position.x + 14, moving: true };
  assert.equal((await frame(a, moved)).corrected, false);
  assert.deepEqual((await frame(b)).peers, [{ id: 'a', position: moved }]);
  await delay(200);
  const stopped = { ...moved, x: moved.x + 7, moving: false };
  await frame(a, stopped);
  assert.deepEqual((await frame(b)).peers, [{ id: 'a', position: stopped }]);
  const bMoved = { ...firstB.self.position, x: firstB.self.position.x + 3, moving: true };
  assert.deepEqual((await frame(b, bMoved)).self.position, bMoved);
  assert.deepEqual((await frame(a)).peers, [{ id: 'b', position: bMoved }]);

  await a.close();
  for (let elapsed = 0; elapsed <= presenceTtl; elapsed += 200) { await delay(200); await frame(b); }
  const absent = await frame(b);
  assert.deepEqual(absent.peers, []);
  assert.deepEqual(absent.offices, firstB.offices);
  a = await start('a', Number(new URL(a.url).port));
  assert.equal((await frame(a)).self.addressId, firstA.self.addressId);
  assert.deepEqual((await frame(b)).peers.map(peer => peer.id), ['a']);

  await service.close();
  assert.equal((await form(a.url + '/api/circuit/frame', { v: 1 })).status, 502);
  const restarted = await startService({ root, credentials, port: Number(new URL(service.url).port) });
  children.push(restarted);
  assert.equal((await frame(a)).self.addressId, firstA.self.addressId);
  assert.equal((await frame(b)).self.addressId, firstB.self.addressId);
  if (process.env.BITBUDDIES_CIRCUIT_CHROME) {
    const { chromium } = await import('playwright-core');
    const browser = await chromium.launch({ executablePath: process.env.BITBUDDIES_CIRCUIT_CHROME, headless: true });
    try {
      const observed = { a: [], b: [] }, errors = [];
      const open = async (id, instance) => {
        const page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
        page.on('pageerror', error => errors.push(error.message));
        page.on('response', async response => {
          if (response.ok() && response.url().endsWith('/api/circuit/frame')) {
            try { observed[id].push(await response.json()); } catch { /* The page may be closing. */ }
          }
        });
        await page.goto(instance.url + '/circuit/');
        await page.locator('.scene[data-connected=true]').waitFor({ timeout: 10_000 });
        return page;
      };
      const pageA = await open('a', a), pageB = await open('b', b);
      await pageA.locator('#roof-labels [data-office=b]').waitFor();
      await pageB.locator('#roof-labels [data-office=a]').waitFor();
      assert.equal(await pageA.locator('#offices').count(), 0);
      await pageA.bringToFront();
      await pageA.locator('#map').focus();
      const before = observed.b.length;
      await pageA.keyboard.down('ArrowRight');
      await delay(650);
      await pageA.keyboard.up('ArrowRight');
      await delay(650);
      const positions = observed.b.slice(before).flatMap(snapshot => snapshot.peers.filter(peer => peer.id === 'a').map(peer => peer.position));
      assert.ok(positions.some(position => position.moving), 'Chrome B observes A moving');
      assert.ok(positions.some(position => position.x > firstA.self.position.x + 10), 'Chrome B receives changed positions');
      assert.equal(positions.at(-1)?.moving, false, 'Chrome B observes A stopping');
      assert.deepEqual(errors, []);

      const byOffice = pageA.locator('#roof-labels [data-office=b]');
      await pageA.locator('#quick-map').press('Enter');
      await pageA.locator('.stage[data-view=overview]').waitFor();
      await byOffice.press('Enter');
      await pageA.locator('#door-target').click();
      await pageA.locator('.scene[data-scene=interior]').waitFor();
      const inside = observed.a.findLast(state => state.visit);
      assert.deepEqual(inside.visit, { officeId: 'b', addressId: firstB.self.addressId });
      assert.equal(inside.ownOffice, undefined);
      assert.equal(pageA.url(), a.url + '/circuit/');
      await pageA.locator('#leave-visit').click();
      await pageA.locator('#door-target').click();
      await pageA.locator('#leave-visit').waitFor();
      const absence = pageA.waitForResponse(async response => response.ok() && response.url().endsWith('/api/circuit/frame')
        && (await response.json()).peers.every(peer => peer.id !== 'b'));
      await pageB.close();
      await absence;
      assert.equal(await pageA.locator('#leave-visit').isVisible(), true);
      assert.deepEqual(observed.a.findLast(state => state.visit).self.position, inside.self.position);
      assert.deepEqual(errors, []);

      await pageA.close();
      console.log('Chrome passed: two isolated pages, real movement, read-only entry, returning to the same door and visiting an offline office.');
    } finally { await browser.close(); }
  }
  console.log('Circuit smoke passed: 2 Rust instances, bidirectional movement, presence expiry, reconnection, ledger restart and protocol boundary.');
} finally {
  await Promise.all(children.reverse().map(child => child.close()));
  assert.equal(dirname(root), temporary);
  assert.ok(basename(root).startsWith('bitbuddies-circuit-smoke-'));
  rmSync(root, { recursive: true, force: true, maxRetries: 3 });
}
