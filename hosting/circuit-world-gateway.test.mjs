import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from './circuit-world-gateway.mjs';

const origin = 'https://world.example.test';

test('the Circuit edge uses one fixed binding, preserves the browser origin, and does not follow redirects', async () => {
  const calls = [];
  const env = { CIRCUIT_ORIGIN: origin, CIRCUIT_HTTP: { fetch: async (req, init) => {
    calls.push({ url: req.url, method: req.method, origin: req.headers.get('origin'), cookie: req.headers.get('cookie'),
      body: req.body ? await req.text() : null, redirect: init.redirect });
    return new Response(null, { status: 303, headers: { Location: '/?closed=1', 'Cache-Control': 'no-store' } });
  } } };
  const body = JSON.stringify({ action: 'status' });
  const response = await worker.fetch(new Request(origin + '/api/circuit/world', {
    method: 'POST', headers: { Origin: origin, Cookie: '__Host-circuit_session=fixture' }, body,
  }), env);
  assert.equal(response.status, 303);
  assert.equal(response.headers.get('location'), '/?closed=1');
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(calls, [{ url: 'http://world.example.test/api/circuit/world', method: 'POST', origin,
    cookie: '__Host-circuit_session=fixture', body, redirect: 'manual' }]);
  for (const url of [origin + '/api/remote/login', origin + '/api/snapshot', origin + '/api/previews',
    origin + '/v1/circuit/frame', 'https://preview.example.test/health']) {
    assert.equal((await worker.fetch(new Request(url), env)).status, 404);
  }
  assert.equal(calls.length, 1);
});

test('an unreachable VPC service fails closed without caching the error', async () => {
  const response = await worker.fetch(new Request(origin + '/health'), { CIRCUIT_ORIGIN: origin,
    CIRCUIT_HTTP: { fetch() { throw new Error('private upstream details'); } } });
  assert.equal(response.status, 502);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(await response.text(), 'Circuit unavailable');
});
