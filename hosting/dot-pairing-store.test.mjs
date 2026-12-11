import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DotPairingStore } from './dot-pairing-store.mjs';

const ownerA = 'https://test-issuer.example\0person-a';
const ownerB = 'https://test-issuer.example\0person-b';
const impossible = code => e => e.status === code;
const project = id => ({ id, label: id.toUpperCase() });
const bridge = (store, owner) => {
  const pending = store.open();
  const claim = store.claim(owner, pending.code);
  const profile = store.approve(pending.key, claim.fingerprint);
  return { ...pending, ...profile };
};

test('requires a current one-use code and the owner confirmation before connecting', t => {
  let now = 900_000;
  const store = new DotPairingStore(':memory:', () => now);
  t.after(() => store.close());
  const a = store.open();
  assert.equal(store.pollPairing(a.key).status, 'waiting');
  assert.throws(() => store.approve(a.key, null), impossible(409));
  assert.throws(() => store.pollWork(a.key, []), impossible(403));
  const claim = store.claim(ownerA, a.code);
  assert.throws(() => store.claim(ownerB, a.code), impossible(404));
  assert.throws(() => store.catalog(ownerA), impossible(409));
  assert.throws(() => store.approve(a.key, '000000'), impossible(409));
  assert.equal(store.pollPairing(a.key).fingerprint, claim.fingerprint);
  now += 5 * 60_000;
  assert.throws(() => store.approve(a.key, claim.fingerprint), impossible(401));
  const b = bridge(store, ownerB);
  assert.equal(store.pollPairing(b.key).status, 'linked');
  assert.equal(store.approve(b.key, null).profileId, b.profileId);
});

test('isolates projects, queued work and results between two accounts and offices', t => {
  const store = new DotPairingStore(':memory:');
  t.after(() => store.close());
  const a = bridge(store, ownerA), b = bridge(store, ownerB);
  assert.notEqual(a.profileId, b.profileId);
  assert.throws(() => store.pollWork(a.key, [{ id: 'secret', label: 'Secret', path: '/folder' }]), impossible(400));
  store.pollWork(a.key, [project('a')]);
  store.pollWork(b.key, [project('b')]);
  assert.deepEqual(store.catalog(ownerA).projects, [project('a')]);
  assert.throws(() => store.delegate(ownerB, { operation: 'test', project: 'a', task: 'Report' }), impossible(404));
  const task = { operation: 'test', project: 'a', task: 'Report' };
  const req = store.delegate(ownerA, task);
  assert.equal(store.delegate(ownerA, task).requestId, req.requestId);
  assert.throws(() => store.delegate(ownerA, { ...task, task: 'Different' }), impossible(409));
  assert.throws(() => store.result(ownerB, req.requestId), impossible(404));
  assert.deepEqual(store.pollWork(b.key, [project('b')]).jobs, []);
  assert.throws(() => store.report(b.key, req.requestId, { status: 'failed' }), impossible(404));
  assert.deepEqual(store.pollWork(a.key, [project('a')]).jobs.map(j => j.id), [req.requestId]);
  store.report(a.key, req.requestId, { status: 'running', sessionId: 'session-one' });
  assert.throws(() => store.report(a.key, req.requestId, { status: 'running', sessionId: 'session-two' }), impossible(409));
  store.report(a.key, req.requestId, { status: 'completed', sessionId: 'session-one', result: 'OK' });
  assert.equal(store.result(ownerA, req.requestId).result, 'OK');
  assert.deepEqual(store.pollWork(a.key, [project('a')]).jobs, []);
  store.revoke(a.key);
  assert.throws(() => store.result(ownerA, req.requestId), impossible(409));
  assert.throws(() => store.pollWork(a.key, []), impossible(401));
  assert.deepEqual(store.catalog(ownerB).projects, [project('b')]);
  assert.equal(bridge(store, ownerA).profileId, a.profileId);
});

test('keeps only one active office for each authorized account and refuses work when offline', t => {
  let now = 800_000;
  const store = new DotPairingStore(':memory:', () => now);
  t.after(() => store.close());
  const a = bridge(store, ownerA), second = store.open();
  const claim = store.claim(ownerA, second.code);
  assert.throws(() => store.approve(second.key, claim.fingerprint), impossible(409));
  store.pollWork(a.key, [project('a')]);
  now += 31_000;
  assert.deepEqual(store.catalog(ownerA), { projects: [], online: false });
  assert.throws(() => store.delegate(ownerA, { operation: 'offline', project: 'a', task: 'Test' }), impossible(409));
});
