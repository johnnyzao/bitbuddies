import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5847/').origin;
const candidate = process.argv[3];
const runtime = fileURLToPath(new URL('../.runtime/', import.meta.url));
await mkdir(runtime, { recursive: true });
const scratch = await mkdtemp(join(runtime, 'check-codex-launch-'));
const previousTemp = Object.fromEntries(['TEMP', 'TMP', 'TMPDIR'].map(key => [key, process.env[key]]));
Object.assign(process.env, { TEMP: scratch, TMP: scratch, TMPDIR: scratch });

const project = 'Startup fixture';
const root = '/fixture';
const room = { id: 'fixture-room', name: project, path: `${root}/${project}`, slot: 0, seed: 1, createdAt: Date.now() };
const prompt = 'Verify the queued prompt.';
const base = '/api/bitbuddies/codex';
const workspace = { root, projects: [project], tabs: [], ready: true, attachments: true, effort: false };
const defer = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
let browser;

try {
  const snapshot = await (await fetch(origin + '/api/snapshot')).json();
  const initial = { ...snapshot, rev: 1, serverTime: Date.now(), rooms: [room], agents: [], accounts: [], ptys: [],
    meta: { ...snapshot.meta, demo: false, messages: true, terminal: true } };
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  await page.addInitScript(initial => {
    const NativeSource = window.EventSource;
    const sources = new Map();
    window.fixtureEvent = (path, type, value) => sources.get(path)?.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(value) }));
    window.fixtureStreams = [];
    window.EventSource = class extends EventTarget {
      readyState = 0;
      constructor(input, options) {
        super();
        const path = new URL(input, location.href).pathname;
        if (path !== '/api/stream' && !path.endsWith('/terminal')) return new NativeSource(input, options);
        sources.set(path, this);
        window.fixtureStreams.push(path);
        queueMicrotask(() => {
          if (this.readyState === 2) return;
          this.readyState = 1;
          this.dispatchEvent(new Event('open'));
          if (path === '/api/stream') window.fixtureEvent(path, 'snapshot', initial);
        });
      }
      close() { this.readyState = 2; }
    };
  }, initial);
  if (candidate) {
    await page.route(url => url.origin === origin && (url.pathname === '/' || url.pathname.startsWith('/bundle/')), async route => {
      const { pathname } = new URL(route.request().url());
      await route.fulfill({ path: pathname === '/' ? join(candidate, 'index.html') : join(candidate, 'bundle', basename(pathname)) });
    });
  }

  let blockedOverview;
  let nextAck;
  let requests = 0;
  let failure;
  await page.route(url => url.origin === origin && url.pathname.startsWith('/api/'), async route => {
    const { pathname } = new URL(route.request().url());
    const req = route.request();
    if (pathname === base + '/overview') {
      if (blockedOverview) await blockedOverview.promise;
      return route.fulfill({ json: workspace });
    }
    if (pathname === base && req.method() === 'POST') {
      const id = 'fixture-tab-' + ++requests;
      assert.deepEqual(req.postDataJSON(), { project, text: prompt, attachments: [], skills: [] });
      await nextAck.promise;
      if (failure) return route.fulfill({ status: 503, json: { error: failure } });
      workspace.tabs.push({ id, project, thread: null, status: 'queued', error: null, intervention: null, revision: 1, attachmentIds: [] });
      return route.fulfill({ status: 200, json: { id } });
    }
    if (req.method() !== 'GET') return route.abort();
    return route.continue();
  });
  const projectCenter = page.locator('#project-center');
  const chat = page.locator('.ui-chat-center');
  async function submit() {
    await page.locator('.on-call-menu__trigger').click();
    await page.locator('#office-tools button[aria-controls="project-center"]').click();
    await projectCenter.locator('[data-project]').filter({ hasText: project }).click();
    await projectCenter.locator('textarea').fill(prompt);
    nextAck = defer();
    await Promise.all([
      page.waitForRequest(req => req.method() === 'POST' && new URL(req.url()).pathname === base),
      projectCenter.locator('button[type="submit"].cp-primary').click(),
    ]);
  }
  async function showAgent(number) {
    const tab = workspace.tabs.find(tab => tab.id === 'fixture-tab-' + number);
    const at = Date.now();
    const id = 'fixture-agent-' + number;
    const thread = 'fixture-thread-' + number;
    Object.assign(tab, { thread, status: 'working' });
    const agent = { id, sessionId: thread, name: 'Fixture Agent ' + number, account: 'fixture', kind: 'main', provider: 'codex',
      look: 'f', role: 'agent', roomId: room.id, status: 'working', startedAt: at, lastEventAt: at, statusSince: at,
      recent: [], tasks: [], stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 }, seed: number, canMessage: true };
    await page.evaluate(snapshot => window.fixtureEvent('/api/stream', 'snapshot', snapshot),
      { ...initial, rev: 2 + number, serverTime: at, agents: [agent] });
    return `/api/agents/${id}/terminal`;
  }

  await page.goto(origin);
  await page.waitForFunction(() => window.bitbuddies?.store.liveSnapshot);
  await submit();
  assert.equal(await chat.isVisible(), false, 'The chat must not open before the start is accepted');
  blockedOverview = defer();
  const accepted = performance.now();
  nextAck.resolve();
  await chat.waitFor({ state: 'visible', timeout: 2_500 });
  const showMs = Math.round(performance.now() - accepted);
  assert.equal(await projectCenter.isVisible(), false);
  assert.equal(await chat.getByText(prompt, { exact: true }).count(), 1);
  assert.equal(await page.evaluate(() => window.fixtureStreams.some(path => path.endsWith('/terminal'))), false);
  blockedOverview.resolve();
  blockedOverview = undefined;
  const path = await showAgent(1);
  await page.waitForFunction(path => window.fixtureStreams.includes(path), path);
  await page.evaluate(({ path, prompt }) => window.fixtureEvent(path, 'init', {
    agentId: 'fixture-agent-1', truncated: false, entries: [{ kind: 'user', id: 'real-prompt', at: Date.now(), text: prompt }],
  }), { path, prompt });
  await chat.locator('[role="tab"][data-id="fixture-agent-1"][aria-selected="true"]').waitFor();
  assert.equal(await chat.getByText(prompt, { exact: true }).count(), 1);
  await chat.locator('.ui-term__close').click();

  await submit();
  nextAck.resolve();
  await chat.waitFor({ state: 'visible' });
  await chat.locator('.ui-term__close').click();
  const dismissedPath = await showAgent(2);
  await page.waitForFunction(() => window.bitbuddies.store.liveSnapshot.agents.some(agent => agent.id === 'fixture-agent-2'));
  // An overview refresh must happen after the second agent is present without reopening the closed chat.
  await page.waitForResponse(response => new URL(response.url()).pathname === base + '/overview');
  await page.evaluate(() => new Promise(requestAnimationFrame));
  assert.equal(await chat.isVisible(), false);
  assert.equal(await page.evaluate(path => window.fixtureStreams.includes(path), dismissedPath), false);

  failure = 'The test launch was rejected.';
  await submit();
  nextAck.resolve();
  await projectCenter.getByText(failure, { exact: true }).waitFor();
  assert.equal(await chat.isVisible(), false);
  assert.equal(await projectCenter.locator('textarea').inputValue(), prompt);
  assert.equal(requests, 3);

  console.log(`Chrome verified direct opening in ${showMs} ms from the controlled acknowledgement, before the agent or overview, with the live handoff, dismissal, and rejected draft preserved.`);
} finally {
  try { await browser?.close(); }
  finally {
    for (const [key, value] of Object.entries(previousTemp)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(scratch, { recursive: true, force: true });
  }
}
