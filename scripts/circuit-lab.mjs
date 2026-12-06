import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseEnv } from 'node:util';
import { fileURLToPath } from 'node:url';
import { loopbackBind, privateBind } from '../circuit/service.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const envClean = () => Object.fromEntries(Object.entries(process.env)
  .filter(([key]) => !/^BITBUDDIES_/i.test(key)));
export const defaultBinary = join(repo, 'target/debug', process.platform === 'win32' ? 'bitbuddies-backend.exe' : 'bitbuddies-backend');
const defaultClient = join(repo, 'bitbuddies-frontend/dist');
const launchLimit = 12_000;

export function prepareClient(root, base = process.env.BITBUDDIES_CIRCUIT_CLIENT_DIR ?? defaultClient) {
  if (!existsSync(join(base, 'index.html'))) throw new Error('Build the BitBuddies client with npm run build:client first');
  const client = join(root, 'client');
  cpSync(base, client, { recursive: true });
  cpSync(join(repo, 'circuit/scene'), join(client, 'circuit'), {
    recursive: true, filter: path => !path.endsWith('.ts'),
  });
  return client;
}

function launch(command, args, cwd, env) {
  const child = spawn(command, args, { cwd, env: { ...envClean(), ...env }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '', err = '', spawnError;
  child.stdout.on('data', chunk => { out = (out + chunk).slice(-4096); });
  child.stderr.on('data', chunk => { err = (err + chunk).slice(-4096); });
  child.on('error', error => { spawnError = error; });
  return {
    alive: () => !spawnError && child.exitCode === null && child.signalCode === null,
    async ready(pattern) {
      const deadline = Date.now() + launchLimit;
      while (Date.now() < deadline) {
        if (spawnError) throw spawnError;
        if (child.exitCode !== null || child.signalCode !== null) break;
        const found = out.match(pattern);
        if (found) return Number(found[1]);
        await delay(50);
      }
      throw new Error(basename(command) + ' failed to start. ' + err);
    },
    async close() {
      if (spawnError || child.exitCode !== null || child.signalCode !== null) return;
      const closed = new Promise(resolve => child.once('close', resolve));
      child.kill();
      await closed;
    },
  };
}

export function labCredentials(root) {
  mkdirSync(root, { recursive: true });
  const path = join(root, 'credentials.json');
  if (!existsSync(path)) {
    const make = () => randomBytes(32).toString('base64url');
    writeFileSync(path, JSON.stringify({ a: make(), b: make() }), { flag: 'wx', mode: 0o600 });
  }
  return { path, tokens: JSON.parse(readFileSync(path, 'utf8')) };
}

const providerKeys = [
  'BITBUDDIES_CIRCUIT_RESEND_KEY', 'BITBUDDIES_CIRCUIT_MAIL_FROM',
  'BITBUDDIES_CIRCUIT_GOOGLE_CLIENT_ID', 'BITBUDDIES_CIRCUIT_GOOGLE_CLIENT_SECRET', 'BITBUDDIES_CIRCUIT_GOOGLE_ORIGINS',
];
function providerSettings(root) {
  const file = join(root, 'providers.env');
  const settings = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
  return Object.fromEntries(providerKeys.flatMap(key => {
    const value = process.env[key] ?? settings[key];
    return value?.trim() ? [[key, value.trim()]] : [];
  }));
}

export async function startService({ root, credentials, providers = {}, bind = '127.0.0.1', port }) {
  if (!privateBind(bind)) throw new Error('Choose a loopback or private IPv4 address for Circuit');
  if (credentials && !loopbackBind(bind)) throw new Error('Circuit test credentials require a loopback bind address');
  if (credentials && Object.keys(providers).length) throw new Error('Real Circuit providers cannot run in the no-login lab mode');
  const identity = credentials ? {
    BITBUDDIES_CIRCUIT_CREDENTIALS_FILE: credentials.path,
    BITBUDDIES_CIRCUIT_LEDGER: join(root, 'addresses.json'),
  } : {
    BITBUDDIES_CIRCUIT_ACCOUNTS: join(root, 'accounts.json'),
    BITBUDDIES_CIRCUIT_LEDGER: join(root, 'account-addresses.json'),
    ...(!(providers.BITBUDDIES_CIRCUIT_RESEND_KEY || providers.BITBUDDIES_CIRCUIT_MAIL_FROM) && {
      BITBUDDIES_CIRCUIT_MAIL_DIR: join(root, 'mail'),
    }),
  };
  const service = launch(process.execPath, [join(repo, 'circuit/service.mjs')], root, {
    BITBUDDIES_CIRCUIT_BIND: bind,
    BITBUDDIES_CIRCUIT_PORT: String(port),
    ...identity,
    ...providers,
  });
  try {
    const actual = await service.ready(/Circuit lab listening on [\d.]+:(\d+)/);
    return { ...service, url: 'http://' + bind + ':' + actual };
  } catch (error) {
    await service.close();
    throw error;
  }
}

export async function startBackend({ root, id, client, binary = defaultBinary, port = 0, url, token }) {
  const state = join(root, 'instance-' + id);
  mkdirSync(state, { recursive: true });
  const backend = launch(binary, [], state, {
    BITBUDDIES_HOST: '127.0.0.1', BITBUDDIES_PORT: String(port), BITBUDDIES_CLIENT_DIR: client,
    BITBUDDIES_DATA_DIR: join(state, 'data'), BITBUDDIES_USAGE_DIR: join(state, 'usage'),
    BITBUDDIES_CLAUDE_DIRS: join(state, 'claude'), BITBUDDIES_CODEX_DIRS: join(state, 'codex'),
    BITBUDDIES_UPDATE_CHECK: '0', BITBUDDIES_TERMINAL: '0', BITBUDDIES_IN_DOCKER: '0',
    BITBUDDIES_DEMO: '0', BITBUDDIES_CIRCUIT_URL: url,
    ...(token && { BITBUDDIES_CIRCUIT_TOKEN: token }),
  });
  try {
    const actual = await backend.ready(/available at http:\/\/127\.0\.0\.1:(\d+)\//);
    return { ...backend, url: 'http://127.0.0.1:' + actual };
  } catch (error) {
    await backend.close();
    throw error;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.env.BITBUDDIES_CIRCUIT_LAB_DIR ?? join(repo, '.runtime/circuit-lab'));
  const binary = resolve(process.env.BITBUDDIES_CIRCUIT_BINARY ?? defaultBinary);
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const bind = process.env.BITBUDDIES_CIRCUIT_BIND ?? '127.0.0.1';
  const localNoLogin = loopbackBind(bind) && existsSync(join(root, 'no-login'));
  const credentials = process.argv.includes('--legacy-credentials') || localNoLogin ? labCredentials(root) : undefined;
  const providers = providerSettings(root);
  const stopFile = join(root, 'stop');
  const children = [];
  let stop = false;
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stop = true; });
  try {
    if (existsSync(stopFile)) throw new Error('Remove the stop file before restarting the lab');
    const client = prepareClient(root);
    const service = await startService({
      root, credentials, providers, bind,
      port: Number(process.env.BITBUDDIES_CIRCUIT_PORT ?? 5910),
    });
    children.push(service);
    const secondary = ['b', Number(process.env.BITBUDDIES_CIRCUIT_B_PORT ?? 5912)];
    const instances = process.argv.includes('--secondary-only') ? [secondary] : [['a', 5911], secondary];
    for (const [id, port] of instances) {
      const backend = await startBackend({ root, id, client, binary, port, url: service.url, token: credentials?.tokens[id] });
      children.push(backend);
      process.stdout.write('BitBuddies ' + id.toUpperCase() + ' · ' + backend.url + '/circuit/\n');
    }
    while (!stop && !existsSync(stopFile)) {
      if (children.some(child => !child.alive())) throw new Error('A Circuit lab process exited');
      await delay(250);
    }
  } finally {
    await Promise.all(children.reverse().map(child => child.close()));
  }
}
