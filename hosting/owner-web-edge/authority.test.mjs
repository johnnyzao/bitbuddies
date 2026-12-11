import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import test from 'node:test';
import { identityFixture } from './fixture.mjs';

const host = 'office-' + '1'.repeat(24) + '.example.workers.dev';
const second = host.replaceAll('1', '2');
const local = 'http://127.0.0.1:4747/circuit/google/';
const remote = 'https://' + host + '/circuit/google/';
const random = () => randomBytes(32).toString('base64url');

test('common Google callback binds the browser, office, device and exact Google account', async t => {
  const fixture = await identityFixture({ [host]: random(), [second]: random() });
  t.after(fixture.close);
  const post = async (action, data, token, expected = 200) => {
    const path = action === 'provision' ? '/v1/offices/provision' : '/v1/circuit/account/' + action;
    const response = await fixture.request(path, { method: 'POST', headers: {
      'content-type': 'application/json', ...(token && { authorization: 'Bearer ' + token }),
    }, body: JSON.stringify(data) });
    assert.equal(response.status, expected, action);
    return response.json();
  };
  async function begin(user, token) {
    const redirect = token ? remote : local;
    const flowSecret = random();
    const flowProof = createHash('sha256').update(flowSecret).digest('base64url');
    const start = await post(token ? 'office-google-start' : 'google-start', { redirect, flowProof }, token);
    const target = await fixture.grant(start.url, user);
    assert.equal(target.origin + target.pathname, redirect);
    assert.equal(target.search, '');
    const fragment = new URLSearchParams(target.hash.slice(1));
    return { redirect, state: fragment.get('state'), code: fragment.get('code'), flowSecret };
  }
  for (const redirect of ['http://127.0.0.1:4747.evil.test/circuit/google/', remote, local + '?next=evil', 'http://localhost:80/circuit/google/']) {
    await post('google-start', { redirect, flowProof: random() }, null, 401);
  }
  assert.equal((await begin('unverified')).code, null);
  assert.equal((await begin('outsider')).code, null);
  const flow = await begin('alice');
  await post('google-finish', { ...flow, flowSecret: random() }, null, 401);
  await post('google-finish', { ...flow, redirect: local.replace('4747', '4848') }, null, 401);
  const alice = (await post('google-finish', flow)).token;
  await post('google-finish', flow, null, 401);
  const bob = (await post('google-finish', await begin('bob'))).token;
  const device = 'a'.repeat(48);
  const ticket = await post('provision', { device }, alice);
  assert.equal(ticket.host, host);
  assert.deepEqual(await post('provision', { device }, alice), ticket);
  await post('provision', { device }, bob, 403);
  const other = await post('provision', { device: 'b'.repeat(48) }, bob);
  assert.equal(other.host, second);
  assert.notEqual(other.token, ticket.token);
  await post('provision', { device: 'c'.repeat(48) }, bob, 429);
  await post('office-google-start', { redirect: remote, flowProof: random() }, bob, 401);
  await post('office-google-finish', await begin('bob', alice), alice, 403);
  const verified = await begin('alice', alice);
  await post('google-finish', verified, null, 401);
  assert.deepEqual(await post('office-google-finish', verified, alice), { state: 'office_verified' });
  await post('office-google-finish', verified, alice, 401);
  await post('logout', {}, alice);
  await post('session', {}, alice, 401);
  await post('provision', { device }, alice, 401);
  assert.equal((await post('session', {}, bob)).state, 'signed_in');
});
