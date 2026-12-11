import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash, X509Certificate } from 'node:crypto';
import { once } from 'node:events';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import net from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';
import { createServer as createVite } from 'vite';
import { createCircuitServer } from '../circuit/service.mjs';
import { circuitMail } from '../circuit/mail.mjs';
import { managedOfficeServer } from '../hosting/managed-office.mjs';

const execute = promisify(execFile);
const runtime = fileURLToPath(new URL('../.runtime/', import.meta.url));
const [binary, frontend] = process.argv.slice(2).filter(arg => !['--managed', '--google'].includes(arg));
const backend = resolve(binary ?? (process.platform === 'win32' ? 'target/debug/bitbuddies-backend.exe' : 'target/debug/bitbuddies-backend'));
const client = resolve(frontend ?? 'bitbuddies-frontend/dist');
const google = process.argv.includes('--google');
const managed = google || process.argv.includes('--managed');
let ownerHost = 'office.pilot.example.test';
let ownerOrigin = 'https://' + ownerHost;
const ownerEmail = 'owner@circuit.test';
const visitorEmail = 'visitor@circuit.test';
await mkdir(runtime, { recursive: true });
const scratch = await mkdtemp(join(runtime, 'owner-web-gateway-'));
const cleanups = [];
const sent = [];
let clock = Date.now(), log = '';
const sleep = ms => delay(ms);

async function listen(server, port = 0) {
  const sockets = new Set();
  server.on('connection', socket => {
    sockets.add(socket);
    socket.once('close', () => sockets.delete(socket));
  });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  cleanups.push(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise(resolve => server.close(resolve));
  });
  return server.address().port;
}

async function waitReady(origin) {
  for (let tries = 0; tries < 75; tries++) {
    const response = await fetch(origin + '/api/health', { signal: AbortSignal.timeout(600) }).catch(() => null);
    if (response?.ok) return;
    await sleep(100);
  }
  assert.fail(log || 'Backend did not start');
}

function bridge(publicToEdge) {
  // Only test authorities can resolve through this private proxy. The browser
  // still sees the final names on port 443, with ordinary HTTPS cookie rules.
  const proxy = http.createServer((_, response) => response.writeHead(400).end());
  proxy.on('connect', (request, browser, head) => {
    browser.on('error', () => browser.destroy());
    if (!publicToEdge.has(request.url)) {
      browser.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    const edge = net.connect(publicToEdge.get(request.url), '127.0.0.1');
    edge.on('error', () => browser.destroy());
    browser.on('close', () => edge.destroy());
    edge.on('close', () => browser.destroy());
    edge.once('connect', () => {
      browser.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head.length) edge.write(head);
      browser.pipe(edge).pipe(browser);
    });
  });
  return proxy;
}

function reverseProxy(key, cert, route, connector) {
  function upstream(req) {
    const host = req.headers.host;
    if (connector) {
      if (!connector.active || !connector.ready || !route.has(host)) return;
      return http.request({ host: '127.0.0.1', port: 4748, agent: false,
        method: req.method, path: req.url, headers: req.headers });
    }
    const port = route.get(host);
    return port && https.request({
      host: '127.0.0.1', port, servername: host, ca: cert, agent: false,
      method: req.method, path: req.url, headers: req.headers,
    });
  }
  const server = https.createServer({ key, cert }, (req, res) => {
    const outgoing = upstream(req);
    if (!outgoing) return res.writeHead(421).end();
    res.on('close', () => outgoing.destroy());
    outgoing.on('error', () => res.headersSent ? res.destroy() : res.writeHead(502).end());
    outgoing.on('response', response => {
      res.writeHead(response.statusCode, response.headers);
      response.on('error', () => res.destroy());
      response.pipe(res);
    });
    req.pipe(outgoing);
  });
  server.on('upgrade', (req, client, head) => {
    const outgoing = upstream(req);
    client.on('error', () => client.destroy());
    if (!outgoing) return client.destroy();
    outgoing.on('response', response => {
      response.resume();
      client.end('HTTP/1.1 ' + response.statusCode + ' Rejected\r\nConnection: close\r\n\r\n');
    });
    outgoing.on('error', () => client.destroy());
    outgoing.on('upgrade', (response, target, buffered) => {
      target.on('error', () => client.destroy());
      target.on('close', () => client.destroy());
      client.on('close', () => target.destroy());
      const headers = [];
      for (let i = 0; i < response.rawHeaders.length; i += 2) {
        headers.push(response.rawHeaders[i] + ': ' + response.rawHeaders[i + 1]);
      }
      client.write(['HTTP/1.1 101 Switching Protocols', ...headers, '', ''].join('\r\n'));
      if (head.length) target.write(head);
      if (buffered.length) client.write(buffered);
      client.pipe(target).pipe(client);
    });
    outgoing.end();
  });
  return server;
}

async function post(page, path, data) {
  return page.evaluate(async ({ path, data }) => {
    const response = await fetch(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    return { status: response.status, data: await response.json() };
  }, { path, data });
}

async function exerciseCodex(page, location, expected) {
  const desk = '/api/bitbuddies/codex';
  const get = path => page.evaluate(async path => {
    const response = await fetch(path);
    if (!response.ok) throw new Error(path + ' returned ' + response.status);
    return response.json();
  }, path);
  const office = await get(desk);
  assert.equal(office.ready, true, 'An explicit authenticated Codex profile is required for the real-engine fixture');
  assert.deepEqual(office.projects, ['fixture']);
  const command = process.platform === 'win32' ? "Get-Content -Raw -LiteralPath 'pilot-delivery.txt'" : 'cat -- pilot-delivery.txt';
  const opened = await post(page, desk, { project: 'fixture',
    text: 'Read pilot-delivery.txt with your terminal tool using exactly this read-only command: '
      + command + '. Reply with its exact text and a relative Markdown link named Pilot file to pilot-delivery.txt. Do not edit any files or use the network.',
  });
  assert.equal(opened.status, 200, JSON.stringify(opened.data));
  const conversation = desk + '/' + opened.data.id + '/conversation';
  let state, reply, messages, approved = false;
  for (let tries = 0; tries < 150 && !reply; tries++) {
    await sleep(600);
    messages = (await get(conversation)).messages;
    state = (await get(desk + '/overview')).tabs.find(tab => tab.id === opened.data.id);
    if (state?.error) assert.fail('Codex turn failed: ' + state.error);
    if (state?.intervention) {
      const request = state.intervention;
      const [requestedCommand, cwd, reason] = request.detail.split('\n');
      const fixtureRead = /^"[a-z]:\\+windows\\+system32\\+windowspowershell\\+v1\.0\\+powershell\.exe" -Command "Get-Content -Raw -LiteralPath 'pilot-delivery\.txt'"$/i;
      assert.ok(!approved && request.title === 'Approve this command?' && request.questions.length === 0
        && fixtureRead.test(requestedCommand) && resolve(cwd).toLowerCase() === dirname(location).toLowerCase() && !reason,
      'Unexpected intervention in the disposable Codex fixture: ' + request.title + ' ' + request.detail);
      assert.equal((await post(page, desk + '/' + opened.data.id + '/decision', { id: request.id, accept: true })).status, 200);
      approved = true;
    }
    reply = messages.find(message => message.role === 'assistant' && message.text.includes(expected));
    if (!reply && messages.some(message => message.role === 'assistant' && !message.queued)) break;
  }
  assert.ok(reply && state.thread, 'Codex did not return the content of the isolated fixture file. State '
    + state?.status + '. Reply ' + messages?.filter(message => message.role === 'assistant')
      .map(message => message.text).join(' ').slice(0, 1000));
  let session, delivery;
  for (let tries = 0; tries < 35 && (!session || !delivery); tries++) {
    await sleep(250);
    session = (await get('/api/sessions/recent')).sessions.find(row => row.sessionId === state.thread);
    delivery = (await get('/api/deliveries')).deliveries.find(row => row.sessionId === state.thread
      && row.attachments.some(attachment => attachment.name === 'pilot-delivery.txt'));
  }
  assert.ok(session && delivery, 'The Codex transcript and the delivered file must both be indexed');
  const transcript = '/api/sessions/' + encodeURIComponent(session.account) + '/' + encodeURIComponent(state.thread) + '/terminal';
  const visible = await page.evaluate(async ({ path, expected }) => {
    const response = await fetch(path, { signal: AbortSignal.timeout(8000) });
    if (!response.ok || !response.headers.get('content-type').startsWith('text/event-stream')) return false;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    try {
      while (text.length < 65536) {
        const { value, done } = await reader.read();
        if (done) return false;
        text += decoder.decode(value, { stream: true });
        if (text.includes(expected)) return true;
      }
      return false;
    } finally { await reader.cancel(); }
  }, { path: transcript, expected });
  assert.equal(visible, true, 'The remote terminal stream must show the live Codex result');
  const attachment = delivery.attachments.find(item => item.name === 'pilot-delivery.txt');
  const fileRoute = '/api/deliveries/file/' + attachment.id;
  assert.equal(await page.evaluate(async path => (await fetch(path)).text(), fileRoute), expected + '\n');
  await page.evaluate(path => {
    const link = document.createElement('a');
    link.id = 'fixture-download';
    link.href = path;
    link.download = 'pilot-delivery.txt';
    link.textContent = 'Download pilot file';
    link.style.cssText = 'position:fixed;top:8px;left:8px;z-index:2147483647;background:white;color:black';
    document.body.append(link);
  }, fileRoute);
  const [file] = await Promise.all([
    page.waitForEvent('download', { timeout: 10_000 }),
    page.locator('#fixture-download').click({ timeout: 5000 }),
  ]);
  assert.equal(await file.failure(), null, 'The browser must complete the download');
  assert.equal(file.suggestedFilename(), 'pilot-delivery.txt');
  assert.deepEqual(await readFile(await file.path()), await readFile(location));
  await post(page, desk + '/' + opened.data.id + '/close', {});
  console.log('Real Codex: reply, terminal output and browser file download passed.');
}

async function enterCode(page, email) {
  const before = sent.length;
  await page.locator('#circuit-email').fill(email);
  await page.locator('#account-email button[type=submit]').click();
  await page.locator('#circuit-code').waitFor();
  assert.equal(sent.length, before + 1);
  assert.equal(sent.at(-1).email, email);
  await page.locator('#circuit-code').fill(sent.at(-1).code);
  await page.locator('#account-code button[type=submit]').click();
}

async function managedLab(env, key, cert, ca, authorityOrigin) {
  const domain = 'pilot.example.test';
  const routes = new Map(), endpoints = new Map();
  const connector = { active: false, ready: false, starts: 0 };
  const edgePort = await listen(reverseProxy(key, cert, routes, connector));
  const proxyPort = await listen(bridge(endpoints));
  const credential = 'fixture-'.padEnd(43, 'x');
  // The fake connector only signals its lifetime. No connections leave loopback.
  const control = await listen(net.createServer(socket => {
    socket.on('error', () => socket.destroy());
    socket.once('data', token => {
      if (token.toString() !== credential) return socket.destroy();
      connector.active = true;
      connector.starts++;
      socket.once('close', () => { connector.active = false; });
    });
  }));
  await writeFile(join(scratch, 'tunnel'), `
    import net from 'node:net';
    const socket = net.connect(${control}, '127.0.0.1');
    const parent = process.ppid;
    setInterval(() => {
      try { process.kill(parent, 0); } catch { process.exit(); }
    }, 100).unref();
    socket.on('connect', () => socket.write(process.env.TUNNEL_TOKEN));
    socket.on('error', () => process.exit(1));
    socket.on('close', () => process.exit());
  `);
  const broker = managedOfficeServer({ circuit: authorityOrigin, file: join(scratch, 'registry.json'), tls: { key, cert },
    async ensure(row, save) {
      if (!row.tunnel) save('10403000-abcd-0000-dfed-eeeec3021000');
      ownerHost = row.name + '.' + domain;
      ownerOrigin = 'https://' + ownerHost;
      for (const host of [ownerHost, 'p4800--' + ownerHost, 'p4801--' + ownerHost]) {
        routes.set(host, 4748);
        endpoints.set(host + ':443', edgePort);
      }
      return { host: ownerHost, token: credential };
    },
  });
  let identity;
  let brokerPort;
  if (google) {
    const { identityFixture } = await import('../hosting/owner-web-edge/fixture.mjs');
    ownerHost = 'office-' + 'f'.repeat(24) + '.' + domain;
    ownerOrigin = 'https://' + ownerHost;
    for (const host of [ownerHost, 'p4800--' + ownerHost, 'p4801--' + ownerHost]) {
      routes.set(host, 4748);
      endpoints.set(host + ':443', edgePort);
    }
    identity = await identityFixture({ [ownerHost]: credential });
    cleanups.push(identity.close);
    brokerPort = await listen(https.createServer({ key, cert }, async (req, res) => {
      const body = [];
      for await (const chunk of req) body.push(chunk);
      const reply = await identity.request(req.url, { method: req.method, headers: req.headers,
        ...(body.length ? { body: Buffer.concat(body) } : {}) });
      res.writeHead(reply.status, Object.fromEntries(reply.headers)).end(await reply.text());
    }));
    authorityOrigin = 'https://127.0.0.1:' + brokerPort;
  } else brokerPort = await listen(broker);
  Object.assign(env, {
    BITBUDDIES_MANAGED_OFFICE_ORIGIN: 'https://127.0.0.1:' + brokerPort,
    BITBUDDIES_MANAGED_CIRCUIT_ORIGIN: authorityOrigin, BITBUDDIES_MANAGED_OFFICE_DOMAIN: domain,
    BITBUDDIES_CIRCUIT_CA_FILE: ca, BITBUDDIES_MANAGED_CA_FILE: ca,
    BITBUDDIES_CLOUDFLARED_BIN: process.execPath,
    HTTPS_PROXY: 'http://127.0.0.1:' + proxyPort, NO_PROXY: '127.0.0.1,localhost',
  });
  return { proxyPort, edgePort, connector, identity };
}

async function enterGoogle(page, lab, user = 'alice') {
  await page.route('https://accounts.google.com/o/oauth2/v2/auth**', async route => {
    const target = await lab.identity.grant(route.request().url(), user);
    await route.fulfill({ status: 303, headers: { location: target.href } });
  }, { times: 1 });
  const finish = page.waitForResponse(response => response.request().method() === 'POST'
    && response.request().postDataJSON()?.action === 'google_finish');
  await page.locator('#account-google').waitFor();
  assert.equal(await page.locator('#circuit-email').isVisible(), false);
  await page.locator('#account-google').click();
  assert.equal((await finish).status(), user === 'alice' ? 200 : 403);
}

try {
  const tlsDir = join(scratch, 'tls');
  const projects = join(scratch, 'projects');
  const demo = join(projects, 'fixture');
  const site = join(demo, '.runtime', 'previews', 'tiny');
  const viteRoot = join(demo, 'development');
  const codexHome = join(scratch, 'home', 'codex');
  await Promise.all([tlsDir, join(site, 'assets'), viteRoot, join(codexHome, 'sessions')].map(path => mkdir(path, { recursive: true })));
  const writeStatic = n => writeFile(join(site, 'index.html'),
    '<link rel="stylesheet" href="assets/colors.css"><h1>Static ' + n + '</h1>');
  await writeStatic(1);
  await writeFile(join(site, 'assets', 'colors.css'), 'h1 { color: rgb(1, 42, 87) }');
  await writeFile(join(viteRoot, 'index.html'), '<h1>Dynamic preview</h1><script type="module" src="/main.js"></script>');
  await writeFile(join(viteRoot, 'main.js'), 'import "./colors.css"; window.startCount = (window.startCount || 0) + 1;');
  const writeStyle = color => writeFile(join(viteRoot, 'colors.css'), 'h1 { color: ' + color + ' }');
  await writeStyle('rgb(10, 20, 30)');
  const keyFile = join(tlsDir, 'server.key');
  const certFile = join(tlsDir, 'server.crt');
  await execute(process.env.BITBUDDIES_FIXTURE_OPENSSL ?? 'openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
    '-subj', '/CN=*.pilot.example.test', '-addext', 'subjectAltName=DNS:*.pilot.example.test,IP:127.0.0.1',
    '-keyout', keyFile, '-out', certFile,
  ], { cwd: scratch, windowsHide: true });
  const [key, cert] = await Promise.all([readFile(keyFile), readFile(certFile)]);
  if (managed) tls.setDefaultCACertificates([cert.toString()]);
  const authority = createCircuitServer({
    accountPath: join(scratch, 'accounts.json'), ledgerPath: join(scratch, 'addresses.json'),
    tls: managed ? { key, cert } : undefined,
    sendCode: circuitMail({ key: 'test', from: 'sender@circuit.test', fetcher: async (url, opts) => {
      assert.equal(url, 'https://api.resend.com/emails');
      const { to, text } = JSON.parse(opts.body);
      assert.equal(to.length, 1);
      sent.push({ email: to[0], code: text.match(/\b\d{6}\b/)[0] });
      return Response.json({ id: 'fixture' });
    } }),
    now: () => clock,
  });
  const authorityPort = await listen(authority);
  const authorityOrigin = (managed ? 'https' : 'http') + '://127.0.0.1:' + authorityPort;

  const reserved = [net.createServer(), net.createServer()];
  const [localPort, remotePort] = await Promise.all(reserved.map(server => listen(server)));
  await Promise.all(reserved.map(server => new Promise(resolve => server.close(resolve))));
  const localOrigin = 'http://127.0.0.1:' + localPort;
  const inherited = Object.fromEntries(Object.entries(process.env)
    .filter(([name]) => !/^(?:BITBUDDIES_|OPENAI_|CODEX_|CLAUDE_|AGY_|GEMINI_|ANTHROPIC_)/i.test(name)));
  const env = {
    ...inherited, TMP: scratch, TEMP: scratch, TMPDIR: scratch,
    HOME: join(scratch, 'home'), USERPROFILE: join(scratch, 'home'),
    CODEX_HOME: codexHome, BITBUDDIES_CODEX_DIRS: codexHome,
    BITBUDDIES_HOST: '127.0.0.1', BITBUDDIES_PORT: String(localPort),
    BITBUDDIES_IN_DOCKER: '0', BITBUDDIES_CLIENT_DIR: client,
    BITBUDDIES_DATA_DIR: join(scratch, 'data'), BITBUDDIES_PROJECTS_DIR: projects,
    BITBUDDIES_PREVIEW_PORTS: '22600-22609', BITBUDDIES_UPDATE_CHECK: '0',
  };
  const lab = managed ? await managedLab(env, key, cert, certFile, authorityOrigin) : null;
  if (google) env.BITBUDDIES_CIRCUIT_URL = authorityOrigin;
  if (!lab) Object.assign(env, {
    BITBUDDIES_REMOTE_ENABLED: '1', BITBUDDIES_REMOTE_HOST: '127.0.0.1',
    BITBUDDIES_REMOTE_PORT: String(remotePort), BITBUDDIES_REMOTE_ALLOW: 'full',
    BITBUDDIES_REMOTE_TLS_DIR: tlsDir, BITBUDDIES_REMOTE_WEB_HOST: ownerHost,
    BITBUDDIES_CIRCUIT_URL: authorityOrigin,
  });
  const realAuth = !managed && process.env.BITBUDDIES_FIXTURE_REAL_CODEX_AUTH;
  const realFile = join(demo, 'pilot-delivery.txt');
  const expected = 'BITBUDDIES_ISOLATED_REMOTE_OWNER_314159';
  if (realAuth) {
    await copyFile(realAuth, join(codexHome, 'auth.json'));
    await writeFile(realFile, expected + '\n');
  }

  const vite = await createVite({ configFile: false, root: viteRoot, cacheDir: join(scratch, 'vite-cache'),
    logLevel: 'error', server: { host: '127.0.0.1', port: 0, ws: { protocol: 'wss', clientPort: 443 } },
  });
  cleanups.push(() => vite.close());
  await vite.listen();
  const vitePort = vite.httpServer.address().port;
  async function startOffice() {
    const child = spawn(backend, [], { cwd: scratch, env, windowsHide: true });
    const exited = once(child, 'close');
    const stop = async () => {
      if (child.exitCode === null && child.signalCode === null) child.kill();
      await exited;
    };
    cleanups.push(stop);
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', data => { log = (log + data).slice(-2000); });
    }
    await waitReady(localOrigin);
    return stop;
  }
  const stopOffice = await startOffice();
  // Enrol a real second test account at the authority, without changing the owner link.
  const authorityAccount = async (action, data) => {
    const response = await fetch(authorityOrigin + '/v1/circuit/account/' + action, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    });
    assert.ok(response.ok, action + ' returned ' + response.status);
    return response.json();
  };
  const visitorChallenge = await authorityAccount('request-code', { email: visitorEmail });
  const visitorCode = sent.at(-1).code;
  const visitor = await authorityAccount('verify-code', { challenge: visitorChallenge.challenge, code: visitorCode });
  const street = await authorityAccount('choose-name', { ticket: visitor.ticket, name: 'Visitor' });
  assert.equal(street.state, 'signed_in');

  const preview = (...args) => execute(backend, ['preview', 'open', ...args, '--session', 'fixture-session',
    '--office', String(localPort)], { cwd: demo, env, windowsHide: true });
  const publishStatic = () => preview('--dir', site, '--label', 'Static fixture');
  await publishStatic();
  await preview('--port', String(vitePort), '--label', 'Vite fixture');
  const registry = (await (await fetch(localOrigin + '/api/previews')).json()).previews;
  assert.equal(registry.length, 2);
  const route = new Map([[ownerHost, remotePort]]);
  for (const entry of registry) {
    const name = 'p' + entry.port + '--' + ownerHost;
    route.set(name, entry.port);
  }
  const edgePort = lab?.edgePort ?? await listen(reverseProxy(key, cert, route));
  const proxyPort = lab?.proxyPort ?? await listen(bridge(new Map([...route.keys()].map(name => [name + ':443', edgePort]))));
  const certificatePin = createHash('sha256')
    .update(new X509Certificate(cert).publicKey.export({ format: 'der', type: 'spki' })).digest('base64');
  const browser = await chromium.launch({ channel: 'chrome', headless: true,
    proxy: { server: 'http://127.0.0.1:' + proxyPort, bypass: '127.0.0.1' },
    args: ['--ignore-certificate-errors-spki-list=' + certificatePin],
    downloadsPath: scratch, env: { ...process.env, TMP: scratch, TEMP: scratch, TMPDIR: scratch },
  });
  cleanups.push(() => browser.close());
  const operator = await browser.newPage({ locale: 'en-US' });
  operator.setDefaultTimeout(12_000);
  if (!lab) assert.equal((await operator.goto(ownerOrigin)).status(), 503, 'A fresh backend must not expose the office');
  assert.equal((await fetch(localOrigin + '/api/host/remote-access', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"enabled":true}',
  })).status, 403, 'The local switch requires a same-origin POST');
  await operator.goto(localOrigin, { waitUntil: 'domcontentloaded' });
  await operator.locator('button[aria-controls="ui-settings"]').evaluate(button => button.click());
  const settings = operator.getByRole('region', { name: 'Remote access', exact: true });
  await settings.getByRole('link', { name: 'Connect Circuit account' }).click();
  if (google) await enterGoogle(operator, lab);
  else {
    await enterCode(operator, ownerEmail);
    await operator.locator('#circuit-name').fill('Owner');
    await operator.locator('#account-name button[type=submit]').click();
  }
  await operator.waitForURL(localOrigin + '/');
  if (google) {
    assert.equal((await post(operator, '/api/circuit/account', { action: 'status' })).data.state, 'signed_out',
      'Connecting the owner must not sign in to a street');
    assert.equal((await post(operator, '/api/host/remote-access/account', { action: 'status' })).data.state, 'signed_in');
  }
  await operator.locator('button[aria-controls="ui-settings"]').evaluate(button => button.click());
  await settings.getByText('Remote access is off.').waitFor();
  if (lab) assert.equal(lab.connector.starts, 0);
  await settings.getByRole('button', { name: 'Enable remote access' }).click();
  const publicLink = settings.getByRole('link', { name: 'Open remote office' });
  if (lab) {
    await settings.getByText('Waiting for the remote address…').waitFor();
    assert.equal(await publicLink.count(), 0);
    lab.connector.ready = true;
  }
  await publicLink.waitFor();
  assert.equal(await publicLink.getAttribute('href'), ownerOrigin + '/');
  if (lab) assert.equal(lab.connector.starts, 1);
  const previewOrigin = new Map(registry.map(entry => [
    entry.id, 'https://p' + (lab ? 4800 + entry.port - 22600 : entry.port) + '--' + ownerHost,
  ]));
  const profiles = [];
  for (let i = 0; i < 3; i++) {
    const context = await browser.newContext({ locale: 'en-US', acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(12_000);
    await page.goto(ownerOrigin, { waitUntil: 'domcontentloaded' });
    assert.equal(new URL(page.url()).pathname, '/circuit/login/');
    profiles.push({ context, page });
  }
  const [first, other, denied] = profiles;
  await first.page.locator(google ? '#account-google' : '#circuit-email').waitFor();
  assert.equal(await first.page.locator('#account-remote-certificate').isVisible(), false);
  const remoteSignIn = (page, action, data = {}) => post(page, '/api/remote/login', { action, ...data });
  const mailCount = sent.length;
  if (google) await enterGoogle(denied.page, lab, 'bob');
  else {
    assert.equal((await remoteSignIn(denied.page, 'request_code', { email: visitorEmail })).status, 200);
    assert.equal(sent.length, mailCount, 'No owner code is sent to the visitor');
    assert.equal((await remoteSignIn(denied.page, 'verify_code', { code: visitorCode })).status, 401);
  }
  const privatePaths = ['/api/snapshot', '/api/sessions/recent', '/api/deliveries', '/api/previews'];
  for (const path of privatePaths) {
    assert.equal(await denied.page.evaluate(async path => (await fetch(path)).status, path), 401);
  }
  for (const { page } of [first, other]) {
    clock += 31_000;
    if (google) await enterGoogle(page, lab);
    else await enterCode(page, ownerEmail);
    await page.waitForURL(ownerOrigin + '/');
    assert.equal(new URL(page.url()).pathname, '/');
    for (const path of privatePaths) assert.equal(await page.evaluate(async path => (await fetch(path)).status, path), 200);
  }
  assert.equal(await other.page.evaluate(async () => (await fetch('/api/host/remote-access')).status), 403,
    'Even an authenticated remote owner cannot change the switch');
  assert.equal((await post(other.page, '/api/host/remote-access/account', { action: 'logout' })).status, 403,
    'Only the host can change the linked account');
  if (realAuth) await exerciseCodex(first.page, realFile, expected);
  const list = await first.page.evaluate(async () => (await (await fetch('/api/previews')).json()).previews);
  for (const entry of list) assert.equal(entry.origin, previewOrigin.get(entry.id));
  const makeLink = async (page, entry) => {
    const link = await post(page, '/api/previews/' + entry.id + '/link', {});
    assert.equal(link.status, 200);
    assert.equal(new URL(link.data.url).origin, previewOrigin.get(entry.id));
    return link.data.url;
  };
  const staticEntry = registry.find(entry => entry.target === undefined);
  const staticLink = await makeLink(first.page, staticEntry);
  for (const profile of [denied, other]) {
    const tab = await profile.context.newPage();
    await tab.goto(staticLink, { waitUntil: 'domcontentloaded' });
    assert.equal(new URL(tab.url()).origin, ownerOrigin);
    await tab.close();
  }
  const staticTab = await first.context.newPage();
  await staticTab.goto(staticLink, { waitUntil: 'domcontentloaded' });
  assert.equal(await staticTab.locator('h1').textContent(), 'Static 1');
  assert.equal(await staticTab.locator('h1').evaluate(node => getComputedStyle(node).color), 'rgb(1, 42, 87)');
  const proofCookies = await first.context.cookies(staticTab.url());
  assert.ok(proofCookies.some(cookie => cookie.name === '__Host-bitbuddies_preview_owner' && cookie.httpOnly && cookie.secure
    && cookie.domain === new URL(staticTab.url()).hostname));
  assert.ok(!proofCookies.some(cookie => cookie.name === '__Host-bitbuddies_remote'));
  assert.ok(!(await first.context.cookies(ownerOrigin)).some(cookie => cookie.name === '__Host-bitbuddies_preview_owner'));
  await writeStatic(2);
  await publishStatic();
  await staticTab.reload({ waitUntil: 'domcontentloaded' });
  assert.equal(await staticTab.locator('h1').textContent(), 'Static 2');
  await first.page.evaluate(src => {
    const frame = document.createElement('iframe');
    frame.id = 'fixture-preview';
    frame.src = src;
    document.body.append(frame);
  }, await makeLink(first.page, staticEntry));
  assert.equal(await first.page.frameLocator('#fixture-preview').locator('h1').textContent(), 'Static 2');
  await first.page.locator('#fixture-preview').evaluate(frame => frame.remove());

  const dynamicEntry = registry.find(entry => entry.target === vitePort);
  const dynamicTab = await first.context.newPage();
  const dynamicLink = await makeLink(first.page, dynamicEntry);
  const [socket] = await Promise.all([
    dynamicTab.waitForEvent('websocket', { timeout: 12_000 }),
    dynamicTab.goto(dynamicLink, { waitUntil: 'domcontentloaded' }),
  ]);
  assert.equal(new URL(socket.url()).host, new URL(dynamicTab.url()).host);
  await dynamicTab.waitForFunction(() => getComputedStyle(document.querySelector('h1')).color === 'rgb(10, 20, 30)');
  await writeStyle('rgb(90, 80, 70)');
  await dynamicTab.waitForFunction(() => getComputedStyle(document.querySelector('h1')).color === 'rgb(90, 80, 70)');
  assert.equal(await dynamicTab.evaluate(() => window.startCount), 1);
  const [officeCookie] = (await first.context.cookies(ownerOrigin)).filter(cookie => cookie.name === '__Host-bitbuddies_remote');
  assert.ok(officeCookie?.httpOnly && officeCookie.secure && officeCookie.domain === ownerHost);
  const probeOffice = async headers => {
    const request = https.get({ hostname: '127.0.0.1', port: edgePort, servername: ownerHost, ca: cert,
      path: '/api/snapshot', headers: { host: ownerHost, ...headers }, signal: AbortSignal.timeout(5000) });
    const [response] = await once(request, 'response');
    response.resume();
    return response.statusCode;
  };
  assert.equal(await probeOffice({ cookie: officeCookie.name + '=' + officeCookie.value,
    origin: new URL(dynamicTab.url()).origin, 'sec-fetch-site': 'same-site' }), 403,
  'A preview cannot use the owner cookie on the office API');
  const previewProof = proofCookies.find(cookie => cookie.name === '__Host-bitbuddies_preview_owner');
  assert.equal(await probeOffice({ cookie: officeCookie.name + '=' + previewProof.value }), 401,
    'A preview proof cannot authenticate the office');
  const [signedOut] = await Promise.all([
    post(first.page, '/api/remote/logout', {}),
    socket.waitForEvent('close', { timeout: 5_000 }),
  ]);
  assert.equal(signedOut.status, 200);
  await staticTab.reload({ waitUntil: 'domcontentloaded' });
  assert.equal(staticTab.url(), ownerOrigin + '/circuit/login/');
  assert.equal(await other.page.evaluate(async () => (await fetch('/api/snapshot')).status), 200);
  const secondPreview = await other.context.newPage();
  const secondLink = await makeLink(other.page, dynamicEntry);
  const [secondSocket] = await Promise.all([
    secondPreview.waitForEvent('websocket', { timeout: 12_000 }),
    secondPreview.goto(secondLink, { waitUntil: 'domcontentloaded' }),
  ]);
  await Promise.all([
    secondSocket.waitForEvent('close', { timeout: 5_000 }),
    settings.getByRole('button', { name: 'Disable remote access' }).click(),
  ]);
  await publicLink.waitFor({ state: 'hidden' });
  if (lab) {
    for (let i = 0; i < 50 && lab.connector.active; i++) await sleep(20);
    assert.equal(lab.connector.active, false);
  }
  assert.equal(await other.page.evaluate(async () => (await fetch('/api/snapshot')).status), lab ? 421 : 503);
  await settings.getByRole('button', { name: 'Enable remote access' }).click();
  await publicLink.waitFor();
  if (lab) assert.equal(lab.connector.starts, 2);
  assert.equal(await other.page.evaluate(async () => (await fetch('/api/snapshot')).status), 401,
    'Re-enabling does not bring back any previous session');
  if (lab) {
    const initialAddress = ownerOrigin;
    const delivered = sent.length;
    await stopOffice();
    for (let i = 0; i < 80 && lab.connector.active; i++) await sleep(25);
    assert.equal(lab.connector.active, false);
    await startOffice();
    const status = async () => (await fetch(localOrigin + '/api/host/remote-access')).json();
    for (let i = 0; i < 80 && !(await status()).url; i++) await sleep(100);
    const restored = await status();
    assert.equal(restored.url, initialAddress, JSON.stringify({ restored, connector: lab.connector, log }));
    assert.equal(lab.connector.starts, 3);
    assert.equal(sent.length, delivered, 'Restart does not require another host code');
    assert.equal(await other.page.evaluate(async () => (await fetch('/api/snapshot')).status), 401);
  }
  await settings.getByRole('button', { name: 'Disable remote access' }).click();
  await publicLink.waitFor({ state: 'hidden' });
  console.log(google ? 'Managed office (simulated Google and tunnel)' : lab ? 'Managed office (simulated tunnel and mail)' : 'Owner gateway',
    'passed local registration, activation, owner isolation, HTTPS previews, Vite HMR, logout and host-wide revocation.');
} finally {
  try {
    const errors = [];
    for (const cleanup of cleanups.reverse()) {
      try { await cleanup(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, 'Could not stop the owner gateway fixture');
  } finally {
    await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
