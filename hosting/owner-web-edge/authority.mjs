// Scoped Google sign-in for private offices. Only the operator can add pre-created tunnels.
const nonce = /^[A-Za-z0-9_-]{43}$/;
const callback = '/circuit/google/';
const headers = { 'cache-control': 'private, no-store', 'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'" };
const json = (data, status = 200) => Response.json(data, { status, headers });
const fail = (status, error) => json({ error }, status);
const invalid = () => fail(401, 'invalid_google_flow');
const base64 = bytes => btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
const random = () => base64(crypto.getRandomValues(new Uint8Array(32)));
const digest = async text => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
const hash = async text => base64(await digest(text));
const valid = text => typeof text === 'string' && nonce.test(text);
const profile = id => ({ id, name: 'Owner-' + id.slice(2, 10) });
const local = redirect => {
  if (typeof redirect !== 'string' || !/^http:\/\/(127\.0\.0\.1|localhost):[1-9]\d{3,4}\/circuit\/google\/$/.test(redirect)) return false;
  const port = Number(redirect.split(':')[2].split('/')[0]);
  return port >= 1024 && port <= 65535;
};

export async function identityId(subject) {
  const bytes = await digest('google:' + subject);
  return 'u-' + Array.from(bytes.slice(0, 10), n => n.toString(16).padStart(2, '0')).join('');
}

async function bodyOf(request) {
  if (Number(request.headers.get('content-length')) > 4096 || !request.body) return;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(4096);
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (value.length > bytes.length - length) { await reader.cancel(); return; }
    bytes.set(value, length);
    length += value.length;
  }
  try {
    const data = JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch { /* Invalid JSON. */ }
}

async function googleIdentity(env, code, verifier, fetcher) {
  // The pinned Workers runtime supports manual redirects. Reject every non-2xx reply below.
  const options = { redirect: 'manual', signal: AbortSignal.timeout(6000) };
  const response = await fetcher('https://oauth2.googleapis.com/token', {
    ...options, method: 'POST', body: new URLSearchParams({
      code, client_id: env.CLIENT_ID, client_secret: env.CLIENT_SECRET, grant_type: 'authorization_code',
      redirect_uri: env.ORIGIN + callback, code_verifier: verifier,
    }),
  });
  if (!response.ok) return;
  const token = (await response.json()).access_token;
  if (typeof token !== 'string' || !token) return;
  const user = await fetcher('https://openidconnect.googleapis.com/v1/userinfo', {
    ...options, headers: { authorization: 'Bearer ' + token },
  });
  if (!user.ok) return;
  const claims = await user.json();
  if (claims.email_verified === true && typeof claims.sub === 'string' && /^[!-~]{1,255}$/.test(claims.sub)) {
    return identityId(claims.sub);
  }
}

async function handle(request, env, fetcher) {
  const url = new URL(request.url);
  const db = env.DB;
  const query = (sql, ...args) => db.prepare(sql).bind(...args);
  const now = Date.now();
  if (url.origin !== env.ORIGIN) return fail(404, 'unknown_route');
  if (request.method === 'GET' && url.pathname === '/health') {
    return json({ ok: true, protocol: 1, maxOffices: 100, initialOffices: 11 });
  }
  if (request.method === 'GET' && url.pathname === callback) {
    const state = url.searchParams.get('state'), code = url.searchParams.get('code');
    if (!valid(state) || url.searchParams.getAll('state').length !== 1) return invalid();
    const flow = await query('DELETE FROM flows WHERE state=? AND expires>? RETURNING *', await hash(state), now).first();
    if (!flow) return invalid();
    const target = new URL(flow.destination);
    const params = new URLSearchParams({ state, error: 'access_denied' });
    if (code && code.length <= 2048 && url.searchParams.getAll('code').length === 1 && !url.searchParams.has('error')) {
      const owner = await googleIdentity(env, code, flow.verifier, fetcher);
      if (owner && JSON.parse(env.OWNERS).includes(owner)) {
        const receipt = random();
        await query('INSERT INTO receipts VALUES (?,?,?,?,?,?,?)', await hash(receipt), flow.state,
          flow.destination, flow.proof, flow.session, owner, now + 90_000).run();
        params.delete('error');
        params.set('code', receipt);
      }
    }
    // Never forward Google's authorization code or tokens. The browser removes this fragment immediately.
    target.hash = params.toString();
    return new Response(null, { status: 303, headers: { ...headers, location: target.href } });
  }
  if (request.method !== 'POST' || request.headers.has('origin') || request.headers.has('sec-fetch-site')
    || request.headers.get('content-type') !== 'application/json' || url.search) return fail(404, 'unknown_route');
  const data = await bodyOf(request);
  if (!data) return fail(400, 'invalid_request');
  const action = /^\/v1\/circuit\/account\/((?:office-)?google-(?:available|start|finish)|session|logout)$/.exec(url.pathname)?.[1];
  const provision = url.pathname === '/v1/offices/provision';
  if (!provision && !action) return fail(404, 'unknown_route');
  const office = action?.startsWith('office-');
  let session = '', owner;
  if (office || provision || action === 'session' || action === 'logout') {
    const token = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.headers.get('authorization'))?.[1];
    if (!token) return fail(401, 'invalid_credential');
    session = await hash(token);
    owner = (await query('SELECT owner FROM sessions WHERE digest=? AND expires>?', session, now).first())?.owner;
    if (!owner || !JSON.parse(env.OWNERS).includes(owner)) return fail(401, 'invalid_credential');
  }
  if (action === 'session') return json({ state: 'signed_in', profile: profile(owner), officeShared: false });
  if (action === 'logout') {
    await query('DELETE FROM sessions WHERE digest=?', session).run();
    return json({ state: 'signed_out' });
  }
  if (provision) {
    if (Object.keys(data).length !== 1 || typeof data.device !== 'string' || !/^[a-f0-9]{48}$/.test(data.device)) {
      return fail(400, 'invalid_device');
    }
    const device = await hash(data.device);
    const slots = JSON.parse(env.TUNNELS);
    let entry = await query('SELECT host,owner FROM offices WHERE device=?', device).first();
    for (const host of Object.keys(slots)) {
      if (entry) break;
      // Concurrent activations race on the unique host and device constraints, never on a shared credential.
      await query('INSERT OR IGNORE INTO offices SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM offices WHERE owner=?)<3',
        host, device, owner, now, owner).run();
      entry = await query('SELECT host,owner FROM offices WHERE device=?', device).first();
    }
    if (!entry) return fail(429, 'office_limit');
    if (entry.owner !== owner) return fail(403, 'not_owner');
    if (!Object.hasOwn(slots, entry.host)) return fail(409, 'office_retired');
    return json({ host: entry.host, token: slots[entry.host] });
  }
  const redirect = data.redirect;
  let allowed = local(redirect);
  if (office) {
    const host = typeof redirect === 'string' && Object.keys(JSON.parse(env.TUNNELS)).find(h => redirect === 'https://' + h + callback);
    allowed = Boolean(host && await query('SELECT host FROM offices WHERE host=? AND owner=?', host, owner).first());
  }
  if (action.endsWith('-available')) return json({ state: 'google_available', enabled: allowed, googleOnly: true });
  if (!allowed) return invalid();
  if (action.endsWith('-start')) {
    if (!valid(data.flowProof)) return invalid();
    const state = random(), verifier = random();
    const results = await db.batch([
      query('DELETE FROM flows WHERE expires<=?', now),
      query('DELETE FROM receipts WHERE expires<=?', now),
      query('DELETE FROM sessions WHERE expires<=?', now),
      query('INSERT INTO flows SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM flows)<256',
        await hash(state), redirect, data.flowProof, session, verifier, now + 300_000),
    ]);
    if (!results[3].meta.changes) return fail(429, 'busy');
    const params = new URLSearchParams({ client_id: env.CLIENT_ID, redirect_uri: env.ORIGIN + callback,
      response_type: 'code', scope: 'openid email', state, code_challenge_method: 'S256',
      code_challenge: await hash(verifier), prompt: 'select_account' });
    return json({ state: 'google_started', url: 'https://accounts.google.com/o/oauth2/v2/auth?' + params });
  }
  if (!valid(data.state) || !valid(data.code) || !valid(data.flowSecret)) return invalid();
  const result = await query('DELETE FROM receipts WHERE digest=? AND state=? AND destination=? AND proof=? AND session=? AND expires>? RETURNING owner',
    await hash(data.code), await hash(data.state), redirect, await hash(data.flowSecret), session, now).first();
  if (!result || !JSON.parse(env.OWNERS).includes(result.owner)) return invalid();
  if (office) return owner === result.owner ? json({ state: 'office_verified' }) : fail(403, 'not_office_owner');
  const token = random();
  await query('INSERT INTO sessions VALUES (?,?,?)', await hash(token), result.owner, now + 30 * 86400_000).run();
  return json({ state: 'signed_in', profile: profile(result.owner), token, officeShared: false });
}

export function authority(fetcher) {
  return { async fetch(request, env) {
    try { return await handle(request, env, fetcher); }
    catch { return fail(503, 'authority_unavailable'); }
  } };
}

export default authority((url, options) => fetch(url, options));
