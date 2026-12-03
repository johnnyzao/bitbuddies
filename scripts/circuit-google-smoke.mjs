import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { circuitGoogle } from '../circuit/google.mjs';
import { createCircuitServer } from '../circuit/service.mjs';
import { prepareClient, startBackend } from './circuit-lab.mjs';

const root = mkdtempSync(join(tmpdir(), 'bitbuddies-google-smoke-'));
const clientId = 'circuit-test.apps.googleusercontent.com', responses = new Map(), mail = [];
let provider, browser, backend, sequence = 0;
const server = createCircuitServer({
  accountPath: join(root, 'accounts.json'), ledgerPath: join(root, 'addresses.json'), sendCode: data => mail.push(data),
  google: {
    allows: (...args) => provider?.allows(...args),
    start: (...args) => provider?.start(...args),
    finish: (...args) => provider?.finish(...args),
  },
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  backend = await startBackend({
    root, id: 'a', client: prepareClient(root), url: 'http://127.0.0.1:' + server.address().port,
    ...(process.argv[2] && { binary: resolve(process.argv[2]) }),
  });
  provider = circuitGoogle({
    clientId, clientSecret: 'synthetic', origins: backend.url,
    exchange({ code, verifier }) {
      const request = responses.get(code);
      assert.equal(createHash('sha256').update(verifier).digest('base64url'), request.challenge);
      return { nonce: request.nonce, sub: 'synthetic-google', email: 'pilot@gmail.com', email_verified: true };
    },
  });
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 840 }, locale: 'pt-PT' });
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on('pageerror', failure => errors.push(failure.message));
  await page.route(url => url.origin === 'https://accounts.google.com', async route => {
    const url = new URL(route.request().url()), query = url.searchParams;
    assert.equal(query.get('client_id'), clientId);
    assert.equal(query.get('scope'), 'openid email');
    const redirect = new URL(query.get('redirect_uri'));
    assert.equal(redirect.href, backend.url + '/circuit/google/');
    const code = 'synthetic-code-' + sequence++;
    responses.set(code, { nonce: query.get('nonce'), challenge: query.get('code_challenge') });
    redirect.search = new URLSearchParams({ code, state: query.get('state') });
    await route.fulfill({ status: 302, headers: { location: redirect.href } });
  });
  const post = async (action, data = {}) => {
    const response = await fetch(backend.url + '/api/circuit/account', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ...data }), signal: AbortSignal.timeout(6000),
    });
    assert.equal(response.status, 200);
    const json = await response.json();
    assert.doesNotMatch(JSON.stringify(json), /"token"|"ticket"|"access_token"|"id_token"|"googleSub"/);
    return json;
  };
  await page.goto(backend.url + '/circuit/register/?view=app');
  await page.getByRole('button', { name: 'Continuar com Google', exact: true }).click();
  await page.getByLabel('Nome de jogador', { exact: true }).waitFor();
  assert.equal(page.url(), backend.url + '/circuit/google/');
  await page.getByLabel('Nome de jogador', { exact: true }).fill('Aurora');
  await page.getByRole('button', { name: 'Entrar no Circuit', exact: true }).click();
  await page.waitForURL(backend.url + '/?view=circuit');
  await page.locator('#circuit-enter').waitFor();
  const registered = await post('status');
  assert.equal(registered.profile.name, 'Aurora');
  assert.equal(registered.officeShared, false);
  await post('logout');

  await page.goto(backend.url + '/circuit/login/');
  await page.getByRole('button', { name: 'Continuar com Google', exact: true }).click();
  await page.waitForURL(backend.url + '/circuit/');
  await page.locator('#circuit-enter').waitFor();
  assert.deepEqual((await post('status')).profile, registered.profile);
  await post('logout');

  await post('request_code', { email: 'pilot@gmail.com' });
  assert.deepEqual((await post('verify_code', { code: mail.at(-1).code })).profile, registered.profile);
  assert.equal(errors.length, 0);
  console.log('Chrome verified Google registration, an existing login, a clean callback URL, unchanged sharing consent and recovery of the same account with email.');
} finally {
  await browser?.close();
  await backend?.close();
  await new Promise(done => server.close(done));
  rmSync(root, { force: true, recursive: true, maxRetries: 3 });
}
