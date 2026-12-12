import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCircuit } from './service.mjs';

export const worldToken = /^bbw_[A-Za-z0-9_-]{43}$/;
const identity = /^u-[a-f0-9]{20}$/;
const states = new Set(['working', 'waiting', 'idle', 'shell', 'done']);
const digest = value => createHash('sha256').update(value).digest('hex');
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const exact = (value, ...keys) => record(value) && Object.keys(value).length === keys.length &&
  keys.every(key => Object.hasOwn(value, key));

export function projectWorld(snapshot, visits) {
  const rooms = new Map(), agents = [];
  for (const row of Array.isArray(snapshot?.rooms) ? snapshot.rooms : []) {
    if (typeof row?.id !== 'string' || !row.id || row.id.startsWith('demo:') || rooms.has(row.id)) continue;
    rooms.set(row.id, rooms.size);
    if (rooms.size === 24) break;
  }
  let active = false;
  for (const row of Array.isArray(snapshot?.agents) ? snapshot.agents : []) {
    const room = rooms.get(row?.roomId);
    if (room === undefined || !states.has(row?.status) || String(row.id).startsWith('demo:') ||
        String(row.account).startsWith('demo:')) continue;
    active ||= row.status === 'working' || row.status === 'shell';
    if (visits && agents.length < 96) agents.push({ room, status: row.status });
  }
  return { active, ...(visits && { layout: { rooms: rooms.size, agents } }) };
}

function parseUpdate(input) {
  if ((!exact(input, 'active') && !exact(input, 'active', 'layout')) || typeof input.active !== 'boolean') return null;
  if (!Object.hasOwn(input, 'layout')) return { active: input.active };
  const layout = input.layout;
  if (!exact(layout, 'rooms', 'agents') || !Number.isInteger(layout.rooms) || layout.rooms < 0 || layout.rooms > 24 ||
      !Array.isArray(layout.agents) || layout.agents.length > 96 || layout.agents.some(agent =>
        !exact(agent, 'room', 'status') || !Number.isInteger(agent.room) || agent.room < 0 ||
        agent.room >= layout.rooms || !states.has(agent.status))) return null;
  return { active: input.active, interior: {
    rooms: Array.from({ length: layout.rooms }, (_, index) => ({ name: 'Sala ' + (index + 1) })),
    agents: layout.agents.map(({ room, status }, index) => ({ room, status, name: 'Agente ' + (index + 1), seed: index + 1 })),
  } };
}

function readDevices(path) {
  let rows;
  try { rows = JSON.parse(readFileSync(path, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return new Map(); throw error; }
  if (!record(rows) || Object.entries(rows).some(([id, row]) => !identity.test(id) ||
      !exact(row, 'hash', 'visits') || typeof row.hash !== 'string' || !/^[a-f0-9]{64}$/.test(row.hash) ||
      typeof row.visits !== 'boolean')) throw new Error('Invalid Circuit World device registry');
  return new Map(Object.entries(rows));
}

export function createCircuitWorld({ dataDir, accounts, clock }) {
  const street = createCircuit({ accounts, ledgerPath: join(dataDir, 'world-addresses.json'), world: true, clock });
  const path = join(dataDir, 'world-devices.json');
  let devices = readDevices(path);
  const hashes = new Map(Array.from(devices, ([id, row]) => [row.hash, id]));
  function save(id, row) {
    const next = new Map(devices);
    if (row) next.set(id, row);
    else next.delete(id);
    const tmp = path + '.' + randomBytes(12).toString('hex') + '.tmp';
    try {
      writeFileSync(tmp, JSON.stringify(Object.fromEntries(next)), { flag: 'wx', mode: 0o600, flush: true });
      renameSync(tmp, path);
    } catch (error) {
      try { unlinkSync(tmp); } catch { /* No partial registry to remove. */ }
      throw error;
    }
    hashes.delete(devices.get(id)?.hash);
    if (row) hashes.set(row.hash, id);
    devices = next;
  }
  const state = id => ({ linked: devices.has(id), online: Boolean(street.liveWorld(id)), visits: devices.get(id)?.visits ?? false });
  const fail = (status, error) => ({ status, body: { error } });
  const ok = body => ({ status: 200, body });
  return {
    frame: street.frame,
    owner(id, input) {
      if (exact(input, 'action') && input.action === 'status') return ok(state(id));
      if (exact(input, 'action') && input.action === 'link') {
        // Allocate the persistent lot first. No credential is issued if the district is full.
        if (!street.reserveWorld(id)) return fail(409, 'street_full');
        const token = 'bbw_' + randomBytes(32).toString('base64url');
        save(id, { hash: digest(token), visits: false });
        street.clearWorld(id);
        return ok({ ...state(id), token });
      }
      if (exact(input, 'action') && input.action === 'unlink') {
        save(id, undefined);
        street.clearWorld(id);
        return ok(state(id));
      }
      if (exact(input, 'action', 'enabled') && input.action === 'visits' && typeof input.enabled === 'boolean') {
        const row = devices.get(id);
        if (!row) return fail(409, 'world_unlinked');
        if (row.visits !== input.enabled) save(id, { ...row, visits: input.enabled });
        if (!input.enabled) street.clearWorld(id, true);
        return ok(state(id));
      }
      return fail(400, 'invalid_request');
    },
    device(authorization, input) {
      const token = authorization?.startsWith('Bearer ') && authorization.slice(7);
      const id = token && worldToken.test(token) && hashes.get(digest(token));
      if (!id || !accounts.isMember(id)) return fail(401, 'world_unlinked');
      const visits = devices.get(id).visits;
      if (exact(input, 'action') && input.action === 'status') return ok({ visits });
      if (!exact(input, 'action', 'update') || input.action !== 'publish') return fail(400, 'invalid_request');
      const update = parseUpdate(input.update);
      if (!update) return fail(400, 'invalid_world_update');
      if (update.interior && !visits) return fail(403, 'world_visits_closed');
      if (!street.publishWorld(id, update.active, update.interior)) return fail(409, 'street_full');
      return ok({ visits });
    },
  };
}
