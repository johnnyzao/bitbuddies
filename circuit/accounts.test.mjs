import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { once } from 'node:events';
import { codeLifetime, createAccounts, sessionLifetime } from './accounts.mjs';
import { createCircuitServer } from './service.mjs';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'circuit-accounts-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'accounts.json'), sent = [];
  let time = Date.now();
  const sendCode = message => sent.push(message);
  return { path, ledgerPath: join(dir, 'addresses.json'), sent, sendCode, now: () => time, advance: delta => { time += delta; } };
}
const bearer = value => 'Bearer ' + value;

test('a verified email enrolls once, names are unique, and sessions rotate and expire', async t => {
  const config = { ...fixture(t), capacity: 2 };
  let accounts = createAccounts(config);
  const request = async email => {
    const sent = await accounts.handle('request-code', { email });
    assert.equal(sent.status, 200);
    return { challenge: sent.body.challenge, code: config.sent.at(-1).code };
  };
  const first = await request('Kai@CIRCUIT.test');
  assert.equal(config.sent[0].email, 'kai@circuit.test');
  assert.equal((await accounts.handle('request-code', { email: 'kai@circuit.test' })).status, 429);
  const verified = await accounts.handle('verify-code', first);
  assert.equal(verified.body.state, 'choose_name');
  assert.equal((await accounts.handle('verify-code', first)).status, 401);
  const enrolled = await accounts.handle('choose-name', { ticket: verified.body.ticket, name: 'Kai' });
  assert.equal(enrolled.status, 200);
  const { profile, token } = enrolled.body;
  assert.equal(profile.name, 'Kai');
  assert.equal(accounts.authorize(bearer(token)), profile.id);
  assert.equal((await accounts.handle('choose-name', { ticket: verified.body.ticket, name: 'Kai2' })).status, 401);
  const stored = readFileSync(config.path, 'utf8');
  assert.equal(stored.includes(token), false);
  assert.equal(stored.includes(verified.body.ticket), false);
  const other = await accounts.handle('verify-code', await request('rui@circuit.test'));
  assert.equal((await accounts.handle('choose-name', { ticket: other.body.ticket, name: 'kAI' })).body.error, 'name_taken');
  assert.equal((await accounts.handle('choose-name', { ticket: other.body.ticket, name: 'Rui' })).status, 200);
  const extra = await accounts.handle('verify-code', await request('sol@circuit.test'));
  assert.equal((await accounts.handle('choose-name', { ticket: extra.body.ticket, name: 'Sol' })).body.error, 'circuit_full');

  accounts = createAccounts(config);
  assert.equal(accounts.authorize(bearer(token)), profile.id);
  assert.deepEqual((await accounts.handle('session', {}, bearer(token))).body, { state: 'signed_in', profile });
  const again = (await accounts.handle('verify-code', await request('kai@circuit.test'))).body;
  assert.deepEqual(again.profile, profile);
  assert.notEqual(again.token, token);
  assert.equal(accounts.authorize(bearer(token)), undefined);
  config.advance(sessionLifetime);
  assert.equal(accounts.authorize(bearer(again.token)), undefined);
});

test('verification codes expire, are bound to their challenge and stop after failed attempts', async t => {
  const config = { ...fixture(t), capacity: 2 };
  const accounts = createAccounts(config);
  const first = (await accounts.handle('request-code', { email: 'ana@circuit.test' })).body;
  const second = (await accounts.handle('request-code', { email: 'bea@circuit.test' })).body;
  const wrong = config.sent[0].code === '123456' ? '123457' : '123456';
  for (let attempt = 0; attempt < 5; attempt++) {
    assert.equal((await accounts.handle('verify-code', { challenge: first.challenge, code: wrong })).status, 401);
  }
  assert.equal((await accounts.handle('verify-code', { challenge: first.challenge, code: config.sent[0].code })).status, 401);
  config.advance(codeLifetime);
  assert.equal((await accounts.handle('verify-code', { challenge: second.challenge, code: config.sent[1].code })).status, 401);
  const unavailable = createAccounts({ ...config, sendCode: () => { throw new Error('test delivery failure'); } });
  assert.equal((await unavailable.handle('request-code', { email: 'ana@circuit.test' })).status, 503);
});

test('office sign-in proves the linked account without rotating or sharing the street session', async t => {
  const config = { ...fixture(t), capacity: 2 };
  const accounts = createAccounts(config);
  const email = 'owner@circuit.test', other = 'other@circuit.test';
  const enroll = async (address, name) => {
    const request = await accounts.handle('request-code', { email: address });
    const code = config.sent.at(-1).code;
    const verify = await accounts.handle('verify-code', { challenge: request.body.challenge, code });
    return (await accounts.handle('choose-name', { ticket: verify.body.ticket, name })).body;
  };
  const owner = await enroll(email, 'Owner');
  const visitor = await enroll(other, 'Visitor');
  const auth = bearer(owner.token), wrong = bearer(visitor.token);
  config.advance(31_000);
  assert.equal((await accounts.handle('office-request-code', { email })).status, 401);
  const count = config.sent.length;
  const dummy = await accounts.handle('office-request-code', { email: other }, auth);
  assert.equal(dummy.body.state, 'code_sent');
  assert.equal(config.sent.length, count);
  const { body: { challenge } } = await accounts.handle('office-request-code', { email }, auth);
  const code = config.sent.at(-1).code;
  assert.equal((await accounts.handle('office-verify-code', { challenge: dummy.body.challenge, code }, auth)).status, 401);
  assert.equal((await accounts.handle('office-verify-code', { challenge, code }, wrong)).status, 401);
  assert.equal((await accounts.handle('verify-code', { challenge, code })).status, 401);
  assert.deepEqual((await accounts.handle('office-verify-code', { challenge, code }, auth)).body, { state: 'office_verified' });
  assert.equal((await accounts.handle('office-verify-code', { challenge, code }, auth)).status, 401);
  assert.equal(accounts.authorize(auth), owner.profile.id);
  assert.equal(accounts.authorize(wrong), visitor.profile.id);
});

test('the central API requires a session for street frames and revokes it on logout', async t => {
  const config = fixture(t);
  const server = createCircuitServer({ ...config, accountPath: config.path });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const post = (path, body, headers = {}) => fetch('http://127.0.0.1:' + server.address().port + '/v1/circuit/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
  });
  assert.equal((await post('frame', { v: 1 })).status, 401);
  assert.equal((await post('account/request-code', { email: 'rui@circuit.test' }, { Origin: 'https://other.test' })).status, 403);
  assert.equal(config.sent.length, 0);
  const { challenge } = await (await post('account/request-code', { email: 'rui@circuit.test' })).json();
  const { ticket } = await (await post('account/verify-code', { challenge, code: config.sent[0].code })).json();
  const { token } = await (await post('account/choose-name', { ticket, name: 'Rui' })).json();
  const auth = { Authorization: bearer(token) };
  const snapshot = await (await post('frame', { v: 1 }, auth)).json();
  assert.equal(snapshot.offices[0].name, 'Rui');
  assert.doesNotMatch(JSON.stringify(snapshot), /@|token|challenge|ticket|email/);
  const office = { rooms: [{ name: 'Visible Project' }], agents: [{ name: 'Agent', room: 0, status: 'working' }] };
  assert.equal((await post('office', office)).status, 401);
  assert.equal((await post('office', office, { ...auth, Origin: 'https://other.test' })).status, 403);
  assert.equal((await post('office', { ...office, officeId: 'other' }, auth)).status, 400);
  assert.equal((await post('office', { ...office, transcript: 'private' }, auth)).status, 400);
  assert.equal((await post('office', office, auth)).status, 403);
  assert.equal((await post('office/sharing', { enabled: true })).status, 401);
  assert.equal((await post('office/sharing', { enabled: true }, { ...auth, Origin: 'https://other.test' })).status, 403);
  assert.equal((await post('office/sharing', { enabled: true, officeId: 'other' }, auth)).status, 400);
  assert.equal((await (await post('account/session', {}, auth)).json()).officeShared, false);
  assert.deepEqual(await (await post('office/sharing', { enabled: true }, auth)).json(), { state: 'office_sharing', enabled: true });
  assert.equal((await (await post('account/session', {}, auth)).json()).officeShared, true);
  assert.equal((await post('office', office, auth)).status, 200);
  const stored = JSON.parse(readFileSync(config.ledgerPath + '.offices.json', 'utf8'));
  assert.deepEqual(stored, { [snapshot.self.id]: office.rooms });
  assert.equal((await post('office/sharing', { enabled: false }, auth)).status, 200);
  assert.equal((await post('office', office, auth)).status, 403);
  assert.deepEqual(JSON.parse(readFileSync(config.ledgerPath + '.offices.json', 'utf8')), {});
  assert.equal((await post('account/logout', {}, auth)).status, 200);
  assert.equal((await post('office', office, auth)).status, 401);
  assert.equal((await post('frame', { v: 1 }, auth)).status, 401);
  assert.equal((await post('account/session', {}, auth)).status, 401);
});

const sampleAppearance = {
  look: 'f',
  skin: '#F3D3BC',
  hair: '#242B33',
  hairStyle: 'ponytail',
  eyes: '#394557',
  top: '#147377',
  topAccent: '#EEE1C4',
  topStyle: 'hoodie',
  bottom: '#263950',
  bottomStyle: 'pants',
  shoes: '#A75533',
  accessory: 'glasses',
  accessoryColor: '#B4C7C6',
  facialHair: 'none',
};

const normalizedSampleAppearance = {
  ...sampleAppearance,
  skin: '#f3d3bc',
  hair: '#242b33',
  eyes: '#394557',
  top: '#147377',
  topAccent: '#eee1c4',
  bottom: '#263950',
  shoes: '#a75533',
  accessoryColor: '#b4c7c6',
};

test('save-appearance validates, persists to disk, reloads, and rejects invalid or unauthenticated input', async t => {
  const config = { ...fixture(t), capacity: 2 };
  let accounts = createAccounts(config);
  const sent = await accounts.handle('request-code', { email: 'lia@circuit.test' });
  const verified = await accounts.handle('verify-code', { challenge: sent.body.challenge, code: config.sent[0].code });
  const enrolled = await accounts.handle('choose-name', { ticket: verified.body.ticket, name: 'Lia' });
  const { profile, token } = enrolled.body;
  const auth = bearer(token);

  assert.equal((await accounts.handle('save-appearance', { appearance: sampleAppearance })).status, 401);
  assert.equal((await accounts.handle('save-appearance', {}, auth)).status, 400);
  assert.equal((await accounts.handle('save-appearance', { appearance: { ...sampleAppearance, extra: 'nope' } }, auth)).status, 400);
  assert.equal((await accounts.handle('save-appearance', { appearance: { ...sampleAppearance, hairStyle: 'invalid' } }, auth)).status, 400);
  assert.equal((await accounts.handle('save-appearance', { appearance: { ...sampleAppearance, skin: '#123' } }, auth)).status, 400);
  assert.equal((await accounts.handle('save-appearance', { wardrobe: [] }, auth)).status, 400);
  assert.equal((await accounts.handle('save-appearance', { wardrobe: [{ name: 'Bad\nName', appearance: sampleAppearance }] }, auth)).status, 400);

  const wardrobe = [
    { name: '  Studio Look  ', appearance: sampleAppearance },
    null,
  ];
  const saved = await accounts.handle('save-appearance', { appearance: sampleAppearance, wardrobe }, auth);
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.body, {
    state: 'signed_in',
    profile: {
      id: profile.id,
      name: 'Lia',
      appearance: normalizedSampleAppearance,
      wardrobe: [{ name: 'Studio Look', appearance: normalizedSampleAppearance }, null],
    },
  });
  assert.deepEqual(accounts.appearance(profile.id), normalizedSampleAppearance);

  // Reload from accounts.json and confirm persistence.
  accounts = createAccounts(config);
  assert.deepEqual(accounts.appearance(profile.id), normalizedSampleAppearance);
  const session = await accounts.handle('session', {}, auth);
  assert.equal(session.status, 200);
  assert.deepEqual(session.body, saved.body);
});
