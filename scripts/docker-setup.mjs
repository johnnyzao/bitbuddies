import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const state = join(root, '.runtime', 'docker-observer');
const installed = join(state, 'installed.txt');
const disabled = join(state, 'disabled');
const binaries = ['bitbuddies-backend', 'bitbuddies-docker-watch'];
const [action, ...args] = process.argv.slice(2);

function command(exe, arguments_, capture = false) {
  const result = spawnSync(exe, arguments_, {
    cwd: root,
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: capture ? 'utf8' : undefined,
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  return result;
}

function run(exe, arguments_, capture = false) {
  const result = command(exe, arguments_, capture);
  if (result.status !== 0) {
    const detail = capture && result.stderr?.trim();
    throw new Error(detail || `${exe} exited with code ${result.status}.`);
  }
  return result.stdout;
}

function build() {
  const output = run('cargo.exe', ['build', '--locked', '--bins', '--message-format=json-render-diagnostics'], true);
  const artifacts = new Map(
    output.split(/\r?\n/).flatMap(line => {
      if (!line.startsWith('{')) return [];
      const item = JSON.parse(line);
      return item.reason === 'compiler-artifact' && item.executable
        ? [[item.target.name, item.executable]]
        : [];
    }),
  );
  return binaries.map(name => {
    if (!artifacts.has(name)) throw new Error(`Cargo did not produce ${name}.`);
    return artifacts.get(name);
  });
}

async function stage(paths) {
  const hash = createHash('sha256');
  for (const path of paths) {
    for await (const chunk of createReadStream(path)) hash.update(chunk);
  }
  const target = join(state, hash.digest('hex').slice(0, 20));
  mkdirSync(target, { recursive: true });
  return binaries.map((name, index) => {
    const path = join(target, `${name}.exe`);
    if (!existsSync(path)) copyFileSync(paths[index], path);
    return path;
  });
}

function principal() {
  const sid = run('whoami.exe', ['/user', '/fo', 'csv', '/nh'], true).match(/S-1-(?:\d+-)+\d+/i)?.[0];
  if (!sid) throw new Error('Could not identify the Windows user.');
  return { sid, name: `BitBuddies Docker Bridge (${sid})` };
}

const xml = value => String(value).replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;',
})[ch]);

function register(watcher) {
  const { sid, name } = principal();
  const exists = command('schtasks.exe', ['/Query', '/TN', name], true).status === 0;
  if (!exists || !existsSync(installed) || readFileSync(installed, 'utf8') !== watcher) {
    const definition = join(state, 'registration.xml');
    const content = `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>Connects the BitBuddies Windows bridge when its Docker container starts.</Description></RegistrationInfo>
  <Triggers><LogonTrigger><Enabled>true</Enabled><UserId>${xml(sid)}</UserId></LogonTrigger></Triggers>
  <Principals><Principal id="User"><UserId>${xml(sid)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <RestartOnFailure><Interval>PT1M</Interval><Count>3</Count></RestartOnFailure>
  </Settings>
  <Actions Context="User"><Exec><Command>${xml(watcher)}</Command><WorkingDirectory>${xml(root)}</WorkingDirectory></Exec></Actions>
</Task>`;
    writeFileSync(definition, '\ufeff' + content, 'utf16le');
    try {
      if (exists) command('schtasks.exe', ['/End', '/TN', name], true);
      run('schtasks.exe', ['/Create', '/TN', name, '/XML', definition, '/F']);
      writeFileSync(installed, watcher, 'utf8');
    } finally {
      rmSync(definition, { force: true });
    }
  }
  run('schtasks.exe', ['/Run', '/TN', name]);
}

try {
  if (process.platform !== 'win32' || (action === 'up' && args.some(arg => ['-h', '--help', '--down'].includes(arg)))) {
    if (action !== 'up') throw new Error('Docker bridge autostart is only available on Windows.');
    run('cargo', ['run', '--locked', '--', 'docker', 'up', ...args]);
  } else if (action === 'disable') {
    if (args.length) throw new Error('Unexpected arguments.');
    mkdirSync(state, { recursive: true });
    const { name } = principal();
    if (command('schtasks.exe', ['/Query', '/TN', name], true).status === 0) {
      command('schtasks.exe', ['/End', '/TN', name], true);
      run('schtasks.exe', ['/Delete', '/TN', name, '/F']);
    }
    writeFileSync(disabled, '');
    rmSync(installed, { force: true });
  } else if (action === 'up' || action === 'enable') {
    const from = action === 'enable' && args.length === 2 && args[0] === '--from'
      ? resolve(args[1])
      : null;
    if (action === 'enable' && args.length && !from) throw new Error('Expected --from DIRECTORY.');
    const paths = from ? binaries.map(name => join(from, `${name}.exe`)) : build();
    const [backend, watcher] = await stage(paths);
    if (action === 'up') run(backend, ['docker', 'up', ...args]);
    if (action === 'enable' || !existsSync(disabled)) {
      register(watcher);
      rmSync(disabled, { force: true });
    }
  } else {
    throw new Error('Expected up, enable or disable.');
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
