import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { addresses, initialOffices } from './geometry.mjs';
import { isCircuitHealth } from './protocol.mjs';
import { createCircuitServer, loopbackBind } from './service.mjs';

const health = { ok: true, protocol: 1, maxOffices: 100, initialOffices: 11 };
const bytes = value => Buffer.byteLength(JSON.stringify(value));

test('the v1 probe checks protocol and both catalog capacities', () => {
  assert.equal(isCircuitHealth(health), true);
  assert.equal(isCircuitHealth({ ...health, extra: true }), true);
  for (const other of [null, { ok: true }, { ...health, ok: false }, { ...health, protocol: 2 },
    { ...health, maxOffices: 38 }, { ...health, initialOffices: 12 }, { ...health, protocol: '1' }]) {
    assert.equal(isCircuitHealth(other), false);
  }
  assert.equal(loopbackBind('127.0.0.1'), true);
  assert.equal(loopbackBind('192.168.10.5'), false);
  assert.equal(loopbackBind('0.0.0.0'), false);
});

test('v1 HTTP serves a large visit with 100 accounts and rejects incompatible requests', async t => {
  const runtime = fileURLToPath(new URL('../.runtime/', import.meta.url));
  mkdirSync(runtime, { recursive: true });
  const root = mkdtempSync(join(runtime, 'circuit-contract-'));
  const ledgerPath = join(root, 'addresses.json'), accountPath = join(root, 'accounts.json');
  let server, time = 0, delivered;
  t.after(async () => {
    try { if (server?.listening) await new Promise(resolve => server.close(resolve)); }
    finally {
      for (const path of [accountPath, ledgerPath + '.offices.json', ledgerPath]) {
        try { unlinkSync(path); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
      rmdirSync(root);
    }
  });
  const ids = addresses.map((_, i) => 'u-' + i.toString(16).padStart(20, '0'));
  const tokens = ids.map((_, i) => Buffer.alloc(32, i + 1).toString('base64url'));
  const parts = {
    skin: '#abcdef', hair: '#abcdef', hairStyle: 'side_part', eyes: '#abcdef', top: '#abcdef',
    topAccent: '#abcdef', topStyle: 'shirt_tie', bottom: '#abcdef', bottomStyle: 'shorts', shoes: '#abcdef',
    accessory: 'sunglasses', accessoryColor: '#abcdef', facialHair: 'mustache',
  };
  writeFileSync(ledgerPath, JSON.stringify({ v: 1, offices: ids.map((id, i) => ({ id, addressId: addresses[i] })) }));
  writeFileSync(accountPath, JSON.stringify({ v: 1, accounts: ids.map((id, i) => ({
    id, name: 'CircuitTestMember' + String(i).padStart(3, '0'), email: 'player' + i + '@circuit.test',
    appearance: { look: 'f', ...parts },
    session: { hash: createHash('sha256').update(tokens[i]).digest('hex'), until: 1234567890 },
  })) }));
  server = createCircuitServer({ ledgerPath, accountPath, clock: () => time, now: () => time, sendCode: input => { delivered = input; } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const post = async (id, route, body, { status = 200, expected, headers = {} } = {}) => {
    const response = await fetch(origin + '/v1/circuit/' + route, {
      method: 'POST', headers: { 'Content-Type': 'application/json',
        ...(id == null ? {} : { Authorization: 'Bearer ' + tokens[id] }), ...headers },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    assert.equal(response.status, status, JSON.stringify(data));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    if (expected) assert.deepEqual(data, expected);
    return data;
  };
  const healthReply = await fetch(origin + '/health');
  assert.equal(healthReply.status, 200);
  assert.match(healthReply.headers.get('content-type'), /^application\/json/u);
  assert.deepEqual(await healthReply.json(), health);
  assert.equal((await fetch(origin + '/v1/circuit/frame')).status, 404);
  await post(null, 'frame', { v: 1 }, { status: 401, expected: { error: 'invalid_credential' } });
  await post(0, 'frame', { v: 1 }, { status: 403, expected: { error: 'backend_only' }, headers: { Origin: origin } });
  await post(0, 'frame', { v: 1 }, { status: 415, expected: { error: 'json_required' }, headers: { 'Content-Type': 'text/plain' } });
  await post(0, 'frame', { v: 2 }, { status: 400, expected: { error: 'invalid_frame' } });
  await post(0, 'frame', { v: 1, extra: 'x'.repeat(1024) }, { status: 413, expected: { error: 'frame_too_large' } });
  const code = await post(null, 'account/request-code', { email: 'last@circuit.test' });
  const enrollment = await post(null, 'account/verify-code', { challenge: code.challenge, code: delivered.code });
  await post(null, 'account/choose-name', { ticket: enrollment.ticket, name: 'ExtraMember' }, { status: 409, expected: { error: 'circuit_full' } });

  const label = String.fromCodePoint(0x1f600).repeat(80);
  const rooms = Array.from({ length: 64 }, () => ({ name: label, slot: 4294967295, seed: 4294967295 }));
  const agents = Array.from({ length: 128 }, () => ({ room: 63, name: label, status: 'working',
    kind: 'main', provider: 'antigravity', look: 'f', seed: 4294967295, appearanceSeed: 4294967295, parts, activityKind: 'communicate' }));
  const office = { rooms, agents };
  for (let i = 0; bytes(office) > 96 * 1024; i++) agents[i].name = 'Agent ' + i;
  await post(1, 'office', office, { status: 403, expected: { error: 'office_private' } });
  await post(1, 'office/sharing', { enabled: true }, { expected: { state: 'office_sharing', enabled: true } });
  await post(1, 'office', office, { expected: { ok: true } });
  await post(0, 'frame', { v: 1 });
  for (const [x, y] of [64, 84, 104, 124, 144, 164, 184, 204, 224, 244, 264].map(x => [x, 244]).concat([[264, 224], [264, 203]])) {
    time += 250;
    const frame = await post(0, 'frame', { v: 1, position: { x, y, dir: 'up', moving: false } });
    assert.equal(frame.corrected, false);
  }
  await Promise.all(ids.slice(1).map((_, i) => post(i + 1, 'frame', { v: 1 })));
  const visit = await post(0, 'frame', { v: 1, command: { type: 'enter', officeId: ids[1] } });
  assert.equal(visit.offices.length, 100);
  assert.equal(visit.peers.length, 99);
  assert.deepEqual(visit.visit.interior, office);
  assert.ok(bytes(visit) > 128 * 1024 && bytes(visit) <= 256 * 1024);

  const window = {};
  runInNewContext(readFileSync(new URL('./scene/circuit.js', import.meta.url), 'utf8'), { window });
  const known = new Set(addresses);
  const { validSnapshot } = window.CircuitScene;
  assert.equal(validSnapshot(visit, known, initialOffices), true);
  assert.equal(validSnapshot({ ...visit, v: 2 }, known, initialOffices), false);
  assert.equal(validSnapshot({ ...visit, peers: [...visit.peers, visit.peers[0]] }, known, initialOffices), false);
  assert.equal(validSnapshot({ ...visit, offices: visit.offices.map((row, i) => i ? row : { ...row, addressId: 'absent' }) }, known, initialOffices), false);

  await post(1, 'office/sharing', { enabled: false }, { expected: { state: 'office_sharing', enabled: false } });
  const closed = await post(0, 'frame', { v: 1 });
  assert.equal(closed.visit, undefined);
  assert.equal(closed.notice, 'visit_unavailable');
  assert.deepEqual(JSON.parse(readFileSync(ledgerPath + '.offices.json', 'utf8')), {});
});
