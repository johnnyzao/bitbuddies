import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, mkdtemp, readdir, readFile, rmdir, unlink } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { circuitGoogle } from './google.mjs';
import { connectLocalStreet, createLocalStreetLauncher } from './local-street-host.mjs';
import { createCircuitWebHost } from './web-host.mjs';
import { createStreetRelay, newLocalPairing } from './street-relay.mjs';
import { createWorldPublisher } from './world-publisher.mjs';
import { setTimeout as delay } from 'node:timers/promises';

const look = {
  look: 'f', skin: '#bd8d74', hair: '#51412d', hairStyle: 'bob', eyes: '#345433',
  top: '#135579', topAccent: '#aec0d2', topStyle: 'hoodie', bottom: '#172133',
  bottomStyle: 'pants', shoes: '#444444', accessory: 'none', accessoryColor: '#ffffff', facialHair: 'none',
};

test('a relay without the host lease closes a street and cannot reuse its pairing', async () => {
  let time = 0;
  const relay = createStreetRelay({ now: () => time, leaseMs: 20 });
  const device = newLocalPairing();
  const street = 'a'.repeat(32);
  assert.equal(relay.attach(device.pair, street, () => {}), true);
  assert.equal(relay.online(street), false);
  assert.deepEqual(relay.poll(relay.authenticated('Bearer ' + device.token), { hello: true }), { street });
  assert.equal(relay.online(street), true);
  time = 21;
  assert.equal(relay.online(street), false);
  assert.deepEqual(await relay.frame(street, {}, {}), { state: 'offline' });
  assert.equal(relay.authenticated('Bearer ' + device.token), undefined);
  assert.equal(relay.attach(device.pair, street, () => assert.fail('Expired pairing was consumed')), false);
});

async function fixture(t, options = {}) {
  const runtime = resolve('.runtime');
  await mkdir(runtime, { recursive: true });
  const dataDir = await mkdtemp(join(runtime, 'circuit-web-test-'));
  const mailFixture = new Map(), servers = [], hosts = [], localDirs = [];
  t.after(async () => {
    for (const host of hosts) await host.stop();
    for (const server of servers) {
      server.stopRelay?.();
      if (server.listening) await new Promise((ok, fail) => {
        server.close(error => error ? fail(error) : ok());
        server.closeAllConnections();
      });
    }
    assert.ok(dataDir.startsWith(runtime + sep + 'circuit-web-test-'));
    // The test stores only the accounts, registry and ledgers in this root.
    for (const dir of [dataDir, ...localDirs]) {
      assert.ok(dir.startsWith(runtime + sep + 'circuit-web-test-'));
      for (const item of await readdir(dir, { withFileTypes: true })) {
        assert.equal(item.isFile(), true);
        await unlink(join(dir, item.name));
      }
      await rmdir(dir);
    }
  });
  function callback(location, identity) {
    const outgoing = new URL(location);
    const code = randomBytes(12).toString('hex');
    const exit = new URL(outgoing.searchParams.get('redirect_uri'));
    mailFixture.set(code, {
      sub: identity, email: identity + '@gmail.com', email_verified: true, nonce: outgoing.searchParams.get('nonce'),
    });
    exit.search = new URLSearchParams({ code, state: outgoing.searchParams.get('state') });
    return exit;
  }
  async function start() {
    let adapter;
    const google = Object.fromEntries(['allows', 'start', 'finish'].map(name =>
      [name, (...args) => adapter[name](...args)]));
    const server = createCircuitWebHost({ dataDir, google, localTest: true, ...options });
    servers.push(server);
    await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
    const origin = 'http://127.0.0.1:' + server.address().port;
    adapter = circuitGoogle({
      clientId: 'circuit-fixture.apps.googleusercontent.com', clientSecret: 'fixture', origins: origin,
      exchange: ({ code }) => mailFixture.get(code),
    });
    return { server, origin };
  }
  async function localData() {
    const dir = await mkdtemp(join(runtime, 'circuit-web-test-device-'));
    localDirs.push(dir);
    return dir;
  }
  async function machine(origin) {
    const localDir = await localData();
    const host = await connectLocalStreet({ origin, dataDir: localDir });
    hosts.push(host);
    return { host, localDir };
  }
  async function launcher(origin) {
    const localDir = await localData();
    const launcher = createLocalStreetLauncher({ origin, dataDir: localDir, connect: async config => {
      const host = await connectLocalStreet(config);
      hosts.push(host);
      return host;
    } });
    servers.push(launcher);
    await new Promise((ok, fail) => launcher.once('error', fail).listen(0, '127.0.0.1', ok));
    return { localDir, origin: 'http://127.0.0.1:' + launcher.address().port };
  }
  return { start, callback, machine, launcher, dataDir };
}

function client(origin, callback, initialCookie = '') {
  let cookie = initialCookie;
  async function send(resource, action, input = {}, headers = {}) {
    const request = await fetch(origin + '/api/circuit/' + resource, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: cookie, ...headers },
      body: JSON.stringify(action ? { action, ...input } : input),
    });
    const set = request.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: request.status, cookie: set, data: await request.json() };
  }
  const account = (act, data, headers) => send('account', act, data, headers);
  return {
    account, host: (act, data, headers) => send('hosting', act, data, headers),
    frame: (street, input = { v: 1 }) => send('frame?street=' + street, null, input),
    world: (act, data, headers) => send('world', act, data, headers),
    worldFrame: (input = { v: 1 }) => send('frame?world=1', null, input),
    cookie: () => cookie,
    async signIn(identity, name) {
      const secret = randomBytes(32).toString('base64url');
      const proof = createHash('sha256').update(secret).digest('base64url');
      const begin = await account('google_start', { flowProof: proof });
      assert.equal(begin.status, 200);
      const url = callback(begin.data.url, identity);
      const state = url.searchParams.get('state'), code = url.searchParams.get('code');
      const wrong = await account('google_finish', { state, code, flowSecret: randomBytes(32).toString('base64url') });
      assert.equal(wrong.status, 401);
      const data = await account('google_finish', { state, code, flowSecret: secret });
      assert.equal(data.status, 200);
      assert.equal((await account('google_finish', { state, code, flowSecret: secret })).status, 401);
      const result = data.data.state === 'choose_name' ? await account('choose_name', { name, ticket: data.data.ticket }) : data;
      assert.equal(result.status, 200);
      assert.equal(result.data.state, 'signed_in');
      assert.match(result.cookie, /HttpOnly; SameSite=Lax/);
      assert.equal(result.data.token, undefined);
      assert.equal(result.data.profile.email, undefined);
      return result.data.profile;
    },
  };
}

const fakeOffice = {
  rooms: [{ id: 'private-room', name: 'Private project', path: 'C:/PRIVATE/path' }, { id: 'demo:room' }],
  agents: [{ id: 'private-agent', name: 'Private agent', roomId: 'private-room', status: 'working',
    terminal: 'PRIVATE transcript', model: 'PRIVATE model', activity: { kind: 'edit', text: 'PRIVATE command' } },
  { id: 'demo:agent', roomId: 'private-room', status: 'working' }],
  accounts: [{ email: 'private@example.test' }],
};

test('the world shares only a live read-only projection with explicit, revocable consent', async t => {
  let time = 0;
  const site = await fixture(t, { worldEnabled: true, worldClock: () => time });
  const { origin, server } = await site.start();
  const alice = client(origin, site.callback), bob = client(origin, site.callback), guest = client(origin, site.callback);
  assert.equal((await guest.worldFrame()).status, 401);
  assert.equal((await guest.world('link')).status, 401);
  await alice.signIn('world-alice', 'Alice');
  const owner = await bob.signIn('world-bob', 'Bobby');
  await alice.worldFrame();
  const key = (await bob.world('link')).data.token;
  assert.match(key, /^bbw_[A-Za-z0-9_-]{43}$/);
  assert.deepEqual((await bob.world('status')).data, { linked: true, visits: false, online: false });
  assert.equal((await bob.world('visits', { enabled: true }, { Origin: 'https://other.invalid' })).status, 403);
  assert.equal((await alice.world('visits', { enabled: true, owner: owner.id })).status, 400);
  const reports = [];
  const publisher = createWorldPublisher({ origin, office: 'http://127.0.0.1:22547', token: key,
    fetcher: (url, options) => {
      assert.equal(options.redirect, 'error');
      if (url.endsWith('/api/snapshot')) {
        assert.equal(url, 'http://127.0.0.1:22547/api/snapshot');
        assert.equal(options.headers, undefined);
        return Response.json(fakeOffice);
      }
      if (options.body.includes('publish')) reports.push(JSON.parse(options.body).update);
      return fetch(url, options);
    } });
  assert.equal(await publisher(), 200);
  assert.deepEqual(reports.at(-1), { active: true });
  const door = frame => frame.data.offices.find(row => row.id === owner.id);
  const enter = { v: 1, command: { type: 'enter', officeId: owner.id } };
  assert.equal(door(await alice.worldFrame()).activity, 'working');
  assert.equal((await alice.worldFrame(enter)).data.notice, 'visit_unavailable');
  assert.equal((await alice.worldFrame({ v: 1, command: { type: 'enter_own' } })).status, 400);
  assert.equal((await fetch(origin + '/api/remote/login')).status, 404);
  assert.equal((await fetch(origin + '/api/snapshot')).status, 404);
  assert.equal((await fetch(origin + '/api/previews')).status, 404);
  async function sendUpdate(update, headers = {}) {
    return fetch(origin + '/api/circuit/world/uplink', { method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key, ...headers },
      body: JSON.stringify({ action: 'publish', update }) });
  }
  const good = { active: true, layout: { rooms: 1, agents: [{ room: 0, status: 'working' }] } };
  assert.equal((await sendUpdate(good)).status, 403);
  assert.equal((await bob.world('visits', { enabled: true })).status, 200);
  assert.equal((await sendUpdate(good, { Origin: origin })).status, 403);
  assert.equal((await sendUpdate({ ...good, layout: { rooms: 1, agents: [{ room: 0, status: 'working', name: 'PRIVATE' }] } })).status, 400);
  assert.equal(await publisher(), 200);
  assert.deepEqual(reports.at(-1), good);
  assert.equal(door(await alice.worldFrame()).visitsOpen, true);
  assert.equal((await alice.worldFrame(enter)).data.notice, 'visit_too_far');
  const way = [64, 84, 104, 124, 144, 164, 184, 204, 224, 244, 264].map(x => [x, 244]).concat([[264, 224], [264, 203]]);
  for (const [x, y] of way) {
    time += 250;
    assert.equal((await alice.worldFrame({ v: 1, position: { x, y, dir: 'up', moving: false } })).data.corrected, false);
  }
  assert.deepEqual((await alice.worldFrame(enter)).data.visit?.interior, {
    rooms: [{ name: 'Sala 1' }], agents: [{ room: 0, status: 'working', name: 'Agente 1', seed: 1 }],
  });
  assert.equal((await bob.world('visits', { enabled: false })).status, 200);
  const closed = await alice.worldFrame();
  assert.equal(closed.data.notice, 'visit_unavailable');
  assert.equal(closed.data.visit, undefined);
  assert.equal(door(closed).activity, 'working');
  assert.equal((await sendUpdate(good)).status, 403);
  await bob.world('visits', { enabled: true });
  assert.equal(await publisher(), 200);
  assert.ok((await alice.worldFrame(enter)).data.visit);
  for (let i = 0; i < 8; i++) { time += 1_000; await alice.worldFrame(); }
  const expired = await alice.worldFrame();
  assert.equal(expired.data.visit, undefined);
  assert.equal(door(expired).activity, 'offline');
  assert.equal(door(expired).visitsOpen, false);
  const files = await readdir(site.dataDir);
  assert.ok(!files.some(name => name.includes('.offices.')));
  const stored = await readFile(join(site.dataDir, 'world-devices.json'), 'utf8');
  assert.ok(!stored.includes(key));
  assert.ok(!stored.includes('Sala 1'));
  server.stopRelay();
  await new Promise((ok, fail) => server.close(error => error ? fail(error) : ok()));
  const restart = (await site.start()).origin;
  const newAlice = client(restart, site.callback, alice.cookie()), newBob = client(restart, site.callback, bob.cookie());
  assert.equal(door(await newAlice.worldFrame()).activity, 'offline');
  assert.deepEqual((await newBob.world('status')).data, { linked: true, visits: true, online: false });
  await newBob.world('unlink');
  assert.equal((await fetch(restart + '/api/circuit/world/uplink', { method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, body: '{"action":"status"}' })).status, 401);
});

async function openStreet(client, name, pair) {
  const start = await client.host('start', { name, pair });
  assert.equal(start.status, 200);
  let street = start.data.street;
  for (let i = 0; street?.starting && i < 40; i++) {
    await delay(50);
    street = (await client.host('status')).data.street;
  }
  assert.ok(street?.invite, 'The local machine must connect before a public invitation is issued');
  return street;
}

test('a browser invite requires a Circuit account, preserves the profile across streets and never opens an office', async t => {
  const site = await fixture(t);
  const startup = await site.start();
  const { origin } = startup;
  const alice = client(origin, site.callback), bob = client(origin, site.callback), guest = client(origin, site.callback);
  assert.equal((await guest.host('start', { name: 'No' })).status, 401);
  assert.equal((await fetch(origin + '/api/remote/login')).status, 404);
  assert.equal((await fetch(origin + '/api/previews')).status, 404);
  assert.equal((await fetch(origin + '/v1/circuit/frame')).status, 404);
  assert.equal((await fetch(origin + '/circuit/?world=1')).status, 404);
  await alice.signIn('alice-fixture', 'Alice');
  await bob.signIn('bob-fixture', 'Bobby');
  assert.equal((await alice.host('start', { name: 'Ru a' }, { Origin: 'https://other.invalid' })).status, 403);
  assert.equal((await alice.host('start', { name: 'R', owner: 'forged' })).status, 400);
  assert.equal((await alice.host('status')).data.street, null);
  const machineA = await site.machine(origin), machineB = await site.machine(origin);
  assert.equal((await alice.host('start', { name: 'Sem PC' })).status, 400);
  assert.equal((await alice.host('start', { name: 'Sem PC', pair: 'bad' })).status, 409);
  const streetA = await openStreet(alice, 'Rua de Alice', machineA.host.pair);
  assert.equal((await bob.host('start', { name: 'Replayed', pair: machineA.host.pair })).status, 409);
  const streetB = await openStreet(bob, 'Rua do Bobby', machineB.host.pair);
  assert.notEqual(streetA.invite, streetB.invite);
  const keyA = streetA.invite.slice(3), keyB = streetB.invite.slice(3);
  assert.equal((await guest.frame(keyA)).status, 401);
  const landing = await fetch(origin + streetA.invite, { redirect: 'manual' });
  assert.equal(landing.headers.get('location'), '/?join=' + keyA);
  assert.equal(landing.headers.get('referrer-policy'), 'no-referrer');
  const profile = await guest.signIn('guest-fixture', 'Lorena');
  const wardrobe = [{ name: 'Conjunto 1', appearance: look }];
  const saved = await guest.account('save_appearance', { appearance: look, wardrobe });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.profile.wardrobe, wardrobe);
  assert.match((await fetch(origin + streetA.play)).headers.get('content-security-policy'), /frame-ancestors 'none'/);
  const frameA = (await guest.frame(keyA)).data;
  assert.deepEqual(frameA.self.appearance, look);
  assert.equal(frameA.self.id, profile.id);
  assert.equal((await alice.frame(keyA)).data.peers.some(row => row.id === profile.id), true);
  assert.equal((await bob.frame(keyB)).data.peers.some(row => row.id === profile.id), false);
  assert.equal((await guest.host('join', { invite: keyB })).data.street.name, 'Rua do Bobby');
  assert.deepEqual((await guest.frame(keyB)).data.self.appearance, look);
  assert.equal((await guest.frame(keyA, { v: 1, command: { type: 'enter_own' } })).status, 400);
  assert.equal((await guest.host('stop', { owner: profile.id })).status, 400);
  assert.equal((await guest.host('stop')).status, 404);
  assert.equal((await readdir(machineA.localDir)).filter(name => name.endsWith('.street.json')).length, 1);
  assert.equal((await readdir(machineB.localDir)).filter(name => name.endsWith('.street.json')).length, 1);
  assert.equal((await readdir(site.dataDir)).some(name => name.endsWith('.street.json')), false);
  await machineA.host.stop();
  assert.equal((await guest.frame(keyA)).status, 410);
  assert.equal((await guest.frame(keyB)).status, 200);
  // The relay cannot silently run a street after a restart. The identity and its profile do persist.
  startup.server.stopRelay();
  await new Promise((ok, fail) => startup.server.close(error => error ? fail(error) : ok()));
  const restarted = (await site.start()).origin;
  const hostAfter = client(restarted, site.callback, alice.cookie());
  const guestAfter = client(restarted, site.callback, guest.cookie());
  assert.equal((await hostAfter.host('status')).data.street.invite, undefined);
  assert.deepEqual((await guestAfter.account('status')).data.profile.wardrobe, wardrobe);
  assert.equal((await guestAfter.frame(keyB)).status, 410);
  assert.equal((await hostAfter.host('stop')).status, 200);
  assert.equal((await guestAfter.frame(keyA)).status, 410);
  const replacement = await site.machine(restarted);
  const newLink = (await openStreet(hostAfter, 'Rua de Alice', replacement.host.pair)).invite;
  assert.notEqual(newLink, streetA.invite);
  assert.equal((await guestAfter.frame(keyA)).status, 410);
  const stale = client(restarted, site.callback, guestAfter.cookie());
  assert.equal((await guestAfter.account('logout')).status, 200);
  assert.equal((await stale.frame(keyB)).status, 401);
  const cleanBrowser = client(restarted, site.callback);
  const restored = await cleanBrowser.signIn('guest-fixture');
  assert.equal(restored.id, profile.id);
  assert.deepEqual(restored.appearance, look);
  assert.deepEqual(restored.wardrobe, wardrobe);
});

test('a TLS-terminating gateway must preserve the configured host and cookies are Secure', async t => {
  const runtime = resolve('.runtime');
  await mkdir(runtime, { recursive: true });
  const dataDir = await mkdtemp(join(runtime, 'circuit-web-test-'));
  const origin = 'https://street.example.test';
  const google = { allows: () => true, finish: () => ({
    email: 'public-fixture@gmail.com', sub: 'public-fixture', authoritative: true,
  }) };
  const server = createCircuitWebHost({ dataDir, google, origin });
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    for (const name of await readdir(dataDir)) await unlink(join(dataDir, name));
    await rmdir(dataDir);
  });
  await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
  const post = (body, headers = {}) => new Promise((ok, fail) => {
    const request = httpRequest({ hostname: '127.0.0.1', port: server.address().port, method: 'POST',
      path: '/api/circuit/account', headers: { Host: new URL(origin).host, Origin: origin, 'Content-Type': 'application/json', ...headers } }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => ok({ status: response.statusCode, headers: response.headers, body: JSON.parse(Buffer.concat(chunks)) }));
    });
    request.on('error', fail);
    request.end(JSON.stringify(body));
  });
  const start = { action: 'google_finish', code: 'fixture', state: 'fixture', flowSecret: 'fixture' };
  assert.equal((await post(start, { Host: 'wrong.example.test' })).status, 421);
  assert.equal((await post(start, { Origin: 'https://wrong.example.test' })).status, 403);
  const enrollment = await post(start);
  const account = await post({ action: 'choose_name', ticket: enrollment.body.ticket, name: 'PublicFixture' });
  assert.equal(account.status, 200);
  assert.match(account.headers['set-cookie'][0], /^__Host-circuit_session=[A-Za-z0-9_-]+; Path=\/; Max-Age=\d+; HttpOnly; SameSite=Lax; Secure$/);
  assert.equal(account.headers['strict-transport-security'], 'max-age=31536000');
  assert.equal(account.body.token, undefined);
});

test('Chrome hosts, invites, saves the avatar, visits a second street and observes shutdown', {
  skip: process.env.BITBUDDIES_FIXTURE_CHROME !== '1',
}, async t => {
  const site = await fixture(t);
  const { origin } = await site.start();
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const errors = [];
  const launcher = await browser.newPage();
  const login = origin + '/circuit/login/';
  const startUrl = 'http://127.0.0.1:5921/';
  await launcher.route(login, async route => route.fulfill({
    contentType: 'text/html', body: await readFile(new URL('./scene/login/index.html', import.meta.url), 'utf8'),
  }));
  let hostingUrl;
  await launcher.route(origin + '/api/circuit/config', route => route.fulfill({
    json: { configured: false, hostingUrl },
  }));
  await launcher.route(url => url.origin + '/' === startUrl, route =>
    route.fulfill({ contentType: 'text/html', body: '<title>Circuit</title>' }));
  await launcher.goto(login);
  const start = launcher.getByRole('button', { name: 'Alojar servidor' });
  await launcher.getByRole('button', { name: 'Entrar por convite' }).waitFor();
  assert.equal(await launcher.getByRole('button', { name: 'Testar e ligar' }).count(), 0);
  assert.equal(await launcher.getByRole('button', { name: 'Ligação avançada' }).count(), 0);
  await start.click();
  await launcher.getByText('O alojamento do Circuit ainda não está disponível nesta instalação.').waitFor();
  hostingUrl = startUrl;
  await launcher.reload();
  await launcher.getByRole('heading', { name: 'Entrar no Circuit' }).waitFor();
  await Promise.all([launcher.waitForURL(url => url.origin + '/' === startUrl), start.click()]);
  assert.equal(new URL(launcher.url()).searchParams.get('back'), origin);
  await launcher.goto(login);
  await launcher.getByRole('button', { name: 'Entrar por convite' }).click();
  await launcher.getByLabel('Link de convite').fill('https://circuit.example.test/');
  await launcher.getByRole('button', { name: 'Abrir convite' }).click();
  await launcher.getByText('Cola o link de convite completo que recebeste.').waitFor();
  const inviteUrl = 'https://circuit.example.test/i/' + 'a'.repeat(32);
  await launcher.route(inviteUrl, route => route.fulfill({ contentType: 'text/html', body: '<title>Convite recebido</title>' }));
  await launcher.getByLabel('Link de convite').fill(inviteUrl);
  await Promise.all([launcher.waitForURL(inviteUrl), launcher.getByRole('button', { name: 'Abrir convite' }).click()]);
  await launcher.route(origin + '/api/remote/login', route => route.fulfill({ json: { remote: true } }));
  await launcher.goto(login);
  await launcher.locator('#circuit-host-start[hidden]').waitFor({ state: 'attached' });
  assert.equal(await start.count(), 0, 'The remote office must not offer to host on the browser device');
  await launcher.close();
  async function pageFor(identity, path, username) {
    const context = await browser.newContext();
    const page = await context.newPage();
    page.on('pageerror', failure => errors.push(failure.message));
    await page.route('https://accounts.google.com/o/oauth2/v2/auth?*', route =>
      route.fulfill({ status: 302, headers: { location: site.callback(route.request().url(), identity).href } }));
    await page.goto(new URL(path, origin).href);
    if (path.startsWith('http:')) {
      assert.equal(await page.locator('#street-canvas').isVisible(), true);
      assert.equal(await page.evaluate(() => typeof window.CircuitAccountStage?.mount), 'function');
      const stage = await page.locator('.street-stage').boundingBox();
      const card = await page.locator('.account-card').boundingBox();
      assert.ok(stage && card && card.x >= stage.x + stage.width, 'the local launcher uses the login split layout');
      await page.getByRole('button', { name: 'Noite' }).click();
      assert.equal(await page.locator('html').getAttribute('data-mode'), 'night');
      const submitted = page.waitForResponse(response => response.url() === path + '/start');
      await page.getByRole('button', { name: 'Abrir servidor neste PC' }).click();
      const redirect = await submitted;
      assert.equal(redirect.status(), 303, 'Local launcher form must open the portal');
      await page.waitForURL(url => url.origin === origin);
    }
    await page.getByRole('button', { name: 'Continuar com Google' }).click();
    await page.getByLabel('Nome no Circuit').fill(username);
    await page.getByRole('button', { name: 'Criar conta Circuit' }).click();
    return page;
  }
  const localA = await site.launcher(origin), localB = await site.launcher(origin);
  const alice = await pageFor('chrome-alice', localA.origin, 'Ana');
  const bob = await pageFor('chrome-bob', localB.origin, 'Bruno');
  async function host(page, name) {
    await page.getByLabel('Nome da rua').fill(name);
    await page.getByRole('button', { name: 'Alojar servidor' }).click();
    await page.getByRole('button', { name: 'Copiar convite' }).waitFor();
    return new URL(await page.getByLabel('Convite da rua').inputValue()).pathname;
  }
  const a = await host(alice, 'Rua da Ana'), b = await host(bob, 'Rua do Bruno');
  await alice.getByRole('link', { name: 'Entrar na rua' }).click();
  await alice.locator('[data-scene="street"]').waitFor();
  const transfer = new URLSearchParams({ look: JSON.stringify({ appearance: look }) });
  const guest = await pageFor('chrome-guest', a + '#' + transfer, 'Carla');
  await guest.getByText('Visual local carregado.', { exact: false }).waitFor();
  await guest.getByRole('button', { name: 'Abrir vestuário' }).click();
  const wardrobe = guest.locator('#circuit-wardrobe[open]');
  await wardrobe.getByRole('button', { name: 'Guardar conjunto' }).click();
  const saved = guest.waitForRequest(request => request.url().endsWith('/api/circuit/account') &&
    request.method() === 'POST' && request.postDataJSON().action === 'save_appearance');
  await wardrobe.getByRole('button', { name: 'Vestir visual' }).click();
  const draftRequest = (await saved).postDataJSON();
  assert.deepEqual(draftRequest.appearance, look);
  assert.deepEqual(draftRequest.wardrobe[0].appearance, look);
  await guest.getByText('Visual guardado na conta Circuit.').waitFor();
  const protectedProfile = await guest.evaluate(async appearance => {
    const update = await fetch('/api/circuit/account', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'import_appearance', appearance }),
    });
    return update.status;
  }, { ...look, top: '#101010' });
  assert.equal(protectedProfile, 409, 'an import cannot replace the saved account appearance');
  await guest.getByText('O meu perfil', { exact: true }).click();
  await guest.getByLabel('Hobbies').fill('Leitura, Música');
  await guest.getByLabel('Frases', { exact: true }).fill('Até já!\nBoa viagem!');
  await guest.getByRole('button', { name: 'Guardar perfil' }).click();
  await guest.getByText('Perfil guardado na conta Circuit.').waitFor();
  async function join(page) {
    const receive = page.waitForResponse(response => response.url().includes('/api/circuit/frame?') && response.ok());
    await page.getByRole('link', { name: 'Entrar na rua' }).click();
    const frame = await (await receive).json();
    await page.locator('[data-scene="street"]').waitFor();
    assert.equal(frame.self.appearance.top, look.top);
    return frame;
  }
  const first = await join(guest);
  assert.equal(first.peers.length, 1);
  const streetScene = guest.locator('[data-scene="street"][data-connected="true"]');
  await streetScene.evaluate(scene => {
    window.testStreetConnection = { changes: [], observer: new MutationObserver(records => {
      for (const record of records) window.testStreetConnection.changes.push(record.oldValue);
    }) };
    window.testStreetConnection.observer.observe(scene, { attributeFilter: ['data-connected'], attributeOldValue: true });
  });
  const frames = /\/api\/circuit\/frame\?street=/;
  const missed = guest.waitForResponse(response => frames.test(response.url()) && response.status() === 503);
  await guest.route(frames, route => route.fulfill({ status: 503, json: { error: 'host_unavailable' } }), { times: 1 });
  await missed;
  await guest.waitForResponse(response => frames.test(response.url()) && response.ok());
  await streetScene.waitFor();
  const connectionChanges = await guest.evaluate(() => {
    window.testStreetConnection.observer.disconnect();
    const changes = window.testStreetConnection.changes;
    delete window.testStreetConnection;
    return changes;
  });
  assert.deepEqual(connectionChanges, [], 'A missed relay frame must not hide the connected players');
  await guest.goto(origin + b);
  await guest.getByText('O meu perfil', { exact: true }).click();
  assert.equal(await guest.getByLabel('Hobbies').inputValue(), 'Leitura, Música');
  assert.equal(await guest.getByLabel('Frases', { exact: true }).inputValue(), 'Até já!\nBoa viagem!');
  assert.equal(await guest.getByRole('button', { name: 'Continuar com Google' }).isVisible(), false);
  const second = await join(guest);
  assert.equal(first.self.id, second.self.id);
  assert.deepEqual(first.self.appearance, second.self.appearance);
  assert.equal(second.peers.length, 0);
  const returnToSecond = new URL(guest.url()).search;
  await guest.getByRole('link', { name: 'Conta e servidor' }).click();
  await guest.getByRole('heading', { name: 'Conta e servidor' }).waitFor();
  await guest.getByText('Convidado', { exact: true }).waitFor();
  const back = guest.getByRole('link', { name: 'Voltar à rua' });
  assert.equal(await back.getAttribute('href'), '/circuit/' + returnToSecond);
  assert.equal(await guest.getByRole('button', { name: 'Parar servidor' }).count(), 0);
  assert.equal(await guest.getByRole('button', { name: 'Alojar servidor' }).count(), 0);
  const stage = await guest.locator('.street-stage').boundingBox();
  const card = await guest.locator('.account-card').boundingBox();
  assert.ok(stage && card && stage.width > 0 && card.x >= stage.x + stage.width, 'desktop matches the account split');
  await guest.setViewportSize({ width: 390, height: 844 });
  const mobile = await guest.locator('.account-card').boundingBox();
  assert.ok(mobile && mobile.x + mobile.width <= 390 && mobile.y >= 200, 'mobile account panel stacks below the street');
  await guest.getByRole('button', { name: 'Noite' }).click();
  assert.equal(await guest.locator('html').getAttribute('data-mode'), 'night');
  await guest.getByRole('button', { name: 'Abrir vestuário' }).click();
  await guest.locator('#circuit-wardrobe[open]').getByRole('tab', { name: 'Conjuntos', exact: true }).click();
  await guest.locator('#circuit-wardrobe[open]').getByText('Conjunto 1', { exact: true }).waitFor();
  await guest.keyboard.press('Escape');
  await Promise.all([guest.waitForURL(origin + '/circuit/' + returnToSecond), back.click()]);
  await guest.goto(origin + a);
  await join(guest);
  await alice.getByRole('link', { name: 'Conta e servidor' }).click();
  await alice.getByText('Anfitrião', { exact: true }).waitFor();
  assert.ok(await alice.getByRole('button', { name: 'Copiar convite' }).isVisible());
  await alice.getByRole('button', { name: 'Parar servidor' }).click();
  await guest.getByText('Este convite já não está ativo.').waitFor();
  assert.deepEqual(errors, []);
});

test('Chrome enters the common district, visits at the door and returns when consent is revoked', {
  skip: process.env.BITBUDDIES_FIXTURE_CHROME !== '1',
  timeout: 35_000,
}, async t => {
  const site = await fixture(t, { worldEnabled: true });
  const { origin } = await site.start();
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const errors = [];
  async function login(name) {
    const page = await browser.newPage();
    page.setDefaultTimeout(9000);
    page.on('pageerror', failure => errors.push(failure.message));
    await page.route('https://accounts.google.com/o/oauth2/v2/auth?*', route =>
      route.fulfill({ status: 302, headers: { location: site.callback(route.request().url(), 'world-' + name).href } }));
    await page.goto(origin);
    await page.getByRole('button', { name: 'Continuar com Google' }).click();
    await page.getByLabel('Nome no Circuit').fill(name);
    await page.getByRole('button', { name: 'Criar conta Circuit' }).click();
    await page.getByRole('link', { name: 'Entrar no bairro Circuit' }).waitFor();
    return page;
  }
  const visitor = await login('Aurora');
  await visitor.getByRole('link', { name: 'Entrar no bairro Circuit' }).click();
  await visitor.locator('#map').waitFor();
  const owner = await login('Boreal');
  await owner.getByText('O meu prédio').click();
  await owner.getByRole('button', { name: 'Gerar chave do publicador' }).click();
  const field = owner.getByLabel('Chave do publicador');
  await field.waitFor();
  const token = await field.inputValue();
  assert.match(token, /^bbw_/);
  await owner.getByRole('button', { name: 'Permitir visitas' }).click();
  await owner.getByRole('button', { name: 'Fechar visitas' }).waitFor();
  const publisher = createWorldPublisher({ origin, office: 'http://127.0.0.1:22547', token,
    fetcher: (url, options) => url.endsWith('/api/snapshot') ? Response.json(fakeOffice) : fetch(url, options) });
  assert.equal(await publisher(), 200);
  const timer = setInterval(() => { void publisher().catch(() => {}); }, 1000);
  t.after(() => clearInterval(timer));
  await owner.getByRole('button', { name: 'Atualizar estado' }).click();
  await owner.getByText('Escritório ligado.').waitFor();
  await visitor.getByRole('button', { name: 'Boreal · Agentes a trabalhar' }).press('Enter');
  await visitor.locator('#door-target').waitFor();
  await visitor.keyboard.press('e');
  const visit = visitor.getByRole('dialog', { name: 'Prédio de Boreal' });
  await visit.getByText('Sala 1').waitFor();
  await visit.getByText('Agente 1 · A trabalhar').waitFor();
  assert.doesNotMatch(await visit.innerText(), /private|terminal|transcript/i);
  await visit.getByRole('button', { name: 'Voltar à rua' }).click();
  await visit.waitFor({ state: 'hidden' });
  await visitor.keyboard.press('e');
  await visit.waitFor();
  await owner.getByRole('button', { name: 'Fechar visitas' }).click();
  await visit.waitFor({ state: 'hidden' });
  await visitor.getByText('A visita não está disponível.').waitFor();
  assert.equal(await visitor.locator('#world-visit-rooms').innerText(), '');
  assert.deepEqual(errors, []);
});
