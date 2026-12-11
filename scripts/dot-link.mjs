#!/usr/bin/env node
// Links a Dot (ChatGPT) to this BitBuddies office.
//
//   npm run dot:link                  start the tunnel and issue a connector URL for "Salazar"
//   npm run dot:link -- --dot Name    issue the URL for another Dot name
//   npm run dot:link -- --status      show the link and the recorded Dot requests
//   npm run dot:link -- --coauthor    print the trailer for this Codex thread, if linked
//   npm run dot:link -- --revoke      revoke the token and stop the tunnel
//
// Each new link revokes the previous token. Paste the URL printed here as the MCP server URL
// of the BitBuddies connector in ChatGPT, then allow that connector in the Dot.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dotCoauthorTrailer } from './dot-coauthor.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = name => args.includes(name);
const option = name => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

function port() {
  if (process.env.BITBUDDIES_PORT) return process.env.BITBUDDIES_PORT;
  try {
    const match = readFileSync(join(root, '.env'), 'utf8').match(/^BITBUDDIES_PORT=(\d+)\s*$/m);
    if (match) return match[1];
  } catch {}
  return '4747';
}

const office = `http://127.0.0.1:${port()}`;

async function api(path, body) {
  const response = await fetch(office + path, {
    signal: AbortSignal.timeout(8000),
    ...(body === undefined ? {} : {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: office },
      body: JSON.stringify(body),
    }),
  });
  if (!response.ok) throw new Error(`BitBuddies answered ${path} with HTTP ${response.status}.`);
  return response.json();
}

function compose(...command) {
  execFileSync('docker', ['compose', '-f', join(root, 'docker-compose.yml'), '--profile', 'dot', ...command], {
    cwd: root, stdio: ['ignore', 'ignore', 'inherit'],
  });
}

async function main() {
  if (flag('--coauthor')) {
    const sessionId = flag('--session') ? option('--session') : process.env.CODEX_THREAD_ID;
    if (!sessionId || sessionId.startsWith('--')) throw new Error('Provide --session ID or run inside the Codex thread.');
    const state = await api('/api/dot');
    const trailer = dotCoauthorTrailer(state.requests, sessionId);
    if (!trailer) throw new Error('This Codex thread has no usable Dot delegation in BitBuddies.');
    console.log(trailer);
    return;
  }
  if (flag('--status')) {
    const state = await api('/api/dot');
    console.log(state.linked ? `Linked Dot: ${state.dot}` : 'No Dot is linked.');
    console.log(state.tunnel ? `Tunnel: https://${state.tunnel}` : 'Tunnel: not running.');
    for (const request of state.requests) {
      console.log(`- ${request.requestId} · ${request.project} · ${request.status} · session ${request.sessionId ?? 'pending'}`);
    }
    return;
  }
  if (flag('--revoke')) {
    await api('/api/dot/unlink', {});
    compose('rm', '--stop', '--force', 'bitbuddies-dot-tunnel');
    console.log('The Dot token was revoked and the tunnel stopped. Remove the connector in ChatGPT as well.');
    return;
  }
  const dot = option('--dot') ?? 'Salazar';
  compose('up', '--detach', 'bitbuddies-dot-tunnel');
  let tunnel;
  for (let attempt = 0; attempt < 60 && !tunnel; attempt++) {
    tunnel = (await api('/api/dot').catch(() => ({}))).tunnel;
    if (!tunnel) await new Promise(resolve => setTimeout(resolve, 1000));
  }
  if (!tunnel) throw new Error('The tunnel did not report a public address within one minute.');
  const link = await api('/api/dot/link', { dot });
  if (!link.connectorUrl) throw new Error('BitBuddies could not read the tunnel address.');
  console.log(`Dot: ${link.dot}`);
  console.log(`Connector URL (keep it private, it works as a password):\n${link.connectorUrl}`);
  console.log('\nIn ChatGPT, set this as the MCP server URL of the BitBuddies connector (no authentication),');
  console.log(`then allow the connector for ${link.dot}. Any earlier connector URL no longer works.`);
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
