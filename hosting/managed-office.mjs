import { createServer } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import { randomBytes } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const devicePattern = /^[a-f0-9]{48}$/;
const ownerPattern = /^u-[a-f0-9]{20}$/;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const zonePattern = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const api = 'https://api.cloudflare.com/client/v4';
const route = '/v1/offices/provision';

class Rejected extends Error {
  constructor(status, code) { super(code); this.status = status; }
}

function httpsOrigin(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.origin !== value) throw new Error('Expected an HTTPS origin');
  return url.origin;
}

export function cloudflareOffices({ account, zone, domain, token, fetcher = fetch }) {
  if (![account, zone].every(id => /^[a-f0-9]{32}$/.test(id)) || !zonePattern.test(domain) || !token) {
    throw new Error('Configure a dedicated Cloudflare account, DNS zone and provisioning token');
  }
  const tunnels = `/accounts/${account}/cfd_tunnel`;
  const records = `/zones/${zone}/dns_records`;
  async function provider(path, method = 'GET', body) {
    const response = await fetcher(api + path, { method, redirect: 'error', signal: AbortSignal.timeout(6000),
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      ...(body && { body: JSON.stringify(body) }) });
    const result = await response.json();
    if (!response.ok || result.success !== true) throw new Rejected(502, 'provider_unavailable');
    return result.result;
  }
  return async function ensureOffice(row, saveTunnel) {
    const name = row.name;
    const office = `${name}.${domain}`;
    const hosts = [office, ...[4800, 4801].map(port => `p${port}--${office}`)];
    let id = row.tunnel;
    if (!id) {
      // Retry the same name if an API response was lost after creating the tunnel.
      const matches = await provider(`${tunnels}?name=${name}&is_deleted=false`);
      const exact = matches.filter(entry => entry.name === name && !entry.deleted_at);
      if (exact.length > 1) throw new Rejected(502, 'ambiguous_tunnel');
      id = (exact[0] ?? await provider(tunnels, 'POST', { name, config_src: 'cloudflare' })).id;
      if (!uuid.test(id)) throw new Rejected(502, 'provider_unavailable');
      saveTunnel(id);
    }
    if (!uuid.test(id)) throw new Rejected(502, 'invalid_registry');
    await provider(`${tunnels}/${id}/configurations`, 'PUT', { config: { ingress: [
      // Only the office listener owns the tunnel. A free preview port may belong to another process.
      ...hosts.map(hostname => ({ hostname, service: 'http://127.0.0.1:4748' })),
      { service: 'http_status:404' },
    ] } });
    const target = `${id}.cfargotunnel.com`;
    for (const name of hosts) {
      const existing = (await provider(`${records}?name=${name}`)).filter(record => record.name === name);
      if (!existing.length) await provider(records, 'POST', { type: 'CNAME', name, content: target, proxied: true });
      else if (existing.length !== 1 || existing[0].type !== 'CNAME' || existing[0].content !== target || !existing[0].proxied) {
        throw new Rejected(409, 'address_occupied');
      }
    }
    const credential = await provider(`${tunnels}/${id}/token`);
    if (typeof credential !== 'string' || !/^[A-Za-z0-9+/=_-]{32,4096}$/.test(credential)) throw new Rejected(502, 'provider_unavailable');
    return { host: office, token: credential };
  };
}

function readRegistry(file) {
  try {
    const saved = JSON.parse(readFileSync(file, 'utf8'));
    if (!Array.isArray(saved) || !saved.every(row => ownerPattern.test(row.owner) && devicePattern.test(row.device)
      && /^office-[a-f0-9]{24}$/.test(row.name) && (!row.tunnel || uuid.test(row.tunnel)))) throw new Error('Invalid registry');
    return new Map(saved.map(row => [row.device, row]));
  } catch (e) {
    if (e.code === 'ENOENT') return new Map();
    throw e;
  }
}

function writeRegistry(file, rows) {
  const next = file + '.next';
  writeFileSync(next, JSON.stringify([...rows.values()]), { mode: 0o600 });
  renameSync(next, file);
}

export function managedOfficeServer({ circuit, file, ensure, maxOffices = 100, fetcher = fetch, tls }) {
  const authority = httpsOrigin(circuit);
  if (!file || !Number.isInteger(maxOffices) || maxOffices < 1 || maxOffices > 1000) throw new Error('Invalid managed office storage or capacity');
  const rows = readRegistry(file);
  const pending = new Map();
  const output = (res, status, value) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    res.end(JSON.stringify(value));
  };
  async function account(req) {
    const bearer = req.headers.authorization;
    if (!/^Bearer [A-Za-z0-9_-]{43}$/.test(bearer ?? '')) throw new Rejected(401, 'sign_in');
    const res = await fetcher(authority + '/v1/circuit/account/session', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4000),
      headers: { authorization: bearer, 'content-type': 'application/json' }, body: '{}',
    });
    if (!res.ok) {
      await res.body?.cancel();
      throw new Rejected(res.status === 401 ? 401 : 502, res.status === 401 ? 'sign_in' : 'authority_unavailable');
    }
    const identity = await res.json();
    if (identity.state !== 'signed_in' || !ownerPattern.test(identity.profile?.id ?? '')) throw new Rejected(401, 'sign_in');
    return identity.profile.id;
  }
  function provision(device, owner) {
    let row = rows.get(device);
    if (row && row.owner !== owner) throw new Rejected(403, 'not_owner');
    if (pending.has(device)) return pending.get(device);
    if (pending.size >= 8) throw new Rejected(503, 'busy');
    if (!row) {
      if (rows.size >= maxOffices || [...rows.values()].filter(item => item.owner === owner).length >= 3) {
        throw new Rejected(429, 'office_limit');
      }
      row = { device, owner, name: 'office-' + randomBytes(12).toString('hex') };
      rows.set(device, row);
      try { writeRegistry(file, rows); } catch (error) { rows.delete(device); throw error; }
    }
    const task = Promise.resolve().then(() => ensure(row, id => {
      row.tunnel = id;
      try { writeRegistry(file, rows); } catch (error) { delete row.tunnel; throw error; }
    })).finally(() => pending.delete(device));
    pending.set(device, task);
    return task;
  }
  const options = { headersTimeout: 5000, requestTimeout: 10_000, maxHeaderSize: 4096 };
  const server = tls
    ? createHttpsServer({ ...options, key: tls.key, cert: tls.cert, minVersion: 'TLSv1.2' })
    : createServer(options);
  return server.on('request', async (req, res) => {
    try {
      if (req.method === 'GET' && req.url === '/health') return output(res, 200, { ok: true });
      if (req.method !== 'POST' || req.url !== route || req.headers.origin) return output(res, 404, { error: 'unknown_route' });
      if (req.headers['content-type'] !== 'application/json') throw new Rejected(415, 'json_required');
      let raw = '';
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        if (raw.length + chunk.length > 512) { res.setHeader('connection', 'close'); throw new Rejected(413, 'body_limit'); }
        raw += chunk.toString('utf8');
      }
      let body;
      try { body = JSON.parse(raw); } catch { throw new Rejected(400, 'invalid_device'); }
      if (Object.keys(body ?? {}).length !== 1 || typeof body.device !== 'string' || !devicePattern.test(body.device)) {
        throw new Rejected(400, 'invalid_device');
      }
      return output(res, 200, await provision(body.device, await account(req)));
    } catch (error) {
      if (!res.headersSent && !res.destroyed) output(res, error instanceof Rejected ? error.status : 503,
        { error: error instanceof Rejected ? error.message : 'unavailable' });
    }
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const env = process.env;
  const ensure = cloudflareOffices({ account: env.BITBUDDIES_CF_ACCOUNT, zone: env.BITBUDDIES_CF_ZONE,
    domain: env.BITBUDDIES_MANAGED_DOMAIN, token: env.BITBUDDIES_CF_TOKEN });
  const key = env.BITBUDDIES_MANAGED_TLS_KEY;
  const cert = env.BITBUDDIES_MANAGED_TLS_CERT;
  if (Boolean(key) !== Boolean(cert)) throw new Error('Configure both the managed office TLS key and certificate');
  const tls = key ? { key: readFileSync(key), cert: readFileSync(cert) } : undefined;
  const server = managedOfficeServer({ circuit: env.BITBUDDIES_CIRCUIT_AUTHORITY, tls,
    file: env.BITBUDDIES_MANAGED_REGISTRY, maxOffices: Number(env.BITBUDDIES_MANAGED_OFFICE_LIMIT ?? 100), ensure });
  server.listen(Number(env.PORT ?? 23700), env.BITBUDDIES_MANAGED_BIND ?? '127.0.0.1');
}
