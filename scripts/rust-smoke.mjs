import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, appendFileSync, utimesSync } from 'node:fs';
import { get } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';

const repo = fileURLToPath(new URL('..', import.meta.url));
const bitbuddiesVersion = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')).version;
const rustEntry = resolve(process.argv[2] ?? join(repo, 'target/debug', process.platform === 'win32' ? 'bitbuddies-backend.exe' : 'bitbuddies-backend'));
const root = mkdtempSync(join(tmpdir(), 'bitbuddies-smoke-'));
const uuid = '54100000-0000-4000-8000-000000000001';
const codexId = '54100000-0000-4000-8000-000000000002';
const liveId = '54100000-0000-4000-8000-000000000003';
const claude = join(root, '.claude-parity');
const codex = join(root, '.codex-parity');
const usageDir = join(root, 'usage');
const cwd = join(root, 'parity-project').replaceAll('\\', '/');
const project = cwd.replace(/[^a-zA-Z0-9]/g, '-');
const at = Date.now();
const day = (offset) => new Date(at + offset * 86_400_000).toISOString().slice(0, 10);
const started = at - 5_000;
const transcript = join(claude, 'projects', project, uuid + '.jsonl');
const codexTranscript = join(codex, 'sessions', ...day(0).split('-'), 'rollout-' + day(0) + 'T00-00-00-' + codexId + '.jsonl');
const processes = [];
let seq = 0;
let lastTimestamp = at;

function file(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
}

function append(path, ...rows) {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, rows.map((row) => JSON.stringify(row)).join('\n') + '\n');
}

function claudeRows(path, sessionId, rows) {
  append(path, ...rows.map((row) => {
    lastTimestamp = Math.max(Date.now(), lastTimestamp + 1);
    const timestamp = new Date(lastTimestamp).toISOString();
    return { cwd, sessionId, timestamp, uuid: 'fixture-' + ++seq, ...row };
  }));
}

function codexRow(type, payload) {
  append(codexTranscript, { timestamp: new Date().toISOString(), type, payload });
}

const user = (text) => ({ type: 'user', message: { role: 'user', content: text } });
const tool = (id, name, input) => ({ type: 'assistant', message: { id, role: 'assistant', content: [{ type: 'tool_use', id, name, input }] } });
const result = (id, content, toolUseResult, is_error = false) => ({
  type: 'user', toolUseResult, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] },
});
const bash = (id, command, content, fields, isError) => [tool(id, 'Bash', { command }), result(id, content, fields, isError)];
const finish = { type: 'system', subtype: 'turn_duration', durationMs: 1000 };
const notify = (id, status, summary, call) => ({
  type: 'queue-operation', operation: 'enqueue', content: '<task-notification><task-id>' + id + '</task-id>'
    + (call ? '<tool-use-id>' + call + '</tool-use-id>' : '')
    + '<status>' + status + '</status><summary>' + summary + '</summary></task-notification>',
});

async function waitFor(read, predicate) {
  const until = Date.now() + 12_000;
  for (;;) {
    const value = await read();
    if (predicate(value) || Date.now() >= until) return value;
    await delay(250);
  }
}

async function start(name, command, args, workingDir, port, state) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^BITBUDDIES_/i.test(key)));
  const child = spawn(command, args, { cwd: workingDir, windowsHide: true, env: {
    ...env, HOME: root, USERPROFILE: root, TZ: 'UTC', BITBUDDIES_PORT: String(port),
    BITBUDDIES_LANG: 'en', BITBUDDIES_IN_DOCKER: '0',
    BITBUDDIES_DATA_DIR: state, BITBUDDIES_CLAUDE_DIRS: claude, BITBUDDIES_CODEX_DIRS: codex, BITBUDDIES_USAGE_DIR: usageDir,
    BITBUDDIES_UPDATE_CHECK: '0', BITBUDDIES_UPDATE_REPO: 'example/bitbuddies', BITBUDDIES_CLIENT_DIR: join(repo, 'bitbuddies-frontend/dist'),
  } });
  let output = '';
  child.stdout.on('data', (chunk) => { output = (output + chunk).slice(-8_000); });
  child.stderr.on('data', (chunk) => { output = (output + chunk).slice(-8_000); });
  child.on('error', (error) => { output += error.message; });
  processes.push(child);
  const base = 'http://127.0.0.1:' + port;
  const request = (path, method = 'GET', body) => fetch(base + path, {
    method, signal: AbortSignal.timeout(4000),
    ...(body === undefined && method === 'GET' ? {} : { headers: { 'content-type': 'application/json' } }),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = async (path, method, body) => {
    const response = await request(path, method, body);
    assert.ok(response.ok, name + ' ' + path + ' → ' + response.status + ' ' + (response.ok ? '' : await response.text()));
    return response.json();
  };
  const health = await waitFor(async () => {
    try { return await data('/api/health'); } catch { return null; }
  }, (value) => value?.ok || child.exitCode !== null);
  assert.equal(health?.version, bitbuddiesVersion, output);
  const snapshot = () => data('/api/snapshot');
  const agent = async (session) => (await snapshot()).agents.find((item) => item.sessionId === session);
  return { name, base, request, data, snapshot, agent, child, port, state, command, args, workingDir };
}

function raw(url, headers) {
  return new Promise((res, rej) => {
    const req = get(url, { headers }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('error', rej);
      response.on('end', () => res({ headers: response.headers, bytes: Buffer.concat(chunks) }));
    });
    req.on('error', rej);
  });
}

async function freePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  await new Promise((res) => server.close(res));
  return port;
}

const recentGit = (agent) => agent?.recent.filter((entry) => entry.tool === 'GitHub').map((entry) => entry.text) ?? [];
const history = (offset) => JSON.stringify({ t: 'k', at: Date.parse(day(offset)), v: 1, every: 300_000, rooms: [], agents: [], accounts: [] }) + '\n';
const oldHour = Date.parse(day(-1)) + 12 * 3_600_000;
const part = { ms: { working: 10_000, waiting: 3_000 }, counts: { prompts: 2, toolCalls: 4, tasksDone: 3, tokensIn: 123, tokensOut: 45, costUSD: 0.125 } };
const checks = [];
const scenario = (name, run, prepare) => checks.push({ name, run, prepare });

async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, 'exit');
  child.kill();
  await exited;
}

file(join(claude, 'sessions', process.pid + '.json'), { pid: process.pid, sessionId: uuid, cwd, status: 'idle', startedAt: at, version: '2.1.100' });
file(join(claude, '.claude.json'), { cachedUsageUtilization: { fetchedAtMs: at - 60_000, utilization: { five_hour: { utilization: 12 }, seven_day_opus: { utilization: 65 } } } });
file(join(usageDir, 'arbitrary-source-name.json'), { accountId: '.claude-parity', configDir: claude, fetchedAt: at - 30_000, source: 'mod',
  five_hour: { utilization: '46.5', resets_at: Math.floor(at / 1000) + 3600 }, seven_day: { utilization: 20, resets_at: Math.floor(at / 1000) - 1 } });
claudeRows(transcript, uuid, [user('Server parity')]);
codexRow('session_meta', { id: codexId, cwd, timestamp: new Date(started).toISOString(), source: 'cli', history_mode: 'paginated' });
codexRow('event_msg', { type: 'task_started' });
codexRow('event_msg', { type: 'token_count', info: { total_token_usage: { input_tokens: 100, output_tokens: 10 } }, rate_limits: {
  limit_id: 'codex', plan_type: 'plus', primary: { window_minutes: 10080, used_percent: 82, resets_at: at + 86_400_000 },
  secondary: { window_minutes: 300, used_percent: 17, resets_at: Math.floor(at / 1000) + 3600 },
} });
codexRow('event_msg', { type: 'token_count', rate_limits: { limit_id: 'model-specific', primary: null, rate_limit_reached_type: 'usage_limit_reached' } });

scenario('Claude quota from a profile directory, mod source and expired window', async (s) => {
  const { accounts } = await s.snapshot();
  const account = accounts.find((item) => item.id === '.claude-parity');
  assert.equal(account?.usageStatus, 'ok');
  assert.deepEqual(account.usage, { source: 'statusline', via: 'mod', fetchedAt: at - 30_000, fiveHour: {
    utilization: 46.5, resetsAt: (Math.floor(at / 1000) + 3600) * 1000,
  } });
});
scenario('Codex quota windows, time units, plan and model limits', async (s) => {
  const account = (await s.snapshot()).accounts.find((item) => item.id === '.codex-parity');
  assert.equal(account?.usageStatus, 'ok');
  assert.equal(account.plan, 'Plus');
  assert.deepEqual(account.usage.fiveHour, { utilization: 17, resetsAt: (Math.floor(at / 1000) + 3600) * 1000 });
  assert.deepEqual(account.usage.sevenDay, { utilization: 82, resetsAt: at + 86_400_000 });
  assert.equal(account.usage.noQuota, undefined);
});
scenario('Replay history, gzip, retention and format', async (s) => {
  const { days } = await s.data('/api/timeline/days');
  assert.ok(days.some((item) => item.day === day(-6)));
  assert.ok(!days.some((item) => item.day === day(-7)));
  const response = await raw(s.base + '/api/timeline/' + day(-1), { 'accept-encoding': 'gzip' });
  assert.equal(response.headers['content-type'], 'application/x-ndjson; charset=utf-8');
  assert.equal(response.headers['content-encoding'], 'gzip');
  assert.equal(gunzipSync(response.bytes).toString(), history(-1));
  assert.equal((await s.request('/api/timeline/2026-02-30')).status, 400);
});
scenario('Daily activity history and time-zone handling', async (s) => {
  const result = await s.data('/api/stats?source=real&tz=Asia/Tokyo&day=' + day(-1));
  assert.equal(result.stats.tz, 'Asia/Tokyo');
  assert.deepEqual(result.stats.totals.counts, part.counts);
  assert.equal(result.stats.hours.length, 24);
  assert.equal(result.stats.totals.waits, 1);
  assert.equal(result.stats.totals.longestWaitMs, 3000);
  assert.equal((await s.request('/api/stats?source=real&tz=UTC&day=' + day(-2))).status, 404);
});
scenario('Customization and migration of aliases, appearance updates and reset', async (s) => {
  const agent = await s.agent(uuid);
  const path = '/api/agents/' + encodeURIComponent(agent.id) + '/character';
  const room = (await s.snapshot()).rooms.find((room) => room.id === agent.roomId);
  assert.equal(room.name, 'Migrated room');
  const rename = await s.data('/api/rooms/rename', 'POST', { id: room.id, name: '  New Studio  ' });
  assert.equal(rename.name, 'New Studio');
  assert.equal(agent.name, 'Migrated character');
  const invalid = await s.request(path, 'PUT', { name: 'Disfarce\u202e', seed: 4, parts: {} });
  assert.equal(invalid.status, 400);
  await s.data(path, 'PUT', { name: 'Ju\u0301lia', seed: 99, parts: { hair: '#AABBCC', hairStyle: 'wavy' } });
  const updated = await waitFor(() => s.agent(uuid), (item) => item?.seed === 99);
  assert.equal(updated.name, 'Júlia');
  assert.deepEqual(updated.parts, { hair: '#aabbcc', hairStyle: 'wavy' });
  await s.data(path, 'DELETE');
  const reset = await waitFor(() => s.agent(uuid), (item) => !item?.custom);
  assert.equal(reset.parts, undefined);
  assert.equal(reset.custom, undefined);
  await s.data(path, 'PUT', { name: 'Júlia', seed: 99, parts: { hair: '#aabbcc', hairStyle: 'wavy' } });
  const saved = await waitFor(() => {
    try { return JSON.parse(readFileSync(join(s.state, 'names.json'), 'utf8')); } catch { return {}; }
  }, (body) => Object.values(body.rooms ?? {}).some((character) => character.name === 'Júlia'));
  assert.equal(Object.values(saved.rooms).find((character) => character.name === 'Júlia')?.owner, uuid);
});
scenario('GitHub composite commands, MCP, push and releases', async (s) => {
  const agent = await waitFor(() => s.agent(uuid), (item) => recentGit(item).length >= 4);
  assert.deepEqual(recentGit(agent).slice(-4), ['Opened PR #42', 'Merged PR #42', 'Pushed commits to main', 'Published release v1.0.3']);
}, () => claudeRows(transcript, uuid, [
  ...bash('open', 'cd project && GH_PROMPT_DISABLED=1 gh -R example/project pr create --title "Example ; title"', 'https://github.com/example/project/pull/42'),
  tool('merge', 'mcp__claude_ai_GitHub__merge_pull_request', { owner: 'example', repo: 'project', pullNumber: 42 }),
  result('merge', [{ type: 'text', text: '{"merged":true}' }]),
  ...bash('push', '(git -C project push origin main) && echo done', 'To https://github.com/example/project\n  abc123..def123 main -> main'),
  ...bash('release', 'gh release create v1.0.3', 'https://github.com/example/project/releases/tag/v1.0.3'),
  ...bash('draft', 'gh release create v2.0.0 -d', 'https://github.com/example/project/releases/tag/v2.0.0'),
]));
scenario('GitHub wrapped Codex commands and pending checks', async (s) => {
  const agent = await waitFor(() => s.agent(codexId), (item) => recentGit(item).length > 0);
  assert.deepEqual(recentGit(agent), ['CI failed: PR #55']);
}, () => {
  for (const [id, code] of [[55, 1], [56, 8]]) {
    codexRow('event_msg', { type: 'item_completed', item: {
      type: 'CommandExecution', id: 'check-' + id, command: ['/bin/bash', '-lc', 'gh pr checks ' + id],
      status: 'failed', exit_code: code, aggregated_output: '',
    } });
  }
});
scenario('Background Bash and Monitor processes', async (s) => {
  const agent = await waitFor(() => s.agent(uuid), (item) => item?.shells?.length === 2);
  assert.equal(agent.status, 'shell');
  assert.deepEqual(agent.shells?.map((shell) => [shell.kind, shell.background]).sort(), [['monitor', true], ['shell', true]]);
  assert.equal(new Set(agent.shells.map((job) => job.id)).size, 2);
}, () => claudeRows(transcript, uuid, [
  tool('ci-watch', 'Bash', { command: 'gh run watch 42 --exit-status', run_in_background: true }),
  result('ci-watch', 'Command running in background with ID: watch42', { backgroundTaskId: 'watch42' }),
  tool('monitor', 'Monitor', { command: 'tail -f tests.log', description: 'Test monitor' }),
  result('monitor', 'Monitor started', { backgroundTaskId: 'mon42' }), finish,
].map((row) => ({ gitBranch: 'main', ...row }))));
scenario('Shell completion by task ID and CI alarm', async (s) => {
  const agent = await waitFor(() => s.agent(uuid), (item) => recentGit(item).some((text) => text.startsWith('CI failed')));
  assert.equal(agent.status, 'idle');
  assert.ok(!agent.shells?.length);
  assert.equal(agent.recent.filter((item) => item.tool === 'ShellDone').length, 1);
  const room = (await s.snapshot()).rooms.find((room) => room.id === agent.roomId);
  assert.equal(room.effect?.kind, 'alarm');
}, () => claudeRows(transcript, uuid, [
  notify('watch42', 'failed', 'Run exited with exit code 1', 'ci-watch'),
  notify('mon42', 'completed', 'Monitor done'),
]));
scenario('Passing CI clears the alarm', async (s) => {
  const agent = await waitFor(() => s.agent(uuid), (item) => recentGit(item).some((text) => text.startsWith('CI passed')));
  assert.equal(agent.status, 'idle');
  assert.ok(!agent.shells?.length);
  assert.deepEqual(recentGit(agent).slice(-2), ['CI failed: main', 'CI passed: main']);
  const room = (await s.snapshot()).rooms.find((room) => room.id === agent.roomId);
  assert.equal(room.effect?.text, 'CI recovered. Lights back on.');
}, () => claudeRows(transcript, uuid, bash('ci-green', 'gh run view 42 --json conclusion,status,headBranch', '{"conclusion":"success","status":"completed","headBranch":"main"}')));
scenario('Replay captures name and character changes', async (s) => {
  const records = await waitFor(async () => {
    const response = await s.request('/api/timeline/' + day(0));
    return (await response.text()).trim().split('\n').map((line) => {
      try { return JSON.parse(line); } catch { return {}; }
    });
  }, (items) => items.some((record) => record.t === 'd' && record.rooms?.some(([, room]) => room?.name === 'New Studio'))
    && items.some((record) => record.t === 'd' && record.agents?.some(([, agent]) => agent?.seed === 99)));
  assert.ok(records.some((record) => record.t === 'k' && record.boot === true));
  assert.ok(records.some((record) => record.t === 'd' && record.rooms?.some(([, room]) => room?.name === 'New Studio')));
  assert.ok(records.some((record) => record.t === 'd' && record.agents?.some(([, agent]) => agent?.seed === 99)));
});
scenario('Missing statusline and missing Codex quota', async (s) => {
  const accounts = await waitFor(async () => (await s.snapshot()).accounts, (items) =>
    items.some((account) => account.usage?.source === 'cache')
    && items.some((account) => account.usage?.noQuota === true));
  assert.equal(accounts.find((account) => account.id === '.claude-parity').usage.fiveHour.utilization, 12);
  const usage = accounts.find((account) => account.id === '.codex-parity').usage;
  assert.equal(usage.noQuota, true);
  assert.equal(usage.fiveHour, undefined);
  assert.equal(usage.sevenDay, undefined);
}, () => {
  rmSync(join(usageDir, 'arbitrary-source-name.json'));
  codexRow('event_msg', { type: 'token_count', rate_limits: { limit_id: 'codex', primary: null, rate_limit_reached_type: 'usage_limit_reached' } });
});
scenario('Daily activity counts of live prompts, tasks, tokens and cost', async (s) => {
  const live = () => s.data('/api/stats?tz=UTC&source=real');
  const counts = (body) => body.stats.rooms.find((room) => room.name === 'parity-live-stats')?.counts;
  const data = await waitFor(live, (body) => counts(body)?.tasksDone === 1);
  assert.deepEqual(counts(data), { prompts: 2, toolCalls: 2, tasksDone: 1, tokensIn: 35, tokensOut: 11, costUSD: 0.125 });
}, async (server) => {
  const liveCwd = join(root, 'parity-live-stats').replaceAll('\\', '/');
  const live = join(claude, 'projects', liveCwd.replace(/[^a-zA-Z0-9]/g, '-'), liveId + '.jsonl');
  const processOwner = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { windowsHide: true });
  processes.push(processOwner);
  await once(processOwner, 'spawn');
  const created = Date.now();
  file(join(claude, 'sessions', processOwner.pid + '.json'), { pid: processOwner.pid, sessionId: liveId, cwd: liveCwd, status: 'busy', startedAt: created, version: '2.1.100' });
  const write = (...rows) => claudeRows(live, liveId, rows.map((row) => ({ ...row, cwd: liveCwd })));
  write(user('Projecto of ensaio'));
  await waitFor(() => server.agent(liveId), Boolean);
  await delay(2100);
  const create = tool('task-create', 'TaskCreate', { subject: 'Validate integration' });
  const update = tool('task-update', 'TaskUpdate', { taskId: '1', status: 'completed' });
  write(user('Complete verification'),
    { ...create, message: { ...create.message, usage: { input_tokens: 30, cache_read_input_tokens: 5, output_tokens: 5 } } },
    { type: 'assistant', message: { id: create.message.id, content: [], usage: { input_tokens: 30, cache_read_input_tokens: 5, output_tokens: 11 } } },
    result('task-create', 'Task #1 created successfully', { task: { id: '1' } }),
    update, result('task-update', 'Task #1 updated'),
    { type: 'cost-state', totalCostUSD: 0.125 }, finish);
});
scenario('The demo preserves live sessions and tracks separate statistics', async (s) => {
  await s.data('/api/demo', 'POST', { enabled: true });
  const snapshot = await waitFor(s.snapshot, (body) => body.agents.some((agent) => agent.id.startsWith('demo:')));
  assert.ok(snapshot.agents.some((agent) => agent.sessionId === uuid));
  assert.ok(snapshot.agents.some((agent) => agent.id.startsWith('demo:')));
  assert.ok(snapshot.agents.every((agent) => Array.isArray(agent.tasks) && Array.isArray(agent.recent)));
  await waitFor(() => s.data('/api/stats/days?tz=UTC'), (body) => body.demoDays?.includes(day(-1)));
  const previous = await s.data('/api/stats?tz=UTC&source=demo&day=' + day(-1));
  assert.ok(previous.stats.totals.counts.toolCalls > 0);
  await s.data('/api/demo', 'POST', { enabled: false });
  const disabled = await waitFor(() => s.request('/api/stats?tz=UTC&source=demo'), (response) => response.status === 404);
  assert.equal(disabled.status, 404);
});
scenario('Aliases and characters persist after restart', async (s) => {
  await stop(s.child);
  const restarted = await start(s.name, s.command, s.args, s.workingDir, s.port, s.state);
  const agent = await waitFor(() => restarted.agent(uuid), Boolean);
  assert.equal(agent.name, 'Júlia');
  assert.equal(agent.seed, 99);
  assert.equal((await restarted.snapshot()).rooms.find((room) => room.id === agent.roomId).name, 'New Studio');
});

const archiveId = (number) => '54100000-0000-4000-9000-' + String(number).padStart(12, '0');
const archivedPath = (id) => join(dirname(transcript), id + '.jsonl');
const terminalEvents = async (s, account, session, withEvents) => {
  const response = await s.request('/api/sessions/' + encodeURIComponent(account) + '/' + session + '/terminal');
  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = '';
  try {
    return await withEvents(async () => {
      for (;;) {
        const frame = /event: (init|append)\r?\ndata: ([^\r\n]*)\r?\n\r?\n/.exec(pending);
        if (frame) {
          pending = pending.slice(frame.index + frame[0].length);
          return { event: frame[1], data: JSON.parse(frame[2]) };
        }
        const { done, value } = await reader.read();
        assert.equal(done, false, 'O terminal terminou antes of enviar o evento');
        pending += decoder.decode(value, { stream: true });
      }
    });
  } finally {
    await reader.cancel().catch(() => {});
  }
};
const terminalInit = (s, account, id) => terminalEvents(s, account, id, async (next) => {
  const frame = await next();
  assert.equal(frame.event, 'init');
  return frame.data;
});

scenario('Update repository preservation with offline checks', async (s) => {
  const status = await s.data('/api/updates');
  assert.equal(status.repo, 'example/bitbuddies');
  assert.equal(status.state, 'off');
});

scenario('Deliveries and terminal output, Markdown stripping, diffs and line limits', async (s) => {
  const id = archiveId(501);
  const deliveries = await waitFor(() => s.data('/api/deliveries'), (body) => body.deliveries.some((item) => item.sessionId === id));
  const selected = deliveries.deliveries.filter((item) => item.sessionId === id);
  assert.equal(selected.length, 1);
  assert.equal(selected[0].request, 'Prepare the test report.');
  assert.equal(selected[0].headline, 'Main checks have passed.');
  assert.equal(selected[0].summary, 'This paragraph explains what was completed and where to find the full test report.');
  assert.equal(selected[0].edited, 1);
  const { entries } = await terminalInit(s, '.claude-parity', id);
  const edit = entries.find((entry) => entry.kind === 'tool' && entry.tool === 'Edit');
  assert.equal(edit.inputKind, 'diff');
  assert.equal(edit.input, '- Previous version\n+ New version');
  const output = entries.find((entry) => entry.kind === 'result' && entry.toolUseId === edit.id);
  assert.equal(output.text.split('\n').length, 120);
  assert.equal(output.truncated, true);
}, () => {
  const id = archiveId(501);
  const edit = { file_path: join(cwd, 'report.txt'), old_string: 'Previous version', new_string: 'New version' };
  const output = Array.from({ length: 150 }, (_, index) => 'line ' + (index + 1)).join('\n');
  const reply = (text, stop_reason) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }], stop_reason } });
  claudeRows(archivedPath(id), id, [
    user('**Prepare the test report**.'),
    tool('edit-parity-1', 'Edit', edit), result('edit-parity-1', output),
    tool('edit-parity-2', 'Edit', edit), result('edit-parity-2', 'Confirmation'),
    reply('# Result\n\n**Main checks have passed.** Second sentence.\n\nThis paragraph explains what was completed and where to find the full test report.', 'end_turn'),
    user('Provisional verification'),
    tool('edit-parity-3', 'Edit', edit), result('edit-parity-3', 'Partial implementation'),
    reply('This is an interim update pending another tool result.', 'tool_use'),
  ]);
});

scenario('Codex first request in history and assistant deliveries in code mode', async (s) => {
  const id = archiveId(503);
  const history = await waitFor(() => s.data('/api/sessions/recent'), (body) => body.sessions.some((item) => item.sessionId === id));
  assert.equal(history.sessions.find((item) => item.sessionId === id).title, 'Codex\'s first request');
  const deliveries = await waitFor(() => s.data('/api/deliveries'), (body) => body.deliveries.some((item) => item.sessionId === id));
  assert.ok(deliveries.deliveries.some((item) => item.sessionId === id && item.headline === 'The test was successfully completed.'));
}, () => {
  const id = archiveId(503);
  const path = join(codex, 'sessions', ...day(0).split('-'), 'rollout-' + day(0) + 'T00-01-00-' + id + '.jsonl');
  const stamp = new Date().toISOString();
  const item = (id, type, content) => ({ type: 'event_msg', payload: { type: 'item_completed', item: { id, type, content } } });
  append(path, ...[
    { type: 'session_meta', payload: { id, cwd, timestamp: stamp, source: 'cli', history_mode: 'paginated' } },
    item('initial', 'UserMessage', [{ type: 'text', text: 'Codex\'s first request' }]),
    { type: 'event_msg', payload: { type: 'item_completed', item: { id: 'fixture-command', type: 'CommandExecution', command: 'echo fixture', exit_code: 0 } } },
    { type: 'response_item', metadata: { delivered_assistant_message: 'codex:code-mode-delivery:v1:complete' },
      payload: { type: 'message', role: 'assistant', id: 'fixture-delivered', content: [{ type: 'output_text', text: 'The test was successfully completed. The exit code was zero.' }] } },
    item('later', 'UserMessage', [{ type: 'text', text: 'Next request from Codex' }]),
  ].map((row) => ({ ...row, timestamp: stamp })));
});

scenario('History shows 135 sessions, opens older sessions and keeps full activity', async (s) => {
  const activity = await waitFor(async () => {
    const agent = await s.agent(uuid);
    return s.data('/api/agents/' + encodeURIComponent(agent.id));
  }, (detail) => detail.history.length >= 55);
  assert.ok(activity.history.length >= 55);
  assert.ok(activity.agent.recent.length <= 30);
  const archiveCount = (history) => history.sessions.filter((item) => item.sessionId.startsWith('54100000-0000-4000-9000-')
    && Number(item.sessionId.slice(-12)) <= 135).length;
  const history = await waitFor(() => s.data('/api/sessions/recent'), (body) => archiveCount(body) === 135);
  assert.equal(history.limit, 150);
  assert.equal(archiveCount(history), 135);
  assert.equal(history.sessions.find((s) => s.sessionId === archiveId(1)).title, 'Latest title for this session');
  const older = archiveId(502);
  assert.ok(!history.sessions.some((session) => session.sessionId === older));
  const opened = await terminalInit(s, '.claude-parity', older);
  assert.ok(opened.entries.some((entry) => entry.text === 'Previous session to recent window'));
}, () => {
  const replies = Array.from({ length: 65 }, (_, index) => user('Historical activity ' + index));
  claudeRows(transcript, uuid, replies);
  for (let number = 1; number <= 135; number++) {
    const id = archiveId(number);
    claudeRows(archivedPath(id), id, [user('First request of history'), user('Latest title for this session')]);
  }
  const old = archiveId(502);
  const oldDate = new Date(at - 8 * 86_400_000);
  claudeRows(archivedPath(old), old, [{ ...user('Previous session to recent window'), timestamp: oldDate.toISOString() }]);
  utimesSync(archivedPath(old), oldDate, oldDate);
});

scenario('Long terminal sends only the new message after 500 entries', async (s) => {
  const id = archiveId(505);
  await terminalEvents(s, '.claude-parity', id, async (next) => {
    const initial = await next();
    assert.equal(initial.event, 'init');
    assert.equal(initial.data.entries.length, 500);
    claudeRows(archivedPath(id), id, [user('Message added to long transcript')]);
    const update = await next();
    assert.equal(update.event, 'append');
    assert.equal(update.data.length, 1);
    assert.equal(update.data[0].text, 'Message added to long transcript');
  });
}, () => {
  for (const id of [archiveId(505)]) {
    claudeRows(archivedPath(id), id, Array.from({ length: 510 }, (_, index) => user('Terminal entry ' + index)));
  }
});

{
  const state = join(root, 'rust');
  const room = cwd.toLowerCase();
  file(join(state, 'rooms.json'), { version: 1, aliases: { [room]: 'Migrated room' } });
  file(join(state, 'names.json'), { version: 1, names: {}, rooms: { [cwd]: {
    name: 'Migrated character', look: 'f', seed: 17, owner: uuid, at, parts: { accessory: 'cap' },
  } } });
  for (const offset of [-7, -6, -1]) file(join(state, 'timeline', day(offset) + '.jsonl'), history(offset));
  file(join(state, 'stats', day(-1) + '.json'), { version: 1, day: day(-1), updatedAt: oldHour, hours: [{
    t: oldHour, ...part, waitWallMs: 3000, rooms: [[cwd, part]], accounts: [['.claude-parity', part]], agents: [['m:' + uuid, cwd, '.claude-parity']],
  }], rooms: [[cwd, 'Migrated room']], accounts: [['.claude-parity', { name: 'Claude', color: '#ffffff', short: 'C' }]],
  waits: [{ agentId: uuid, agentName: 'Lia', roomId: cwd, account: '.claude-parity', start: oldHour, end: oldHour + 3000 }] });
}

try {
  const server = await start('Rust', rustEntry, [], root, await freePort(), join(root, 'rust'));
  assert.ok(await waitFor(() => server.agent(uuid), Boolean), 'the synthetic Claude session must appear');
  console.log(server.name, server.base);
  for (const { name, run, prepare } of checks) {
    await prepare?.(server);
    try {
      await run(server);
      console.log('PASS', name);
    } catch (error) {
      process.exitCode = 1;
      console.error('FAIL', name, error);
    }
  }
} finally {
  await Promise.all(processes.map(stop));
  rmSync(root, { force: true, recursive: true });
}
