import { createHash, randomBytes } from 'node:crypto';
import { validateAppearance } from './accounts.mjs';
import { addressSet } from './geometry.mjs';
import { parseFrame } from './service.mjs';

export const streetCode = /^[A-Za-z0-9_-]{32}$/;
const secret = /^[A-Za-z0-9_-]{43}$/;
const identity = /^u-[a-f0-9]{20}$/;
const alias = /^[A-Za-z0-9][A-Za-z0-9_-]{2,19}$/;
const pairLifetime = 5 * 60_000;
const pairingId = raw => createHash('sha256').update(raw).digest().subarray(0, 24).toString('base64url');
const code = bytes => randomBytes(bytes).toString('base64url');
const record = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));

export function relayProfile(value) {
  if (!record(value) || typeof value.id !== 'string' || !identity.test(value.id) ||
      typeof value.name !== 'string' || !alias.test(value.name)) return null;
  const appearance = value.appearance === undefined ? undefined : validateAppearance(value.appearance);
  if (appearance === null) return null;
  return { id: value.id, name: value.name, ...(appearance && { appearance }) };
}

function relayPosition(position) {
  return record(position) && parseFrame({ v: 1, position })?.position;
}

function relaySnapshot(raw, profile) {
  if (!record(raw) || raw.v !== 1 || typeof raw.corrected !== 'boolean' || raw.self?.id !== profile.id ||
      !addressSet.has(raw.self.addressId) || !Array.isArray(raw.peers) || raw.peers.length > 99 ||
      !Array.isArray(raw.offices) || raw.offices.length > 100) return undefined;
  const position = relayPosition(raw.self.position);
  if (!position) return undefined;
  const peers = [], offices = [], seenIds = new Set([profile.id]), seenLots = new Set(), owners = new Set();
  for (const row of raw.peers) {
    const position = relayPosition(row?.position);
    if (typeof row?.id !== 'string' || !identity.test(row.id) || !position || seenIds.has(row.id)) return undefined;
    seenIds.add(row.id);
    const appearance = row.appearance && validateAppearance(row.appearance);
    peers.push({ id: row.id, position, ...(appearance && { appearance }) });
  }
  for (const row of raw.offices) {
    if (typeof row?.id !== 'string' || !identity.test(row.id) || !addressSet.has(row.addressId) ||
        owners.has(row.id) || seenLots.has(row.addressId)) return undefined;
    owners.add(row.id); seenLots.add(row.addressId);
    offices.push({ id: row.id, addressId: row.addressId, visitsOpen: false,
      ...(typeof row.name === 'string' && alias.test(row.name) && { name: row.name }) });
  }
  return { v: 1, corrected: raw.corrected,
    self: { id: profile.id, addressId: raw.self.addressId, position, ...(profile.appearance && { appearance: profile.appearance }) },
    peers, offices };
}

export function newLocalPairing() {
  const token = code(32);
  return { token, pair: pairingId(token) };
}

export function createStreetRelay({ now = Date.now, leaseMs = 20_000, pollMs = 8_000, frameMs = 4_000 } = {}) {
  const devices = new Map(), usedPairs = new Map(), streets = new Map();
  const isLive = dev => !dev.closed && dev.seen !== null && now() - dev.seen < leaseMs;
  const isPending = dev => !dev.closed && dev.seen === null && now() < dev.expires;
  function close(dev) {
    dev.closed = true;
    devices.delete(dev.pair);
    if (streets.get(dev.street) === dev) streets.delete(dev.street);
    dev.wake?.(null);
    for (const job of dev.pending.values()) job.finish({ state: 'offline' });
  }
  function sweep() {
    for (const dev of devices.values()) if (!isLive(dev) && !isPending(dev)) close(dev);
    for (const [pair, expires] of usedPairs) if (now() >= expires) usedPairs.delete(pair);
  }
  function authenticated(header) {
    if (typeof header !== 'string' || !header.startsWith('Bearer ') || !secret.test(header.slice(7))) return undefined;
    sweep();
    return devices.get(pairingId(header.slice(7)));
  }
  function attach(pair, street, commit) {
    sweep();
    if (typeof pair !== 'string' || !streetCode.test(pair) || devices.has(pair) || usedPairs.has(pair) ||
        streets.has(street) || devices.size >= 1000 || usedPairs.size >= 4000) return false;
    const dev = { pair, street, seen: null, expires: now() + 15_000, pending: new Map(), queue: [], closed: false };
    commit(); // Persist the invitation before consuming the pairing.
    usedPairs.set(pair, now() + pairLifetime);
    devices.set(pair, dev);
    streets.set(street, dev);
    return true;
  }
  const next = dev => {
    for (let id; (id = dev.queue.shift());) {
      const job = dev.pending.get(id);
      if (job) {
        job.sent = true;
        return { street: dev.street, job: { id, profile: job.profile, frame: job.frame } };
      }
    }
    return null;
  };
  function poll(dev, payload, signal) {
    dev.seen = now();
    if (payload.reply) {
      const { id, snapshot } = payload.reply;
      const job = dev.pending.get(id);
      if (job?.sent) {
        const clean = snapshot === null ? null : relaySnapshot(snapshot, job.profile);
        job.finish(clean === undefined ? { state: 'invalid' } : { state: 'ok', snapshot: clean });
      }
    }
    const queued = next(dev);
    if (queued) return queued;
    if (payload.hello) return { street: dev.street };
    return new Promise(resolve => {
      const wake = response => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        if (dev.wake === wake) dev.wake = null;
        resolve(response);
      };
      const abort = () => wake(null);
      const timer = setTimeout(() => { dev.seen = now(); wake({ street: dev.street }); }, pollMs);
      dev.wake?.(null);
      dev.wake = wake;
      if (signal?.aborted) abort();
      else signal?.addEventListener('abort', abort, { once: true });
    });
  }
  function frame(street, profile, frame, signal) {
    const dev = streets.get(street);
    if (!dev || !isLive(dev) || signal?.aborted) return { state: 'offline' };
    if (dev.pending.size >= 100 || [...dev.pending.values()].some(job => job.profile.id === profile.id)) {
      return { state: 'busy' };
    }
    return new Promise(resolve => {
      const id = code(24);
      const finish = result => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
        dev.pending.delete(id);
        dev.queue = dev.queue.filter(value => value !== id);
        resolve(result);
      };
      const abort = () => finish({ state: 'offline' });
      const timer = setTimeout(() => finish({ state: 'timeout' }), frameMs);
      signal?.addEventListener('abort', abort, { once: true });
      dev.pending.set(id, { profile, frame, finish });
      dev.queue.push(id);
      if (dev.wake) dev.wake(next(dev));
    });
  }
  return {
    authenticated, attach, poll, frame, close,
    online: street => Boolean(streets.get(street) && isLive(streets.get(street))),
    starting: street => Boolean(streets.get(street) && isPending(streets.get(street))),
    stop: street => { const dev = streets.get(street); if (dev) close(dev); },
    shutdown: () => { for (const dev of devices.values()) close(dev); },
  };
}
