import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import test from 'node:test';
import { configFrom, createGateway, watchGatewayRegistry } from './gateway.mjs';
import { copyOffice, importCodex } from './office-state.mjs';
import { createCircuitServer } from '../circuit/service.mjs';

const execute = promisify(execFile);
const backend = resolve(process.env.BITBUDDIES_FIXTURE_BACKEND ?? ('target/debug/bitbuddies-backend' + (process.platform === 'win32' ? '.exe' : '')));
const client = resolve(process.env.BITBUDDIES_FIXTURE_CLIENT ?? 'bitbuddies-frontend/dist');
const scratch = resolve('.runtime');
const cookie = 'fixture_session';
const owners = new Map([['alice-first', 'alice-oidc-sub'], ['alice-second', 'alice-oidc-sub'], ['bob', 'bob-oidc-sub']]);
const floorSession = '11234567-0123-4567-89ab-0123456789ab';

async function listen(server, port = 0) {
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  return server.address().port;
}

function stop(server) {
  return new Promise(resolve => {
    server.close(resolve);
    server.closeAllConnections();
  });
}

function request(port, host, path, { method = 'GET', origin, session, headers, body, secure = false } = {}) {
  return new Promise((ok, reject) => {
    const req = (secure ? https : http).request({
      host: '127.0.0.1', port, path, method, signal: AbortSignal.timeout(9000),
      ...(secure && { rejectUnauthorized: false }),
      headers: {
        host, ...(origin && { origin }), ...(session && { cookie: cookie + '=' + session }),
        ...(body && { 'content-type': 'application/json' }), ...headers,
      },
    }, async res => {
      try {
        const parts = [];
        for await (const part of res) parts.push(part);
        const text = Buffer.concat(parts).toString('utf8');
        ok({ status: res.statusCode, headers: res.headers, text, json: () => JSON.parse(text) });
      } catch (error) { reject(error); }
    });
    req.on('error', reject);
    req.end(body && JSON.stringify(body));
  });
}

async function waitReady(port, logs) {
  for (let i = 0; i < 50; i++) {
    if (await request(port, '127.0.0.1:' + port, '/api/health').then(res => res.status === 200, () => false)) return;
    await delay(80);
  }
  assert.fail(logs());
}

test('personal workspaces, SSO identity boundaries, private city visits, and executor outage', { timeout: 55000 }, async t => {
  await mkdir(scratch, { recursive: true });
  const run = await mkdtemp(join(scratch, 'hosted-executors-'));
  const cleanups = [];
  const fixtureRustc = process.env.BITBUDDIES_FIXTURE_RUSTC;
  const chrome = process.env.BITBUDDIES_FIXTURE_CHROME === '1';
  const domain = chrome ? 'office.test' : 'localhost';
  const scheme = chrome ? 'https://' : 'http://';
  const engine = join(run, 'fixture-codex' + (process.platform === 'win32' ? '.exe' : ''));
  t.after(async () => {
    try { await Promise.allSettled(cleanups.map(cleanup => cleanup())); }
    finally { await rm(run, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
  });
  if (fixtureRustc) {
    await execute(fixtureRustc, [resolve('hosting/test-engine.rs'), '-o', engine],
      { cwd: run, env: { ...process.env, TMP: run, TEMP: run, TMPDIR: run }, windowsHide: true });
  }
  const tls = chrome ? { cert: join(run, 'office.crt'), key: join(run, 'office.key') } : undefined;
  if (tls) await execute(process.env.BITBUDDIES_FIXTURE_OPENSSL ?? 'openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=*.office.test',
    '-addext', 'subjectAltName=DNS:*.office.test', '-out', tls.cert, '-keyout', tls.key,
  ], { cwd: run, windowsHide: true });
  const authServer = http.createServer((req, res) => {
    assert.equal(req.url, '/oauth2/auth');
    const owner = owners.get(req.headers.cookie?.slice(cookie.length + 1));
    res.writeHead(owner ? 202 : 401, owner ? { 'x-auth-request-user': owner } : {});
    res.end();
  });
  const authPort = await listen(authServer);
  cleanups.push(() => stop(authServer));
  const aliceEmail = 'alice@company.test';
  const bobEmail = 'bob@company.test';
  const roster = new Set([aliceEmail, bobEmail]);
  const codes = new Map();
  const city = createCircuitServer({
    accountPath: join(run, 'city-accounts.json'), ledgerPath: join(run, 'city-addresses.json'),
    members: email => roster.has(email), sendCode: async ({ email, code }) => { codes.set(email, code); },
  });
  const cityPort = await listen(city);
  cleanups.push(() => stop(city));
  const held = await Promise.all(Array.from({ length: 10 }, async () => {
    const server = http.createServer();
    return [await listen(server), server];
  }));
  const [publicPort, localA, localB, localC, privateA, privateB, privateC, previewA, previewB, previewC] = held.map(([port]) => port);
  await Promise.all(held.map(([, server]) => stop(server)));
  async function runtime(host, name, owner, local, port, preview) {
    const dir = join(run, host);
    const home = join(dir, 'home');
    const projects = join(home, 'Projects');
    const codexHome = join(home, '.codex');
    await mkdir(join(projects, name), { recursive: true });
    const now = new Date();
    const date = now.toISOString().slice(0, 10);
    const logsDir = join(codexHome, 'sessions', ...date.split('-'));
    await mkdir(logsDir, { recursive: true });
    const project = join(projects, name);
    const fixtureLog = [
      { type: 'session_meta', payload: { cwd: project, id: floorSession } },
      { type: 'event_msg', payload: { type: 'user_message', message: 'Test this office only.' } },
      { type: 'response_item', payload: { type: 'function_call', name: 'inspect_fixture', call_id: 'fixture-call', arguments: '{}' } },
      { type: 'event_msg', payload: { type: 'agent_message', message: 'Delivery from ' + name + '. The synthetic fixture is complete.' } },
      { type: 'event_msg', payload: { type: 'token_count', info: {
        total_token_usage: { input_tokens: name === 'AliceLaptop' ? 41 : 11, output_tokens: 1 },
      } } },
      { type: 'event_msg', payload: { type: 'task_complete' } },
    ].map(event => JSON.stringify({ timestamp: now.toISOString(), ...event })).join('\n') + '\n';
    await writeFile(join(logsDir, `rollout-${date}T00-00-00-${floorSession}.jsonl`), fixtureLog);
    if (fixtureRustc && name !== 'AliceLaptop') {
      await writeFile(join(codexHome, 'fixture-login'), name === 'AliceHosted' ? 'FixtureAlice' : 'FixtureBob');
    }
    const keyFile = join(dir, 'key');
    const key = randomBytes(32).toString('hex');
    await writeFile(keyFile, key, { flag: 'wx' });
    const authority = host + ':' + publicPort;
    const origin = scheme + authority;
    const env = {
      ...Object.fromEntries(Object.entries(process.env)
        .filter(([name]) => !/^(?:BITBUDDIES_|OPENAI_|ANTHROPIC_|CODEX_|CLAUDE_|AGY_|GEMINI_|HOME$|USERPROFILE$)/i.test(name))),
      HOME: home, USERPROFILE: home, TMPDIR: dir, TEMP: dir, TMP: dir, CODEX_HOME: codexHome,
      BITBUDDIES_PERSONAL_EXECUTOR: '1', BITBUDDIES_CODEX_DIRS: codexHome, BITBUDDIES_IN_DOCKER: '0',
      BITBUDDIES_PROJECTS_DIR: projects, BITBUDDIES_CLIENT_DIR: client, BITBUDDIES_DATA_DIR: join(dir, 'data'),
      BITBUDDIES_HOST: '127.0.0.1', BITBUDDIES_PORT: String(local), BITBUDDIES_GATEWAY_LISTEN: '127.0.0.1:' + port,
      BITBUDDIES_GATEWAY_ORIGIN: origin, BITBUDDIES_GATEWAY_KEY_FILE: keyFile,
      BITBUDDIES_CIRCUIT_URL: 'http://127.0.0.1:' + cityPort,
      BITBUDDIES_PREVIEW_PORTS: preview + '-' + preview,
      BITBUDDIES_UPDATE_CHECK: '0', BITBUDDIES_TIMELINE: '0', BITBUDDIES_NO_CI_WATCH: '1',
      ...(fixtureRustc && { BITBUDDIES_CODEX_BIN: engine, FIXTURE_NODE: process.execPath,
        FIXTURE_ENGINE: resolve('hosting/test-engine.mjs'), OPENAI_API_KEY: 'synthetic-server-owner-key' }),
    };
    const server = spawn(backend, [], { cwd: dir, env, windowsHide: true });
    let logs = '';
    server.stderr.on('data', data => { logs = (logs + data).slice(-2000); });
    const done = once(server, 'exit');
    // Keep diagnostic output off the pipe and don't let a failed start strand sibling runtimes.
    server.stdout.resume();
    cleanups.push(async () => {
      if (server.exitCode === null && server.signalCode === null) server.kill();
      await Promise.race([done, delay(2500)]);
    });
    await waitReady(local, () => logs);
    const hook = await request(local, '127.0.0.1:' + local, '/api/codex/events', {
      method: 'POST', body: { codexHome, event: { hook_event_name: 'SessionStart', session_id: floorSession, cwd: project } },
    });
    assert.equal(hook.json().ok, true);
    return { server, done, host, name, owner, http: 'http://127.0.0.1:' + port, keyFile, previewFirst: preview, previewCount: 1,
      dir, cwd: projects, key, env, authority, origin, local, port };
  }
  const [alice, bob, laptop] = await Promise.all([
    runtime('alice-office.' + domain, 'AliceHosted', 'alice-oidc-sub', localA, privateA, previewA),
    runtime('bob-office.' + domain, 'BobHosted', 'bob-oidc-sub', localB, privateB, previewB),
    runtime('alice-laptop.' + domain, 'AliceLaptop', 'alice-oidc-sub', localC, privateC, previewC),
  ]);
  const gatewayInput = {
    lab: true, port: publicPort, auth: 'http://127.0.0.1:' + authPort + '/oauth2/auth',
    login: scheme + 'login.' + domain + ':' + publicPort + '/oauth2/start', cookie, tls, executors: [alice, bob, laptop],
  };
  // The on-disk registry contains only routing data, not process handles or fixture environments.
  const registry = join(run, 'registry.json');
  const registryInput = entries => JSON.stringify({ ...gatewayInput, executors: entries.map(
    ({ host, name, owner, http, keyFile, previewFirst, previewCount }) => ({ host, name, owner, http, keyFile, previewFirst, previewCount })) });
  const configSource = registryInput([alice, bob, laptop]);
  await writeFile(registry, configSource);
  const config = configFrom(JSON.parse(configSource));
  const gate = createGateway(config);
  assert.equal(await listen(gate, publicPort), publicPort);
  cleanups.push(() => stop(gate));
  watchGatewayRegistry(gate, registry, config, configSource, { interval: 70, report: () => {} });
  const gatewayRequest = (host, path, opts) => request(publicPort, host, path, { ...opts, secure: chrome });
  const hit = (runtime, path, opts) => gatewayRequest(runtime.authority, path, opts);
  assert.equal((await hit(alice, '/api/access', { headers: { 'x-auth-request-user': alice.owner, 'x-bitbuddies-office-key': alice.key } })).status, 401);
  const signIn = await hit(alice, '/?view=chat', { headers: { 'sec-fetch-dest': 'document' } });
  assert.equal(signIn.status, 303);
  assert.equal(new URL(signIn.headers.location).searchParams.get('rd'), alice.origin + '/?view=chat');
  assert.equal((await hit(alice, '/api/access', { session: 'bob' })).status, 403);
  assert.equal((await hit(bob, '/api/access', { session: 'alice-first' })).status, 403);
  assert.equal((await hit(alice, '/api/access', { session: 'alice-first', headers: { 'sec-fetch-site': 'same-site' } })).status, 403);
  assert.equal((await request(alice.port, alice.authority, '/api/access')).status, 403);
  const own = { session: 'alice-first' };
  assert.equal((await hit(alice, '/api/access', own)).json().onHost, false);
  assert.equal((await hit(alice, '/api/access', own)).json().executor, 'AliceHosted');
  assert.equal((await hit(alice, '/api/host/previews', own)).status, 403);
  assert.equal((await hit(alice, '/api/permissions', { ...own, method: 'POST', origin: alice.origin, body: {} })).status, 403);
  const cityPost = (machine, session, path, body) => hit(machine, '/api/circuit/' + path,
    { session, method: 'POST', origin: machine.origin, body });
  const cityAccount = (machine, session, action, values) => cityPost(machine, session, 'account', { action, ...values });
  const cityFrame = (machine, session, extra) => cityPost(machine, session, 'frame', { v: 1, ...extra });
  const outside = { email: 'outside@company.test' };
  assert.equal((await request(cityPort, '127.0.0.1:' + cityPort, '/v1/circuit/account/request-code',
    { method: 'POST', body: outside })).status, 403);
  const denied = await cityAccount(alice, 'alice-first', 'request_code', outside);
  assert.ok(denied.status >= 400);
  assert.equal(codes.has('outside@company.test'), false);
  for (const [machine, session, email, name] of [[alice, 'alice-first', aliceEmail, 'Alice'], [bob, 'bob', bobEmail, 'Bob']]) {
    assert.equal((await cityAccount(machine, session, 'request_code', { email })).json().state, 'code_sent');
    assert.equal((await cityAccount(machine, session, 'verify_code', { code: codes.get(email) })).json().state, 'choose_name');
    assert.equal((await cityAccount(machine, session, 'choose_name', { name })).json().state, 'signed_in');
    assert.equal((await cityFrame(machine, session)).status, 200);
  }
  const visitor = extra => cityFrame(alice, 'alice-first', extra).then(response => {
    assert.equal(response.status, 200, response.text);
    return response.json();
  });
  const bobOffice = (await cityFrame(bob, 'bob')).json().self;
  const enter = { command: { type: 'enter', officeId: bobOffice.id } };
  assert.equal((await visitor(enter)).notice, 'visit_unavailable');
  assert.equal((await cityAccount(bob, 'bob', 'set_office_sharing', { enabled: true })).json().enabled, true);
  const walk = [64, 84, 104, 124, 144, 164, 184, 204, 224, 244, 264].map(x => [x, 244]).concat([[264, 224], [264, 203]]);
  for (const [x, y] of walk) {
    await delay(210);
    assert.equal((await visitor({ position: { x, y, dir: 'up', moving: true } })).corrected, false);
  }
  let visit;
  for (let tries = 0; tries < 12; tries++) {
    visit = (await visitor(enter)).visit;
    if (visit?.interior?.agents?.length) break;
    await delay(250);
  }
  assert.equal(visit?.officeId, bobOffice.id);
  assert.deepEqual(visit.interior.rooms.map(room => room.name), ['BobHosted']);
  assert.ok(visit.interior.agents.length);
  assert.doesNotMatch(JSON.stringify(visit), /Delivery from BobHosted|11234567|"path"|"recent"|"terminal"|"sessionId"/);
  assert.equal((await cityFrame(bob, 'alice-first')).status, 403);
  assert.equal((await cityAccount(bob, 'bob', 'set_office_sharing', { enabled: false })).json().enabled, false);
  assert.equal((await visitor()).visit, undefined);
  assert.equal((await visitor(enter)).notice, 'visit_unavailable');
  roster.delete(bobEmail);
  assert.equal((await cityFrame(bob, 'bob')).status, 401);

  const inventory = async () => (await hit(alice, '/api/office-executors', own)).json().executors;
  assert.deepEqual((await inventory()).map(row => [row.name, row.current, row.online]), [
    ['AliceHosted', true, true], ['AliceLaptop', false, true],
  ]);
  const floor = async () => (await hit(alice, '/api/office-plant', own)).json().machines;
  assert.equal((await hit(alice, '/api/office-plant')).status, 401);
  assert.equal((await hit(alice, '/api/office-plant', { session: 'bob' })).status, 403);
  assert.equal((await hit(alice, '/api/office-plant', { ...own, origin: bob.origin })).status, 403);
  assert.equal((await hit(alice, '/api/office-plant', { ...own, method: 'POST', origin: alice.origin })).status, 405);
  assert.deepEqual((await floor()).map(row => [row.name, row.online]), [['AliceLaptop', true]]);
  const laptopRow = (await floor())[0];
  const laptopAgent = laptopRow.agents.find(agent => agent.sessionId === floorSession);
  const homeAgent = (await hit(alice, '/api/snapshot', own)).json().agents.find(agent => agent.sessionId === floorSession);
  assert.ok(homeAgent && laptopAgent);
  assert.equal(laptopAgent.id, homeAgent.id, 'local IDs intentionally collide across machines');
  assert.deepEqual([laptopAgent.tokensIn, laptopAgent.tokensOut, homeAgent.stats.tokensIn], [41, 1, 11]);
  assert.equal(laptopRow.rooms.some(room => Object.hasOwn(room, 'path')), false);
  assert.equal('recent' in laptopAgent, false);
  const actionLink = '/?view=chat&executor-action=terminal&executor-binding=';
  assert.equal((await hit(laptop, actionLink + laptopRow.binding, own)).status, 200);
  assert.equal((await hit(laptop, actionLink + '0'.repeat(64), own)).status, 409);

  const openStream = async machine => {
    const stream = (chrome ? https : http).get({ host: '127.0.0.1', port: publicPort, path: '/api/stream',
      ...(chrome && { rejectUnauthorized: false }),
      signal: AbortSignal.timeout(8000), headers: { host: machine.authority, cookie: cookie + '=alice-first' } });
    const [response] = await once(stream, 'response');
    assert.equal(response.statusCode, 200);
    response.on('error', () => {});
    cleanups.push(() => response.destroy());
    response.resume();
    return response;
  };
  const [retainedStream, revokedStream] = await Promise.all([openStream(alice), openStream(laptop)]);
  const closed = new Promise(resolve => revokedStream.once('close', resolve));
  await writeFile(registry, registryInput([alice, bob]));
  await Promise.race([closed, delay(3500).then(() => assert.fail('Revoked stream remained open'))]);
  assert.equal(retainedStream.destroyed, false);
  assert.equal((await hit(laptop, actionLink + laptopRow.binding, own)).status, 421);
  assert.deepEqual(await floor(), []);
  await writeFile(registry, configSource);
  for (let tries = 0; tries < 40 && !(await floor()).length; tries++) await delay(65);
  assert.equal((await floor())[0]?.binding, laptopRow.binding);
  retainedStream.destroy();
  const workspaces = await Promise.all([alice, laptop, bob].map((machine, i) =>
    hit(machine, '/api/bitbuddies/codex', { session: i === 2 ? 'bob' : 'alice-first' })));
  assert.deepEqual(workspaces.map(response => response.json().projects), [['AliceHosted'], ['AliceLaptop'], ['BobHosted']]);
  assert.deepEqual(workspaces.map(response => response.json().ready), [Boolean(fixtureRustc), false, Boolean(fixtureRustc)]);
  const start = await hit(laptop, '/api/bitbuddies/codex', {
    ...own, method: 'POST', origin: laptop.origin, body: { project: 'AliceLaptop', text: 'Do not run' },
  });
  assert.equal(start.status, 503);
  if (fixtureRustc) {
    await Promise.all([[alice, 'alice-first', 'FixtureAlice'], [bob, 'bob', 'FixtureBob']].map(async ([machine, session, expected]) => {
      const start = await hit(machine, '/api/bitbuddies/codex', {
        session, method: 'POST', origin: machine.origin, body: { project: machine.name, text: 'Who is running?' },
      });
      assert.equal(start.status, 200, start.text);
      const id = start.json().id;
      let messages;
      for (let i = 0; i < 80; i++) {
        const page = await hit(machine, '/api/bitbuddies/codex/' + id + '/conversation', { session });
        messages = page.json();
        if (JSON.stringify(messages).includes('Ran as')) break;
        await delay(50);
      }
      assert.match(JSON.stringify(messages), new RegExp('Ran as ' + expected));
    }));
  }
  const site = join(alice.dir, 'fixture', '.runtime', 'previews', 'tiny');
  await mkdir(site, { recursive: true });
  await writeFile(join(site, 'index.html'), '<!doctype html><h1>Alice preview</h1>');
  await execute(backend, ['preview', 'open', '--dir', site, '--label', 'Alice site', '--session', 'fixture-session',
    '--office', String(alice.local)], { cwd: alice.dir, env: alice.env, windowsHide: true });
  const preview = (await hit(alice, '/api/previews', own)).json().previews.at(0);
  const link = await hit(alice, '/api/previews/' + preview.id + '/link', {
    ...own, method: 'POST', origin: alice.origin, body: {},
  });
  assert.equal(link.status, 200);
  const url = new URL(link.json().url);
  assert.equal(url.host, 'p' + previewA + '--' + alice.authority);
  const open = opts => gatewayRequest(url.host, url.pathname + url.search, opts);
  assert.equal((await open({ session: 'bob' })).status, 403);
  assert.equal((await open({ session: 'alice-second' })).headers.location, alice.origin);
  const activated = await open(own);
  assert.equal(activated.headers.location, '/');
  const proof = activated.headers['set-cookie'][0].split(';')[0];
  assert.match(proof, /^bitbuddies_preview_/);
  const readPage = session => gatewayRequest(url.host, '/', { headers: { cookie: cookie + '=' + session + '; ' + proof } });
  assert.match((await readPage('alice-first')).text, /Alice preview/);
  assert.equal((await readPage('alice-second')).headers.location, alice.origin);
  assert.equal((await request(previewA, '127.0.0.1:' + previewA, '/', { headers: { cookie: proof } })).status, 401);
  const laptopSite = join(laptop.dir, '.runtime', 'previews', 'tiny');
  await mkdir(laptopSite, { recursive: true });
  await writeFile(join(laptopSite, 'index.html'), '<!doctype html><h1>Laptop preview</h1>');
  await execute(backend, ['preview', 'open', '--dir', laptopSite, '--label', 'Laptop site', '--session', floorSession,
    '--office', String(laptop.local)], { cwd: laptop.dir, env: laptop.env, windowsHide: true });
  if (chrome) {
    const { chromium } = await import('playwright-core');
    const browser = await chromium.launch({ channel: 'chrome', headless: true,
      downloadsPath: run, args: ['--host-resolver-rules=MAP *.office.test 127.0.0.1', '--no-proxy-server'],
      env: { ...process.env, TMP: run, TEMP: run, TMPDIR: run } });
    try {
      const context = await browser.newContext({ locale: 'en-US', ignoreHTTPSErrors: true });
      await context.addCookies([{ name: cookie, value: 'alice-first', domain: '.' + domain,
        path: '/', httpOnly: true, sameSite: 'Lax', secure: true }]);
      const page = await context.newPage();
      await page.goto(alice.origin + '/?view=chat', { waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'New chat', exact: true }).click({ timeout: 8000 });
      const computers = page.getByRole('combobox', { name: 'Execution computer' });
      await computers.waitFor({ timeout: 8000 });
      assert.deepEqual(await computers.locator('option').allTextContents(), ['AliceHosted', 'AliceLaptop']);
      const [selected] = await Promise.all([
        context.waitForEvent('page', { timeout: 8000 }),
        computers.selectOption(laptop.origin),
      ]);
      await selected.waitForURL(laptop.origin + '/?view=chat');
      assert.equal(new URL(page.url()).origin, alice.origin);
      await selected.close();
      await page.goto(alice.origin, { waitUntil: 'domcontentloaded' });
      const composedId = 'executor:' + JSON.stringify([laptop.origin, laptopAgent.id]);
      await page.waitForFunction(({ local, sibling }) => {
        const chars = window.bitbuddies?.world.debug.state().chars ?? [];
        return chars.some(agent => agent.id === local) && chars.some(agent => agent.id === sibling)
          && chars.filter(agent => agent.id.startsWith('executor:')).length === 1;
      }, { local: homeAgent.id, sibling: composedId }, { timeout: 9000 });
      await page.evaluate(id => window.bitbuddies.world.select({ type: 'agent', id }), composedId);
      const directory = page.getByRole('dialog', { name: 'Other computers' });
      await directory.getByRole('heading', { name: 'AliceLaptop' }).waitFor();
      await directory.getByText(/42 tokens/).waitFor();
      const links = await directory.getByRole('link').evaluateAll(elements => elements.map(element => element.href));
      assert.deepEqual(links.map(url => [new URL(url).origin, new URL(url).searchParams.get('executor-action')]),
        ['chat', 'terminal', 'deliveries', 'preview'].map(action => [laptop.origin, action]));
      assert.ok(links.every(url => new URL(url).searchParams.get('session') === floorSession));
      const openAction = async (label, action, assertTarget) => {
        const [target] = await Promise.all([context.waitForEvent('page', { timeout: 7000 }), directory.getByRole('link', { name: label }).click()]);
        await target.waitForURL(links[action]);
        try { await assertTarget(target); }
        catch (error) {
          const visible = (await target.locator('body').innerText()).slice(0, 1000);
          throw new Error(`Action ${label} failed on ${new URL(target.url()).host}: ${visible}`, { cause: error });
        }
        await target.close();
      };
      await openAction('Open chat', 0, target => target.getByRole('dialog', { name: /'s terminal/ }).getByText(/Delivery from AliceLaptop/).waitFor({ timeout: 7000 }));
      await openAction('Open terminal', 1, target => target.getByRole('dialog', { name: /'s terminal/ }).getByText(/Delivery from AliceLaptop/).waitFor({ timeout: 7000 }));
      await openAction('Deliveries', 2, target => target.getByRole('dialog', { name: 'Deliveries', exact: true }).getByText(/Delivery from AliceLaptop/).first().waitFor({ timeout: 7000 }));
      await openAction('Web preview', 3, target => target.frameLocator('iframe[title="Previewed page"]').getByRole('heading', { name: 'Laptop preview' }).waitFor({ timeout: 7000 }));
      const stale = await context.newPage();
      const staleUrl = new URL(links[0]);
      staleUrl.searchParams.set('session', 'mismatched-session');
      await stale.goto(staleUrl.href, { waitUntil: 'domcontentloaded' });
      await stale.getByText('The requested session is unavailable on this computer.').waitFor();
      assert.equal(await stale.getByText(/Delivery from AliceLaptop/).count(), 0);
      await stale.close();
      // Kill the selected machine while the first office still has the same local ID.
      laptop.server.kill();
      await laptop.done;
      await directory.getByRole('heading', { name: 'AliceLaptop (offline)' }).waitFor({ timeout: 8000 });
      assert.equal(await directory.getByRole('button', { name: 'Open chat' }).isDisabled(), true);
      assert.equal(await page.evaluate(id => !!window.bitbuddies.store.agent(id), homeAgent.id), true);
      const dead = await context.newPage();
      assert.equal((await dead.goto(links[0])).status(), 503);
    } finally { await browser.close(); }
  }
  owners.delete('alice-first');
  try { assert.equal((await readPage('alice-first')).status, 401); } finally { owners.set('alice-first', alice.owner); }
  assert.equal((await hit(alice, '/api/previews/' + preview.id + '/close', {
    ...own, method: 'POST', origin: alice.origin, body: {},
  })).status, 204);
  const dev = http.createServer((req, res) => {
    assert.equal(req.headers['x-bitbuddies-office-key'], undefined);
    assert.equal(req.headers['x-bitbuddies-browser-proof'], undefined);
    assert.equal(req.headers.cookie, undefined);
    res.setHeader('content-type', 'text/html');
    res.setHeader('set-cookie', ['bitbuddies_preview_' + previewA + '=overwrite; Path=/']);
    res.end('<h1>Live preview</h1>');
  });
  const devPort = await listen(dev);
  cleanups.push(() => stop(dev));
  dev.on('upgrade', (req, socket) => {
    const accept = createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    socket.end('HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  });
  await execute(backend, ['preview', 'open', '--port', String(devPort), '--label', 'Dynamic fixture',
    '--office', String(alice.local)], { cwd: alice.dir, env: alice.env, windowsHide: true });
  const dynamic = (await hit(alice, '/api/previews', own)).json().previews.at(0);
  assert.equal(dynamic.target, devPort);
  const dynamicLink = await hit(alice, '/api/previews/' + dynamic.id + '/link', {
    ...own, method: 'POST', origin: alice.origin, body: {},
  });
  const address = new URL(dynamicLink.json().url);
  const entered = await gatewayRequest(address.host, address.pathname + address.search, own);
  assert.equal(entered.status, 303, entered.text);
  assert.equal(entered.headers.location, '/', 'the dynamic one-use link must be accepted');
  const liveCookie = cookie + '=alice-first; ' + entered.headers['set-cookie'][0].split(';')[0];
  const livePage = await gatewayRequest(address.host, '/', { headers: { cookie: liveCookie } });
  assert.match(livePage.text, /Live preview/);
  assert.equal(livePage.headers['set-cookie'], undefined);
  await new Promise((ok, reject) => {
    const ws = (chrome ? https : http).get({ host: '127.0.0.1', port: publicPort, path: '/hmr', signal: AbortSignal.timeout(6000),
      ...(chrome && { rejectUnauthorized: false }),
      headers: { host: address.host, origin: address.origin, cookie: liveCookie, connection: 'Upgrade',
        upgrade: 'websocket', 'sec-websocket-key': randomBytes(16).toString('base64'), 'sec-websocket-version': '13' },
    });
    ws.on('upgrade', (res, socket) => { socket.destroy(); assert.equal(res.statusCode, 101); ok(); });
    ws.on('response', res => { res.resume(); reject(new Error('WebSocket returned ' + res.statusCode)); });
    ws.on('error', reject);
  });
  if (laptop.server.exitCode === null && laptop.server.signalCode === null) laptop.server.kill();
  await laptop.done;
  assert.equal((await hit(laptop, '/api/access', own)).status, 503);
  assert.equal((await inventory()).find(row => row.name === laptop.name).online, false);
  assert.deepEqual(await floor(), [{ name: laptop.name, origin: laptop.origin, online: false }]);
  assert.equal((await hit(alice, '/api/snapshot', own)).status, 200);
  assert.equal((await hit(bob, '/api/snapshot', { session: 'bob' })).status, 200);

  async function restoreOffice(from, label) {
    const dir = join(run, label);
    const home = join(dir, 'home');
    const projects = join(home, 'Projects');
    const project = join(projects, 'AliceLaptop');
    const profile = join(home, '.codex');
    const state = join(dir, 'state');
    await mkdir(project, { recursive: true });
    await mkdir(profile);
    await copyOffice(from.state, state, from.profile, [from.projects, projects]);
    assert.equal(await importCodex(state, profile, [from.projects, projects]), 1);
    const env = { ...laptop.env, HOME: home, USERPROFILE: home, CODEX_HOME: profile,
      TMPDIR: dir, TEMP: dir, TMP: dir, BITBUDDIES_CODEX_DIRS: profile,
      BITBUDDIES_PROJECTS_DIR: projects, BITBUDDIES_DATA_DIR: state };
    delete env.BITBUDDIES_GATEWAY_LISTEN;
    delete env.BITBUDDIES_GATEWAY_ORIGIN;
    delete env.BITBUDDIES_GATEWAY_KEY_FILE;
    const server = spawn(backend, [], { cwd: dir, env, windowsHide: true });
    const done = once(server, 'exit');
    let logs = '';
    server.stderr.on('data', data => { logs = (logs + data).slice(-2000); });
    server.stdout.resume();
    const close = async () => {
      if (server.exitCode === null && server.signalCode === null) server.kill();
      await Promise.race([done, delay(2500)]);
    };
    cleanups.push(close);
    try {
      await waitReady(laptop.local, () => logs);
      const authority = '127.0.0.1:' + laptop.local;
      let session;
      for (let tries = 0; tries < 40 && !session; tries++) {
        const recent = await request(laptop.local, authority, '/api/sessions/recent');
        session = recent.json().sessions.find(row => row.sessionId === floorSession);
        if (!session) await delay(80);
      }
      assert.equal(session?.projectDir.toLowerCase(), project.replaceAll('\\', '/').toLowerCase());
      const url = '/api/sessions/' + encodeURIComponent(session.account) + '/' + floorSession + '/terminal';
      const stream = http.get({ host: '127.0.0.1', port: laptop.local, path: url, signal: AbortSignal.timeout(4500) });
      const [response] = await once(stream, 'response');
      try {
        assert.equal(response.statusCode, 200);
        let body = '';
        for await (const chunk of response) {
          body += chunk;
          if (body.includes('Delivery from AliceLaptop') || body.length > 10_000) break;
        }
        assert.match(body, /Delivery from AliceLaptop/);
      } finally { response.destroy(); }
    } finally { await close(); }
    return { state, profile, projects };
  }
  const hosted = await restoreOffice({
    state: laptop.env.BITBUDDIES_DATA_DIR, profile: laptop.env.CODEX_HOME, projects: laptop.cwd,
  }, 'restored-hosted-office');
  await restoreOffice(hosted, 'restored-local-office');
});
