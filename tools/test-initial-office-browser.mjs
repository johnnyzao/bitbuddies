import assert from 'node:assert/strict';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = resolve(process.env.BITBUDDIES_BROWSER_DIST ?? resolve(root, 'bitbuddies-frontend/dist'));
const baseline = process.env.BITBUDDIES_BROWSER_BASELINE;
const origin = 'http://127.0.0.1:39188';
const resultFile = process.env.BITBUDDIES_BROWSER_RESULT;
const mime = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf',
};

async function routeFixture(page, folder, handler) {
  const files = resolve(folder);
  await page.route('**/*', async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== origin || !['GET', 'HEAD'].includes(request.method())) return route.abort();
    const special = await handler?.(route, url.pathname);
    if (special) return special;
    const name = resolve(files, '.' + decodeURIComponent(url.pathname) + (url.pathname.endsWith('/') ? 'index.html' : ''));
    if (!name.startsWith(files + sep)) return route.fulfill({ status: 404 });
    try { return await route.fulfill({ body: await readFile(name), contentType: mime[extname(name)] ?? 'application/octet-stream' }); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return route.fulfill({ status: 404, json: { fixture: true } });
    }
  });
}

const pageOptions = width => ({
  viewport: { width, height: 900 }, isMobile: width < 500, hasTouch: width < 500, deviceScaleFactor: 1,
  timezoneId: 'UTC', locale: 'en-US', serviceWorkers: 'block', reducedMotion: 'reduce',
});

async function paintFixtures(browser, folder, width, original = false) {
  const css = (await readdir(resolve(folder, 'bundle'))).find(file => /^app-.*\.css$/.test(file));
  assert.ok(css, 'The built office CSS is present');
  const page = await browser.newPage(pageOptions(width));
  const pairs = [
    '<dt>Provider</dt><dd>A long quota detail at the far end of the definition list</dd>',
    '<dt>Workspace and configuration</dt><dd>213</dd>',
  ];
  const markRows = original ? `class="ui-kv"` : `class="ui-facts"`;
  const bodyRows = original ? pairs.join('') : pairs.map(pair => `<div class="ui-facts__pair">${pair}</div>`).join('');
  const body = `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="stylesheet" href="/bundle/${css}">
    <section class="ui-root" style="width:min(300px,92vw); margin:9px">
      <div class="ui-activity" id="activity" style="width:108px"><i class="ui-activity__icon">·</i><span class="ui-activity__text">Reading an intentionally long activity description for the fixture</span></div>
      <span class="ui-avatar ui-avatar--xs" id="portrait"><img src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='20'%3E%3Cpath fill='%23ffa' d='M4 4h12v12H4Z'/%3E%3C/svg%3E"></span>
      <dl ${markRows} id="facts">${bodyRows}</dl>
      <div class="ui-topbar"><button class="ui-counter"><span class="ui-counter__value">71</span><span class="ui-counter__label">Active</span></button></div>
      <button class="ui-btn" id="busy" aria-busy="true">Working</button>
    </section>`;
  try {
    await routeFixture(page, folder, async (route, path) => {
      if (path !== '/visual-fixture') return false;
      await route.fulfill({ contentType: 'text/html', body });
      return true;
    });
    await page.goto(`${origin}/visual-fixture`);
    return await page.evaluate(async () => {
      await document.fonts.ready;
      const bounds = node => { const { width, height, x, y } = node.getBoundingClientRect(); return { width, height, x, y }; };
      const activity = document.querySelector('.ui-activity__text');
      const activeStyle = getComputedStyle(activity);
      const portrait = document.querySelector('#portrait img');
      const busy = document.querySelector('#busy');
      const badge = getComputedStyle(busy, '::after');
      const activeCue = { decoration: badge.content, motion: badge.animationName };
      busy.setAttribute('aria-busy', 'false');
      const value = getComputedStyle(document.querySelector('.ui-counter__value'));
      return {
        activity: { ...bounds(activity), lineHeight: activeStyle.lineHeight, clipping: activeStyle.overflowX, lines: activeStyle.webkitLineClamp },
        portrait: { ...bounds(portrait), raster: getComputedStyle(portrait).imageRendering },
        facts: Array.from(document.querySelectorAll('#facts dt, #facts dd')).map(bounds),
        counter: { family: value.fontFamily, size: value.fontSize, weight: value.fontWeight, lineHeight: value.lineHeight },
        busy: { activeCue, idleDecoration: getComputedStyle(busy, '::after').content },
      };
    });
  } finally { await page.close(); }
}

const epoch = Date.parse('2026-09-24T13:30:00Z');
const day = '2026-09-24';
const person = { id: 'm:fixture', roomId: 'room-fixture', role: 'Main', look: 'f', name: 'Rita Fixture',
  status: 'working', kind: 'main', startedAt: epoch, statusSince: epoch, account: 'fixture', seed: 112 };
const office = { id: person.roomId, name: 'Fixture machine room', path: '/synthetic/work', slot: 0, seed: 13, createdAt: epoch };
const archive = [
  { t: 'k', at: epoch, v: 1, every: 120000, rooms: [office], agents: [person], accounts: [] },
  { t: 'd', at: epoch + 120000, agents: [[person.id, { status: 'waiting' }]] },
  { t: 'end', at: epoch + 240000, reason: 'limit' },
].map(row => JSON.stringify(row)).join('\n');
const live = {
  rev: 1, serverTime: epoch, rooms: [office], accounts: [],
  meta: { demo: false, sources: [], startedAt: epoch, version: '1.0.0' },
  agents: [{ ...person, lastEventAt: epoch, sessionId: 'fixture-session', recent: [], tasks: [],
    stats: { toolCalls: 1, tokensIn: 0, tokensOut: 0, subagents: 0 } }],
};

async function exerciseOffice(browser, width) {
  const page = await browser.newPage(pageOptions(width));
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(7500);
  try {
    await page.addInitScript(() => {
      window.EventSource = class TestOfficeStream extends EventTarget {
        readyState = 0;
        constructor() { super(); window.fixtureStream = this; setTimeout(() => { this.readyState = 1; this.dispatchEvent(new Event('open')); }, 0); }
        close() { this.readyState = 2; }
      };
    });
    await routeFixture(page, dist, async (route, path) => {
      if (!path.startsWith('/api/')) return false;
      if (path === '/api/access') await route.fulfill({ json: { remote: false, local: true, permissions: true, messages: false, terminal: false, spawn: false } });
      else if (path === '/api/timeline/days') await route.fulfill({ json: { recording: true, days: [{ day, from: epoch, to: epoch + 240000, bytes: archive.length }] } });
      else if (path === `/api/timeline/${day}`) await route.fulfill({ contentType: 'text/plain', body: archive });
      else await route.fulfill({ status: 404, json: { fixture: true } });
      return true;
    });
    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.bitbuddies?.store.connection === 'open');
    await page.evaluate(({ state, row }) => {
      window.fixtureStream.dispatchEvent(new MessageEvent('snapshot', { data: JSON.stringify(state) }));
      window.fixtureStream.dispatchEvent(new MessageEvent('feed', { data: JSON.stringify([row]) }));
    }, { state: live, row: { id: 'fixture-feed', agentId: person.id, roomId: office.id, agentName: person.name, roomName: office.name,
      activity: { id: 'a', text: 'Reading a neutral fixture', icon: '·', kind: 'read', at: epoch } } });
    await page.waitForFunction(() => window.bitbuddies.store.snapshot?.agents[0]?.id === 'm:fixture'
      && document.querySelector('.ui-feed__ticker')?.textContent.includes('Reading a neutral fixture'));
    const header = page.locator('.ui-feed__title');
    if (await header.getAttribute('aria-expanded') !== 'true') {
      if (width < 500) await page.keyboard.press(']');
      else await header.click();
    }
    await page.locator('.ui-feed__title[aria-expanded="true"]').waitFor();
    await page.locator('.ui-feed__row').filter({ hasText: 'Reading a neutral fixture' }).click();
    await page.waitForFunction(id => window.bitbuddies.world.getSelection()?.id === id, person.id);
    const openReplay = page.locator('.ui-btn-timelapse');
    if (await openReplay.isVisible()) await openReplay.click();
    else await page.keyboard.press('l');
    await page.waitForFunction(() => window.bitbuddies.store.replaying);
    const play = page.locator('.ui-lapse__play');
    await play.click();
    const range = page.locator('.ui-lapse__range');
    await range.evaluate(el => { el.value = '120'; el.dispatchEvent(new Event('change', { bubbles: true })); });
    assert.equal(await range.inputValue(), '120');
    assert.equal(await page.evaluate(() => window.bitbuddies.store.snapshot.agents[0].status), 'waiting');
    const active = page.locator('.ui-lapse__speed [aria-checked="true"]');
    await active.focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await active.textContent(), '600×');
    await page.locator('.ui-lapse__live').click();
    await page.waitForFunction(() => !window.bitbuddies.store.replaying);
    assert.equal(await page.evaluate(() => window.bitbuddies.store.snapshot.agents[0].status), 'working');
    assert.deepEqual(errors, []);
    return { selectedAgent: person.id, scrubPosition: 120, playbackSpeed: 600, returnedToLive: true, pageErrors: errors };
  } finally { await page.close(); }
}

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] });
const results = {};
try {
  for (const width of [1440, 390]) {
    const styling = await paintFixtures(browser, dist, width);
    assert.ok(styling.activity.height <= 21, 'Long activities remain on a single line');
    assert.equal(styling.activity.lines, '1');
    assert.equal(styling.portrait.raster, 'pixelated');
    assert.equal(styling.facts[1].x, styling.facts[3].x, 'Value cells share a column');
    assert.equal(styling.busy.activeCue.motion, 'office-button-pending');
    assert.equal(styling.busy.idleDecoration, 'none');
    const before = baseline ? await paintFixtures(browser, baseline, width, true) : null;
    if (before) {
      for (const property of ['width', 'height']) assert.ok(Math.abs(styling.portrait[property] - before.portrait[property]) <= .5);
      for (const [index, fact] of styling.facts.entries()) {
        for (const field of ['width', 'height', 'x', 'y']) {
          assert.ok(Math.abs(fact[field] - before.facts[index][field]) <= .75, `${width}: fact ${index} ${field}`);
        }
      }
      assert.deepEqual(styling.counter, before.counter);
    }
    results[width] = { styling, before, flow: await exerciseOffice(browser, width) };
  }
  if (resultFile) await writeFile(resultFile, JSON.stringify(results, null, 2) + '\n');
  console.log('Chrome verified the six style surfaces, feed selection, playback and return to live at 1440 and 390 CSS pixels.');
} finally { await browser.close(); }
