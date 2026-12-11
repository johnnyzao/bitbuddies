import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { generateKeyPair, SignJWT } from 'jose';
import { createAccounts } from './accounts.mjs';
import { circuitGoogle, googleRedirects, verifyGoogleToken } from './google.mjs';
import { circuitMail } from './mail.mjs';

const clientId = 'circuit-test.apps.googleusercontent.com';
const origin = 'http://127.0.0.1:5911', redirect = origin + '/circuit/google/';
const digest = value => createHash('sha256').update(value).digest('base64url');
const secret = () => randomBytes(32).toString('base64url');

test('Google accepts only the configured callback, matching browser and purpose, state, PKCE and a fresh nonce', async () => {
  let time = Date.now(), attempts = 0, nonce, challenge;
  const google = circuitGoogle({ clientId, clientSecret: 'synthetic', origins: origin, now: () => time,
    exchange({ code, verifier }) {
      attempts++;
      assert.equal(digest(verifier), challenge);
      return { nonce: code === 'wrong-nonce' ? 'different' : nonce, sub: 'synthetic-google-sub', email: 'pilot@gmail.com', email_verified: true };
    },
  });
  const flow = secret();
  const start = (scope = '') => {
    const url = new URL(google.start(redirect, digest(flow), scope));
    assert.equal(url.origin, 'https://accounts.google.com');
    assert.equal(url.searchParams.get('redirect_uri'), redirect);
    assert.equal(url.searchParams.get('scope'), 'openid email');
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    nonce = url.searchParams.get('nonce');
    challenge = url.searchParams.get('code_challenge');
    return url.searchParams.get('state');
  };
  assert.throws(() => googleRedirects('http://outside.test'));
  assert.throws(() => googleRedirects('https://outside.test/callback'));
  assert.deepEqual([...googleRedirects('https://outside.test')], ['https://outside.test/circuit/google/']);
  assert.equal(google.start('http://127.0.0.1:5912/circuit/google/', digest(flow)), null);
  const state = start();
  assert.equal(await google.finish(redirect, state, 'code', secret()), null);
  assert.equal(await google.finish(origin + '/other/', state, 'code', flow), null);
  assert.equal(attempts, 0);
  assert.deepEqual(await google.finish(redirect, state, 'code', flow), {
    sub: 'synthetic-google-sub', email: 'pilot@gmail.com', authoritative: true,
  });
  assert.equal(await google.finish(redirect, state, 'code', flow), null);
  const office = start('fixture-office');
  assert.equal(await google.finish(redirect, office, 'code', flow), null);
  assert.equal(await google.finish(redirect, office, 'code', flow, 'other-office'), null);
  assert.ok(await google.finish(redirect, office, 'code', flow, 'fixture-office'));
  assert.equal(await google.finish(redirect, start(), 'wrong-nonce', flow), null);
  const expired = start();
  time += 5 * 60_000;
  assert.equal(await google.finish(redirect, expired, 'code', flow), null);
  assert.equal(attempts, 3);
});

test('OIDC verifies signing key, issuer, audience and expiration', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const wrongKey = (await generateKeyPair('RS256')).publicKey;
  const sign = ({ aud = clientId, issuer = 'https://accounts.google.com', exp = '3m' } = {}) => new SignJWT({})
    .setProtectedHeader({ alg: 'RS256' }).setIssuer(issuer).setAudience(aud).setSubject('pilot').setIssuedAt()
    .setExpirationTime(exp).sign(privateKey);
  assert.equal((await verifyGoogleToken(await sign(), publicKey, clientId)).sub, 'pilot');
  for (const [jwt, key] of [[await sign(), wrongKey], [await sign({ aud: 'wrong' }), publicKey],
    [await sign({ issuer: 'https://other.test' }), publicKey], [await sign({ exp: -1 }), publicKey]]) {
    await assert.rejects(verifyGoogleToken(jwt, key, clientId));
  }
});

test('Google and email keep one Circuit identity and do not link unauthoritative or conflicting addresses', async t => {
  const root = mkdtempSync(join(tmpdir(), 'circuit-social-auth-'));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  const sent = [];
  let identity;
  const config = {
    path: join(root, 'accounts.json'), capacity: 4, sendCode: value => sent.push(value),
    google: { allows: value => value === redirect, finish: () => identity },
  };
  let accounts = createAccounts(config);
  async function enrollByEmail(email, name) {
    const issued = (await accounts.handle('request-code', { email })).body;
    const verified = (await accounts.handle('verify-code', { challenge: issued.challenge, code: sent.at(-1).code })).body;
    return (await accounts.handle('choose-name', { ticket: verified.ticket, name })).body.profile;
  }
  const emailProfile = await enrollByEmail('pilot@gmail.com', 'Aurora');
  const google = () => accounts.handle('google-finish', { redirect, state: 'synthetic', code: 'synthetic', flowSecret: 'synthetic' });
  identity = { sub: 'wrong-user', email: 'pilot@gmail.com', authoritative: false };
  assert.equal((await google()).status, 403);
  identity = { sub: 'first', email: 'pilot@gmail.com', authoritative: true };
  assert.deepEqual((await google()).body.profile, emailProfile);
  accounts = createAccounts(config);
  assert.deepEqual((await google()).body.profile, emailProfile);
  identity = { ...identity, sub: 'different' };
  assert.equal((await google()).body.error, 'google_account_conflict');
  identity = { sub: 'second', email: 'second@gmail.com', authoritative: true };
  const enrolled = await google();
  assert.equal(enrolled.body.state, 'choose_name');
  const created = (await accounts.handle('choose-name', { ticket: enrolled.body.ticket, name: 'Sirius' })).body.profile;
  assert.notEqual(created.id, emailProfile.id);
  assert.deepEqual((await google()).body.profile, created);
});

test('Resend uses the fixed endpoint and configured sender, and never falls back to test delivery', async () => {
  const expectedKey = 'synthetic-key', host = '127.0.0.1';
  let issued;
  const fetcher = async (url, options) => {
    issued = { url, options };
    return new Response(null, { status: 201 });
  };
  const send = circuitMail({ host, from: 'onboarding@resend.dev', key: expectedKey, fetcher });
  await send({ email: 'player@example.test', code: '001234' });
  assert.equal(issued.url, 'https://api.resend.com/emails');
  assert.equal(issued.options.headers.Authorization, 'Bearer ' + expectedKey);
  assert.equal(issued.options.redirect, 'error');
  const message = JSON.parse(issued.options.body);
  assert.equal(message.from, 'BitBuddies Circuit <onboarding@resend.dev>');
  assert.deepEqual(message.to, ['player@example.test']);
  assert.match(message.text, /001234/);
  const failure = circuitMail({ host, from: 'onboarding@resend.dev', key: expectedKey,
    fetcher: () => Promise.resolve(new Response('provider detail', { status: 403 })),
  });
  await assert.rejects(failure({ email: 'player@example.test', code: '001234' }), /^Error: Circuit mail delivery failed$/);
  assert.throws(() => circuitMail({ host, key: expectedKey }), /one Circuit mail delivery mode/);
});
