import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { launchLinks, localDay, pilotCopy, pilotResponse } from '../website/src/launch.mjs';

const links = (search, lang = 'pt') => launchLinks(new URLSearchParams(search), { lang, theme: 'dia' });
const today = '2026-12-11';
const answer = { stage: '1', choice: 'yes', date: today };
const root = process.env.PAGES_ARTIFACT || 'website';
const read = file => readFileSync(join(root, file), 'utf8');

test('only explicit invitations show a pilot. Private parameters do not leave the entry page', () => {
  for (const search of ['', 'via=circuit', 'pilot=09', 'pilot=99', 'via=other&ticket=private&return=secret']) {
    const route = links(search);
    assert.equal(pilotCopy(route), undefined);
    assert.equal(pilotResponse(route, answer, today), undefined);
    assert.doesNotMatch(JSON.stringify(route), /private|secret|other|09|99/);
  }
  assert.equal(links('').demo, 'demo/?mock=1&sessions=5&seed=9&via=site&lang=pt');
});

test('both languages keep the same public source and offer through each route', () => {
  for (const lang of ['pt', 'en']) for (const via of ['site', 'circuit']) for (const pilot of ['9', '15', '39']) {
    const route = links(new URLSearchParams({ via, pilot, id: 'private' }), lang);
    for (const path of [route.demo, route.install, route.home]) {
      const url = new URL(path, 'https://example.test/bitbuddies/');
      assert.equal(url.searchParams.get('via'), via);
      assert.equal(url.searchParams.get('lang'), lang);
      assert.equal(url.searchParams.get('pilot'), pilot);
      assert.ok(!url.searchParams.has('id'));
    }
    const reply = pilotResponse(route, answer, today);
    assert.ok(reply.includes(pilot) && reply.includes(today) && reply.includes(via));
    assert.equal(/mês|month/.test(reply), pilot !== '39');
    assert.doesNotMatch(pilotResponse(route, { ...answer, choice: 'no' }, today), /2026/);
  }
});

test('a positive reply requires a real local date and an explicit stage', () => {
  const route = links('pilot=9');
  assert.equal(localDay(new Date(2027, 0, 2, 0, 1)), '2027-01-02');
  for (const date of ['', '2026-12-10', '2027-02-29', '2030-13-01', 'bad']) {
    assert.equal(pilotResponse(route, { ...answer, date }, today), undefined);
  }
  assert.equal(pilotResponse(route, { ...answer, stage: '' }, today), undefined);
  assert.equal(pilotResponse(route, { ...answer, choice: '' }, today), undefined);
});

test('the original hero, the demo links and the optional guide survey ship together', () => {
  const home = read('index.html');
  assert.match(home, /Os teus agentes de/);
  assert.match(home, /Dois bits, um beat/);
  assert.equal(home.match(/class="hero-agent-token"/g)?.length, 3);
  assert.match(home, /id="hero-github-cta"/);
  assert.match(home, /id="start-demo-cta"/);
  for (const html of [home, read('instalar.html')]) {
    assert.ok(html.replaceAll('&amp;', '&').includes(links('').demo));
    assert.doesNotMatch(html, /Nada sai da tua máquina/);
  }
  for (const file of ['src/main.js', 'src/instalar.js', 'src/launch.mjs', 'src/pilot.mjs', 'styles.css']) {
    assert.ok(read(file).length > 0);
  }
});

test('Circuit invites visitors without transferring a session or referrer', () => {
  const hub = readFileSync('circuit/scene/hub/index.html', 'utf8');
  assert.match(hub, /href="https:\/\/johnnyzao\.github\.io\/bitbuddies\/\?via=circuit&amp;lang=pt"[^>]+referrerpolicy="no-referrer"/);
});

if (process.env.PAGES_ARTIFACT || process.env.DEMO_BUILD) {
  test('the built Pages demo uses its subdirectory, has assets and omits the host manifest', () => {
    const demo = process.env.DEMO_BUILD || join(root, 'demo');
    const html = readFileSync(join(demo, 'index.html'), 'utf8');
    assert.doesNotMatch(html, /rel="manifest"/);
    const paths = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map(match => match[1]);
    assert.ok(paths.some(path => /\/demo\/bundle\/main-[\w-]+\.js$/.test(path)));
    for (const path of paths) {
      assert.match(path, /^\/.*?demo\/(assets|bundle)\//);
      assert.ok(statSync(join(demo, path.split('/demo/')[1])).size > 0);
    }
    for (const file of ['manifest.json', 'illustrations/empty-office.png', 'demo/review-before.svg', 'demo/review-after.svg']) {
      assert.ok(statSync(join(demo, 'assets', file)).size > 0);
    }
  });
}
