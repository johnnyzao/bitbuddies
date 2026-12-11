/* Start behind a TLS proxy. OAuth issuance is delegated to the configured provider. */
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { createRemoteJWKSet, customFetch, jwtVerify } from 'jose';
import { DotPairingStore, DotRelayError } from './dot-pairing-store.mjs';

const SCOPE = 'bitbuddies:dot';
const MAX_BODY = 40 * 1024;
const PROTOCOLS = new Set(['2025-03-26', '2025-06-18', '2025-11-25']);
const token = req => /^Bearer ([!-~]{1,8192})$/.exec(req.headers.authorization ?? '')?.[1];
const exactFields = (value, names) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).sort().join(',') === names.split(' ').filter(Boolean).sort().join(',');

const schema = properties => ({ type: 'object', additionalProperties: false, properties, required: Object.keys(properties) });
const str = maxLength => ({ type: 'string', minLength: 1, maxLength });
const auth = [{ type: 'oauth2', scopes: [SCOPE] }];
const tools = [
  ['pair_office', 'Pair a BitBuddies office', 'Use the code the person provides from their BitBuddies office. Return the fingerprint and ask them to confirm on that computer. Never guess a code.', schema({ code: { type: 'string', pattern: '^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$' } }), false],
  ['list_projects', 'List shared BitBuddies projects', 'List only the projects shared by the connected office. Use the project identifier returned here when delegating.', schema({}), true],
  ['delegate_to_codex', 'Delegate a task to local Codex', 'Start a fresh local Codex session in a project from list_projects. Use the same operation identifier for a retry of the same request. The project remains subject to local permissions. This does not bypass any approval.', schema({ operation: str(100), project: str(100), task: str(8000) }), false],
  ['get_delegation', 'Read a BitBuddies delegation', 'Check the state and saved result of one of this account’s requests. If the office interrupted it, explain what happened and ask the person before starting a new operation. Never repeat an interrupted request automatically.', schema({ requestId: str(28) }), true],
].map(([name, title, description, inputSchema, readOnlyHint]) => ({ name, title, description, inputSchema, securitySchemes: auth,
  annotations: { readOnlyHint, destructiveHint: name === 'delegate_to_codex', idempotentHint: name !== 'pair_office', openWorldHint: false }, _meta: { securitySchemes: auth } }));

function httpsUrl(value, label) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) throw new Error(`Invalid ${label} URL`);
  return url;
}

function json(res, status, value, headers = {}) {
  const data = value === undefined ? undefined : JSON.stringify(value);
  res.writeHead(status, { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
    ...(data ? { 'content-type': 'application/json; charset=utf-8' } : {}), ...headers });
  res.end(data);
}

function body(req) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) throw new DotRelayError(415, 'Use application/json.');
  return new Promise((resolve, reject) => {
    let bytes = 0, exceeded = false;
    const chunks = [];
    req.on('aborted', () => reject(new DotRelayError(400, 'Request interrupted.')));
    req.on('error', reject);
    req.on('data', chunk => {
      bytes += chunk.length;
      if (bytes <= MAX_BODY) chunks.push(chunk);
      else if (!exceeded) { exceeded = true; reject(new DotRelayError(413, 'Request too large.')); }
    });
    req.on('end', () => {
      if (exceeded) return;
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new DotRelayError(400, 'Invalid JSON.')); }
    });
  });
}

const response = (res, id, result) => json(res, 200, { jsonrpc: '2.0', id, result });
const rpcError = (res, id, code, message) => json(res, 200, { jsonrpc: '2.0', id, error: { code, message } });
const content = value => ({ structuredContent: value, content: [{ type: 'text', text: JSON.stringify(value) }] });

export function createDotRelay({ resource, issuer, keys, store, domainChallenge }) {
  const publicUrl = httpsUrl(resource, 'MCP resource');
  httpsUrl(issuer, 'OAuth issuer');
  if (publicUrl.pathname !== '/mcp') throw new Error('The MCP resource must end in /mcp');
  if (domainChallenge && !/^[\x21-\x7e]{1,2048}$/.test(domainChallenge)) throw new Error('Invalid public domain challenge');
  const metadata = `${publicUrl.origin}/.well-known/oauth-protected-resource/mcp`;
  const challenge = `Bearer resource_metadata="${metadata}", scope="${SCOPE}"`;
  const claimsFor = async req => {
    const supplied = token(req);
    if (!supplied) return;
    try {
      const { payload } = await jwtVerify(supplied, keys, { issuer, audience: resource, typ: 'at+jwt',
        algorithms: ['RS256', 'ES256'], requiredClaims: ['sub', 'exp', 'iat'], maxTokenAge: '1 hour' });
      if (typeof payload.sub === 'string' && payload.sub.length <= 256 && payload.sub.length > 0 && !payload.sub.includes('\0') &&
          typeof payload.scope === 'string' && payload.scope.split(/\s+/).includes(SCOPE)) return issuer + '\0' + payload.sub;
    } catch { /* Invalid, expired or unavailable credentials never fall back to another account. */ }
  };

  async function mcp(req, res, msg) {
    const id = typeof msg?.id === 'string' || typeof msg?.id === 'number' ? msg.id : null;
    if (msg?.jsonrpc !== '2.0' || typeof msg.method !== 'string') return rpcError(res, id, -32600, 'Invalid request');
    if (msg.method.startsWith('notifications/') && id === null) return json(res, 202);
    if (id === null) return rpcError(res, null, -32600, 'Missing id');
    if (msg.method === 'initialize') return response(res, id, { protocolVersion: PROTOCOLS.has(msg.params?.protocolVersion) ? msg.params.protocolVersion : '2025-11-25',
      capabilities: { tools: {} }, serverInfo: { name: 'bitbuddies', version: '1.0.0' } });
    if (msg.method === 'ping') return response(res, id, {});
    if (msg.method === 'tools/list') return response(res, id, { tools });
    if (msg.method !== 'tools/call') return rpcError(res, id, -32601, 'Unknown method');
    const { name, arguments: args } = msg.params ?? {};
    const tool = tools.find(t => t.name === name);
    if (!tool || !exactFields(args ?? {}, tool.inputSchema.required.join(' '))) return rpcError(res, id, -32602, 'Invalid tool arguments');
    const owner = await claimsFor(req);
    if (!owner) return response(res, id, { isError: true, content: [{ type: 'text', text: 'Connect your BitBuddies account in ChatGPT.' }],
      _meta: { 'mcp/www_authenticate': [challenge] } });
    try {
      const output = name === 'pair_office' ? store.claim(owner, args.code)
        : name === 'list_projects' ? store.catalog(owner)
        : name === 'delegate_to_codex' ? store.delegate(owner, args) : store.result(owner, args.requestId);
      return response(res, id, content(output));
    } catch (e) {
      if (!(e instanceof DotRelayError)) throw e;
      return response(res, id, { isError: true, content: [{ type: 'text', text: e.message }] });
    }
  }

  return createServer({ headersTimeout: 8000, requestTimeout: 12_000, maxHeaderSize: 12_288 }, async (req, res) => {
    try {
      const route = req.url;
      if (req.method === 'GET' && ["/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-protected-resource"].includes(route)) {
        return json(res, 200, { resource, authorization_servers: [issuer], scopes_supported: [SCOPE], bearer_methods_supported: ['header'] });
      }
      if (req.method === 'GET' && route === '/.well-known/openai-apps-challenge' && domainChallenge) {
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
        return res.end(domainChallenge);
      }
      if (req.method === 'GET' && route === '/health') return json(res, 200, { ok: true });
      if (req.method === 'GET' && route === '/mcp') return json(res, 405, { error: 'POST only' }, { allow: 'POST' });
      if (req.method !== 'POST') return json(res, 404, { error: 'Unknown route.' });
      const office = {
        '/office/pair/open': ['', () => store.open()],
        '/office/pair/poll': ['', key => store.pollPairing(key)],
        '/office/pair/confirm': ['fingerprint', (key, b) => store.approve(key, b.fingerprint)],
        '/office/pair/revoke': ['', key => store.revoke(key)],
        '/office/work/poll': ['projects', (key, b) => store.pollWork(key, b.projects)],
        '/office/work/report': ['requestId update', (key, b) => store.report(key, b.requestId, b.update)],
      }[route];
      if (!office && route !== '/mcp') return json(res, 404, { error: 'Unknown route.' });
      const input = await body(req);
      if (route === '/mcp') return await mcp(req, res, input);
      if (!exactFields(input, office[0])) return json(res, 400, { error: 'Invalid body.' });
      return json(res, 200, office[1](token(req), input));
    } catch (e) {
      if (!res.headersSent) json(res, e instanceof DotRelayError ? e.status : 500,
        { error: e instanceof DotRelayError ? e.message : 'Relay not available.' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  if (!env.BITBUDDIES_DOT_DATABASE) throw new Error('Set BITBUDDIES_DOT_DATABASE to a private, persistent path');
  process.umask(0o077);
  const jwks = httpsUrl(env.BITBUDDIES_DOT_OAUTH_JWKS, 'JWKS');
  const keys = createRemoteJWKSet(jwks, { timeoutDuration: 4000, [customFetch]: (url, opts) => fetch(url, { ...opts, redirect: 'error' }) });
  const store = new DotPairingStore(env.BITBUDDIES_DOT_DATABASE);
  const server = createDotRelay({ resource: env.BITBUDDIES_DOT_RESOURCE, issuer: env.BITBUDDIES_DOT_OAUTH_ISSUER, keys, store,
    domainChallenge: env.BITBUDDIES_DOT_OPENAI_CHALLENGE });
  const sweep = setInterval(() => store.prune(), 60_000).unref();
  server.listen(Number(env.BITBUDDIES_DOT_RELAY_PORT || 8549), env.BITBUDDIES_DOT_RELAY_BIND || '127.0.0.1');
  for (const sig of ['SIGINT', 'SIGTERM']) process.once(sig, () => server.close(() => { clearInterval(sweep); store.close(); }));
}
