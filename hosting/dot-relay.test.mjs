import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { generateKeyPair, SignJWT } from 'jose';
import { createDotRelay } from './dot-relay.mjs';
import { DotPairingStore } from './dot-pairing-store.mjs';

const issuer = 'https://issuer.example';
const resource = 'https://relay.example/mcp';

test('OAuth tools and machine operations isolate project catalogs and jobs across two accounts', async t => {
  const { publicKey, privateKey } = await generateKeyPair('ES256');
  const sign = (sub, { aud = resource, typ = 'at+jwt', scope = 'bitbuddies:dot' } = {}) =>
    new SignJWT({ scope }).setProtectedHeader({ alg: 'ES256', typ }).setIssuer(issuer).setAudience(aud)
      .setSubject(sub).setIssuedAt().setExpirationTime('5m').sign(privateKey);
  const store = new DotPairingStore(':memory:');
  const server = createDotRelay({ resource, issuer, keys: publicKey, store, domainChallenge: 'fixture-challenge' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(() => { store.close(); resolve(); })));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function post(path, payload, bearer) {
    const r = await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json',
      ...(bearer ? { authorization: 'Bearer ' + bearer } : {}) }, body: JSON.stringify(payload) });
    return { status: r.status, body: await r.json() };
  }
  async function tool(name, args, bearer) {
    const { body } = await post('/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, bearer);
    return body.result;
  }
  async function link(bearer, project) {
    const { body: office } = await post('/office/pair/open', {});
    const claim = await tool('pair_office', { code: office.code }, bearer);
    assert.equal((await post('/office/work/poll', { projects: [] }, office.key)).status, 403);
    assert.equal((await post('/office/pair/confirm', { fingerprint: claim.structuredContent.fingerprint }, office.key)).status, 200);
    assert.equal((await post('/office/work/poll', { projects: [{ id: project, label: project }] }, office.key)).status, 200);
    return office;
  }
  const aJwt = await sign('account-A'), bJwt = await sign('account-B');
  const metadata = await (await fetch(base + '/.well-known/oauth-protected-resource/mcp')).json();
  const challenge = await fetch(base + '/.well-known/openai-apps-challenge');
  assert.match(challenge.headers.get('content-type'), /text\/plain/);
  assert.equal(await challenge.text(), 'fixture-challenge');
  assert.equal(metadata.resource, resource);
  const untrusted = [undefined, await sign('account-A', { aud: 'https://other.example' }),
    await sign('account-A', { typ: 'JWT' }), await sign('account-A', { scope: 'different' })];
  for (const token of untrusted) assert.match((await tool('list_projects', {}, token))._meta['mcp/www_authenticate'][0], /resource_metadata/);
  const alpha = await link(aJwt, 'alpha');
  const beta = await link(bJwt, 'beta');
  assert.deepEqual((await tool('list_projects', {}, aJwt)).structuredContent.projects, [{ id: 'alpha', label: 'alpha' }]);
  assert.deepEqual((await tool('list_projects', {}, bJwt)).structuredContent.projects, [{ id: 'beta', label: 'beta' }]);
  const reply = await tool('delegate_to_codex', { operation: 'one', project: 'alpha', task: 'Say OK' }, aJwt);
  const req = reply.structuredContent.requestId;
  assert.equal((await tool('get_delegation', { requestId: req }, bJwt)).isError, true);
  assert.equal((await post('/office/work/report', { requestId: req, update: { status: 'failed' } }, beta.key)).status, 404);
  assert.equal((await post('/office/work/report', { requestId: req, update: { status: 'completed', sessionId: 'new-thread', result: 'OK' } }, alpha.key)).status, 200);
  assert.equal((await tool('get_delegation', { requestId: req }, aJwt)).structuredContent.result, 'OK');
  assert.equal((await post('/office/pair/revoke', {}, alpha.key)).status, 200);
  assert.equal((await tool('list_projects', {}, aJwt)).isError, true);
  assert.equal((await tool('list_projects', {}, bJwt)).structuredContent.projects[0].label, 'beta');
});
