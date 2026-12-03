import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { labCredentials, prepareClient, startBackend, startService } from './circuit-lab.mjs';
import { verifyReturnLayout } from './circuit-return-layout.mjs';
import { presenceTtl } from '../circuit/service.mjs';
import { atDoor, clearPath, levelFor, walkable } from '../circuit/geometry.mjs';

const temporary = resolve(tmpdir());
const configured = process.env.BITBUDDIES_CIRCUIT_TEST_ORIGIN;
const verifyDoor = !configured || process.argv.includes('--verify-return-door');
const receptionOnly = process.argv.includes('--reception-only');
const verifyStreet = process.argv.includes('--verify-street-runtime');
const verifyTransition = process.argv.includes('--verify-transition');
const root = configured ? null : mkdtempSync(join(temporary, 'bitbuddies-circuit-native-'));
const children = [];
let browser;

try {
  assert.ok(!verifyStreet || root, 'Street runtime checks require a fresh isolated lab.');
  let origin = configured, secondary = process.env.BITBUDDIES_CIRCUIT_TEST_SECONDARY;
  if (root) {
    const client = prepareClient(root), credentials = labCredentials(root);
    const service = await startService({ root, credentials, port: 0 });
    children.push(service);
    const binary = process.env.BITBUDDIES_CIRCUIT_BINARY && resolve(process.env.BITBUDDIES_CIRCUIT_BINARY);
    for (const id of ['a', 'b']) {
      const instance = await startBackend({ root, id, client, binary: binary || undefined, url: service.url, token: credentials.tokens[id] });
      children.push(instance);
      if (id === 'a') origin = instance.url;
      else secondary = instance.url;
    }
  }
  const chrome = process.env.BITBUDDIES_CIRCUIT_CHROME;
  browser = await chromium.launch(chrome ? { executablePath: chrome, headless: true } : { channel: 'chrome', headless: true });
  if (!receptionOnly && !process.argv.includes('--avatar-only')) {
    await verifyReturnLayout(browser, origin, { verifyDoor });
    console.log('Chrome verified the return control, stable quota icons and unchanged footer at five viewport widths.');
  }
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'pt-PT' });
  if (verifyTransition) await page.addInitScript(() => {
    const runs = window.__circuitPulses = [];
    const active = new Map();
    new MutationObserver(records => {
      for (const record of records) {
        for (const canvas of record.addedNodes) {
          if (!canvas.matches?.('canvas[data-circuit-transition]')) continue;
          const run = { direction: canvas.dataset.circuitTransition, phases: [], ended: false };
          active.set(canvas, run);
          runs.push(run);
        }
        for (const canvas of record.removedNodes) {
          const run = active.get(canvas);
          if (run) { run.ended = true; active.delete(canvas); }
        }
        const run = active.get(record.target);
        if (!run || record.attributeName !== 'data-phase') continue;
        const canvas = record.target;
        run.phases.push({
          name: canvas.dataset.phase,
          office: !document.getElementById('world').hidden,
          street: !document.getElementById('bitbuddies-circuit').hidden,
          pixel: Array.from(canvas.getContext('2d').getImageData(160, 90, 1, 1).data),
        });
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-phase'] });
  });
  if (root) await page.addInitScript(() => localStorage.setItem('bitbuddies:prefs', JSON.stringify({ daylight: 'night' })));
  if (verifyStreet) await page.addInitScript(() => {
    let runtime;
    Object.defineProperty(window, 'CircuitMotion', {
      configurable: true,
      get: () => runtime,
      set(value) {
        runtime = value;
        const create = value.create;
        value.create = (...args) => (window.__testedStreet = create(...args));
      },
    });
  });
  page.setDefaultTimeout(15000);
  const errors = [];
  const commandResults = [];
  let accountChecks = 0;
  const movement = [];
  const connections = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    const request = response.request();
    if (request.method() === 'POST' && request.url().startsWith(origin + '/api/circuit/')) {
      const path = new URL(request.url()).pathname;
      if (connections.length < 12) connections.push(path + ':' + response.status());
      if (path !== '/api/circuit/frame') return;
      const type = request.postDataJSON()?.command?.type;
      if (type) commandResults.push(type + ':' + response.status());
      void response.json().then(data => {
        if (!data.self) return;
        const { addressId, position } = data.self;
        movement.push({ addressId, sent: request.postDataJSON()?.position, received: position, corrected: data.corrected });
        if (movement.length > 10) movement.shift();
      }).catch(() => {});
    }
  });
  const frames = [];
  page.on('request', request => {
    if (request.method() === 'POST' && request.url() === origin + '/api/circuit/account'
      && request.postDataJSON()?.action === 'status') accountChecks++;
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/circuit/frame') frames.push(request.url());
  });
  const command = type => page.waitForResponse(response => response.ok()
    && response.url() === origin + '/api/circuit/frame' && response.request().postDataJSON()?.command?.type === type)
    .then(response => response.json()).catch(error => {
      throw new Error(type + ' not received. Commands observed: ' + commandResults.join(', '), { cause: error });
    });
  const secondFrame = async () => {
    const response = await fetch(secondary + '/api/circuit/frame', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ v: 1 }), signal: AbortSignal.timeout(6000),
    });
    assert.equal(response.status, 200);
    return response.json();
  };
  if (root) await page.route(origin + '/api/circuit/frame', async route => {
    if (!route.request().postDataJSON()?.position?.moving) return route.continue();
    const response = await route.fetch();
    await delay(350);
    await route.fulfill({ response });
  });
  await page.goto(origin + '/');
  let pulseIndex = 0;
  const waitForPulse = async direction => {
    if (!verifyTransition) {
      await page.locator('canvas[data-circuit-transition]').waitFor({ state: 'detached' });
      return;
    }
    await page.waitForFunction(index => window.__circuitPulses[index]?.ended, pulseIndex);
    const run = await page.evaluate(index => window.__circuitPulses[index], pulseIndex++);
    assert.equal(run.direction, direction);
    const entering = direction === 'in';
    assert.deepEqual(run.phases, [
      { name: 'covered', office: !entering, street: entering, pixel: [21, 28, 31, 255] },
      { name: 'reveal', office: entering, street: !entering, pixel: [21, 28, 31, 255] },
    ], 'the view only swaps under the opaque pulse');
  };
  await page.waitForFunction(() => window.bitbuddies?.store.liveSnapshot && !window.bitbuddies.store.mock);
  await page.evaluate(() => {
    window.__nativeOffice = { store: window.bitbuddies.store, canvas: document.getElementById('world'), clock: performance.timeOrigin };
  });
  if (!await page.locator('.on-call-circuit-entry').isVisible()) await page.locator('.on-call-menu__trigger').click();
  await page.locator('.ui-btn-circuit:visible').click();
  const map = page.locator('#bitbuddies-circuit');
  await map.locator('.scene[data-connected=true]').waitFor().catch(error => {
    throw new Error('Native street did not connect. Requests: ' + connections.join(', ') + '. Page errors: ' + errors.join(', '), { cause: error });
  });
  await waitForPulse('out');
  assert.equal(page.url(), origin + '/');
  assert.equal(await page.locator('#world').isVisible(), false);
  const ownBuilding = map.locator('#roof-labels').getByRole('button', { name: /o teu escritório/ });
  await ownBuilding.focus();
  if (root) {
    await page.waitForFunction(() => {
      const host = document.querySelector('#bitbuddies-circuit');
      const sign = host?.shadowRoot?.querySelector('.roof-label[data-own=true]');
      const lamps = sign?.querySelector('.nameplate-lights');
      return !!lamps && host.dataset.mode === 'night' && Number(getComputedStyle(lamps).opacity) > .95;
    });
    const font = await ownBuilding.evaluate(el => parseFloat(getComputedStyle(el).fontSize));
    assert.ok(font >= 12 && font <= 21, 'the doorway nameplate uses the approved half size');
  }
  const door = map.getByRole('button', { name: 'Entrar pela porta do teu escritório', exact: true });
  // The prompt can appear while approaching. Wait for the authoritative feet
  // to settle at the doorway before starting the office round trip.
  const streetState = (test, timeout = 25000) => page.waitForResponse(async response => response.ok()
    && response.url() === origin + '/api/circuit/frame' && test(await response.json()), { timeout })
    .then(response => response.json());
  const initial = await streetState(state => state.self);
  const { addressId: address, position } = initial.self;
  const threshold = await page.evaluate(id => {
    const door = window.CircuitNetwork.all.layout.doors.find(door => door.id === id);
    return { x: door.x, y: door.y };
  }, address);
  const level = levelFor(initial.offices.map(office => office.addressId));
  if (verifyStreet) {
    const canvas = map.locator('#map');
    const state = () => page.evaluate(() => {
      const { player, view, zoomLevel, fitZoom } = window.__testedStreet;
      return { player, view, zoomLevel, fitZoom };
    });
    await map.locator('#quick-map').focus();
    await page.keyboard.press('Enter');
    await map.locator('.scene[data-view=overview]').waitFor();
    await canvas.focus();
    await page.keyboard.press('=');
    await map.locator('.scene[data-view=detail]').waitFor();
    const p = (await state()).player;
    let wallX = p.x;
    while (walkable(wallX - 1, p.y, level)) wallX--;
    await page.keyboard.down('ArrowLeft');
    try {
      await page.waitForFunction(x => {
        const { player } = window.__testedStreet;
        return player.x <= x + .5 && !player.moving;
      }, wallX);
      const stopped = (await state()).player;
      assert.equal(stopped.running, false);
      assert.ok(walkable(stopped.x, stopped.y, level), 'The stopped feet are on the street');
      assert.ok(!walkable(stopped.x - 2, stopped.y, level), 'The west wall stops further movement');
    } finally { await page.keyboard.up('ArrowLeft'); }
    await page.keyboard.down('Shift');
    await page.keyboard.down('KeyD');
    try { await page.waitForFunction(() => window.__testedStreet.player.running); }
    finally { await page.keyboard.up('KeyD'); await page.keyboard.up('Shift'); }
    await page.waitForFunction(() => !window.__testedStreet.player.moving);
    const beforePan = await state();
    await page.mouse.move(640, 450);
    await page.mouse.down();
    await page.mouse.move(510, 450, { steps: 8 });
    await page.mouse.up();
    await page.waitForFunction(x => window.__testedStreet.view.x > x + 20, beforePan.view.x);
    await canvas.focus();
    await page.keyboard.press('0');
    await page.waitForFunction(x => window.__testedStreet.view.x < x + 10, beforePan.view.x);
    console.log('Chrome verified street walking, wall collision, sprint, overview, zoom, drag and recenter.');
  }
  const bend = { x: threshold.x, y: position.y };
  const settledAtDoor = state => !state.self.position.moving && atDoor(address, state.self.position, level);
  if (receptionOnly && !root && clearPath(position, bend, level) && clearPath(bend, threshold, level)) {
    // At the live doorway, held keys keep moving through a transport correction
    // that would otherwise cancel a one-shot roof route.
    await map.locator('#map').focus();
    const steer = async (axis, from, to, negative, positive) => {
      const direction = Math.sign(to - from);
      if (Math.abs(to - from) <= 3) return;
      const key = direction < 0 ? negative : positive;
      await page.keyboard.down(key);
      try { await streetState(state => (to - state.self.position[axis]) * direction <= 3); }
      finally { await page.keyboard.up(key); }
    };
    await steer('x', position.x, bend.x, 'ArrowLeft', 'ArrowRight');
    const aligned = (await streetState(state => !state.self.position.moving)).self.position;
    if (!atDoor(address, aligned, level)) {
      const approach = threshold.y + Math.sign(aligned.y - threshold.y) * 12;
      await steer('y', aligned.y, approach, 'ArrowUp', 'ArrowDown');
    }
    await streetState(settledAtDoor);
  } else {
    await ownBuilding.click();
    await streetState(settledAtDoor).catch(error => {
      throw new Error('Street position did not settle at the door ' + JSON.stringify(threshold) + '\nLast frames: ' + JSON.stringify(movement), { cause: error });
    });
  }
  await door.waitFor();
  const parkedResponse = command('enter_own');
  await map.locator('#map').focus();
  assert.equal(await map.evaluate(host => host.shadowRoot.activeElement?.id), 'map');
  await page.keyboard.press('e');
  const parked = await parkedResponse;
  assert.equal(parked.ownOffice, true, 'Street entry rejected: ' + (parked.notice ?? 'no notice'));
  const back = page.getByRole('button', { name: 'Voltar ao Circuit', exact: true });
  const menu = page.locator('.on-call-menu__trigger');
  const playerId = 'visita:eu';
  const readPlayer = () => page.evaluate(id => {
    const world = window.bitbuddies.world, player = world.debug.sim.person(id);
    if (!player) return null;
    return { x: player.x, y: player.y, tx: player.tx, ty: player.ty, appearance: player.appearance };
  }, playerId);
  const waitForPlayer = () => page.waitForFunction(id => window.bitbuddies.world.screenPositionOf(id), playerId);
  await waitForPlayer();
  await waitForPulse('in');
  await menu.waitFor();
  assert.equal(await map.isVisible(), false);
  assert.equal(await page.locator('#world').isVisible(), true);
  assert.equal(page.url(), origin + '/');
  assert.ok(await page.evaluate(() => {
    const old = window.__nativeOffice;
    return old.store === window.bitbuddies.store && old.canvas === document.getElementById('world')
      && old.clock === performance.timeOrigin && !old.store.mock;
  }));
  const entered = await readPlayer();
  if (verifyStreet) {
    assert.equal(entered.appearance.hairStyle, 'wavy');
    assert.equal(entered.appearance.topStyle, 'jacket');
    assert.equal(entered.appearance.bottomStyle, 'shorts');
    assert.equal(entered.appearance.facialHair, 'goatee');
    const poses = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      const hashes = (dir, pose, times) => new Set(times.map(time => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        window.CircuitActors.draw(ctx, 0, 20, 33, dir, pose, time);
        return canvas.toDataURL();
      })).size;
      return ['down', 'up', 'left', 'right'].map(dir =>
        [hashes(dir, 'stand', [0, 650]), hashes(dir, 'walk', [0, 95, 190]), hashes(dir, 'run', [0, 70, 140])]);
    });
    assert.deepEqual(poses, [[2, 3, 3], [2, 3, 3], [2, 3, 3], [2, 3, 3]]);
  }
  assert.ok(await page.evaluate(id => {
    const { world, store } = window.bitbuddies;
    const sim = world.debug.sim, player = sim.person(id);
    const reception = sim.building.core.find(area => area.id === 'core:recepcao').rect;
    return !sim.visit && !sim.chars.has(id) && !store.liveSnapshot.agents.some(agent => agent.id === id)
      && player.tx >= reception.x && player.tx < reception.x + reception.w
      && player.ty >= reception.y && player.ty < reception.y + reception.h;
  }, playerId));
  await page.keyboard.down('ArrowDown');
  try {
    await page.waitForFunction(({ id, y }) => window.bitbuddies.world.debug.sim.person(id).y > y + 8, { id: playerId, y: entered.y });
  } finally { await page.keyboard.up('ArrowDown'); }
  await page.waitForFunction(id => window.bitbuddies.world.debug.sim.person(id).pose === 'stand', playerId);
  assert.equal(await menu.isVisible(), true);
  if (secondary) assert.ok(!(await secondFrame()).peers.some(peer => peer.id === parked.self.id));
  await delay(presenceTtl + 200);
  await page.evaluate(id => {
    const world = window.bitbuddies.world, setPlayer = world.setOfficePlayer;
    world.setOfficePlayer = player => {
      if (!player) {
        const sim = world.debug.sim;
        const actor = sim.person(id);
        const sill = sim.building.core.find(area => area.id === 'core:recepcao').wallItems.find(item => item.kind === 'elevator');
        if (actor) window.__officeExitOffset = actor.y - sill.baseY;
      }
      setPlayer(player);
    };
  }, playerId);
  const checksBeforeReturn = accountChecks;
  const returnedResponse = command('return_own');
  await page.keyboard.down('ArrowUp');
  let returned;
  try {
    returned = await returnedResponse;
    await map.locator('.scene[data-connected=true]').waitFor();
    const streetFrame = page.waitForResponse(response => response.ok() && response.url() === origin + '/api/circuit/frame'
      && response.request().postDataJSON()?.position !== undefined);
    await page.keyboard.down('ArrowUp'); // The held office key repeats after the scene has changed.
    assert.deepEqual((await streetFrame).request().postDataJSON().position, returned.self.position);
  } finally { await page.keyboard.up('ArrowUp'); }
  assert.equal(page.url(), origin + '/');
  assert.equal(returned.ownOffice, undefined);
  assert.deepEqual(returned.self.position, parked.self.position);
  assert.equal(returned.self.addressId, parked.self.addressId);
  assert.equal(await page.evaluate(() => window.__officeExitOffset), 0);
  assert.equal(accountChecks, checksBeforeReturn, 'the authenticated door return does not wait for another account check');
  if (secondary) assert.ok((await secondFrame()).peers.some(peer => peer.id === parked.self.id));
  assert.equal(await readPlayer(), null);
  await waitForPulse('out');
  if (!receptionOnly) {
    const clickedResponse = command('enter_own');
    await door.click();
    assert.equal((await clickedResponse).ownOffice, true);
    await waitForPlayer();
    await waitForPulse('in');
    assert.deepEqual(await readPlayer(), entered);
    await menu.click();
    await back.waitFor();
    const clickedReturn = command('return_own');
    if (verifyDoor) await back.locator('svg').evaluate(svg => {
      const frames = window.__circuitReturnFrames = [];
      const observer = new MutationObserver(() => {
        const frame = svg.dataset.bitbuddiesFrame ?? 'rest';
        frames.push(frame);
        if (frame === 'rest') observer.disconnect();
      });
      observer.observe(svg, { attributes: true, attributeFilter: ['data-bitbuddies-frame'] });
    });
    await back.click();
    assert.deepEqual((await clickedReturn).self.position, parked.self.position);
    await waitForPulse('out');
    if (verifyDoor) assert.deepEqual(await page.evaluate(() => window.__circuitReturnFrames), ['0', '1', '2', '3', 'rest']);
  }
  await map.locator('#map').focus();
  await page.keyboard.press('Escape');
  await page.locator('#world').waitFor();
  await waitForPulse('in');
  assert.equal(await readPlayer(), null);
  if (verifyStreet) {
    await page.evaluate(() => {
      const key = 'bitbuddies:prefs';
      localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key)), daylight: 'day' }));
    });
    const enter = page.getByRole('button', { name: 'Entrar no Circuit', exact: true });
    if (!await enter.isVisible()) await menu.click();
    await enter.click();
    await map.locator('.scene[data-connected=true]').waitFor();
    await page.waitForFunction(() => {
      const host = document.querySelector('#bitbuddies-circuit');
      const lamps = host?.shadowRoot?.querySelector('.roof-label[data-own=true] .nameplate-lights');
      return !!lamps && host.dataset.mode === 'day' && Number(getComputedStyle(lamps).opacity) < .05;
    });
    console.log('Chrome verified the same approved avatar across the portal, with all four directional cycles and Day/Night lighting.');
  }
  assert.ok(frames.every(url => new URL(url).origin === origin));
  assert.deepEqual(errors, []);
  if (verifyTransition) console.log('Chrome verified the opaque scene swap and mirrored pulse for each crossing.');
  console.log('Chrome verified walking through reception back to the same street door.' +
    (receptionOnly ? '' : ' Button entry and the toolbar fallback also worked.') +
    (secondary ? ' The second instance also verified shared street presence.' : ''));
} finally {
  await browser?.close();
  await Promise.all(children.reverse().map(child => child.close()));
  if (root) {
    assert.equal(dirname(root), temporary);
    assert.ok(basename(root).startsWith('bitbuddies-circuit-native-'));
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
}
