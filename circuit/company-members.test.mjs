import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { createAccounts } from './accounts.mjs';

test('removing a company member invalidates their existing city credential', async t => {
  const root = resolve('.runtime');
  await mkdir(root, { recursive: true });
  const scratch = await mkdtemp(join(root, 'company-city-'));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  const addresses = new Set(['alice@example.test']);
  let code, sends = 0;
  const accounts = createAccounts({
    path: join(scratch, 'accounts.json'), capacity: 2,
    members: email => addresses.has(email),
    sendCode: input => { code = input.code; sends += 1; },
  });
  assert.equal((await accounts.handle('request-code', { email: 'outside@example.test' })).status, 403);
  assert.equal(sends, 0);
  const { body: { challenge } } = await accounts.handle('request-code', { email: 'alice@example.test' });
  const { body: { ticket } } = await accounts.handle('verify-code', { challenge, code });
  const { body: { token } } = await accounts.handle('choose-name', { ticket, name: 'Alice' });
  assert.ok(token);
  const authorization = 'Bearer ' + token;
  assert.equal((await accounts.handle('session', {}, authorization)).status, 200);
  addresses.delete('alice@example.test');
  assert.equal((await accounts.handle('session', {}, authorization)).status, 401);
});
