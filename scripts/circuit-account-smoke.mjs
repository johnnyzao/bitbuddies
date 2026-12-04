import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { prepareClient, startBackend, startService } from './circuit-lab.mjs';
import { presenceTtl } from '../circuit/service.mjs';

const root = mkdtempSync(join(tmpdir(), 'bitbuddies-circuit-account-'));
const children = [];
const binary = process.argv[2] && resolve(process.argv[2]);
const account = (instance, action, data = {}, headers = {}) => post(instance, '/api/circuit/account', { action, ...data }, headers);
const post = (instance, path, body, headers = {}) => fetch(instance.url + path, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify(body), signal: AbortSignal.timeout(7_000),
});
const frame = instance => post(instance, '/api/circuit/frame', { v: 1 });
async function until(read, predicate) {
  const end = Date.now() + 14_000;
  for (;;) {
    const data = await read();
    if (predicate(data)) return data;
    if (Date.now() >= end) throw new Error('Timed out waiting for the office projection');
    await delay(250);
  }
}
async function payload(response, state) {
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.doesNotMatch(JSON.stringify(body), /"token"|"challenge"|"ticket"|"email"/);
  if (state) assert.equal(body.state, state);
  return body;
}
function codeFor(email) {
  return readdirSync(join(root, 'mail')).map(file => JSON.parse(readFileSync(join(root, 'mail', file), 'utf8')))
    .filter(mail => mail.email === email).sort((a, b) => b.until - a.until)[0].code;
}

let browser;
try {
  const client = prepareClient(root);
  const claude = join(root, 'instance-b', 'claude');
  mkdirSync(claude, { recursive: true });
  let service = await startService({ root, port: 0 });
  children.push(service);
  async function start(id, port) {
    const backend = await startBackend({ root, id, client, binary: binary || undefined, port, url: service.url });
    children.push(backend);
    return backend;
  }
  const a = await start('a');
  let b = await start('b');
  for (const instance of [a, b]) {
    assert.ok((await fetch(instance.url + '/api/health')).ok);
    assert.equal((await frame(instance)).status, 401);
    assert.equal((await account(instance, 'enter_circuit')).status, 401);
    await payload(await account(instance, 'status'), 'signed_out');
  }
  const email = 'player@circuit.test', name = 'Aurora';
  assert.equal((await account(a, 'request_code', { email }, { Origin: 'https://other.test' })).status, 403);
  assert.deepEqual(readdirSync(join(root, 'mail')), []);
  const chrome = process.env.BITBUDDIES_CIRCUIT_CHROME;
  let page;
  if (chrome) {
    const { chromium } = await import('playwright-core');
    browser = await chromium.launch({ executablePath: chrome, headless: true });
    page = await browser.newPage({ viewport: { width: 390, height: 840 }, locale: 'pt-PT' });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const enterFromOffice = async (signedIn = false) => {
      await page.goto(a.url + '/');
      if (signedIn) await page.getByRole('button', { name: 'Menu de perfil', exact: true }).click();
      await page.getByRole('button', { name: signedIn ? 'Voltar ao Circuit' : 'Entrar no Circuit', exact: true }).click();
    };
    await enterFromOffice();
    await page.waitForURL(url => url.pathname === '/circuit/register/');
    const nativeCircuit = new URL(page.url()).searchParams.get('view') === 'app';
    await page.getByRole('heading', { name: 'Criar conta no Circuit' }).waitFor();
    await page.getByLabel('E-mail', { exact: true }).waitFor();
    assert.equal(await page.locator('#map').count(), 0);
    // A second visit in the same browser goes to login, with a way back to registration.
    await enterFromOffice();
    await page.waitForURL(url => url.pathname === '/circuit/login/');
    await page.getByRole('heading', { name: 'Entrar no Circuit' }).waitFor();
    await page.getByRole('link', { name: 'Criar conta', exact: true }).click();
    await page.waitForURL(url => url.pathname === '/circuit/register/');
    await page.getByRole('link', { name: 'Já tenho conta', exact: true }).click();
    await page.waitForURL(url => url.pathname === '/circuit/login/');
    await page.getByRole('link', { name: 'Criar conta', exact: true }).click();
    await page.waitForURL(url => url.pathname === '/circuit/register/');
    await page.getByLabel('E-mail', { exact: true }).fill(email);
    await page.getByRole('button', { name: 'Enviar código', exact: true }).click();
    await page.getByLabel('Código de entrada').waitFor();
    await page.getByLabel('Código de entrada').fill(codeFor(email));
    await page.getByRole('button', { name: 'Confirmar código' }).click();
    await page.getByLabel('Nome de jogador', { exact: true }).fill(name);
    await page.getByRole('button', { name: 'Entrar no Circuit', exact: true }).click();
    await page.waitForURL(nativeCircuit ? a.url + '/?view=circuit' : a.url + '/circuit/');
    if (!nativeCircuit) {
      await page.getByText('Código, terminais e conversas não são partilhados.', { exact: false }).waitFor();
      assert.equal(await page.locator('.scene').isVisible(), false);
      await page.getByRole('button', { name: 'Entrar na rua', exact: true }).click();
    }
    await page.locator('.scene[data-connected=true]').waitFor();
    const roof = page.locator('#roof-labels').getByRole('button', { name: 'Aurora · o teu escritório', exact: true });
    await roof.waitFor();
    assert.equal(await roof.textContent(), 'Aurora');
    assert.equal(await page.locator('#offices').count(), 0);

    await page.goto(a.url + '/');
    await page.locator('.ui-topbar').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Voltar ao Circuit' }).count(), 0);
    const navigations = [];
    page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations.push(frame.url()); });
    await enterFromOffice(true);
    await page.locator('.scene[data-connected=true]').waitFor();
    await roof.click();
    assert.equal(navigations.some(url => /\/circuit\/(login|register)\//.test(url)), false);
    const ownDoor = page.getByRole('button', { name: 'Entrar pela porta do teu escritório', exact: true });
    await ownDoor.waitFor();
    const observed = new Map();
    await page.route(a.url + '/api/circuit/frame', async route => {
      const type = route.request().postDataJSON()?.command?.type;
      if (type !== 'enter_own' && type !== 'return_own') return route.continue();
      const response = await route.fetch();
      observed.set(type, await response.json());
      await route.fulfill({ response });
    });
    await ownDoor.click();
    if (!nativeCircuit) await page.waitForURL(a.url + '/?from=circuit');
    await page.getByRole('button', { name: 'Menu de perfil', exact: true }).click();
    const back = page.getByRole('button', { name: 'Voltar ao Circuit' });
    await back.waitFor();
    const parked = observed.get('enter_own');
    assert.equal(parked.ownOffice, true);
    await page.waitForFunction(() => window.bitbuddies?.store.liveSnapshot && !window.bitbuddies.store.mock);
    assert.equal(await page.locator('#world').isVisible(), true);
    await delay(presenceTtl + 200);
    const returnReply = page.waitForResponse(response => response.url().endsWith('/api/circuit/frame')
      && response.request().postDataJSON()?.command?.type === 'return_own' && response.ok());
    await back.click();
    await returnReply;
    if (!nativeCircuit) await page.waitForURL(a.url + '/circuit/');
    const returned = observed.get('return_own');
    assert.equal(returned.ownOffice, undefined);
    assert.deepEqual(returned.self.position, parked.self.position);
    assert.equal(returned.self.addressId, parked.self.addressId);
    assert.equal(returned.corrected, true);
    await ownDoor.waitFor();
    assert.deepEqual(errors, []);
    // Close the street view so movement polling is not concurrent with the direct API checks.
    await page.goto('about:blank');
  } else {
    await payload(await account(a, 'request_code', { email }), 'code_sent');
    assert.equal((await frame(a)).status, 401);
    await payload(await account(a, 'verify_code', { code: codeFor(email) }), 'choose_name');
    await payload(await account(a, 'choose_name', { name }), 'signed_in');
  }
  const firstProfile = (await payload(await account(a, 'status'), 'signed_in')).profile;
  const first = await payload(await frame(a));
  assert.equal(first.self.id, firstProfile.id);
  assert.equal(first.offices[0].name, name);

  await a.close();
  const reopened = await start('a', Number(new URL(a.url).port));
  assert.deepEqual((await payload(await account(reopened, 'status'), 'signed_in')).profile, firstProfile);
  assert.equal((await payload(await frame(reopened))).self.addressId, first.self.addressId);
  const otherEmail = 'other@circuit.test';
  await payload(await account(b, 'request_code', { email: otherEmail }), 'code_sent');
  await payload(await account(b, 'verify_code', { code: codeFor(otherEmail) }), 'choose_name');
  await payload(await account(b, 'choose_name', { name: 'Boreal' }), 'signed_in');
  const other = await payload(await frame(b));
  assert.notEqual(other.self.addressId, first.self.addressId);
  assert.deepEqual(other.peers.map(peer => peer.id), [first.self.id]);
  // Real BitBuddies scans a synthetic local session. The visitor never receives its transcript or path.
  const cwd = join(root, 'Fixture project').replaceAll('\\', '/');
  const sessionId = 'c1060000-0000-4000-8000-000000000001';
  const stamp = new Date().toISOString();
  const project = join(claude, 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'));
  mkdirSync(project, { recursive: true });
  mkdirSync(join(claude, 'sessions'), { recursive: true });
  mkdirSync(cwd, { recursive: true });
  writeFileSync(join(claude, 'sessions', process.pid + '.json'), JSON.stringify({
    pid: process.pid, sessionId, cwd, status: 'idle', startedAt: Date.now(), version: '2.1.100',
  }));
  writeFileSync(join(project, sessionId + '.jsonl'), JSON.stringify({
    sessionId, cwd, timestamp: stamp, uuid: 'fixture-user', type: 'user',
    message: { role: 'user', content: 'Private fixture conversation' },
  }) + '\n');
  await until(() => fetch(b.url + '/api/snapshot').then(response => response.json()),
    local => local.rooms?.some(room => room.name === 'Fixture project') && local.agents?.some(agent => agent.sessionId === sessionId));
  assert.equal((await payload(await frame(reopened))).offices.find(row => row.id === other.self.id).visitsOpen, false);
  assert.equal((await post({ url: service.url }, '/v1/circuit/office', { rooms: [], agents: [] })).status, 401);
  await payload(await account(b, 'enter_circuit'), 'entered');
  await until(async () => payload(await frame(reopened)),
    street => street.offices.find(row => row.id === other.self.id)?.visitsOpen);
  // The door can open before the next background office snapshot arrives.
  await until(() => JSON.parse(readFileSync(join(root, 'account-addresses.json.offices.json'), 'utf8')),
    offices => offices[other.self.id]?.some(room => room.name === 'Fixture project'));
  const command = { type: 'enter', officeId: other.self.id };
  if (page) {
    await page.goto(reopened.url + '/circuit/');
    // The standalone lab requires consent even when the account previously entered through the native office.
    const consent = page.locator('#circuit-enter');
    await page.locator('#circuit-enter:visible, .scene[data-connected=true]').first().waitFor();
    if (await consent.isVisible()) await consent.click();
    await page.locator('#roof-labels').getByRole('button', { name: 'Boreal · escritório', exact: true }).click();
    const visit = page.getByRole('button', { name: 'Visitar Boreal', exact: true });
    await visit.waitFor();
    const [observed] = await Promise.all([
      page.waitForResponse(async response => {
        if (!response.ok() || response.url() !== reopened.url + '/api/circuit/frame') return false;
        return Boolean((await response.json()).visit?.interior?.agents?.length);
      }),
      visit.click(),
    ]);
    await page.getByRole('button', { name: 'Fixture project', exact: true }).waitFor();
    await page.getByText('Atividade em direto', { exact: true }).waitFor();
    const live = (await observed.json()).visit.interior;
    assert.deepEqual(live.rooms, [{ name: 'Fixture project' }]);
    assert.doesNotMatch(JSON.stringify(live), /Private fixture|c1060000|"path"|"recent"|"terminal"|"sessionId"/);
    assert.equal(await page.getByText(/Private fixture conversation/).count(), 0);
    await b.close();
    await page.getByText(/sem atividade em direto/).waitFor();
    await page.getByRole('button', { name: 'Fixture project', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Voltar à rua', exact: true }).click();
    await page.goto('about:blank');
  } else {
    const move = (body) => post(reopened, '/api/circuit/frame', { v: 1, ...body }).then(payload);
    assert.equal((await move({ command })).notice, 'visit_too_far');
    for (const [x, y] of [64, 84, 104, 124, 144, 164, 184, 204, 224, 244, 264].map(x => [x, 244]).concat([[264, 224], [264, 203]])) {
      await delay(200);
      assert.equal((await move({ position: { x, y, dir: 'up', moving: true } })).corrected, false);
    }
    const live = (await move({ command })).visit.interior;
    assert.deepEqual(live.rooms, [{ name: 'Fixture project' }]);
    assert.ok(live.agents.length > 0);
    assert.doesNotMatch(JSON.stringify(live), /Private fixture|541000|c1060000|"path"|"recent"|"terminal"|"sessionId"/);
    await b.close();
    const offline = await until(async () => payload(await frame(reopened)), data => data.visit && !data.visit.interior.agents);
    assert.deepEqual(offline.visit.interior, { rooms: live.rooms });
  }
  b = await start('b', Number(new URL(b.url).port));
  // Restarting the authority keeps sessions and addresses, but clears OTP cooldowns.
  await service.close();
  service = await startService({ root, port: Number(new URL(service.url).port) });
  children.push(service);
  const restarted = await payload(await frame(b));
  assert.equal(restarted.self.addressId, other.self.addressId);
  assert.equal(restarted.offices.find(row => row.id === other.self.id).visitsOpen, true);
  await payload(await account(b, 'logout'), 'signed_out');
  assert.equal((await frame(b)).status, 401);
  assert.equal(existsSync(join(root, 'instance-b', 'data', 'circuit-session.json')), false);
  await payload(await account(b, 'request_code', { email }), 'code_sent');
  assert.deepEqual((await payload(await account(b, 'verify_code', { code: codeFor(email) }), 'signed_in')).profile, firstProfile);
  assert.equal((await frame(reopened)).status, 401);
  await payload(await account(reopened, 'status'), 'signed_out');
  assert.equal((await payload(await frame(b))).self.addressId, first.self.addressId);
  await payload(await account(b, 'logout'), 'signed_out');
  assert.equal((await frame(b)).status, 401);
  if (page) {
    await page.goto(b.url + '/circuit/');
    await page.waitForURL(b.url + '/circuit/register/');
    await page.getByRole('heading', { name: 'Criar conta no Circuit' }).waitFor();
    assert.equal(await page.locator('#roof-labels button').count(), 0);
  }
  process.stdout.write('Circuit accounts · code, registration, two offices, restart, transfer, revocation and logout verified' +
    (chrome ? '\nChrome · native office without demo, own-door return after presence timeout and mobile return control verified\n' : '\n'));
} finally {
  await browser?.close();
  await Promise.all(children.reverse().map(child => child.close()));
  rmSync(root, { recursive: true, force: true, maxRetries: 3 });
}
