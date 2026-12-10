import { createHmac } from 'node:crypto';
import { readFile, readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildPlant, executorBinding } from './executor-plant.mjs';

const read = promisify(readFile);
const PREVIEW = /^p([1-9][0-9]{3,4})--(.+)$/;
const OFFICE_OR_EXECUTOR = /^[a-z0-9](?:[a-z0-9-]{0,62})(?:\.[a-z0-9][a-z0-9-]{0,62})+$/;
const TOKEN = /^[a-f0-9]{64}$/;
const RESTRICTED = /^\/(?:api\/(?:host(?:\/|$)|codex\/(?:events|bridge)(?:\/|$)|mod\/inbox(?:\/|$)|antigravity\/inbox\/?$|permissions\/?$)|dot(?:\/|$))/;
const ACCEPTED_HEADERS = [
  'accept', 'accept-encoding', 'accept-language', 'content-type', 'content-length',
  'if-match', 'if-none-match', 'if-modified-since', 'last-event-id', 'origin', 'range',
  'sec-fetch-dest', 'sec-fetch-mode', 'sec-fetch-site', 'sec-fetch-user',
];
const WS_HEADERS = ['sec-websocket-extensions', 'sec-websocket-key', 'sec-websocket-protocol', 'sec-websocket-version'];
const HOP = new Set(['connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade']);

function localOrTls(url, allowHttp) {
  if (url.username || url.password || url.search || url.hash) throw new Error('Unsupported gateway URL');
  if (url.protocol === 'https:') return;
  const loopback = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) || url.hostname.endsWith('.localhost');
  if (url.protocol !== 'http:' || !allowHttp || !loopback) throw new Error('SSO login requires HTTPS');
}

export function configFrom(input, directory = '.') {
  const lab = input.lab === true;
  const tls = input.tls && {
    cert: resolve(directory, input.tls.cert),
    key: resolve(directory, input.tls.key),
  };
  const bind = input.bind ?? '127.0.0.1';
  if (!tls && (!lab || bind !== '127.0.0.1')) throw new Error('Plain HTTP is only supported for the loopback lab');
  const port = input.port ?? (tls ? 443 : 4580);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid gateway port');
  const visiblePort = input.publicPort ?? port;
  if (!Number.isInteger(visiblePort) || visiblePort < 1 || visiblePort > 65535) throw new Error('Invalid public port');
  const scheme = tls ? 'https:' : 'http:';
  const suffix = visiblePort === (tls ? 443 : 80) ? '' : ':' + visiblePort;
  const auth = new URL(input.auth);
  const login = new URL(input.login);
  localOrTls(login, lab);
  // The verifier runs behind the gateway. Never accept a verifier picked by the request.
  if (!['http:', 'https:'].includes(auth.protocol) || auth.username || auth.password || auth.hash
    || auth.pathname !== '/oauth2/auth' || auth.search || login.pathname !== '/oauth2/start') {
    throw new Error('Invalid OAuth2 Proxy endpoints');
  }
  const cookie = input.cookie ?? '__Secure-bitbuddies_sso';
  if (!/^(?:__Secure-)?[a-zA-Z0-9_-]+$/.test(cookie) || (!lab && !cookie.startsWith('__Secure-'))) {
    throw new Error('Invalid SSO cookie name');
  }
  if (!Array.isArray(input.executors)) throw new Error('Missing personal office registry');
  const executors = new Map();
  const locations = new Set();
  const keyFiles = new Set();
  for (const item of input.executors) {
    const { host, owner, name } = item;
    if (typeof host !== 'string' || !OFFICE_OR_EXECUTOR.test(host) || PREVIEW.test(host)
      || (lab && !tls && !host.endsWith('.localhost')) || host.split('.')[0].length > 56
      || typeof owner !== 'string' || !owner || typeof name !== 'string' || !name.trim() || name.length > 80) {
      throw new Error('Invalid personal office entry');
    }
    const http = new URL(item.http);
    if (http.protocol !== 'http:' || http.username || http.password || http.pathname !== '/'
      || http.search || http.hash || !http.port) throw new Error('Office ingress must be an explicit private HTTP endpoint');
    // Consecutive loopback ports for a reverse tunnel can map the preview range on its worker.
    const previewFirst = item.previewFirst ?? 4800;
    const previewCount = item.previewCount ?? 50;
    const previewBase = item.previewBase ?? previewFirst;
    if (!Number.isInteger(previewCount) || previewCount < 1 || previewCount > 50
      || ![previewFirst, previewBase].every(port => Number.isInteger(port) && port >= 1024 && port + previewCount <= 65536)) {
      throw new Error('Invalid preview port base');
    }
    const keyFile = resolve(directory, item.keyFile);
    if (executors.has(host) || locations.has(http.origin) || keyFiles.has(keyFile)) throw new Error('Each office ingress needs a distinct endpoint and key');
    locations.add(http.origin);
    keyFiles.add(keyFile);
    executors.set(host, { host, authority: host + suffix, origin: scheme + '//' + host + suffix, owner, name, keyFile, http, previewFirst, previewCount, previewBase });
  }
  return { lab, bind, port, tls, auth, login, cookie, suffix, executors };
}

function cookieParts(header) {
  return (header ?? '').split(';').map(part => part.trim()).filter(part => /^[\w!#$%&'*+.^`|~-]+=[^\x00-\x20;,]+$/.test(part));
}

function ssoCookie(header, base) {
  const keys = new Map();
  for (const pair of cookieParts(header)) {
    const name = pair.slice(0, pair.indexOf('='));
    if (name !== base && !(name.startsWith(base + '_') && /^\d{1,2}$/.test(name.slice(base.length + 1)))) continue;
    // Ambiguous duplicate cookies are never a browser proof.
    if (keys.has(name)) return '';
    keys.set(name, pair);
  }
  return keys.has(base) ? [...keys.entries()].sort().map(([, value]) => value).join('; ') : '';
}

async function authenticate(req, config) {
  const cookie = ssoCookie(req.headers.cookie, config.cookie);
  if (!cookie) return null;
  const response = await fetch(config.auth, {
    headers: { cookie, accept: 'application/json' },
    redirect: 'manual',
    signal: AbortSignal.timeout(3000),
  });
  await response.body?.cancel();
  if (response.status === 401 || response.status === 403) return null;
  if (response.status !== 202) throw new Error('Unexpected SSO status');
  const owner = response.headers.get('x-auth-request-user');
  if (!owner || owner.length > 255 || owner.includes(',')) throw new Error('SSO did not return a subject');
  return { owner, cookie };
}

function reply(res, status, text, headers = {}) {
  res.writeHead(status, { 'cache-control': 'no-store', 'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff', ...headers });
  res.end(text);
}

function select(req, config) {
  const original = req.headers.host ?? '';
  const host = config.suffix ? original.endsWith(config.suffix) && original.slice(0, -config.suffix.length) : original;
  if (!host) return undefined;
  const match = PREVIEW.exec(host);
  const executor = config.executors.get(match?.[2] ?? host);
  if (!executor) return undefined;
  const preview = match && Number(match[1]);
  if (preview && (preview < executor.previewFirst || preview >= executor.previewFirst + executor.previewCount)) return undefined;
  return { executor, preview };
}

function inbound(req, target, key, session, preview, upgrade) {
  const headers = { host: req.headers.host, 'x-bitbuddies-office-key': key,
    'x-bitbuddies-browser-proof': createHmac('sha256', key)
      .update(session.owner + '\0' + session.cookie).digest('hex') };
  if (!preview) headers['x-bitbuddies-executor-name'] = encodeURIComponent(target.name);
  for (const name of upgrade ? [...ACCEPTED_HEADERS, ...WS_HEADERS] : ACCEPTED_HEADERS) {
    if (req.headers[name] !== undefined) headers[name] = req.headers[name];
  }
  if (preview) {
    // The preview gets none of the SSO cookies, even after its own authentication.
    const previewCookies = cookieParts(req.headers.cookie).filter(pair => pair.startsWith('bitbuddies_preview_' + preview + '='));
    if (previewCookies.length === 1) headers.cookie = previewCookies[0];
  }
  if (upgrade) {
    headers.connection = 'Upgrade';
    headers.upgrade = 'websocket';
  }
  return {
    hostname: target.http.hostname,
    port: preview ? target.previewBase + preview - target.previewFirst : target.http.port,
    // Rust can release and reassign a preview port while an accepted socket still
    // belongs to the old preview. Do not reuse those upstream HTTP connections.
    ...(preview && { agent: false }),
    method: req.method,
    path: req.url,
    headers,
  };
}

function proxy(req, res, options, preview) {
  const outgoing = http.request(options, upstream => {
    const nominated = (upstream.headers.connection ?? '').split(',').map(value => value.trim().toLowerCase());
    const headers = Object.fromEntries(Object.entries(upstream.headers)
      .filter(([name]) => !HOP.has(name) && !nominated.includes(name) && !['set-cookie', 'clear-site-data'].includes(name)));
    if (preview) {
      const cookies = (upstream.headers['set-cookie'] ?? []).filter(value =>
        value.startsWith('bitbuddies_preview_' + preview + '=') && !/;\s*domain\s*=/i.test(value));
      if (cookies.length) headers['set-cookie'] = cookies;
    }
    if (upstream.headers['content-type']?.startsWith('text/event-stream')) headers['x-accel-buffering'] = 'no';
    res.writeHead(upstream.statusCode, headers);
    upstream.on('error', () => res.destroy());
    upstream.pipe(res);
    res.on('close', () => upstream.destroy());
  });
  const initial = setTimeout(() => outgoing.destroy(), 20_000);
  outgoing.once('response', () => clearTimeout(initial));
  outgoing.once('error', () => {
    clearTimeout(initial);
    if (!res.headersSent) reply(res, 503, 'This executor is offline. Nothing was sent to another machine.');
    else res.destroy();
  });
  res.on('close', () => outgoing.destroy());
  req.on('error', () => outgoing.destroy());
  req.pipe(outgoing);
}

function upgrade(req, socket, head, options) {
  const stop = () => socket.destroy();
  const pending = http.request(options);
  pending.setTimeout(5000, () => pending.destroy());
  socket.on('error', () => pending.destroy());
  socket.on('close', () => pending.destroy());
  pending.on('error', stop);
  pending.on('response', response => {
    if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
    } else stop();
    response.destroy();
  });
  pending.on('upgrade', (res, peer, leftover) => {
    if (res.statusCode !== 101 || res.headers.upgrade?.toLowerCase() !== 'websocket') {
      peer.destroy();
      return stop();
    }
    peer.setTimeout(0);
    const headers = ['upgrade', 'connection', 'sec-websocket-accept', 'sec-websocket-protocol', 'sec-websocket-extensions']
      .filter(name => typeof res.headers[name] === 'string').map(name => name + ': ' + res.headers[name]);
    socket.write('HTTP/1.1 101 Switching Protocols\r\n' + headers.join('\r\n') + '\r\n\r\n');
    if (head.length) peer.write(head);
    if (leftover.length) socket.write(leftover);
    peer.on('error', stop);
    peer.on('close', stop);
    socket.on('close', () => peer.destroy());
    peer.pipe(socket).pipe(peer);
  });
  pending.end();
}

async function ready(entry) {
  try {
    const key = (await read(entry.keyFile, 'utf8')).trim();
    if (!TOKEN.test(key)) return false;
    return await new Promise(resolve => {
      const request = http.get(new URL('/api/health', entry.http), {
        headers: { host: entry.authority, 'x-bitbuddies-office-key': key, 'x-bitbuddies-browser-proof': '0'.repeat(64) },
        signal: AbortSignal.timeout(1200),
      }, response => {
        response.resume();
        resolve(response.statusCode === 200);
      });
      request.on('error', () => resolve(false));
    });
  } catch {
    return false;
  }
}

export function createGateway(config) {
  const active = new Map();
  const registered = entry => config.executors.get(entry.host) === entry;
  const sameEntry = (a, b) => a && Object.keys(b).every(key => String(a[key]) === String(b[key]));
  const track = (entry, response, tunnel) => {
    let streams = active.get(entry);
    if (!streams) active.set(entry, streams = new Set());
    const stream = response ?? tunnel.socket;
    streams.add(stream);
    stream.once('close', () => {
      streams.delete(stream);
      if (!streams.size && active.get(entry) === streams) active.delete(entry);
    });
  };
  const handle = async (req, res, tunnel) => {
    const forbid = (status, message, headers) => res ? reply(res, status, message, headers) : tunnel.socket.destroy();
    if (!req.url?.startsWith('/') || req.url.startsWith('//') || req.url.includes('\\')) return forbid(400, 'Invalid request');
    const selected = select(req, config);
    if (!selected) return forbid(421, 'Office not configured');
    const { executor, preview } = selected;
    let parsed, route;
    try {
      parsed = new URL(req.url, executor.origin);
      if (/%00/i.test(parsed.pathname)) return forbid(400, 'Invalid path');
      route = decodeURIComponent(parsed.pathname);
    } catch { return forbid(400, 'Invalid path'); }
    try {
      const session = await authenticate(req, config);
      if (!registered(executor)) return forbid(421, 'Office not configured');
      if (!session) {
        if (res && !preview && req.method === 'GET' && (req.headers['sec-fetch-dest'] === 'document'
          || parsed.pathname === '/login')) {
          const login = new URL(config.login);
          login.searchParams.set('rd', executor.origin + (parsed.pathname === '/login' ? '/' : req.url));
          return forbid(303, 'Sign in to your office.', { location: login.href });
        }
        return forbid(401, 'Sign in to your office.');
      }
      if (session.owner !== executor.owner) return forbid(403, 'This executor belongs to another person.');
      if (!preview && res && req.method === 'POST' && parsed.pathname === '/api/remote/logout') {
        if (req.headers.origin !== executor.origin || req.headers['sec-fetch-site'] !== 'same-origin') {
          return forbid(403, 'Use the office origin.');
        }
        return reply(res, 200, '{"signOut":"/office-sign-out"}', { 'content-type': 'application/json' });
      }
      if (!preview && res && req.method === 'GET' && parsed.pathname === '/office-sign-out') {
        const out = new URL('/oauth2/sign_out', config.login);
        return reply(res, 303, 'Signing out.', { location: out.href });
      }
      if (!preview && parsed.pathname === '/api/office-executors' && req.method === 'GET' && res) {
        if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') return forbid(403, 'Use the office origin.');
        const catalog = config.executors;
        const owned = [...catalog.values()].filter(entry => entry.owner === session.owner);
        const rows = await Promise.all(owned.map(async entry => ({
          name: entry.name, url: entry.origin, current: entry === executor, online: await ready(entry),
        })));
        if (config.executors !== catalog) return forbid(503, 'The office registry changed. Try again.');
        return reply(res, 200, JSON.stringify({ executors: rows }), { 'content-type': 'application/json' });
      }
      if (!preview && route === '/api/office-plant' && res) {
        if (req.method !== 'GET') return forbid(405, 'Method not allowed.', { allow: 'GET' });
        if ((req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
          || (req.headers.origin && req.headers.origin !== executor.origin)) return forbid(403, 'Use the office origin.');
        const catalog = config.executors;
        const machines = await buildPlant(catalog, executor, session);
        if (config.executors !== catalog) return forbid(503, 'The office registry changed. Try again.');
        return reply(res, 200, JSON.stringify({ machines }), { 'content-type': 'application/json' });
      }
      if (!preview && RESTRICTED.test(route)) return forbid(403, 'Host-only route.');
      if (tunnel && (!preview || req.headers.upgrade?.toLowerCase() !== 'websocket'
        || req.headers.origin !== (config.tls ? 'https://' : 'http://') + req.headers.host)) {
        return forbid(403, 'Upgrade not allowed.');
      }
      const key = (await read(executor.keyFile, 'utf8')).trim();
      if (!registered(executor)) return forbid(421, 'Office not configured');
      if (!TOKEN.test(key)) return forbid(503, 'Executor key unavailable.');
      if (!preview && res && route === '/' && parsed.searchParams.has('executor-action')
        && (parsed.searchParams.getAll('executor-binding').length !== 1
          || parsed.searchParams.get('executor-binding') !== executorBinding(executor, key))) {
        return forbid(409, 'This link belongs to a different executor registration. Open the session again from your office.');
      }
      const options = inbound(req, executor, key, session, preview, Boolean(tunnel));
      track(executor, res, tunnel);
      return tunnel ? upgrade(req, tunnel.socket, tunnel.head, options) : proxy(req, res, options, preview);
    } catch {
      return forbid(503, 'The office or sign-in service is unavailable.');
    }
  };
  const server = config.tls ? https.createServer({
    cert: readFileSync(config.tls.cert), key: readFileSync(config.tls.key),
  }) : http.createServer();
  server.on('request', (req, res) => void handle(req, res));
  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy());
    void handle(req, null, { socket, head });
  });
  server.replaceExecutors = executors => {
    const next = new Map();
    for (const [host, entry] of executors) {
      const previous = config.executors.get(host);
      next.set(host, sameEntry(previous, entry) ? previous : entry);
    }
    if (next.size === config.executors.size && [...next.values()].every(registered)) return;
    config = { ...config, executors: next };
    for (const [entry, streams] of active) {
      if (registered(entry)) continue;
      active.delete(entry);
      for (const stream of streams) stream.destroy();
    }
  };
  return server;
}

export function watchGatewayRegistry(server, file, initial, initialSource, { interval = 1500, report = console.error } = {}) {
  const infrastructure = ({ executors: _, ...rest }) => JSON.stringify(rest);
  const baseline = infrastructure(initial);
  let latest = initialSource;
  let reading = false;
  let stopped = false;
  let readFailed = false;
  const timer = setInterval(async () => {
    if (reading) return;
    reading = true;
    try {
      const source = await read(file, 'utf8');
      if (stopped || source === latest) return;
      latest = source;
      const next = configFrom(JSON.parse(source), dirname(file));
      if (infrastructure(next) !== baseline) {
        return report('Office registry change ignored: restart the gateway to change infrastructure settings.');
      }
      server.replaceExecutors(next.executors);
      readFailed = false;
    } catch {
      if (!stopped && !readFailed) report('Office registry change ignored: the new configuration could not be read or validated.');
      readFailed = true;
    } finally { reading = false; }
  }, interval);
  timer.unref();
  server.once('close', () => { stopped = true; clearInterval(timer); });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = resolve(process.argv[2] ?? 'hosting/gateway.json');
  const source = await read(file, 'utf8');
  const config = configFrom(JSON.parse(source), dirname(file));
  const gateway = createGateway(config);
  watchGatewayRegistry(gateway, file, config, source);
  gateway.listen(config.port, config.bind, () => console.log('BitBuddies personal office gateway is listening.'));
}
