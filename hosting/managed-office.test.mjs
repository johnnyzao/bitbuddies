import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { once } from 'node:events';
import { test } from 'node:test';
import { cloudflareOffices, managedOfficeServer } from './managed-office.mjs';

const aliceToken = 'a'.repeat(43);
const bobToken = 'b'.repeat(43);
const aliceDevice = '1'.repeat(48);
const bobDevice = '2'.repeat(48);
const cfId = '10403000-abcd-0000-dfed-eeeec3021000';

test('provisions separate machines, refuses another user, and reconciles a retry after restart', async t => {
  await mkdir('.runtime', { recursive: true });
  const dir = await mkdtemp(join(process.cwd(), '.runtime', 'managed-office-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'registry.json');
  let created = 0;
  const broker = () => managedOfficeServer({ circuit: 'https://auth.example.net', file,
    maxOffices: 4,
    fetcher: async (url, opts) => {
      assert.equal(url, 'https://auth.example.net/v1/circuit/account/session');
      assert.equal(opts.redirect, 'error');
      const owner = [aliceToken, bobToken].indexOf(opts.headers.authorization.slice(7));
      return owner === -1 ? Response.json({}, { status: 401 })
        : Response.json({ state: 'signed_in', profile: { id: 'u-' + String(owner).repeat(20) } });
    },
    async ensure(row, save) {
      if (!row.tunnel) { created++; save(cfId); }
      return { host: row.name + '.example.net', token: 'credential-' + row.name };
    },
  });
  async function listen(server) {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => server.close());
    return async (token, device, extra = {}) => {
      const headers = { 'content-type': 'application/json', authorization: 'Bearer ' + token };
      const response = await fetch(`http://127.0.0.1:${server.address().port}/v1/offices/provision`, {
        method: 'POST', headers, body: JSON.stringify({ device, ...extra }),
      });
      return [response.status, await response.json()];
    };
  }
  let server = broker();
  const begin = await listen(server);
  assert.equal((await begin('x'.repeat(43), aliceDevice))[0], 401);
  assert.equal((await begin(aliceToken, aliceDevice, { host: 'personal.example.net' }))[0], 400);
  const alice = await begin(aliceToken, aliceDevice);
  assert.equal(alice[0], 200);
  assert.equal((await begin(bobToken, aliceDevice))[0], 403);
  for (const id of ['3', '4']) assert.equal((await begin(aliceToken, id.repeat(48)))[0], 200);
  assert.equal((await begin(aliceToken, '5'.repeat(48)))[0], 429, 'An owner can reserve at most three offices');
  const bob = await begin(bobToken, bobDevice);
  assert.equal(bob[0], 200);
  assert.notEqual(alice[1].host, bob[1].host);
  assert.notEqual(alice[1].token, bob[1].token);
  assert.equal((await begin(bobToken, 'c'.repeat(48)))[0], 429, 'The global limit also applies to a second account');
  const persisted = await readFile(file, 'utf8');
  assert(!persisted.includes(alice[1].token) && !persisted.includes(aliceToken));
  server.close();
  await once(server, 'close');
  server = broker();
  const resumed = await listen(server);
  assert.deepEqual(await resumed(aliceToken, aliceDevice), alice);
  assert.equal(created, 4);
});

test('all three allocated hosts go through the office listener, never a local preview port', async () => {
  const written = new Map();
  let tunnelCreates = 0;
  const ensure = cloudflareOffices({ account: 'a'.repeat(32), zone: 'b'.repeat(32), domain: 'example.net', token: 'provider-only',
    fetcher: async (uri, opts) => {
      const url = new URL(uri);
      const path = url.pathname;
      assert.equal(url.origin, 'https://api.cloudflare.com');
      assert.equal(opts.headers.authorization, 'Bearer provider-only');
      let result;
      if (path.endsWith('/cfd_tunnel') && opts.method === 'GET') result = [];
      else if (path.endsWith('/cfd_tunnel') && opts.method === 'POST') { tunnelCreates++; result = { id: cfId }; }
      else if (path.endsWith('/configurations') && opts.method === 'PUT') {
        const { config } = JSON.parse(opts.body);
        assert.deepEqual(config.ingress.map(rule => rule.service), [
          'http://127.0.0.1:4748', 'http://127.0.0.1:4748', 'http://127.0.0.1:4748', 'http_status:404',
        ]);
        result = config;
      } else if (path.endsWith('/dns_records') && opts.method === 'GET') {
        const row = written.get(url.searchParams.get('name'));
        result = row ? [row] : [];
      } else if (path.endsWith('/dns_records') && opts.method === 'POST') {
        result = JSON.parse(opts.body);
        written.set(result.name, result);
      } else if (path.endsWith('/token')) result = 'x'.repeat(43);
      else throw new Error('Unexpected provider request');
      return Response.json({ success: true, result });
    },
  });
  const row = { name: 'office-' + 'e'.repeat(24) };
  const first = await ensure(row, id => { row.tunnel = id; });
  assert.equal(first.host, row.name + '.example.net');
  assert.deepEqual([...written.keys()], [first.host, 'p4800--' + first.host, 'p4801--' + first.host]);
  assert.deepEqual(await ensure(row, () => assert.fail('Must reuse the tunnel')), first);
  assert.equal(tunnelCreates, 1);
  written.get(first.host).content = 'unrelated.example.net';
  await assert.rejects(ensure(row, () => {}), /address_occupied/);
  assert.equal(written.get(first.host).content, 'unrelated.example.net');
});
