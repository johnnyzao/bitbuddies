import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { projectWorld, worldToken } from './world.mjs';

const limit = 8 * 1024 * 1024;
function exactOrigin(raw, local = false) {
  const url = new URL(raw);
  const loopback = url.hostname === '127.0.0.1' && url.protocol === 'http:' && Boolean(url.port);
  if (raw !== url.origin || !(local ? loopback : url.protocol === 'https:' || loopback)) {
    throw new Error(local ? 'Set the exact HTTP loopback origin of the pilot office' : 'Set an exact HTTPS Circuit origin');
  }
  return url.origin;
}

async function readSnapshot(response) {
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    throw new Error('Pilot office snapshot unavailable');
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.byteLength;
    if (length > limit) throw new Error('Pilot office snapshot too large');
    chunks.push(chunk);
  }
  const snapshot = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!Array.isArray(snapshot?.rooms) || !Array.isArray(snapshot?.agents)) throw new Error('Invalid pilot office snapshot');
  return snapshot;
}

export function createWorldPublisher({ origin, office, token, fetcher = fetch }) {
  const uplink = exactOrigin(origin) + '/api/circuit/world/uplink';
  const source = exactOrigin(office, true) + '/api/snapshot';
  if (typeof token !== 'string' || !worldToken.test(token)) throw new Error('Set the publisher key from the Circuit account');
  function signal(parent) {
    const timeout = AbortSignal.timeout(1800);
    return parent ? AbortSignal.any([parent, timeout]) : timeout;
  }
  async function send(body, parent) {
    const response = await fetcher(uplink, {
      method: 'POST', redirect: 'error', signal: signal(parent),
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'BitBuddies-Circuit-Publisher/1',
        Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return { status: response.status };
    }
    return { status: response.status, visits: (await response.json()).visits === true };
  }
  return async parent => {
    const settings = await send({ action: 'status' }, parent);
    if (settings.status !== 200) return settings.status;
    const snapshot = await readSnapshot(await fetcher(source, { redirect: 'error', signal: signal(parent) }));
    let update = projectWorld(snapshot, settings.visits);
    let result = await send({ action: 'publish', update }, parent);
    // Closing visits during a tick must not interrupt the facade heartbeat.
    if (result.status === 403 && settings.visits) {
      update = { active: update.active };
      result = await send({ action: 'publish', update }, parent);
    }
    return result.status;
  };
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  try {
    const publish = createWorldPublisher({ origin: process.env.BITBUDDIES_WORLD_ORIGIN,
      office: process.env.BITBUDDIES_WORLD_OFFICE, token: process.env.BITBUDDIES_WORLD_TOKEN });
    const stop = new AbortController();
    for (const event of ['SIGINT', 'SIGTERM']) process.once(event, () => stop.abort());
    let last;
    while (!stop.signal.aborted) {
      const start = Date.now();
      let next;
      try { next = await publish(stop.signal); } catch { next = 'unavailable'; }
      if (stop.signal.aborted) break;
      if (next !== last) {
        if (next === 200) console.log('Circuit World publisher linked.');
        else if (next === 401) console.error('Circuit World publisher key revoked.');
        else console.error('Circuit World publisher waiting for the hub or the local pilot.');
      }
      if (next === 401) { process.exitCode = 1; break; }
      last = next;
      await delay(Math.max(100, 3000 - (Date.now() - start)), undefined, { signal: stop.signal }).catch(() => {});
    }
  } catch (error) {
    // Do not print raw environment values or untrusted URL parse errors.
    console.error(error instanceof TypeError ? 'Invalid Circuit World publisher configuration.' : error.message);
    process.exitCode = 1;
  }
}
