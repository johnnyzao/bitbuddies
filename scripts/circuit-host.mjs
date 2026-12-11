import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpsRequest } from 'node:https';
import { homedir, networkInterfaces, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { healthReplyLimit, isCircuitHealth } from '../circuit/protocol.mjs';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));
const defaultDataDir = process.env.BITBUDDIES_CIRCUIT_DATA_DIR || join(homedir(), '.bitbuddies', 'circuit');
const defaultPort = Number(process.env.BITBUDDIES_CIRCUIT_HOST_PORT || 5916);
const dockerGatewayIp = '192.168.65.254';

function fail(message) {
  process.stderr.write(message + '\n');
  process.exit(1);
}

function run(exe, args, options = {}) {
  const result = spawnSync(exe, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    windowsHide: true,
    stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    input: options.input,
    env: options.env ?? process.env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !options.allowFailure) {
    const detail = options.capture && (result.stderr?.trim() || result.stdout?.trim());
    throw new Error(detail || `${exe} ${args.join(' ')} exited with code ${result.status}`);
  }
  return result;
}

function findOpenSsl() {
  const candidates = [
    process.env.BITBUDDIES_OPENSSL_BIN,
    'openssl',
    ...(process.platform === 'win32' ? ['C:\\Program Files\\Git\\usr\\bin\\openssl.exe'] : []),
  ].filter(Boolean);
  for (const bin of candidates) {
    const check = spawnSync(bin, ['version'], { encoding: 'utf8', windowsHide: true });
    if (!check.error && check.status === 0) return bin;
  }
  throw new Error('OpenSSL is required to generate the Circuit TLS certificate. Set BITBUDDIES_OPENSSL_BIN or install OpenSSL.');
}

function isPrivateIpv4(ip) {
  const parts = String(ip).split('.');
  if (parts.length !== 4 || parts.some(p => !/^(?:0|[1-9][0-9]{0,2})$/.test(p) || Number(p) > 255)) return false;
  const [a, b] = parts.map(Number);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function detectLanIp() {
  const override = process.env.BITBUDDIES_CIRCUIT_LAN_IP?.trim();
  if (override) {
    if (!isPrivateIpv4(override)) throw new Error(`Invalid BITBUDDIES_CIRCUIT_LAN_IP: ${override}`);
    return override;
  }
  const virtualPattern = /vethernet|wsl|docker|hyper-v|virtualbox|vmware|loopback|tailscale|zerotier/i;
  const candidates = [];
  for (const [name, entries] of Object.entries(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal || !isPrivateIpv4(entry.address)) continue;
      if (entry.address === dockerGatewayIp) continue;
      candidates.push({ name, address: entry.address, virtual: virtualPattern.test(name) });
    }
  }
  candidates.sort((a, b) => Number(a.virtual) - Number(b.virtual) || Number(!a.address.startsWith('192.168.')) - Number(!b.address.startsWith('192.168.')));
  return candidates[0]?.address ?? null;
}

function certHasSans(openssl, certPath, requiredIps) {
  if (!existsSync(certPath)) return false;
  const out = run(openssl, ['x509', '-in', certPath, '-noout', '-ext', 'subjectAltName'], { capture: true, allowFailure: true });
  if (out.status !== 0) return false;
  return requiredIps.every(ip => out.stdout.includes(`IP Address:${ip}`));
}

function ensureTlsCertificate(tlsDir, sanIps) {
  mkdirSync(tlsDir, { recursive: true, mode: 0o700 });
  const keyPath = join(tlsDir, 'local-key.pem');
  const certPath = join(tlsDir, 'local-ca.pem');
  const openssl = findOpenSsl();
  if (existsSync(keyPath) && certHasSans(openssl, certPath, sanIps)) {
    return { keyPath, certPath, regenerated: false };
  }
  const tempDir = mkdtempSync(join(tmpdir(), 'bitbuddies-circuit-tls-'));
  const confPath = join(tempDir, 'openssl.cnf');
  const altNames = sanIps.map((ip, idx) => `IP.${idx + 1} = ${ip}`).join('\n');
  writeFileSync(confPath, `[req]
distinguished_name = dn
x509_extensions = v3_ca
prompt = no

[dn]
CN = bitbuddies-circuit-local

[v3_ca]
basicConstraints = critical,CA:TRUE,pathlen:0
keyUsage = critical,digitalSignature,keyEncipherment,keyCertSign
extendedKeyUsage = serverAuth
subjectAltName = @alt_names

[alt_names]
${altNames}
`, 'utf8');
  try {
    run(openssl, [
      'req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1',
      '-nodes', '-days', '3650', '-keyout', keyPath, '-out', certPath, '-config', confPath,
    ], { capture: true });
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
  return { keyPath, certPath, regenerated: true };
}

function probeHealth(urlString, caPem) {
  const url = new URL('/health', urlString);
  return new Promise(resolveProbe => {
    const req = httpsRequest({
      hostname: url.hostname,
      port: url.port || 443,
      path: url.pathname,
      method: 'GET',
      ...(caPem ? { ca: caPem } : {}),
      signal: AbortSignal.timeout(4000),
    }, res => {
      const isJson = res.headers['content-type']?.split(';')[0].trim().toLowerCase() === 'application/json';
      if (res.statusCode !== 200 || !isJson || Number(res.headers['content-length']) > healthReplyLimit) {
        res.destroy();
        resolveProbe(false);
        return;
      }
      const chunks = [];
      let bytes = 0;
      res.on('data', chunk => {
        bytes += chunk.length;
        if (bytes <= healthReplyLimit) chunks.push(chunk);
        else { res.destroy(); resolveProbe(false); }
      });
      res.on('error', () => resolveProbe(false));
      res.on('aborted', () => resolveProbe(false));
      res.on('end', () => {
        try { resolveProbe(isCircuitHealth(JSON.parse(Buffer.concat(chunks).toString('utf8')))); }
        catch { resolveProbe(false); }
      });
    });
    req.on('error', () => resolveProbe(false));
    req.end();
  });
}

async function waitForTunnelUrl(attempts = 40) {
  let foundUrl = null;
  for (let i = 0; i < attempts; i++) {
    const logs = run('docker', ['logs', '--tail', '120', 'bitbuddies-circuit-tunnel'], { capture: true, allowFailure: true });
    const combined = `${logs.stdout ?? ''}\n${logs.stderr ?? ''}`;
    const matches = combined.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/gi);
    if (matches?.length) foundUrl = matches[matches.length - 1];
    if (foundUrl && combined.includes('Registered tunnel connection')) {
      await new Promise(r => setTimeout(r, 3000));
      return foundUrl;
    }
    await new Promise(r => setTimeout(r, 500));
  }
  return foundUrl;
}

async function waitForHealth(urlString, caPem, attempts = 20) {
  for (let i = 0; i < attempts; i++) {
    if (await probeHealth(urlString, caPem)) return true;
    await new Promise(r => setTimeout(r, 500));
  }
  return false;
}

function dockerContainerExists(name) {
  const check = run('docker', ['container', 'inspect', name], { capture: true, allowFailure: true });
  return check.status === 0;
}

function readContainerFile(container, path) {
  const res = run('docker', ['exec', container, 'cat', path], { capture: true, allowFailure: true });
  return res.status === 0 ? res.stdout : null;
}

function writeContainerFile(container, path, content) {
  const res = spawnSync('docker', ['exec', '-i', container, 'sh', '-c', `umask 077 && cat > "$1"`, '--', path], {
    input: content,
    encoding: 'utf8',
    windowsHide: true,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(res.stderr?.trim() || `Failed to write ${path} in container ${container}`);
}

function configureDockerBitbuddies(bridgeUrl, caPem) {
  if (!dockerContainerExists('bitbuddies')) return { configured: false, restarted: false };
  const desiredBridge = JSON.stringify({ url: bridgeUrl, local_ca: true });
  const currentBridge = readContainerFile('bitbuddies', '/data/circuit-bridge.json')?.trim();
  const currentCa = readContainerFile('bitbuddies', '/data/circuit-local-ca.pem')?.trim();
  const pendingRestart = '/data/circuit-bridge-restart.pending';
  const bridgeChanged = currentBridge !== desiredBridge;
  const certChanged = currentCa !== caPem.trim();
  const changed = bridgeChanged || certChanged || readContainerFile('bitbuddies', pendingRestart) !== null;
  if (bridgeChanged || certChanged) {
    writeContainerFile('bitbuddies', pendingRestart, 'pending\n');
  }
  if (bridgeChanged) {
    writeContainerFile('bitbuddies', '/data/circuit-bridge.json', desiredBridge + '\n');
  }
  if (certChanged) {
    writeContainerFile('bitbuddies', '/data/circuit-local-ca.pem', caPem);
  }
  if (changed) {
    const officePort = getDockerBitbuddiesPort();
    run('cargo', ['run', '--locked', '--', 'docker', 'restart'], {
      env: { ...process.env, ...(officePort ? { BITBUDDIES_PORT: String(officePort) } : {}) },
    });
    run('docker', ['exec', 'bitbuddies', 'rm', '-f', pendingRestart]);
  }
  return { configured: true, restarted: changed };
}

function getDockerBitbuddiesPort() {
  const res = run('docker', ['container', 'port', 'bitbuddies', '4747/tcp'], { capture: true, allowFailure: true });
  if (res.status !== 0) return null;
  const match = res.stdout.match(/127\.0\.0\.1:(\d+)/);
  return match ? Number(match[1]) : null;
}

async function verifyBitbuddiesAccountStatus(port) {
  const origin = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 15; i++) {
    try {
      const response = await fetch(`${origin}/api/circuit/account`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: origin },
        body: JSON.stringify({ action: 'status' }),
        signal: AbortSignal.timeout(3000),
      });
      if (response.status === 200) return await response.json();
    } catch { /* Wait for container startup. */ }
    await new Promise(r => setTimeout(r, 500));
  }
  return null;
}

function parseFlag(args, flag) {
  const idx = args.indexOf(flag);
  if (idx === -1) return null;
  const val = args[idx + 1];
  if (!val || val.startsWith('--')) fail(`Missing value for ${flag}`);
  return val;
}

async function hostCommand(args) {
  const dataDir = resolve(parseFlag(args, '--data-dir') ?? defaultDataDir);
  const port = Number(parseFlag(args, '--port') ?? defaultPort);
  if (!Number.isInteger(port) || port < 1 || port > 65535) fail(`Invalid port: ${port}`);

  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const providersFile = join(dataDir, 'providers.env');
  if (!existsSync(providersFile)) {
    copyFileSync(join(repoRoot, 'circuit', 'providers.env.example'), providersFile);
    fail(`Created ${providersFile}. Configure BITBUDDIES_CIRCUIT_RESEND_KEY and BITBUDDIES_CIRCUIT_MAIL_FROM, then re-run npm run circuit:host.`);
  }
  const parsedProviders = parseEnv(readFileSync(providersFile, 'utf8'));
  const resendKey = process.env.BITBUDDIES_CIRCUIT_RESEND_KEY ?? parsedProviders.BITBUDDIES_CIRCUIT_RESEND_KEY;
  const mailFrom = process.env.BITBUDDIES_CIRCUIT_MAIL_FROM ?? parsedProviders.BITBUDDIES_CIRCUIT_MAIL_FROM;
  if (!resendKey?.trim() || !mailFrom?.trim()) {
    fail(`Configure BITBUDDIES_CIRCUIT_RESEND_KEY and BITBUDDIES_CIRCUIT_MAIL_FROM in ${providersFile} before hosting Circuit on the network.`);
  }

  const lanIp = parseFlag(args, '--ip') ?? detectLanIp();
  if (lanIp && !isPrivateIpv4(lanIp)) fail(`Expected a private LAN IPv4 address, got: ${lanIp}`);

  const sanIps = Array.from(new Set(['127.0.0.1', dockerGatewayIp, ...(lanIp ? [lanIp] : [])]));
  const { certPath, regenerated } = ensureTlsCertificate(join(dataDir, 'tls'), sanIps);
  const caPem = readFileSync(certPath, 'utf8');

  const composeEnv = {
    ...process.env,
    BITBUDDIES_CIRCUIT_DATA_DIR: dataDir,
    BITBUDDIES_CIRCUIT_PROVIDERS_FILE: providersFile,
    BITBUDDIES_CIRCUIT_HOST_BIND: parseFlag(args, '--bind') ?? process.env.BITBUDDIES_CIRCUIT_HOST_BIND ?? '0.0.0.0',
    BITBUDDIES_CIRCUIT_HOST_PORT: String(port),
  };

  const isPublic = args.includes('--public');
  const profiles = isPublic ? ['--profile', 'circuit', '--profile', 'circuit-public'] : ['--profile', 'circuit'];
  const services = isPublic ? ['bitbuddies-circuit', 'bitbuddies-circuit-tunnel'] : ['bitbuddies-circuit'];

  process.stdout.write(`Starting ${services.join(' + ')} (data: ${dataDir}, port: ${port})...\n`);
  run('docker', ['compose', ...profiles, 'up', '-d', '--build', ...services], { env: composeEnv });

  const healthy = await waitForHealth(`https://127.0.0.1:${port}`, caPem);
  if (!healthy) fail('No compatible Circuit v1 /health response on https://127.0.0.1:' + port);

  let publicUrl = null;
  if (isPublic) {
    process.stdout.write('Waiting for Cloudflare Tunnel HTTPS address...\n');
    publicUrl = await waitForTunnelUrl();
    if (!publicUrl) fail('bitbuddies-circuit-tunnel started but did not publish a trycloudflare.com URL.');
    if (!await waitForHealth(publicUrl, undefined, 10)) fail('The tunnel did not return a compatible Circuit v1 /health response.');
    writeFileSync(join(dataDir, 'circuit-host-public.json'), JSON.stringify({ url: publicUrl }) + '\n', { mode: 0o600 });
    if (dockerContainerExists('bitbuddies')) {
      writeContainerFile('bitbuddies', '/data/circuit-host-public.json', JSON.stringify({ url: publicUrl }) + '\n');
    }
  }

  const dockerResult = configureDockerBitbuddies(`https://${dockerGatewayIp}:${port}`, caPem);
  const dockerPort = dockerResult.configured ? getDockerBitbuddiesPort() : null;
  let officeStatus = null;
  if (dockerPort) {
    officeStatus = await verifyBitbuddiesAccountStatus(dockerPort);
  }

  const lanUrl = lanIp ? `https://${lanIp}:${port}` : `https://127.0.0.1:${port}`;
  const invitePath = join(dataDir, 'circuit-lan-invite.json');
  writeFileSync(invitePath, JSON.stringify({ v: 1, url: lanUrl, ca: caPem }, null, 2) + '\n', { mode: 0o600 });

  process.stdout.write('\nBitBuddies Circuit host is online (Docker, restart: unless-stopped).\n');
  process.stdout.write(`  TLS certificate : ${certPath}${regenerated ? ' (updated with current SANs)' : ' (reused)'}\n`);
  process.stdout.write(`  SAN IPs         : ${sanIps.join(', ')}\n`);
  process.stdout.write(`  LAN URL         : ${lanUrl}\n`);
  if (publicUrl) {
    process.stdout.write(`  Public URL      : ${publicUrl}\n`);
  }
  if (dockerPort) {
    process.stdout.write(`  Local BitBuddies: http://127.0.0.1:${dockerPort}/ (${officeStatus ? `connected: ${officeStatus.state}` : 'configured'})\n`);
  }
  if (publicUrl) {
    process.stdout.write('\nShare this address with friends on any network:\n');
    process.stdout.write(`  ${publicUrl}\n`);
    process.stdout.write('They just open BitBuddies -> "Entrar no Circuit" -> paste the address -> sign in by email.\n');
  } else {
    process.stdout.write('\nTip: run "npm run circuit:host:public" to publish an instant HTTPS address for friends outside your LAN.\n');
  }
}

async function joinCommand(args) {
  const dataDirFlag = parseFlag(args, '--data-dir');
  const positional = args.filter((arg, i) => !arg.startsWith('--') && args[i - 1] !== '--data-dir');
  const inviteFile = positional[0];
  if (!inviteFile) fail('Usage: npm run circuit:join -- <path-to-circuit-lan-invite.json> [--data-dir <dir>]');

  let invite;
  try { invite = JSON.parse(readFileSync(resolve(inviteFile), 'utf8')); }
  catch (err) { fail(`Could not read invite file ${inviteFile}: ${err.message}`); }

  if (!invite || invite.v !== 1 || typeof invite.url !== 'string' || typeof invite.ca !== 'string' || !invite.ca.includes('BEGIN CERTIFICATE')) {
    fail('Invalid Circuit LAN invite file.');
  }
  let parsedUrl;
  try { parsedUrl = new URL(invite.url); } catch { fail(`Invalid URL in invite: ${invite.url}`); }
  if (parsedUrl.protocol !== 'https:' || !isPrivateIpv4(parsedUrl.hostname)) {
    fail(`Circuit LAN invite must use https:// with a private IPv4 address, got: ${invite.url}`);
  }

  process.stdout.write(`Checking Circuit host at ${invite.url}...\n`);
  const reachable = await probeHealth(invite.url, invite.ca);
  if (!reachable) {
    fail(`No compatible Circuit v1 /health response from ${invite.url} with the invite certificate. Check the host version and whether port ${parsedUrl.port || 443} is reachable on the LAN.`);
  }

  if (dataDirFlag) {
    const targetDir = resolve(dataDirFlag);
    mkdirSync(targetDir, { recursive: true, mode: 0o700 });
    writeFileSync(join(targetDir, 'circuit-bridge.json'), JSON.stringify({ url: invite.url, local_ca: true }) + '\n', { mode: 0o600 });
    writeFileSync(join(targetDir, 'circuit-local-ca.pem'), invite.ca, { mode: 0o600 });
    process.stdout.write(`Configured native BitBuddies data directory ${targetDir} for ${invite.url}.\nRestart BitBuddies to apply.\n`);
    return;
  }

  const dockerResult = configureDockerBitbuddies(invite.url, invite.ca);
  if (!dockerResult.configured) {
    fail('Docker container "bitbuddies" was not found. Start BitBuddies first or pass --data-dir <dir> for a native install.');
  }
  const dockerPort = getDockerBitbuddiesPort();
  const status = dockerPort ? await verifyBitbuddiesAccountStatus(dockerPort) : null;
  process.stdout.write(`Connected BitBuddies to ${invite.url}.\n`);
  if (dockerPort) {
    process.stdout.write(`Open http://127.0.0.1:${dockerPort}/ and click "Entrar no Circuit" to sign in or register (${status ? `status: ${status.state}` : 'ready'}).\n`);
  }
}

function stopCommand() {
  run('docker', ['compose', '--profile', 'circuit', '--profile', 'circuit-public', 'stop', 'bitbuddies-circuit-tunnel', 'bitbuddies-circuit']);
  process.stdout.write('Stopped bitbuddies-circuit and bitbuddies-circuit-tunnel.\n');
}

const [subcommand, ...rest] = process.argv.slice(2);
try {
  if (subcommand === 'host') await hostCommand(rest);
  else if (subcommand === 'join') await joinCommand(rest);
  else if (subcommand === 'stop') stopCommand();
  else fail('Usage: node scripts/circuit-host.mjs <host|join|stop> [options]');
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
