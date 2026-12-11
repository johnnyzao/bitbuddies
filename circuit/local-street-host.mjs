import { createServer } from 'node:http';
import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createCircuit, parseFrame } from './service.mjs';
import { newLocalPairing, relayProfile, streetCode } from './street-relay.mjs';

function relayOrigin(value) {
  const url = new URL(value);
  if (value !== url.origin || (url.protocol !== 'https:' &&
      !(url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port))) {
    throw new Error('Use an exact HTTPS Circuit relay origin');
  }
  return url.origin;
}

export async function connectLocalStreet({ origin, dataDir, fetcher = fetch }) {
  origin = relayOrigin(origin);
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const abort = new AbortController();
  async function send(action, body, token, signal) {
    const response = await fetcher(origin + '/api/circuit/relay/' + action, {
      method: 'POST', redirect: 'error', signal,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return { status: response.status };
    }
    return { status: response.status, value: await response.json() };
  }
  const { token, pair } = newLocalPairing();
  const pairDeadline = Date.now() + 5 * 60_000;
  let street, engine, offline = false;
  const profiles = new Map();
  const accounts = {
    isMember: id => profiles.has(id),
    name: id => profiles.get(id)?.name,
    appearance: id => profiles.get(id)?.appearance,
  };
  const worker = (async () => {
    let reply;
    try {
      while (!abort.signal.aborted && (street || Date.now() < pairDeadline)) {
        let response;
        try {
          response = await send('poll', street ? (reply ? { reply } : {}) : { hello: true }, token,
            AbortSignal.any([abort.signal, AbortSignal.timeout(15_000)]));
        } catch {
          await delay(800, undefined, { signal: abort.signal });
          continue;
        }
        if (response.status === 401 || response.status === 410) break;
        if (response.status === 202) {
          await delay(500, undefined, { signal: abort.signal });
          continue;
        }
        if (!response.value) {
          await delay(800, undefined, { signal: abort.signal });
          continue;
        }
        reply = undefined;
        const { job, street: assigned } = response.value;
        if (assigned) {
          if (!streetCode.test(assigned) || (street && assigned !== street)) break;
          street = assigned;
        }
        if (!job) continue;
        const profile = relayProfile(job.profile);
        const frame = parseFrame(job.frame);
        if (!street || !profile || !frame || frame.command || frame.interior || !streetCode.test(job.id ?? '')) break;
        engine ??= createCircuit({ accounts, ledgerPath: join(dataDir, street + '.street.json') });
        if (profiles.size < 100 || profiles.has(profile.id)) profiles.set(profile.id, profile);
        reply = { id: job.id, snapshot: profiles.has(profile.id) ? engine.frame(profile.id, frame) : null };
      }
    } catch (error) {
      if (!abort.signal.aborted) console.error('Local Circuit street stopped:', error.code ?? error.name);
    } finally { offline = true; }
  })();
  return {
    pair, get street() { return street; }, get online() { return !offline && !abort.signal.aborted; },
    async stop() {
      abort.abort();
      try { await send('close', {}, token, AbortSignal.timeout(2500)); } catch { /* The lease also expires. */ }
      await worker;
    },
  };
}

const localAssets = new Map([
  ['/circuit/account.css', ['text/css', './scene/account.css']],
  ['/circuit/assets/animated.png', ['image/png', './scene/assets/animated.png']],
  ['/circuit/assets/icon-32.png', ['image/png', './scene/assets/icon-32.png']],
  ['/circuit/assets/pixelifysans.ttf', ['font/ttf', './scene/assets/pixelifysans.ttf']],
  ['/circuit/assets/jersey15.ttf', ['font/ttf', './scene/assets/jersey15.ttf']],
  ...['map-art.js', 'layout.js', 'environment-layout.js', 'blocks-layout.js', 'extension-art.js',
    'blocks-art.js', 'landscape-art.js', 'street-art.js', 'blocks-world.js', 'ambience.js', 'actors.js',
    'motion.js', 'account-stage.js', 'host/launcher.js'].map(file =>
    ['/circuit/' + file, ['text/javascript', './scene/' + file]]),
]);
const launcherTemplate = new URL('./scene/host/index.html', import.meta.url);
const page = (template, unavailable = false) => template.replace('<!-- launcher-status -->',
  unavailable ? 'Não foi possível contactar o Circuit. Tenta novamente.' : '');

export function createLocalStreetLauncher({ origin, dataDir, publicPort, connect = connectLocalStreet }) {
  origin = relayOrigin(origin);
  const template = readFileSync(launcherTemplate, 'utf8');
  let opening, current;
  const launcher = createServer({ headersTimeout: 5000, requestTimeout: 10000, maxHeaderSize: 8192 }, async (request, response) => {
    const host = '127.0.0.1:' + (publicPort ?? launcher.address().port);
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' " + origin);
    // Keep Origin on the same-origin form POST, and omit the referrer on the portal redirect.
    response.setHeader('Referrer-Policy', 'same-origin');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    if (request.headers.host !== host) { response.writeHead(421); response.end(); return; }
    if (request.method === 'GET' && (request.url === '/' || request.url.startsWith('/?'))) {
      response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(page(template));
      return;
    }
    if (request.method === 'GET' && localAssets.has(request.url)) {
      const [type, source] = localAssets.get(request.url);
      try {
        const content = readFileSync(new URL(source, import.meta.url));
        response.writeHead(200, { 'Content-Type': type });
        response.end(content);
      } catch {
        response.writeHead(404);
        response.end();
      }
      return;
    }
    if (request.method !== 'POST' || request.url !== '/start') { response.writeHead(404); response.end(); return; }
    if (request.headers.origin !== 'http://' + host ||
        (request.headers['sec-fetch-site'] && request.headers['sec-fetch-site'] !== 'same-origin')) {
      response.writeHead(403); response.end(); return;
    }
    request.resume();
    try {
      if (!current?.online) {
        opening ??= connect({ origin, dataDir }).finally(() => { opening = undefined; });
        current = await opening;
      }
      const path = current.street ? '/' : '/#host=' + current.pair;
      const url = new URL(path, origin).href;
      if (request.headers.accept === 'application/json') {
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ url }));
      } else {
        response.writeHead(303, { Location: url });
        response.end();
      }
    } catch {
      response.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' });
      response.end(page(template, true));
    }
  });
  launcher.stopHost = async () => {
    if (opening) try { current = await opening; } catch { /* No device was registered. */ }
    if (current) await current.stop();
  };
  return launcher;
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const origin = process.env.BITBUDDIES_CIRCUIT_RELAY_ORIGIN;
  const dataDir = process.env.BITBUDDIES_CIRCUIT_LOCAL_STREETS;
  if (!dataDir) throw new Error('Configure BITBUDDIES_CIRCUIT_LOCAL_STREETS');
  const bind = process.env.BITBUDDIES_CIRCUIT_LAUNCHER_BIND ?? '127.0.0.1';
  const port = 5921;
  if (!['127.0.0.1', '0.0.0.0'].includes(bind)) throw new Error('Invalid launcher bind');
  const launcher = createLocalStreetLauncher({ origin, dataDir, publicPort: port });
  launcher.listen(port, bind, () => console.log('Local Circuit host launcher: http://127.0.0.1:' + port));
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
    launcher.close();
    void launcher.stopHost();
  });
}
