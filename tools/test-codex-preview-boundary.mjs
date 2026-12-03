import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

if (process.argv.length !== 3) throw new Error('Pass the compiled BitBuddies executable.');
const executable = resolve(process.argv[2]);
const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const runtime = join(repo, '.runtime');
mkdirSync(runtime, { recursive: true });
const scratch = mkdtempSync(join(runtime, 'codex-preview-proof-'));
const client = join(scratch, 'client');
const projects = join(scratch, 'projects');
const project = 'Fixture';
const thread = '54100000-0000-4000-8000-000000000075';
const page = '.runtime/previews/sample/index.html';
const html = '<article><link rel="stylesheet" href="theme.css"><h1>Preview fixture</h1></article>';
const css = 'article { color: rebeccapurple }';
let child;
let log = '';
try {
  for (const dir of [client, join(projects, project), join(scratch, 'usage'), join(scratch, 'profiles')]) {
    mkdirSync(dir, { recursive: true });
  }
  writeFileSync(join(client, 'index.html'), '<title>Office fixture</title>');
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const port = listener.address().port;
  await new Promise((ok, fail) => listener.close(error => error ? fail(error) : ok()));
  const site = 'http://127.0.0.1:' + port;
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^BITBUDDIES_/i.test(key)));
  child = spawn(executable, [], { cwd: scratch, windowsHide: true, env: {
    ...env,
    BITBUDDIES_HOST: '127.0.0.1',
    BITBUDDIES_BIND: '127.0.0.1',
    BITBUDDIES_PORT: String(port),
    BITBUDDIES_IN_DOCKER: '1',
    BITBUDDIES_DATA_DIR: join(scratch, 'state'),
    BITBUDDIES_CLIENT_DIR: client,
    BITBUDDIES_HOST_PROJECTS_DIR: projects,
    BITBUDDIES_CLAUDE_DIRS: join(scratch, 'profiles'),
    BITBUDDIES_CODEX_DIRS: join(scratch, 'profiles'),
    BITBUDDIES_USAGE_DIR: join(scratch, 'usage'),
    BITBUDDIES_UPDATE_CHECK: '0',
  } });
  for (const stream of [child.stdout, child.stderr]) {
    stream.on('data', chunk => { log = (log + chunk).slice(-4096); });
  }
  child.on('error', error => { log += String(error); });
  const http = (path, { method = 'GET', headers = {}, body } = {}) => fetch(site + path, {
    method, redirect: 'manual', signal: AbortSignal.timeout(8500),
    headers: body === undefined ? headers : { 'content-type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const post = (path, body, headers) => http(path, { method: 'POST', headers, body });
  const success = async (result, label) => {
    const response = await result;
    assert(response.ok, label + ' responded ' + response.status);
    return response.json();
  };
  for (let attempt = 0; ; attempt++) {
    try { if ((await http('/api/health')).ok) break; } catch {}
    if (attempt === 80 || child.exitCode !== null) throw new Error('Fixture did not start');
    await delay(50);
  }

  const desk = '/api/bitbuddies/codex';
  const bridge = '/api/host/bitbuddies-codex';
  const hostHeaders = { 'x-bitbuddies-bridge': 'preview-fixture-host' };
  const hello = { projects: [project], attachments: true };
  await success(post(bridge + '/poll', hello, hostHeaders), 'Bridge discovery');
  const tab = await success(post(desk, { project, text: 'Open the fixture preview.' }, { origin: site }), 'First request');
  const batch = await success(post(bridge + '/poll', hello, hostHeaders), 'First request checkout');
  const work = batch.work[0];
  assert.equal(work.tab, tab.id);
  assert.equal(work.project, project);
  assert.equal(work.prompt, 'Open the fixture preview.');
  await success(post(bridge + '/started', { tab: tab.id, work: work.id, thread }, hostHeaders), 'Start receipt');
  await success(post(bridge + '/ack', {
    id: work.id, tab: tab.id, result: { thread, reply: `[Fixture preview](${page})` },
  }, hostHeaders), 'Reply receipt');
  const completed = await success(http(desk), 'Workspace');
  const opened = completed.tabs.find(row => row.id === tab.id);
  const reply = opened.messages.find(row => row.role === 'assistant');
  assert.equal(reply.text, `[Fixture preview](${page})`);
  const filename = encodeURIComponent(page);
  const location = desk + '/' + tab.id + '/files/' + reply.id + '/' + filename + '/view';
  const redirect = await http(location);
  assert.equal(redirect.status, 307);
  const view = redirect.headers.get('location');
  assert(view?.startsWith(location.slice(0, -4) + 'preview-assets/'));
  async function serveFromHost(read, path, body) {
    const claim = await success(post('/api/host/files/poll?wait=1', {}), 'Preview file checkout');
    assert.equal(claim.files.length, 1);
    const [file] = claim.files;
    assert.equal(file.project, project);
    assert.equal(file.path.replaceAll('\\', '/'), path);
    await success(post('/api/host/files/ack', { results: [
      { id: file.id, ok: true, data: Buffer.from(body).toString('base64') },
    ] }), 'Preview file receipt');
    const response = await read;
    assert.equal(response.status, 200);
    assert.equal(await response.text(), body);
    return response.headers;
  }
  const viewHeaders = await serveFromHost(http(view), page, html);
  assert.match(viewHeaders.get('content-security-policy'), /^sandbox allow-scripts;/);
  assert.match(viewHeaders.get('content-security-policy'), /form-action 'none'/);
  assert(!viewHeaders.get('content-security-policy').includes('allow-same-origin'));
  assert.equal(viewHeaders.get('access-control-allow-origin'), null);
  const styles = view.slice(0, -4) + 'theme.css';
  const styleFetch = { origin: 'null', 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'style' };
  const assetHeaders = await serveFromHost(http(styles, { headers: styleFetch }), '.runtime/previews/sample/theme.css', css);
  assert.equal(assetHeaders.get('access-control-allow-origin'), 'null');
  assert.equal(assetHeaders.get('cache-control'), 'no-store');
  assert.equal(assetHeaders.get('x-content-type-options'), 'nosniff');
  assert.equal((await http(view, { headers: styleFetch })).status, 403);
  assert.equal((await http(styles, { method: 'POST', body: {}, headers: styleFetch })).status, 403);
  for (const [method, path, body] of [
    ['PUT', '/api/agents/fixture/character', {name:'Unexpected mutation'}],
    ['POST', '/api/messages', {agent:'fixture',text:'Unexpected message'}],
    ['POST', '/api/pty/fixture/input', {data:'Unexpected input'}],
  ]) {
    assert.equal((await http(path, { method, body, headers: styleFetch })).status, 403, path);
  }
  assert.equal((await success(post('/api/host/files/poll', {}), 'Final file checkout')).files.length, 0);
  console.log('PASS Workspace first request, scoped preview markup and assets, and no authority for edits, messages or PTY.');
} catch (error) {
  console.error(log);
  throw error;
} finally {
  try {
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'close');
      child.kill();
      await closed;
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
