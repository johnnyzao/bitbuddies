import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { authority, identityId } from './authority.mjs';

// Exercise the same prepared SQL as the D1 Worker, with an in-memory Google exchange.
export async function identityFixture(hosts) {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  const env = {
    CLIENT_ID: 'fixture.apps.googleusercontent.com', CLIENT_SECRET: 'fixture',
    ORIGIN: 'https://accounts.example.test',
    OWNERS: JSON.stringify(await Promise.all(['alice', 'bob'].map(identityId))),
    TUNNELS: JSON.stringify(hosts),
    DB: {
      prepare(sql) {
        const statement = db.prepare(sql);
        return { bind(...args) {
          return {
            first: () => statement.get(...args),
            run: () => ({ meta: statement.run(...args) }),
          };
        } };
      },
      batch: statements => statements.map(statement => statement.run()),
    },
  };
  const grants = new Map();
  const worker = authority(async (url, options) => {
    if (options.redirect !== 'manual') throw new Error('Google requests must not follow redirects');
    if (url === 'https://oauth2.googleapis.com/token') {
      const body = options.body;
      const grant = grants.get(body.get('code'));
      grants.delete(body.get('code'));
      if (!grant || body.get('client_secret') !== env.CLIENT_SECRET ||
        body.get('redirect_uri') !== env.ORIGIN + '/circuit/google/' ||
        createHash('sha256').update(body.get('code_verifier')).digest('base64url') !== grant.challenge) {
        return Response.json({}, { status: 401 });
      }
      return Response.json({ access_token: grant.user });
    }
    if (url !== 'https://openidconnect.googleapis.com/v1/userinfo') throw new Error('Unexpected request');
    const sub = options.headers.authorization.slice(7);
    return Response.json({ sub, email_verified: sub !== 'unverified' });
  });
  return {
    env, close: () => db.close(),
    request: (path, options) => worker.fetch(new Request(env.ORIGIN + path, options), env),
    async grant(authorization, user) {
      const start = new URL(authorization);
      const code = crypto.randomUUID();
      grants.set(code, { user, challenge: start.searchParams.get('code_challenge') });
      const target = new URL(start.searchParams.get('redirect_uri'));
      target.searchParams.set('code', code);
      target.searchParams.set('state', start.searchParams.get('state'));
      const response = await worker.fetch(new Request(target), env);
      if (response.status !== 303) throw new Error('Callback failed: ' + response.status);
      return new URL(response.headers.get('location'));
    },
  };
}
