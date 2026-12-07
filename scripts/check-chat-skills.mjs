import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5847/').origin;
const at = Date.now();
const room = { id: 'skill-room', name: 'Skill fixture', path: '/fixtures/chat-skills', slot: 0, seed: 1, createdAt: at };
const providers = ['codex', 'claude', 'antigravity'];
const agents = providers.map((provider, i) => ({
  id: `agent-${provider}`, sessionId: `session-${provider}`, account: `.${provider}`, kind: 'main', provider,
  roomId: room.id, name: `Fixture ${provider}`, look: 'm', role: 'Developer', status: 'idle', canMessage: true,
  startedAt: at, statusSince: at, lastEventAt: at, recent: [], tasks: [], stats: {}, seed: i + 1,
}));
const snapshot = { rev: 1, serverTime: at, rooms: [room], accounts: [], ptys: [], agents,
  meta: { demo: false, messages: true, terminal: true, version: 'test', sources: [], startedAt: at } };
const runtime = fileURLToPath(new URL('../.runtime/', import.meta.url));
await mkdir(runtime, { recursive: true });
const scratch = await mkdtemp(join(runtime, 'chat-skills-browser-'));
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    env: { ...process.env, TEMP: scratch, TMP: scratch, TMPDIR: scratch } });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  page.setDefaultTimeout(10_000);
  await page.addInitScript(snapshot => {
    const Native = window.EventSource;
    window.EventSource = class extends EventTarget {
      constructor(url, options) {
        super();
        const path = new URL(url, location.href).pathname;
        const id = /^\/api\/agents\/([^/]+)\/terminal$/.exec(path)?.[1];
        if (path !== '/api/stream' && !id) return new Native(url, options);
        this.readyState = 1;
        queueMicrotask(() => {
          this.dispatchEvent(new Event('open'));
          this.dispatchEvent(new MessageEvent(id ? 'init' : 'snapshot', {
            data: JSON.stringify(id ? { agentId: id, entries: [], truncated: false } : snapshot),
          }));
        });
      }
      close() { this.readyState = 2; }
    };
  }, snapshot);
  const loaded = [];
  await page.route('**/api/messages/*/skills', async route => {
    const id = new URL(route.request().url()).pathname.split('/')[3];
    const provider = agents.find(agent => agent.id === id)?.provider;
    assert.ok(provider, id);
    loaded.push(provider);
    const name = `${provider}-fixture`;
    await route.fulfill({ json: { skills: [{ id: name, name, description: `Only in ${provider}`, scope: 'repo', pluginId: null }] } });
  });
  const sent = [];
  await page.route('**/api/messages', async route => {
    const message = route.request().postDataJSON();
    sent.push(message);
    await route.fulfill({ status: 201, json: { id: `message-${sent.length}`, agentId: message.agentId, status: 'delivered' } });
  });
  await page.goto(`${origin}/?lang=en`);
  await page.waitForFunction(() => window.bitbuddies?.store.liveSnapshot?.agents.some(agent => agent.id === 'agent-codex'));
  await page.evaluate(() => window.bitbuddies.world.select({ type: 'agent', id: 'agent-codex' }));
  await page.locator('#ui-drawer .ui-term-cta').click();
  const chat = page.locator('.ui-chat-center');
  const input = chat.locator('#chat-center-message');
  for (const [i, provider] of providers.entries()) {
    if (i) await chat.getByRole('tab', { name: new RegExp(`Fixture ${provider}`, 'i') }).click();
    const trigger = provider === 'codex' ? '$' : '/';
    await input.fill(trigger);
    const option = chat.getByRole('option', { name: new RegExp(`${provider}-fixture`) });
    await option.waitFor();
    assert.equal(await chat.locator('.cp-skill-picker [role=option]').count(), 1);
    if (!i) {
      await input.press('Escape');
      assert.equal(await option.isVisible(), false);
      assert.equal(await input.isVisible(), true);
      await input.fill('');
      await input.fill(trigger);
      await option.waitFor();
      await input.press('ArrowDown');
    }
    await input.press(i === 1 ? 'Tab' : 'Enter');
    assert.equal(sent.length, i, 'Choosing a skill must not send the draft');
    assert.equal(await input.inputValue(), `${trigger}${provider}-fixture `);
    await input.pressSequentially('test args');
    const response = page.waitForResponse(r => r.url().endsWith('/api/messages') && r.status() === 201);
    await input.press('Enter');
    await response;
    assert.deepEqual(sent.at(-1), { agentId: agents[i].id, text: `${trigger}${provider}-fixture test args` });
  }
  assert.deepEqual(loaded, providers);
  console.log('Chat Center selects and sends skills for Codex, Claude Code and Antigravity.');
} finally {
  await browser?.close();
  await rm(scratch, { recursive: true, force: true, maxRetries: 3 });
}
