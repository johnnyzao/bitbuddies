import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = value => Number.isInteger(value) && value >= 1024 && value <= 65535;

export function tunnelArguments(config) {
  const { host, user, identityFile, knownHostsFile, localIngress, remoteIngress, previewFirst = 4800,
    previewBase = 4800, previewCount = 10, sshPort = 22 } = config;
  if (!/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,253}$/.test(host ?? '')
    || !/^[a-z_][a-z0-9_-]{0,31}$/.test(user ?? '')
    || typeof identityFile !== 'string' || typeof knownHostsFile !== 'string'
    || !port(localIngress) || !port(remoteIngress)
    || !Number.isInteger(sshPort) || sshPort < 1 || sshPort > 65535
    || !Number.isInteger(previewCount) || previewCount < 1 || previewCount > 50
    || !port(previewFirst) || !port(previewBase) || !port(previewFirst + previewCount - 1) || !port(previewBase + previewCount - 1)
    || (remoteIngress >= previewBase && remoteIngress < previewBase + previewCount)
    || (localIngress >= previewFirst && localIngress < previewFirst + previewCount)) {
    throw new Error('Invalid personal executor SSH settings');
  }
  const options = ['-F', 'none', '-N', '-T', '-p', String(sshPort), '-i', resolve(identityFile),
    '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
    '-o', 'UserKnownHostsFile=' + JSON.stringify(resolve(knownHostsFile).replaceAll('\\', '/')),
    '-o', 'ExitOnForwardFailure=yes', '-o', 'ServerAliveInterval=20', '-o', 'ServerAliveCountMax=3'];
  const forward = (from, to) => options.push('-R', `127.0.0.1:${from}:127.0.0.1:${to}`);
  forward(remoteIngress, localIngress);
  for (let offset = 0; offset < previewCount; offset++) forward(previewBase + offset, previewFirst + offset);
  return [...options, user + '@' + host];
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.argv[2]) throw new Error('Usage: node hosting/executor-ssh.mjs EXECUTOR_CONFIG.json');
  const args = tunnelArguments(JSON.parse(await readFile(process.argv[2], 'utf8')));
  const ssh = spawn('ssh', args, { stdio: 'inherit', windowsHide: true });
  ssh.on('error', () => { console.error('Could not start OpenSSH.'); process.exitCode = 1; });
  ssh.on('exit', (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });
}
