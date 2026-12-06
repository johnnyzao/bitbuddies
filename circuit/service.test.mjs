import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import test from 'node:test';
import { once } from 'node:events';
import { addresses, clearPath, walkable } from './geometry.mjs';
import { createCircuit, createCircuitServer, loadTlsConfig, parseFrame, parseOffice, presenceTtl, privateBind } from './service.mjs';

const temporary = resolve(tmpdir());
export function testRoot(t) {
  const root = mkdtempSync(join(temporary, 'bitbuddies-circuit-'));
  t.after(() => {
    assert.equal(dirname(root), temporary);
    assert.ok(basename(root).startsWith('bitbuddies-circuit-'));
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  });
  return root;
}

test('the Circuit street exposes 100 unique address IDs and uses the client walking grid', () => {
  assert.equal(addresses.length, 100);
  assert.equal(new Set(addresses).size, 100);
  assert.ok(walkable(44, 244));
  assert.ok(!walkable(44, 180));
  assert.ok(clearPath({ x: 44, y: 244 }, { x: 72, y: 244 }));
  assert.ok(!clearPath({ x: 44, y: 244 }, { x: 44, y: 180 }));
  assert.ok(walkable(44, 244) && walkable(520, 484));
  assert.ok(!clearPath({ x: 44, y: 244 }, { x: 520, y: 484 }));
});

test('only position, protocol version and allowlisted actions may cross the Circuit boundary', () => {
  assert.deepEqual(parseFrame({ v: 1 }), { v: 1 });
  for (const value of [
    { v: 2 }, { v: 1, office: 'secret' }, { v: 1, position: null },
    { v: 1, position: { x: 40, y: 244, dir: 'right', moving: false, id: 'b' } },
    { v: 1, position: { x: 40, y: 244, dir: 'north', moving: false } },
    { v: 1, command: { type: 'set_visits', open: true } },
    { v: 1, command: { type: 'set_visits', open: true, officeId: 'b' } },
    { v: 1, command: { type: 'enter', officeId: 'b', agentId: 'private' } },
    { v: 1, command: { type: 'enter_own', officeId: 'b' } },
    { v: 1, command: { type: 'return_own', x: 500, y: 200 } },
  ]) assert.equal(parseFrame(value), null);
});

test('the owner can park only at their own door and come back after the street presence timeout', t => {
  const credentials = Object.fromEntries(['a', 'b'].map(id => [id, randomBytes(32).toString('base64url')]));
  let time = 0;
  const circuit = createCircuit({ credentials, ledgerPath: join(testRoot(t), 'addresses.json'), clock: () => time });
  const frame = (id, command, position) => circuit.frame(id, { v: 1, command, position });
  const enter = { type: 'enter_own' }, back = { type: 'return_own' };
  frame('a'); frame('b');
  assert.equal(frame('a', enter).notice, 'own_office_too_far');
  for (const [x, y] of [[64, 244], [84, 244], [104, 244], [115, 244], [115, 224]]) {
    time += 250;
    assert.equal(frame('a', undefined, { x, y, dir: 'up', moving: true }).corrected, false);
  }
  const parked = frame('a', enter);
  assert.equal(parked.ownOffice, true);
  assert.equal(parked.self.position.moving, false);
  assert.equal(parked.offices[0].visitsOpen, true);
  assert.equal(frame('b', back).ownOffice, undefined);
  assert.equal(frame('b').peers.length, 0);
  time += presenceTtl * 2;
  assert.equal(frame('b').peers.length, 0);
  assert.deepEqual(frame('a', undefined, { x: 500, y: 244, dir: 'right', moving: true }).self.position, parked.self.position);
  const returned = frame('a', back, { x: 500, y: 244, dir: 'right', moving: true });
  assert.equal(returned.ownOffice, undefined);
  assert.equal(returned.corrected, true);
  assert.deepEqual(returned.self.position, parked.self.position);
  assert.deepEqual(frame('b').peers, [{ id: 'a', position: parked.self.position }]);
  assert.equal(frame('a', enter).ownOffice, true);
  circuit.disconnect('a');
  assert.notDeepEqual(frame('a', back).self.position, parked.self.position);
});

test('a member can visit at the door and keep visiting after the office loses its live feed', t => {
  const accounts = { name: id => id };
  let time = 0;
  const ledgerPath = join(testRoot(t), 'addresses.json');
  const config = { accounts, ledgerPath, clock: () => time };
  const circuit = createCircuit(config);
  const a = (position, command) => circuit.frame('a', { v: 1, position, command });
  const b = () => circuit.frame('b', { v: 1 });
  const enter = { type: 'enter', officeId: 'b' };
  const leave = { type: 'leave' };
  a(); b();
  assert.equal(a(undefined, enter).notice, 'visit_unavailable');
  const rooms = [{ name: 'Projeto da Equipa' }];
  const agents = [{ room: 0, name: 'Aurora', status: 'working' }];
  assert.equal(circuit.publish('b', { rooms, agents }), false);
  assert.equal(circuit.setOfficeSharing('b', true), true);
  assert.equal(circuit.publish('b', { rooms, agents }), true);
  assert.equal(a().visit, undefined);
  assert.equal(a(undefined, enter).notice, 'visit_too_far');
  const way = [64, 84, 104, 124, 144, 164, 184, 204, 224, 244, 264].map(x => [x, 244])
    .concat([[264, 224], [264, 203]]);
  for (const [x, y] of way) {
    time += 250; b();
    assert.equal(a({ x, y, dir: 'up', moving: false }).corrected, false);
  }
  const opened = a(undefined, enter);
  assert.deepEqual(opened.visit, { officeId: 'b', addressId: 'lia', interior: { rooms, agents } });
  assert.deepEqual(b().peers, []);
  time += 200;
  assert.deepEqual(a({ x: 280, y: 244, dir: 'right', moving: true }).self.position, opened.self.position);
  const back = a(undefined, leave);
  assert.equal(back.visit, undefined);
  assert.deepEqual(back.self.position, opened.self.position);
  assert.equal(b().peers.length, 1);
  assert.ok(a(undefined, enter).visit);
  for (let i = 0; i < 6; i++) { time += 1_000; a(); }
  assert.deepEqual(a().visit, { officeId: 'b', addressId: 'lia', interior: { rooms } });
  assert.equal(a().peers.length, 0);
  a(undefined, leave);
  assert.ok(a(undefined, enter).visit);
  assert.deepEqual(JSON.parse(readFileSync(ledgerPath + '.offices.json', 'utf8')), { b: rooms });
  assert.equal(createCircuit(config).frame('a', { v: 1 }).offices.find(row => row.id === 'b').visitsOpen, true);
  assert.equal(circuit.setOfficeSharing('b', false), true);
  assert.equal(circuit.publish('b', { rooms, agents }), false);
  assert.deepEqual(JSON.parse(readFileSync(ledgerPath + '.offices.json', 'utf8')), {});
  const revoked = a();
  assert.equal(revoked.visit, undefined);
  assert.equal(revoked.notice, 'visit_unavailable');
  assert.equal(revoked.corrected, true);
  assert.deepEqual(revoked.self.position, opened.self.position);
  assert.equal(createCircuit(config).frame('a', { v: 1 }).offices.find(row => row.id === 'b').visitsOpen, false);
  assert.equal(a(undefined, enter).notice, 'visit_unavailable');
  assert.equal(circuit.setOfficeSharing('b', true), true);
  assert.deepEqual(a(undefined, enter).visit.interior, { rooms: [] });
});

test('the office payload allows only room labels and agent names and states', () => {
  const rooms = [{ name: 'Project' }];
  const agents = [{ room: 0, name: 'Agent', status: 'working' }];
  assert.deepEqual(parseOffice({ rooms, agents }), { rooms, agents });
  const rich = {
    rooms: [{ name: 'Project', slot: 2, seed: 4242 }],
    agents: [{
      room: 0, name: 'Agent', status: 'working', kind: 'main', provider: 'claude',
      look: 'f', seed: 77, appearanceSeed: 88, parts: { hairStyle: 'bob', top: '#1234ab' },
      activityKind: 'edit',
    }],
  };
  assert.deepEqual(parseOffice(rich), rich);
  for (const candidate of [
    { rooms, agents, officeId: 'other' },
    { rooms: [{ name: 'Project', path: 'private' }], agents },
    { rooms: [{ name: 'Project', slot: -1 }], agents },
    { rooms, agents: [{ ...agents[0], messages: ['private'] }] },
    { rooms, agents: [{ ...agents[0], terminal: 'private' }] },
    { rooms, agents: [{ ...agents[0], room: 20 }] },
    { rooms, agents: [{ ...agents[0], status: 'private command' }] },
    { rooms, agents: [{ ...agents[0], activityKind: 'secret' }] },
    { rooms, agents: [{ ...agents[0], parts: { top: 'not-a-color' } }] },
    { rooms, agents: [{ ...agents[0], parts: { secret: '#112233' } }] },
  ]) assert.equal(parseOffice(candidate), null);
});

test('the pilot binds only to explicit loopback or private IPv4 addresses', () => {
  for (const host of ['127.0.0.1', '192.168.10.5', '10.0.0.1', '172.31.0.1']) assert.ok(privateBind(host));
  for (const host of ['8.8.8.8', '0.0.0.0', 'localhost', '172.32.0.1', '10.0.0.999', '0x7f.0.0.1']) assert.ok(!privateBind(host));
});

test('movement is authoritative, presence expires and address ownership endures', t => {
  const root = testRoot(t), ledgerPath = join(root, 'addresses.json');
  const credentials = Object.fromEntries(['a', 'b'].map(id => [id, randomBytes(32).toString('base64url')]));
  let time = 0;
  const config = { credentials, ledgerPath, clock: () => time };
  const circuit = createCircuit(config);
  const empty = { v: 1 };
  assert.equal(circuit.authorize('Bearer ' + credentials.a), 'a');
  assert.equal(circuit.authorize('Bearer wrong'), undefined);
  const a = circuit.frame('a', empty).self;
  const b = circuit.frame('b', empty).self;
  assert.notEqual(a.addressId, b.addressId);
  time += 200;
  const moving = { ...a.position, x: a.position.x + 14, moving: true };
  assert.deepEqual(circuit.frame('a', { v: 1, position: moving }).self.position, moving);
  const observed = circuit.frame('b', empty);
  assert.deepEqual(observed.peers, [{ id: 'a', position: moving }]);
  time += 200;
  const correction = circuit.frame('a', { v: 1, position: { ...moving, x: 31 } });
  assert.equal(correction.corrected, true);
  assert.equal(correction.self.position.x, moving.x);
  time += presenceTtl;
  const absent = circuit.frame('b', empty);
  assert.equal(absent.peers.length, 0);
  assert.equal(absent.offices.length, 2);
  const reconnected = circuit.frame('a', empty);
  assert.equal(reconnected.self.addressId, a.addressId);
  assert.equal(circuit.frame('b', empty).peers.length, 1);
  const restarted = createCircuit(config);
  assert.equal(restarted.frame('a', empty).self.addressId, a.addressId);
  assert.equal(restarted.frame('b', empty).self.addressId, b.addressId);
  const disk = readFileSync(ledgerPath, 'utf8');
  assert.ok(!disk.includes(credentials.a) && !disk.includes('position'));
});

test('a malformed or conflicting address ledger fails closed', t => {
  const ledgerPath = join(testRoot(t), 'addresses.json');
  writeFileSync(ledgerPath, JSON.stringify({ v: 1, offices: [{ id: 'a', addressId: 'home' }, { id: 'b', addressId: 'home' }] }));
  assert.throws(() => createCircuit({ credentials: { a: randomBytes(32).toString('base64url') }, ledgerPath }), /Invalid Circuit address ledger/);
});

test('street frame snapshots broadcast self and peer appearance between accounts', async t => {
  const root = testRoot(t);
  const sent = [];
  const server = createCircuitServer({
    accountPath: join(root, 'accounts.json'),
    ledgerPath: join(root, 'addresses.json'),
    sendCode: message => sent.push(message),
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));

  const post = (path, body, headers = {}) => fetch('http://127.0.0.1:' + server.address().port + '/v1/circuit/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

  async function enroll(email, name) {
    const { challenge } = await (await post('account/request-code', { email })).json();
    const { ticket } = await (await post('account/verify-code', { challenge, code: sent.at(-1).code })).json();
    return (await post('account/choose-name', { ticket, name })).json();
  }

  const alice = await enroll('alice@circuit.test', 'Alice');
  const bruno = await enroll('bruno@circuit.test', 'Bruno');

  const aliceAppearance = {
    look: 'f',
    skin: '#f3d3bc',
    hair: '#242b33',
    hairStyle: 'bob',
    eyes: '#394557',
    top: '#147377',
    topAccent: '#eee1c4',
    topStyle: 'hoodie',
    bottom: '#263950',
    bottomStyle: 'pants',
    shoes: '#a75533',
    accessory: 'glasses',
    accessoryColor: '#b4c7c6',
    facialHair: 'none',
  };
  const brunoAppearance = {
    ...aliceAppearance,
    look: 'm',
    hairStyle: 'short',
    top: '#bc6054',
    facialHair: 'stubble',
  };

  assert.equal((await post('account/save-appearance', { appearance: aliceAppearance }, { Authorization: 'Bearer ' + alice.token })).status, 200);
  assert.equal((await post('account/save-appearance', { appearance: brunoAppearance }, { Authorization: 'Bearer ' + bruno.token })).status, 200);

  const aliceFrame1 = await (await post('frame', { v: 1 }, { Authorization: 'Bearer ' + alice.token })).json();
  assert.deepEqual(aliceFrame1.self.appearance, aliceAppearance);

  const brunoFrame = await (await post('frame', { v: 1 }, { Authorization: 'Bearer ' + bruno.token })).json();
  assert.deepEqual(brunoFrame.self.appearance, brunoAppearance);
  assert.equal(brunoFrame.peers.length, 1);
  assert.equal(brunoFrame.peers[0].id, alice.profile.id);
  assert.deepEqual(brunoFrame.peers[0].appearance, aliceAppearance);

  const aliceFrame2 = await (await post('frame', { v: 1 }, { Authorization: 'Bearer ' + alice.token })).json();
  assert.equal(aliceFrame2.peers.length, 1);
  assert.equal(aliceFrame2.peers[0].id, bruno.profile.id);
  assert.deepEqual(aliceFrame2.peers[0].appearance, brunoAppearance);
});

test('health endpoint advertises the v1 catalog and TLS config validation rejects partial settings', async t => {
  const root = testRoot(t);
  assert.equal(loadTlsConfig({}), undefined);
  assert.throws(() => loadTlsConfig({ BITBUDDIES_CIRCUIT_TLS_KEY: '/tmp/key.pem' }), /Configure both/);
  assert.throws(() => loadTlsConfig({ BITBUDDIES_CIRCUIT_TLS_CERT: '/tmp/cert.pem' }), /Configure both/);

  const server = createCircuitServer({
    accountPath: join(root, 'accounts.json'),
    ledgerPath: join(root, 'addresses.json'),
    sendCode: () => {},
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));

  const health = await fetch('http://127.0.0.1:' + server.address().port + '/health');
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true, protocol: 1, maxOffices: 100, initialOffices: 11 });
});

test('interior presence is shared only between members inside the same office', t => {
  const accounts = { name: id => id.toUpperCase() };
  let time = 0;
  const circuit = createCircuit({
    ledgerPath: join(testRoot(t), 'addresses.json'),
    accounts,
    clock: () => time,
  });
  const frame = (id, body = {}) => circuit.frame(id, { v: 1, ...body });
  frame('a'); frame('b');
  circuit.setOfficeSharing('b', true);
  for (const [x, y] of [[64, 244], [84, 244], [104, 244], [124, 244], [144, 244], [164, 244], [184, 244], [204, 244], [224, 244], [244, 244], [264, 244], [264, 224], [264, 203]]) {
    time += 250;
    frame('b', { position: { x, y, dir: 'up', moving: true } });
    frame('a', { position: { x, y, dir: 'up', moving: true } });
  }
  assert.equal(frame('b', { command: { type: 'enter_own' } }).ownOffice, true);
  assert.equal(frame('a', { command: { type: 'enter', officeId: 'b' } }).visit.officeId, 'b');
  time += 200;
  frame('b', { interior: { x: 120, y: 80, dir: 'down', moving: false } });
  const fromA = frame('a', { interior: { x: 150, y: 90, dir: 'left', moving: true } });
  assert.deepEqual(fromA.interiorPeers, [{ id: 'b', name: 'B', owner: true, position: { x: 120, y: 80, dir: 'down', moving: false } }]);
  const fromB = frame('b', { interior: { x: 120, y: 80, dir: 'down', moving: false } });
  assert.deepEqual(fromB.interiorPeers, [{ id: 'a', name: 'A', position: { x: 150, y: 90, dir: 'left', moving: true } }]);
});
