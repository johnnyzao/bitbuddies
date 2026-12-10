import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { copyOffice, importCodex } from './office-state.mjs';

test('a stopped office can move both ways without carrying credentials', async t => {
  const runtime = resolve('.runtime');
  await mkdir(runtime, { recursive: true });
  const root = await mkdtemp(join(runtime, 'office-state-test-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const local = join(root, 'local');
  const hosted = join(root, 'hosted');
  const back = join(root, 'back');
  const mapped = join(root, 'mapped');
  const codex = join(root, 'codex');
  await mkdir(join(local, 'timeline'), { recursive: true });
  await mkdir(join(codex, 'sessions', '2026', '12', '10'), { recursive: true });
  const history = 'timeline/2026-12-10.jsonl';
  const transcript = 'sessions/2026/12/10/rollout-2026-12-10T12-00-00-01234567-0123-4567-89ab-0123456789ab.jsonl';
  await writeFile(join(local, 'names.json'), '{"names":{"one":{"look":"f"}}}');
  await writeFile(join(local, 'rooms.json'), '{"aliases":{"c:/work/project":"My room","c:/workspace/unrelated":"Keep"}}');
  await writeFile(join(local, history), '{"t":10}\n');
  await writeFile(join(local, 'remote-secret'), 'must not travel');
  await writeFile(join(local, 'circuit-bridge.json'), 'must not travel');
  await writeFile(join(codex, 'auth.json'), 'must not travel');
  await writeFile(join(codex, 'config.toml'), 'must not travel');
  await writeFile(join(codex, transcript), '{"type":"session_meta"}\n');
  await copyOffice(local, hosted, codex);
  await copyOffice(hosted, back, join(hosted, 'codex-transcripts'));
  for (const dir of [hosted, back]) {
    for (const file of ['names.json', 'rooms.json', history]) {
      assert.equal(await readFile(join(dir, file), 'utf8'), await readFile(join(local, file), 'utf8'));
    }
    assert.equal(await readFile(join(dir, 'codex-transcripts', transcript), 'utf8'), '{"type":"session_meta"}\n');
    for (const file of ['remote-secret', 'circuit-bridge.json', 'codex-transcripts/auth.json', 'codex-transcripts/config.toml']) {
      await assert.rejects(access(join(dir, file)), /ENOENT/);
    }
  }
  await assert.rejects(copyOffice(local, hosted, codex), /fresh destination/);
  await copyOffice(local, mapped, undefined, ['C:\\Work', '/home/alice/Projects']);
  const mappedRooms = JSON.parse(await readFile(join(mapped, 'rooms.json'), 'utf8')).aliases;
  assert.deepEqual(mappedRooms, { '/home/alice/Projects/project': 'My room', 'c:/workspace/unrelated': 'Keep' });
});

test('importing Codex history rebases directories on a round trip and preserves the destination login', async t => {
  const runtime = resolve('.runtime');
  await mkdir(runtime, { recursive: true });
  const root = await mkdtemp(join(runtime, 'office-state-import-test-'));
  t.after(() => rm(root, { force: true, recursive: true }));
  const [office, pcCodex, linuxOffice, linuxCodex, returningOffice, returningCodex, blocked, redirected] =
    ['office', 'pc', 'linux-office', 'linux-codex', 'returning-office', 'returning-codex', 'blocked', 'redirected'].map(name => join(root, name));
  await Promise.all([office, pcCodex, linuxCodex, returningCodex, blocked, redirected].map(path => mkdir(path)));
  const folder = 'sessions/2026/12/10';
  const id = '11234567-0123-4567-89ab-0123456789ab';
  const name = `rollout-2026-12-10T12-00-00-${id}.jsonl`;
  const transcript = join(folder, name);
  const input = [
    { type: 'session_meta', payload: { id, cwd: 'C:\\Work\\Project' } },
    { type: 'turn_context', payload: { cwd: 'C:\\Work\\Project\\docs' } },
    { type: 'event_msg', payload: { type: 'user_message', cwd: 'C:\\Work\\Project', message: 'Keep my exact historical text' } },
  ];
  await mkdir(join(pcCodex, folder), { recursive: true });
  await writeFile(join(office, 'rooms.json'), '{"aliases":{"c:/work/project":"Room"}}');
  await writeFile(join(pcCodex, transcript), input.map(event => JSON.stringify(event)).join('\n') + '\n');
  await writeFile(join(pcCodex, 'auth.json'), 'source credential not transferred');
  await writeFile(join(linuxCodex, 'auth.json'), 'destination credential stays');
  await copyOffice(office, linuxOffice, pcCodex, ['C:/Work', '/srv/projects']);
  assert.equal(await importCodex(linuxOffice, linuxCodex, ['C:/Work', '/srv/projects']), 1);
  const read = async profile => (await readFile(join(profile, transcript), 'utf8')).trimEnd().split('\n').map(line => JSON.parse(line));
  const imported = await read(linuxCodex);
  assert.deepEqual(imported.map(row => row.payload.cwd), ['/srv/projects/Project', '/srv/projects/Project/docs', 'C:\\Work\\Project']);
  assert.equal(await readFile(join(linuxCodex, 'auth.json'), 'utf8'), 'destination credential stays');
  await assert.rejects(importCodex(linuxOffice, linuxCodex), /same ID/);
  await copyOffice(linuxOffice, returningOffice, linuxCodex, ['/srv/projects', 'D:/Dev']);
  assert.equal(await importCodex(returningOffice, returningCodex, ['/srv/projects', 'D:/Dev']), 1);
  assert.deepEqual((await read(returningCodex)).map(row => row.payload.cwd), ['D:/Dev/Project', 'D:/Dev/Project/docs', 'C:\\Work\\Project']);
  assert.deepEqual(JSON.parse(await readFile(join(returningOffice, 'rooms.json'), 'utf8')).aliases, { 'D:/Dev/project': 'Room' });
  await assert.rejects(access(join(returningCodex, 'auth.json')), /ENOENT/);
  assert.deepEqual(await readdir(returningCodex), ['sessions']);
  await symlink(redirected, join(blocked, 'sessions'), 'junction');
  await assert.rejects(importCodex(linuxOffice, blocked), /must not be links/);
  assert.deepEqual(await readdir(redirected), []);
});
