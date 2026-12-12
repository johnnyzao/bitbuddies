import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, renameSync, statSync, writeFileSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addresses, addressSet, atDoor, initialOffices, levelFor, reachableStep, spawnFor } from './geometry.mjs';
import { protocolVersion } from './protocol.mjs';
import { createAccounts } from './accounts.mjs';
import { circuitMail } from './mail.mjs';
import { circuitGoogle } from './google.mjs';

export const presenceTtl = 2_500;
const officeTtl = 8_000;
const bodyLimit = 1024;
const officeBodyLimit = 96 * 1024;
const officeId = /^[a-z][a-z0-9-]{0,23}$/;
const secret = /^[A-Za-z0-9_-]{43}$/;
const directions = new Set(['up', 'down', 'left', 'right']);
const digest = value => createHash('sha256').update(value).digest('hex');
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, allowed) => Object.keys(value).every(key => allowed.includes(key));

export function parseFrame(value) {
  if (!record(value) || !keys(value, ['v', 'position', 'command', 'interior']) || value.v !== protocolVersion) return null;
  const frame = { v: protocolVersion };
  if (Object.hasOwn(value, 'position')) {
    const p = value.position;
    if (!record(p) || !keys(p, ['x', 'y', 'dir', 'moving']) ||
        !Number.isFinite(p.x) || !Number.isFinite(p.y) || !directions.has(p.dir) || typeof p.moving !== 'boolean') return null;
    frame.position = { x: p.x, y: p.y, dir: p.dir, moving: p.moving };
  }
  if (Object.hasOwn(value, 'interior')) {
    const p = value.interior;
    if (!record(p) || !keys(p, ['x', 'y', 'dir', 'moving']) ||
        !Number.isFinite(p.x) || !Number.isFinite(p.y) ||
        p.x < -2000 || p.x > 10000 || p.y < -2000 || p.y > 10000 ||
        !directions.has(p.dir) || typeof p.moving !== 'boolean') return null;
    frame.interior = { x: p.x, y: p.y, dir: p.dir, moving: p.moving };
  }
  if (Object.hasOwn(value, 'command')) {
    const c = value.command;
    if (!record(c)) return null;
    if (c.type === 'enter' && keys(c, ['type', 'officeId']) && typeof c.officeId === 'string' && officeId.test(c.officeId)) {
      frame.command = { type: c.type, officeId: c.officeId };
    } else if (['leave', 'enter_own', 'return_own'].includes(c.type) && keys(c, ['type'])) {
      frame.command = { type: c.type };
    } else return null;
  }
  return frame;
}

const statuses = new Set(['working', 'waiting', 'idle', 'shell', 'done']);
const agentKinds = new Set(['main', 'sub']);
const providers = new Set(['claude', 'codex', 'antigravity']);
const looks = new Set(['f', 'm']);
const activityKinds = new Set([
  'prompt', 'think', 'respond', 'read', 'search', 'edit', 'write', 'run', 'test', 'git', 'web',
  'browser', 'plan', 'delegate', 'communicate', 'ask', 'mcp', 'skill', 'wait', 'error', 'compact',
  'done', 'other',
]);
const partEnums = {
  hairStyle: new Set(['short', 'buzz', 'spiky', 'side_part', 'curly', 'afro', 'bob', 'long', 'ponytail', 'bun', 'pigtails', 'mohawk', 'bald', 'wavy']),
  topStyle: new Set(['tshirt', 'hoodie', 'shirt_tie', 'sweater', 'jacket', 'blouse', 'polo']),
  bottomStyle: new Set(['pants', 'shorts', 'skirt']),
  accessory: new Set(['none', 'glasses', 'sunglasses', 'headphones', 'cap', 'beanie', 'earrings', 'bow']),
  facialHair: new Set(['none', 'stubble', 'beard', 'mustache', 'goatee']),
};
const partColors = new Set(['skin', 'hair', 'eyes', 'top', 'topAccent', 'bottom', 'shoes', 'accessoryColor']);
const hexColor = /^#[0-9a-fA-F]{6}$/;
const roomKeySet = new Set(['name', 'slot', 'seed']);
const agentKeySet = new Set(['room', 'name', 'status', 'kind', 'provider', 'look', 'seed', 'appearanceSeed', 'parts', 'activityKind']);
const uint32 = value => Number.isInteger(value) && value >= 0 && value <= 0xffffffff;
const label = value => typeof value === 'string' && value.length > 0 && value.length <= 160 &&
  [...value].length <= 80 && !/\p{Cc}/u.test(value);
const validParts = value => record(value) && Object.entries(value).every(([key, raw]) => {
  if (typeof raw !== 'string') return false;
  if (partEnums[key]) return partEnums[key].has(raw);
  if (partColors.has(key)) return hexColor.test(raw);
  return false;
});
const validRoom = room => record(room) && Object.keys(room).every(key => roomKeySet.has(key)) &&
  label(room.name) &&
  (room.slot === undefined || uint32(room.slot)) &&
  (room.seed === undefined || uint32(room.seed));
const validRooms = rooms => Array.isArray(rooms) && rooms.length <= 64 && rooms.every(validRoom);
const validAgent = (agent, roomCount) => record(agent) &&
  Object.keys(agent).every(key => agentKeySet.has(key)) &&
  Number.isInteger(agent.room) && agent.room >= 0 && agent.room < roomCount &&
  label(agent.name) && statuses.has(agent.status) &&
  (agent.kind === undefined || agentKinds.has(agent.kind)) &&
  (agent.provider === undefined || providers.has(agent.provider)) &&
  (agent.look === undefined || looks.has(agent.look)) &&
  (agent.seed === undefined || uint32(agent.seed)) &&
  (agent.appearanceSeed === undefined || uint32(agent.appearanceSeed)) &&
  (agent.parts === undefined || validParts(agent.parts)) &&
  (agent.activityKind === undefined || activityKinds.has(agent.activityKind));

export function parseOffice(value) {
  if (!record(value) || !keys(value, ['rooms', 'agents']) || !validRooms(value.rooms) ||
      !Array.isArray(value.agents) || value.agents.length > 128 ||
      value.agents.some(agent => !validAgent(agent, value.rooms.length))) return null;
  return value;
}

function readOffices(path, ledger) {
  let value;
  try { value = JSON.parse(readFileSync(path, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return new Map(); throw error; }
  if (!record(value) || Object.entries(value).some(([id, rooms]) => !ledger.has(id) || !validRooms(rooms))) {
    throw new Error('Invalid Circuit office ledger');
  }
  return new Map(Object.entries(value));
}

function readLedger(path) {
  let value;
  try { value = JSON.parse(readFileSync(path, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return new Map(); throw error; }
  if (!record(value) || value.v !== 1 || !Array.isArray(value.offices) || value.offices.length > addresses.length) {
    throw new Error('Invalid Circuit address ledger');
  }
  const map = new Map(), used = new Set();
  for (const row of value.offices) {
    if (!record(row) || typeof row.id !== 'string' || !officeId.test(row.id) ||
        !addressSet.has(row.addressId) || map.has(row.id) || used.has(row.addressId)) {
      throw new Error('Invalid Circuit address ledger');
    }
    map.set(row.id, row.addressId);
    used.add(row.addressId);
  }
  return map;
}

const officeRows = ledger => Array.from(ledger, ([id, addressId]) => ({ id, addressId }));
function writeLedger(path, ledger) {
  writePrivate(path, { v: 1, offices: officeRows(ledger) });
}

function writePrivate(path, data) {
  const temporary = path + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temporary, JSON.stringify(data), { flag: 'wx', mode: 0o600, flush: true });
    renameSync(temporary, path);
  } catch (error) {
    try { unlinkSync(temporary); } catch { /* No partial ledger to remove. */ }
    throw error;
  }
}

export function createCircuit({ credentials = {}, accounts, ledgerPath, clock = () => performance.now(), world = false }) {
  if (!record(credentials) || (accounts ? Object.keys(credentials).length !== 0 : !Object.keys(credentials).length) ||
      Object.keys(credentials).length > addresses.length) {
    throw new Error('Invalid Circuit test credentials');
  }
  const identities = new Map();
  for (const [id, token] of Object.entries(credentials)) {
    if (!officeId.test(id) || typeof token !== 'string' || !secret.test(token) || identities.has(digest(token))) {
      throw new Error('Invalid Circuit test credentials');
    }
    identities.set(digest(token), id);
  }
  let ledger = readLedger(ledgerPath);
  let streetLevel = levelFor(ledger.values());
  const officePath = ledgerPath + '.offices.json';
  let rooms = world ? new Map() : readOffices(officePath, ledger);
  const liveOffices = new Map();
  const clients = new Map();
  function authorize(header) {
    if (typeof header !== 'string' || !header.startsWith('Bearer ') || !secret.test(header.slice(7))) return undefined;
    return accounts ? accounts.authorize(header) : identities.get(digest(header.slice(7)));
  }
  function disconnect(id) {
    clients.delete(id);
    liveOffices.delete(id);
  }
  function ensureAddress(id) {
    let addressId = ledger.get(id);
    if (!addressId) {
      const used = new Set(ledger.values());
      addressId = addresses.find(address => !used.has(address));
      if (!addressId) return null;
      const updated = new Map(ledger).set(id, addressId);
      writeLedger(ledgerPath, updated);
      ledger = updated;
      streetLevel = levelFor(ledger.values());
    }
    return addressId;
  }
  const member = id => accounts?.isMember?.(id) ?? true;
  const liveWorld = id => {
    const live = liveOffices.get(id);
    return live && clock() - live.at < officeTtl ? live : undefined;
  };
  const visitable = id => ledger.has(id) && member(id) && (world ? Boolean(liveWorld(id)?.interior) : (!accounts || rooms.has(id)));
  function publishWorld(id, active, interior) {
    if (!world || !member(id) || !ensureAddress(id)) return false;
    liveOffices.set(id, { at: clock(), active, interior });
    return true;
  }
  function clearWorld(id, facadeOnly = false) {
    if (!world) return;
    const live = liveOffices.get(id);
    if (facadeOnly && live) live.interior = undefined;
    else liveOffices.delete(id);
    for (const [peer, state] of clients) if (state.visit === id) {
      clients.set(peer, { ...state, visit: undefined, visitClosed: true, interior: undefined, interiorAt: undefined });
    }
  }
  function setOfficeSharing(id, enabled) {
    if (world) return false;
    if (enabled === rooms.has(id)) return true;
    if (enabled && !ensureAddress(id)) return false;
    const updated = new Map(rooms);
    if (enabled) updated.set(id, []);
    else updated.delete(id);
    writePrivate(officePath, Object.fromEntries(updated));
    rooms = updated;
    if (!enabled) {
      liveOffices.delete(id);
      for (const [peer, state] of clients) if (state.visit === id) {
        clients.set(peer, { ...state, visit: undefined, visitClosed: true });
      }
    }
    return true;
  }
  function publish(id, input) {
    if (world) return false;
    if (accounts && !rooms.has(id)) return false;
    if (!ensureAddress(id)) return false;
    if (!rooms.has(id) || JSON.stringify(rooms.get(id)) !== JSON.stringify(input.rooms)) {
      const updated = new Map(rooms).set(id, input.rooms);
      writePrivate(officePath, Object.fromEntries(updated));
      rooms = updated;
    }
    liveOffices.set(id, { at: clock(), agents: input.agents });
    return true;
  }
  function frame(id, input) {
    const at = clock();
    for (const [peer, last] of clients) {
      if (!member(peer) || (!last.ownOffice && at - last.at >= presenceTtl)) clients.delete(peer);
    }
    for (const [id, live] of liveOffices) if (!member(id) || at - live.at >= officeTtl) liveOffices.delete(id);
    const addressId = ensureAddress(id);
    if (!addressId) return null;

    const previous = clients.get(id);
    const visitClosed = previous?.visitClosed === true || Boolean(previous?.visit && !visitable(previous.visit));
    const requested = input.position;
    let position = previous?.position ?? spawnFor(addressId);
    let visit = visitClosed ? undefined : previous?.visit, notice = visitClosed ? 'visit_unavailable' : undefined;
    let ownOffice = previous?.ownOffice ?? false;
    let corrected = !previous || visitClosed;
    let credit = 0;
    if (previous && requested && !visitClosed && !visit && !ownOffice) {
      // The client runs at 96 px/s on a ~200 ms poll cadence. Bank only genuine
      // late-poll surplus (dt > 200 ms) so an early follow-up poll after network
      // or event-loop jitter never causes a false rollback, while still enforcing
      // the 96 px/s speed limit and the 32 px (two-tile) hard single-step cap.
      const dtSec = Math.max(0, at - previous.at) / 1000;
      const prevCredit = previous.credit ?? 0;
      const budget = Math.min(32, prevCredit + 96 * dtSec + 5);
      if (reachableStep(position, requested, budget, streetLevel)) {
        const moved = Math.hypot(requested.x - position.x, requested.y - position.y);
        position = requested;
        credit = Math.min(16, Math.max(0, prevCredit + 96 * dtSec - Math.max(moved, 19.2)));
      } else {
        corrected = true;
        position = { ...position, moving: false };
      }
    } else if (previous) {
      position = { ...position, moving: false };
    }
    switch (visitClosed ? undefined : input.command?.type) {
      case 'leave':
        if (visit) {
          visit = undefined;
          corrected = true;
        }
        break;
      case 'enter': {
        const target = input.command.officeId, targetAddress = ledger.get(target);
        if (ownOffice || previous?.visit || !targetAddress || target === id) notice = 'visit_unavailable';
        else if (!visitable(target)) notice = 'visit_unavailable';
        else if (!atDoor(targetAddress, position, streetLevel)) notice = 'visit_too_far';
        else {
          visit = target;
          position = { ...position, moving: false };
          corrected = true;
        }
        break;
      }
      case 'enter_own':
        if (ownOffice) break;
        if (previous?.visit) notice = 'visit_unavailable';
        else if (!atDoor(addressId, position, streetLevel)) notice = 'own_office_too_far';
        else {
          ownOffice = true;
          position = { ...position, moving: false };
          corrected = true;
        }
        break;
      case 'return_own':
        if (ownOffice) {
          ownOffice = false;
          corrected = true;
        }
        break;
    }
    const insideOffice = visit ?? (ownOffice ? id : undefined);
    const sameInterior = insideOffice && insideOffice === (previous?.visit ?? (previous?.ownOffice ? id : undefined));
    const interior = insideOffice
      ? (input.interior ?? (sameInterior ? previous?.interior : undefined))
      : undefined;
    const interiorAt = insideOffice
      ? (input.interior ? at : (sameInterior ? previous?.interiorAt : undefined))
      : undefined;
    clients.set(id, { at, position, visit, ownOffice, credit, interior, interiorAt });
    const ownAppearance = accounts?.appearance?.(id);
    const peers = Array.from(clients)
      .filter(([peer, state]) => peer !== id && !state.ownOffice && !state.visit)
      .map(([peer, state]) => {
        const peerAppearance = accounts?.appearance?.(peer);
        return { id: peer, position: state.position, ...(peerAppearance && { appearance: peerAppearance }) };
      });
    const interiorPeers = insideOffice
      ? Array.from(clients)
        .filter(([peer, state]) => peer !== id && state.interior && at - (state.interiorAt ?? 0) < presenceTtl
          && (state.visit === insideOffice || (peer === insideOffice && state.ownOffice)))
        .map(([peer, state]) => {
          const peerName = accounts?.name?.(peer);
          const peerAppearance = accounts?.appearance?.(peer);
          return {
            id: peer,
            position: state.interior,
            ...(peerName && { name: peerName }),
            ...(peer === insideOffice && { owner: true }),
            ...(peerAppearance && { appearance: peerAppearance }),
          };
        })
      : [];
    const live = visit && liveOffices.get(visit);
    return {
      v: protocolVersion, self: { id, addressId, position, ...(ownAppearance && { appearance: ownAppearance }) }, corrected, peers,
      offices: officeRows(ledger).map(row => ({
        ...row, visitsOpen: visitable(row.id),
        ...(world && { activity: !liveWorld(row.id) ? 'offline' : liveWorld(row.id).active ? 'working' : 'quiet' }),
        ...(accounts ? (accounts.name(row.id) && { name: accounts.name(row.id) }) : { name: 'Oficina ' + row.id.toUpperCase() }),
      })),
      ...(visit && { visit: { officeId: visit, addressId: ledger.get(visit), ...(world ? { interior: live?.interior } : rooms.has(visit) && {
        interior: { rooms: rooms.get(visit), ...(live && { agents: live.agents }) },
      }) } }),
      ...(ownOffice && { ownOffice: true }),
      ...(interiorPeers.length > 0 && { interiorPeers }),
      ...(notice && { notice }),
    };
  }
  return { authorize, frame, disconnect, publish, setOfficeSharing, visitable, publishWorld, clearWorld, liveWorld,
    reserveWorld: id => world && member(id) && Boolean(ensureAddress(id)) };
}

function json(response, status, value) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  response.end(JSON.stringify(value));
}

export function loadTlsConfig(env = process.env) {
  const keyPath = env.BITBUDDIES_CIRCUIT_TLS_KEY?.trim();
  const certPath = env.BITBUDDIES_CIRCUIT_TLS_CERT?.trim();
  if (!keyPath && !certPath) return undefined;
  if (!keyPath || !certPath) {
    throw new Error('Configure both BITBUDDIES_CIRCUIT_TLS_KEY and BITBUDDIES_CIRCUIT_TLS_CERT');
  }
  return { key: readFileSync(keyPath), cert: readFileSync(certPath) };
}

export function createCircuitServer(config) {
  const accounts = config.accountPath ? createAccounts({
    path: config.accountPath, capacity: addresses.length, sendCode: config.sendCode,
    google: config.google, members: config.members, now: config.now,
  }) : undefined;
  const circuit = createCircuit({ ...config, accounts });
  const handler = async (request, response) => {
    try {
      if (request.method === 'GET' && request.url === '/health') return json(response, 200, {
        ok: true, protocol: protocolVersion, maxOffices: addresses.length, initialOffices,
      });
      const isFrame = request.url === '/v1/circuit/frame';
      const isOffice = accounts && request.url === '/v1/circuit/office';
      const isSharing = accounts && request.url === '/v1/circuit/office/sharing';
      const action = accounts && /^\/v1\/circuit\/account\/((?:office-)?(?:request-code|verify-code|google-available|google-start|google-finish)|choose-name|session|logout|save-appearance)$/.exec(request.url)?.[1];
      if (request.method !== 'POST' || !(isFrame || action || isOffice || isSharing)) return json(response, 404, { error: 'unknown_route' });
      if (request.headers.origin || request.headers['sec-fetch-site']) return json(response, 403, { error: 'backend_only' });
      if ((isFrame || isOffice || isSharing) && !circuit.authorize(request.headers.authorization)) return json(response, 401, { error: 'invalid_credential' });
      if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        return json(response, 415, { error: 'json_required' });
      }
      const limit = isOffice ? officeBodyLimit : action === 'save-appearance' ? 16 * 1024 : action?.endsWith('google-finish') ? 4096 : bodyLimit;
      if (Number(request.headers['content-length']) > limit) {
        response.setHeader('Connection', 'close');
        return json(response, 413, { error: 'frame_too_large' });
      }
      let size = 0, bytes = [];
      for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        size += chunk.length;
        if (size > limit) {
          response.setHeader('Connection', 'close');
          return json(response, 413, { error: 'frame_too_large' });
        }
        bytes.push(chunk);
      }
      let raw;
      try { raw = JSON.parse(Buffer.concat(bytes).toString('utf8')); } catch { /* Invalid JSON. */ }
      if (action) {
        if (!record(raw)) return json(response, 400, { error: 'invalid_account_request' });
        const result = await accounts.handle(action, raw, request.headers.authorization);
        if (result.reset) circuit.disconnect(result.reset);
        if (result.body.state === 'signed_in') {
          const authorization = result.body.token ? 'Bearer ' + result.body.token : request.headers.authorization;
          const identity = circuit.authorize(authorization);
          if (identity) result.body.officeShared = circuit.visitable(identity);
        }
        return json(response, result.status, result.body);
      }
      const id = circuit.authorize(request.headers.authorization);
      if (!id) return json(response, 401, { error: 'invalid_credential' });
      if (isSharing) {
        if (!record(raw) || !keys(raw, ['enabled']) || typeof raw.enabled !== 'boolean') {
          return json(response, 400, { error: 'invalid_office_sharing' });
        }
        if (!circuit.setOfficeSharing(id, raw.enabled)) return json(response, 409, { error: 'no_address_available' });
        return json(response, 200, { state: 'office_sharing', enabled: raw.enabled });
      }
      if (isOffice) {
        const office = parseOffice(raw);
        if (!office) return json(response, 400, { error: 'invalid_office' });
        if (!circuit.publish(id, office)) return json(response, 403, { error: 'office_private' });
        return json(response, 200, { ok: true });
      }
      const input = parseFrame(raw);
      if (!input) return json(response, 400, { error: 'invalid_frame' });
      const snapshot = circuit.frame(id, input);
      if (!snapshot) return json(response, 409, { error: 'no_address_available' });
      return json(response, 200, snapshot);
    } catch {
      if (!response.headersSent && !response.destroyed) json(response, 500, { error: 'circuit_unavailable' });
    }
  };
  if (config.tls) {
    if (!config.tls.key || !config.tls.cert) throw new Error('Invalid Circuit TLS configuration');
    return createHttpsServer({
      key: config.tls.key,
      cert: config.tls.cert,
      minVersion: 'TLSv1.2',
      headersTimeout: 5_000,
      requestTimeout: 12_000,
      maxHeaderSize: 4096,
    }, handler);
  }
  return createServer({ headersTimeout: 5_000, requestTimeout: 5_000, maxHeaderSize: 4096 }, handler);
}

export function privateBind(host) {
  const parts = host.split('.');
  if (parts.length !== 4 || parts.some(part => !/^(?:0|[1-9][0-9]{0,2})$/.test(part) || Number(part) > 255)) return false;
  const [a, b] = parts.map(Number);
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

export function loopbackBind(host) {
  return privateBind(host) && host.startsWith('127.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const tls = loadTlsConfig(process.env);
  const host = process.env.BITBUDDIES_CIRCUIT_BIND ?? '127.0.0.1';
  const port = Number(process.env.BITBUDDIES_CIRCUIT_PORT ?? 5910);
  const allowedHost = privateBind(host) || (Boolean(tls) && host === '0.0.0.0');
  if (!allowedHost || !Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid Circuit test bind address');
  const config = process.env.BITBUDDIES_CIRCUIT_CREDENTIALS_FILE;
  const accountPath = process.env.BITBUDDIES_CIRCUIT_ACCOUNTS;
  const ledgerPath = process.env.BITBUDDIES_CIRCUIT_LEDGER;
  const companyMembers = process.env.BITBUDDIES_CIRCUIT_MEMBERS;
  if (Boolean(config) === Boolean(accountPath) || !ledgerPath || resolve(config ?? accountPath) === resolve(ledgerPath)) {
    throw new Error('Use either Circuit accounts or test credentials, with a separate address ledger');
  }
  if (config && !loopbackBind(host)) throw new Error('Circuit test credentials require a loopback bind address');
  if (config && companyMembers) throw new Error('A company city requires Circuit accounts');
  // Reload the private roster periodically so removed members cannot use old sessions.
  // A busy street must not read the file once for every peer in each frame.
  let roster = new Set(), rosterAt = -Infinity;
  const members = companyMembers ? email => {
    const now = performance.now();
    if (now - rosterAt >= 500) {
      rosterAt = now;
      try {
        const info = statSync(companyMembers);
        const list = info.isFile() && info.size <= 65536 && JSON.parse(readFileSync(companyMembers, 'utf8'));
        roster = new Set(Array.isArray(list) ? list : []);
      } catch { roster = new Set(); }
    }
    return roster.has(email);
  } : undefined;
  const settings = config ? { credentials: JSON.parse(readFileSync(config, 'utf8')) } : {
    accountPath, google: circuitGoogle({
      clientId: process.env.BITBUDDIES_CIRCUIT_GOOGLE_CLIENT_ID, clientSecret: process.env.BITBUDDIES_CIRCUIT_GOOGLE_CLIENT_SECRET,
      origins: process.env.BITBUDDIES_CIRCUIT_GOOGLE_ORIGINS,
    }), sendCode: circuitMail({
      host, directory: process.env.BITBUDDIES_CIRCUIT_MAIL_DIR, key: process.env.BITBUDDIES_CIRCUIT_RESEND_KEY,
      from: process.env.BITBUDDIES_CIRCUIT_MAIL_FROM,
    }),
  };
  const server = createCircuitServer({ ...settings, ledgerPath, tls, members });
  server.listen(port, host, () => {
    const suffix = tls ? ' (TLS)' : '';
    process.stdout.write('Circuit lab listening on ' + host + ':' + server.address().port + suffix + '\n');
  });
}
