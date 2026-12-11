/* Two disposable offices with a fake Codex bridge and local OAuth test identities. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, mkdir, readFile, realpath, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { generateKeyPair, SignJWT } from 'jose';
import { chromium } from 'playwright-core';
import { DotPairingStore } from '../hosting/dot-pairing-store.mjs';
import { createDotRelay } from '../hosting/dot-relay.mjs';

const [exePath, distPath, browserPath] = process.argv.slice(2);
if (!exePath || !distPath || !browserPath) throw new Error('Usage: node scripts/check-dot-pairing.mjs DEBUG_BINARY CLIENT_DIR CHROME_EXECUTABLE');
await mkdir('.runtime', { recursive: true });
const scratch = await realpath('.runtime');
const root = await mkdtemp(join(scratch, 'dot-pairing-run-'));
const issuer = 'https://test-issuer.example', resource = 'https://test-relay.example/mcp';
const { privateKey, publicKey } = await generateKeyPair('ES256');
const store = new DotPairingStore(':memory:');
const server = createDotRelay({ issuer, resource, keys: publicKey, store });
const children = [];
let browser;
const until = async (label, action, limit = 18_000) => {
  const end = Date.now() + limit;
  while (Date.now() < end) {
    const result = await action();
    if (result) return result;
    await wait(180);
  }
  throw new Error(`Timed out: ${label}`);
};

async function office(tag, relay) {
  const data = join(root, tag), account = join(data, 'codex');
  await mkdir(account, { recursive: true });
  const child = spawn(resolve(exePath), [], { windowsHide: true, env: {
    ...process.env, BITBUDDIES_PORT: '0', BITBUDDIES_HOST: '127.0.0.1', BITBUDDIES_BIND: '127.0.0.1',
    BITBUDDIES_CLIENT_DIR: resolve(distPath), BITBUDDIES_DATA_DIR: data, BITBUDDIES_IN_DOCKER: '1',
    BITBUDDIES_CODEX_DIRS: account, BITBUDDIES_ACCOUNTS: '[]', BITBUDDIES_LANG: 'en', BITBUDDIES_DEMO: '0',
    BITBUDDIES_UPDATE_CHECK: '0', BITBUDDIES_CI_WATCH: '0', BITBUDDIES_TIMELINE: '0', BITBUDDIES_DOT_RELAY_URL: relay,
    BITBUDDIES_REMOTE_USER: '', BITBUDDIES_REMOTE_PASSWORD_HASH: '', BITBUDDIES_PERSONAL_EXECUTOR: '0',
  } });
  children.push(child);
  let logs = '', failed;
  child.on('error', error => { failed = error; });
  for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { logs = (logs + chunk).slice(-4096); });
  const base = await until('isolated office startup', () => {
    if (failed || child.exitCode !== null) throw new Error(`Office stopped: ${failed?.message ?? logs}`);
    return /http:\/\/127\.0\.0\.1:(\d+)/.exec(logs)?.[0];
  });
  const raw = async (path, body, bridge = false) => {
    const response = await fetch(base + path, { signal: AbortSignal.timeout(6000), ...(body === undefined ? {} : {
      method: 'POST', headers: { 'content-type': 'application/json', ...(bridge ? { 'x-bitbuddies-bridge': `fixture-${tag}` } : { origin: base }) },
      body: JSON.stringify(body),
    }) });
    const text = await response.text();
    assert.ok(response.ok, `${path}: ${response.status} ${text.slice(0, 100)}`);
    return JSON.parse(text);
  };
  return { base, data, raw, bridge: (route, payload) => raw(`/api/host/bitbuddies-codex/${route}`, payload, true) };
}

const sign = subject => new SignJWT({ scope: 'bitbuddies:dot' }).setProtectedHeader({ alg: 'ES256', typ: 'at+jwt' })
  .setSubject(subject).setIssuer(issuer).setAudience(resource).setIssuedAt().setExpirationTime('5m').sign(privateKey);

try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const relay = `http://127.0.0.1:${server.address().port}/`;
  const [a, b, aJwt, bJwt] = await Promise.all([office('a', relay), office('b', relay), sign('a'), sign('b')]);
  const tool = async (jwt, name, args) => {
    const res = await fetch(relay + 'mcp', { method: 'POST', headers: { authorization: 'Bearer ' + jwt, 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }), signal: AbortSignal.timeout(6000) });
    return (await res.json()).result;
  };
  assert.equal((await a.raw('/api/dot')).linked, false);
  assert.equal((await b.raw('/api/dot')).linked, false);
  assert.equal((await a.raw('/api/dot')).pairingAvailable, true, 'Use a debug build for the loopback test relay');

  browser = await chromium.launch({ executablePath: resolve(browserPath), headless: true });
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, locale: 'en-US' });
  page.setDefaultTimeout(10_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message.slice(0, 100)));
  const loaded = await page.goto(a.base + '/?lang=en');
  assert.ok(loaded?.ok(), `Could not load isolated office: ${loaded?.status()}`);
  const launcher = page.locator('button[aria-controls="office-tools"]');
  try { await launcher.waitFor(); } catch {
    throw new Error(`Office controls unavailable (${await page.title()}): ${(await page.locator('body').innerText()).slice(0, 180)} | ${errors.join(' | ')}`);
  }
  await launcher.click();
  await page.locator('button[aria-controls="dot-settings"]').click();
  const popup = page.locator('#dot-settings');
  try { await popup.locator('.ui-dot-settings__pair input').fill('Amber'); } catch {
    throw new Error(`Pairing form unavailable: ${(await popup.innerText()).slice(0, 550)} | ${errors.join(' | ')}`);
  }
  await popup.getByRole('button', { name: 'Get pairing code' }).click();
  await popup.locator('code').waitFor({ state: 'visible' });
  const code = await popup.locator('code').textContent();
  const aClaim = (await tool(aJwt, 'pair_office', { code })).structuredContent;
  assert.equal((await tool(bJwt, 'pair_office', { code })).isError, true);
  assert.equal((await a.raw('/api/dot')).linked, false);
  await popup.getByText(aClaim.fingerprint, { exact: false }).waitFor();
  await popup.getByRole('button', { name: 'Confirm this office and share its projects' }).click();

  const bCode = (await b.raw('/api/dot/pair/open', { name: 'Sapphire' })).code;
  const bClaim = (await tool(bJwt, 'pair_office', { code: bCode })).structuredContent;
  await b.raw('/api/dot/pair/confirm', { fingerprint: bClaim.fingerprint });
  await until('browser pairing confirmed on the local backend', async () => (await a.raw('/api/dot')).linked);
  await popup.locator('input[type="file"]:enabled').waitFor({ state: 'visible' });
  const image = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#d76c3f'; ctx.fillRect(12, 12, 40, 40);
    ctx.fillStyle = '#263743'; ctx.fillRect(22, 24, 6, 8); ctx.fillRect(36, 24, 6, 8);
    return c.toDataURL('image/png').split(',')[1];
  });
  await popup.getByLabel('Dot avatar PNG').setInputFiles({ name: 'test-avatar.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') });
  try { await popup.getByText('Review the pixel art before saving.').waitFor(); } catch {
    throw new Error(`Imported portrait unavailable: ${(await popup.innerText()).slice(0, 550)} | ${errors.join(' | ')}`);
  }
  const playerAppearance = () => page.evaluate(() => Object.entries(localStorage).filter(([key]) => /wardrobe|player-appearance/.test(key)));
  const before = await playerAppearance();
  await popup.getByRole('button', { name: 'Personalize in the Wardrobe' }).click();
  const wardrobe = page.getByRole('dialog', { name: 'Dot Wardrobe' });
  await wardrobe.getByRole('button', { name: 'Apply look' }).click();
  assert.deepEqual(await playerAppearance(), before, 'Customizing a Dot must not save the Circuit player');
  await popup.getByRole('button', { name: 'Save', exact: true }).click();
  await popup.getByText('Saved', { exact: true }).waitFor();
  assert.equal((await a.raw('/api/dot')).appearance.kind, 'imported');
  assert.ok((await a.raw('/api/dot')).appearance.body?.parts, 'Dot wardrobe must save with the imported face');
  assert.equal((await b.raw('/api/dot')).appearance.kind, 'neutral');
  assert.ok(!(await readFile(join(a.data, 'dot.json'), 'utf8')).includes(image), 'the original PNG must not be stored');
  await popup.getByRole('button', { name: 'Close', exact: true }).click();
  await page.locator('.ui-dot__head.has-personal-dot').waitFor({ state: 'attached' });

  const projectsA = { projects: ['amber-project'] }, projectsB = { projects: ['sapphire-project'] };
  await a.bridge('poll', projectsA);
  await b.bridge('poll', projectsB);
  const catalog = async (jwt, name) => until('filtered project catalog', async () => {
    const result = await tool(jwt, 'list_projects', {});
    return result?.structuredContent?.projects.find(p => p.label === name);
  });
  const projectA = await catalog(aJwt, 'amber-project');
  await catalog(bJwt, 'sapphire-project');
  const args = { operation: 'first-request', project: projectA.id, task: 'Return the fixture result.' };
  assert.equal((await tool(bJwt, 'delegate_to_codex', args)).isError, true);
  const first = (await tool(aJwt, 'delegate_to_codex', args)).structuredContent;
  assert.equal((await tool(aJwt, 'delegate_to_codex', args)).structuredContent.requestId, first.requestId);
  const started = await until('new Codex tab in the selected office', async () => (await a.bridge('poll', projectsA)).work[0]);
  assert.equal(started.project, 'amber-project');
  assert.equal((await b.bridge('poll', projectsB)).work.length, 0);
  const thread = randomUUID();
  await a.bridge('started', { tab: started.tab, work: started.id, thread });
  await a.bridge('ack', { tab: started.tab, id: started.id, result: { thread, reply: 'Fixture received' } });
  const result = await until('relay receives the new session result', async () => {
    const reply = (await tool(aJwt, 'get_delegation', { requestId: first.requestId })).structuredContent;
    return reply?.status === 'completed' && reply;
  });
  assert.equal(result.sessionId, thread);
  assert.equal(result.result, 'Fixture received');
  assert.equal((await b.raw('/api/dot')).requests.length, 0);
  assert.equal((await tool(bJwt, 'get_delegation', { requestId: first.requestId })).isError, true);
  await a.raw('/api/dot/unlink', {});
  assert.equal((await tool(aJwt, 'list_projects', {})).isError, true);
  assert.equal((await b.raw('/api/dot')).linked, true);
  console.log('Verified two clean offices: browser pairing, PNG import, isolated projects, one recorded Codex launch, result and revocation.');
} finally {
  await browser?.close();
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  }
  if (server.listening) await new Promise(resolve => server.close(resolve));
  store.close();
  const target = await realpath(root);
  if (target !== root || dirname(target) !== scratch) throw new Error('Unexpected temporary directory');
  await rm(target, { recursive: true, force: true, maxRetries: 2 });
}
