import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAccounts } from './accounts.mjs';
import { circuitGoogle } from './google.mjs';
import { parseFrame } from './service.mjs';
import { createStreetRelay } from './street-relay.mjs';
import { createCircuitWorld } from './world.mjs';

const scene = fileURLToPath(new URL('./scene/', import.meta.url));
const invitePattern = /^[A-Za-z0-9_-]{32}$/;
const userPattern = /^u-[a-f0-9]{20}$/;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const titleValid = value => typeof value === 'string' && value === value.trim() &&
  value.length <= 120 && [...value].length >= 2 && [...value].length <= 60 && !/\p{C}/u.test(value);
const invite = () => randomBytes(24).toString('base64url');
const types = { js: 'text/javascript', css: 'text/css', png: 'image/png', ttf: 'font/ttf', txt: 'text/plain' };
const informationPages = new Map([
  ['/sobre/', 'hub/about.html'], ['/privacidade/', 'hub/privacy.html'], ['/termos/', 'hub/terms.html'],
]);
const maxStreets = 1000;
const maxAccounts = 10000;
const sessionAge = 30 * 24 * 60 * 60;

function readStreets(path) {
  let state;
  try { state = JSON.parse(readFileSync(path, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return new Map(); throw error; }
  if (state?.v !== 1 || !Array.isArray(state.streets) || state.streets.length > maxStreets) {
    throw new Error('Invalid Circuit hosting state');
  }
  const owners = new Map(), ids = new Set(), links = new Set();
  for (const row of state.streets) {
    if (!row || !userPattern.test(row.owner) || !invitePattern.test(row.id) || !titleValid(row.name) ||
        !(row.invite === null || invitePattern.test(row.invite)) || owners.has(row.owner) ||
        ids.has(row.id) || (row.invite && links.has(row.invite))) throw new Error('Invalid Circuit street record');
    owners.set(row.owner, row);
    ids.add(row.id);
    if (row.invite) links.add(row.invite);
  }
  return owners;
}

function saveStreets(path, rows) {
  const tmp = path + '.' + invite() + '.tmp';
  try {
    writeFileSync(tmp, JSON.stringify({ v: 1, streets: [...rows.values()] }), { flag: 'wx', mode: 0o600, flush: true });
    renameSync(tmp, path);
  } catch (error) {
    try { unlinkSync(tmp); } catch { /* No partial state to remove. */ }
    throw error;
  }
}

function sameOrigin(raw) {
  const origin = new URL(raw);
  if (origin.origin !== raw || !(origin.protocol === 'https:' ||
      (origin.protocol === 'http:' && origin.hostname === '127.0.0.1' && origin.port))) {
    throw new Error('Use an exact HTTPS Circuit origin, or an explicit loopback origin for development');
  }
  return origin;
}

async function bodyOf(request, limit) {
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return { status: 415 };
  }
  if (Number(request.headers['content-length']) > limit) return { status: 413 };
  let size = 0;
  const buffers = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) return { status: 413 };
    buffers.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(buffers).toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) return { body };
  } catch { /* Invalid JSON. */ }
  return { status: 400 };
}

const exact = (input, ...fields) => Object.keys(input).length === fields.length &&
  fields.every(key => Object.hasOwn(input, key));

export function createCircuitWebHost({ dataDir, origin, google, localTest = false, now = Date.now, relayOptions,
  worldEnabled = false, worldClock }) {
  const fixed = origin ? sameOrigin(origin) : null;
  if (!fixed && !localTest) throw new Error('Configure BITBUDDIES_CIRCUIT_HUB_ORIGIN');
  if (typeof google?.allows !== 'function' || (fixed && !google.allows(fixed.origin + '/circuit/google/'))) {
    throw new Error('Configure Google sign-in for the exact Circuit origin');
  }
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const registry = join(dataDir, 'streets.json');
  let streets = readStreets(registry);
  const accounts = createAccounts({ path: join(dataDir, 'accounts.json'), capacity: maxAccounts, google, now });
  const world = worldEnabled ? createCircuitWorld({ dataDir, accounts, clock: worldClock }) : null;
  const relay = createStreetRelay({ now, ...relayOptions });
  const publish = next => { saveStreets(registry, next); streets = next; };
  const redirect = (response, path) => { response.writeHead(303, { Location: path }); response.end(); };
  const json = (response, status, value) => {
    response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    response.end(JSON.stringify(value));
  };
  const error = (response, status, reason) => json(response, status, { error: reason });
  const file = (response, method, name, contentType) => {
    let bytes;
    try { bytes = readFileSync(join(scene, name)); }
    catch (e) { if (e.code === 'ENOENT') return error(response, 404, 'not_found'); throw e; }
    response.writeHead(200, { 'Content-Type': contentType + '; charset=utf-8', 'Content-Length': bytes.length });
    response.end(method === 'HEAD' ? undefined : bytes);
  };
  const active = row => row?.invite && relay.online(row.id);
  const starting = row => row?.invite && relay.starting(row.id);
  const streetFor = code => invitePattern.test(code ?? '') && [...streets.values()].find(row => row.invite === code && active(row));
  const publicStreet = row => row ? { name: row.name, ...(starting(row) && { starting: true }),
    ...(active(row) && { invite: '/i/' + row.invite, play: '/circuit/?street=' + row.invite }) } : null;

  const server = createServer({ headersTimeout: 5000, requestTimeout: 12000, maxHeaderSize: 8192 }, async (request, response) => {
    try {
      const currentOrigin = fixed ?? new URL('http://127.0.0.1:' + server.address().port);
      const secure = currentOrigin.protocol === 'https:';
      const cookieName = secure ? '__Host-circuit_session' : 'circuit_session_dev';
      const cookie = (value, age) => cookieName + '=' + value + '; Path=/; Max-Age=' + age +
        '; HttpOnly; SameSite=Lax' + (secure ? '; Secure' : '');
      response.setHeader('Cache-Control', 'no-store');
      response.setHeader('X-Content-Type-Options', 'nosniff');
      response.setHeader('Referrer-Policy', 'no-referrer');
      response.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
      if (secure) response.setHeader('Strict-Transport-Security', 'max-age=31536000');
      if (request.headers.host !== currentOrigin.host || !/^\/(?!\/)/.test(request.url) || request.url.includes('\\')) {
        return error(response, 421, 'invalid_host');
      }
      const target = new URL(request.url, currentOrigin);
      const path = target.pathname;
      const { method } = request;
      if (world && path === '/api/circuit/world/uplink') {
        if (method !== 'POST' || request.headers.origin || request.headers['sec-fetch-site'] || request.headers.cookie) {
          return error(response, 403, 'worker_only');
        }
        const parsed = await bodyOf(request, 8_192);
        if (!parsed.body) return error(response, parsed.status, 'invalid_request');
        const result = world.device(request.headers.authorization, parsed.body);
        return json(response, result.status, result.body);
      }
      if (path.startsWith('/api/circuit/relay/')) {
        if (method !== 'POST' || request.headers.origin || request.headers['sec-fetch-site'] || request.headers.cookie) {
          return error(response, 403, 'worker_only');
        }
        const parsed = await bodyOf(request, path.endsWith('/poll') ? 96 * 1024 : 1024);
        const { body } = parsed;
        if (!body) return error(response, parsed.status, 'invalid_request');
        const device = relay.authenticated(request.headers.authorization);
        if (!device && path === '/api/circuit/relay/poll' && exact(body, 'hello') && body.hello === true &&
            /^Bearer [A-Za-z0-9_-]{43}$/.test(request.headers.authorization ?? '')) {
          return json(response, 202, { state: 'awaiting_owner' });
        }
        if (!device) return error(response, 401, 'host_inactive');
        if (path === '/api/circuit/relay/close' && exact(body)) {
          relay.close(device);
          return json(response, 200, { ok: true });
        }
        if (path === '/api/circuit/relay/poll' && (exact(body) || (exact(body, 'hello') && body.hello === true) || (exact(body, 'reply') &&
            body.reply && exact(body.reply, 'id', 'snapshot') && typeof body.reply.id === 'string' && invitePattern.test(body.reply.id)))) {
          const abort = new AbortController();
          response.once('close', () => abort.abort());
          const payload = await relay.poll(device, body, abort.signal);
          if (response.destroyed) return;
          return payload ? json(response, 200, payload) : error(response, 410, 'host_inactive');
        }
        return error(response, 400, 'invalid_request');
      }
      const rawCookie = request.headers.cookie?.split(';').map(part => part.trim())
        .filter(part => part.startsWith(cookieName + '=')) ?? [];
      const value = rawCookie.length === 1 ? rawCookie[0].slice(cookieName.length + 1) : '';
      const bearer = tokenPattern.test(value) ? 'Bearer ' + value : undefined;
      if (method === 'GET' || method === 'HEAD') {
        if (path === '/health' && method === 'GET') return json(response, 200, { ok: true, service: 'circuit-web-host' });
        const code = /^\/i\/([A-Za-z0-9_-]{32})$/.exec(path)?.[1];
        if (code && method === 'GET') {
          if (!streetFor(code)) return redirect(response, '/?closed=1');
          return redirect(response, '/?join=' + code);
        }
        if (path === '/' || path === '/circuit/google/') return file(response, method, 'hub/index.html', 'text/html');
        const information = informationPages.get(path);
        if (information) return file(response, method, information, 'text/html');
        if (path === '/circuit/' && (streetFor(target.searchParams.get('street')) ||
            (world && target.search === '?world=1'))) {
          return file(response, method, 'index.html', 'text/html');
        }
        const match = /^\/circuit\/((?:(?:assets|hub)\/)?[a-z0-9-]+\.(js|css|png|ttf|txt))$/.exec(path);
        if (match) return file(response, method, match[1], types[match[2]]);
        return error(response, 404, 'not_found');
      }
      if (method !== 'POST' || (!['/api/circuit/account', '/api/circuit/hosting', '/api/circuit/frame'].includes(path) &&
          !(world && path === '/api/circuit/world'))) {
        return error(response, 404, 'not_found');
      }
      if (request.headers.origin !== currentOrigin.origin ||
          (request.headers['sec-fetch-site'] && request.headers['sec-fetch-site'] !== 'same-origin')) {
        return error(response, 403, 'invalid_origin');
      }
      const parsed = await bodyOf(request, path === '/api/circuit/account' ? 16_384 : 1024);
      if (!parsed.body) {
        if (parsed.status === 413) response.setHeader('Connection', 'close');
        return error(response, parsed.status, 'invalid_request');
      }
      const body = parsed.body;
      if (path === '/api/circuit/account') {
        const { action, ...input } = body;
        const callback = currentOrigin.origin + '/circuit/google/';
        let upstream;
        if (action === 'status' && exact(input)) {
          if (!accounts.authorize(bearer)) return json(response, 200, { state: 'signed_out' });
          upstream = 'session';
        } else if (action === 'google_start' && exact(input, 'flowProof')) {
          upstream = 'google-start'; input.redirect = callback;
        } else if (action === 'google_finish' && exact(input, 'state', 'code', 'flowSecret')) {
          upstream = 'google-finish'; input.redirect = callback;
        } else if (action === 'choose_name' && exact(input, 'ticket', 'name')) {
          upstream = 'choose-name';
        } else if (action === 'save_appearance') {
          upstream = 'save-appearance';
        } else if (action === 'import_appearance') {
          upstream = 'import-appearance';
        } else if (action === 'save_bio') {
          upstream = 'save-bio';
        } else if (action === 'logout' && exact(input)) {
          upstream = 'logout';
        } else return error(response, 400, 'invalid_request');
        const result = await accounts.handle(upstream, input, bearer);
        const { token, ...publicBody } = result.body;
        if (token) response.setHeader('Set-Cookie', cookie(token, sessionAge));
        if (action === 'logout') response.setHeader('Set-Cookie', cookie('', 0));
        return json(response, result.status, publicBody);
      }
      const actor = accounts.authorize(bearer);
      if (!actor) return error(response, 401, 'signed_out');
      if (path === '/api/circuit/world') {
        const result = world.owner(actor, body);
        return json(response, result.status, result.body);
      }
      if (path === '/api/circuit/frame') {
        if (world && target.search === '?world=1') {
          const input = parseFrame(body);
          if (!input || input.interior || (input.command && !['enter', 'leave'].includes(input.command.type))) {
            return error(response, 400, 'invalid_frame');
          }
          const snapshot = world.frame(actor, input);
          return snapshot ? json(response, 200, snapshot) : error(response, 409, 'street_full');
        }
        const row = streetFor(target.searchParams.get('street'));
        if (!row) return error(response, 410, 'street_closed');
        const input = parseFrame(body);
        if (!input || input.command || input.interior) return error(response, 400, 'invalid_frame');
        const profile = { id: actor, name: accounts.name(actor), appearance: accounts.appearance(actor) };
        const abort = new AbortController();
        response.once('close', () => abort.abort());
        const result = await relay.frame(row.id, profile, input, abort.signal);
        if (response.destroyed) return;
        if (result.state === 'ok') return result.snapshot ? json(response, 200, result.snapshot) : error(response, 409, 'street_full');
        if (result.state === 'offline') return error(response, 410, 'street_closed');
        return error(response, 503, 'host_unavailable');
      }
      const row = streets.get(actor);
      if (body.action === 'status' && exact(body, 'action')) return json(response, 200, { street: publicStreet(row), ...(world && { world: true }) });
      if (body.action === 'join' && exact(body, 'action', 'invite')) {
        const other = typeof body.invite === 'string' && streetFor(body.invite);
        return other ? json(response, 200, { street: publicStreet(other) }) : error(response, 410, 'street_closed');
      }
      if (body.action === 'start' && exact(body, 'action', 'name', 'pair') && titleValid(body.name)) {
        if (active(row) || starting(row)) return error(response, 409, 'already_hosting');
        if (!row && streets.size >= maxStreets) return error(response, 409, 'hosting_full');
        const next = { owner: actor, id: row?.id ?? invite(), name: body.name, invite: invite() };
        if (row) relay.stop(row.id);
        if (!relay.attach(body.pair, next.id, () => publish(new Map(streets).set(actor, next)))) {
          return error(response, 409, 'local_host_required');
        }
        return json(response, 200, { street: publicStreet(next) });
      }
      if (body.action === 'stop' && exact(body, 'action')) {
        if (!row?.invite) return error(response, 404, 'not_hosting');
        const next = { ...row, invite: null };
        publish(new Map(streets).set(actor, next));
        relay.stop(row.id);
        return json(response, 200, { street: publicStreet(next) });
      }
      return error(response, 400, 'invalid_request');
    } catch (failure) {
      if (!response.headersSent && !response.destroyed) error(response, 500, 'circuit_unavailable');
      if (process.env.NODE_ENV !== 'test') console.error('Circuit web host request failed:', failure.code ?? failure.name);
    }
  });
  server.stopRelay = () => relay.shutdown();
  return server;
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const origin = sameOrigin(process.env.BITBUDDIES_CIRCUIT_HUB_ORIGIN).origin;
  const google = circuitGoogle({
    clientId: process.env.BITBUDDIES_CIRCUIT_GOOGLE_CLIENT_ID,
    clientSecret: process.env.BITBUDDIES_CIRCUIT_GOOGLE_CLIENT_SECRET,
    origins: origin,
  });
  const dataDir = process.env.BITBUDDIES_CIRCUIT_HOSTING_DATA;
  if (!dataDir) throw new Error('Configure a private BITBUDDIES_CIRCUIT_HOSTING_DATA directory');
  const host = process.env.BITBUDDIES_CIRCUIT_HUB_BIND ?? '127.0.0.1';
  const port = Number(process.env.BITBUDDIES_CIRCUIT_HUB_PORT ?? '5920');
  if (!['0.0.0.0', '127.0.0.1'].includes(host) || !Number.isInteger(port) || port < 1 || port > 65535 ||
      (origin.startsWith('http:') && (host !== '127.0.0.1' || new URL(origin).port !== String(port)))) {
    throw new Error('Invalid Circuit hub bind or port');
  }
  const worldEnabled = process.env.BITBUDDIES_CIRCUIT_WORLD === '1';
  createCircuitWebHost({ dataDir, origin, google, worldEnabled }).listen(port, host, () => {
    console.log('Circuit web host ready at ' + origin);
  });
}
