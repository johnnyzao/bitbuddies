import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5847').origin;
const at = Date.now();
const room = { id: 'suggestion-room', name: 'Suggestion fixture', path: '/fixtures/chat-suggestions', slot: 0, seed: 1, createdAt: at };
const agent = { id: 'fixture-codex', sessionId: 'fixture-session', account: '.codex', kind: 'main', provider: 'codex',
  roomId: room.id, name: 'Fixture Codex', look: 'm', role: 'Developer', status: 'idle', canMessage: true,
  startedAt: at, statusSince: at, lastEventAt: at, recent: [], tasks: [], stats: {}, seed: 1 };
const prompt = { kind: 'user', id: 'prompt', at, text: 'Can you find the filter bug?' };
const reply = { kind: 'assistant', id: 'response', at: at + 1, text: 'The list only updates after reloading.' };
const suggestion = 'Can you check why the list only updates after reloading?';
const snapshot = { rev: 1, serverTime: at, rooms: [room], accounts: [], ptys: [], agents: [agent],
  meta: { demo: false, messages: true, terminal: true, version: 'test', sources: [], startedAt: at } };
const scratch = await mkdtemp(join(fileURLToPath(new URL('../.runtime/', import.meta.url)), 'chat-suggestion-browser-'));
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    env: { ...process.env, TEMP: scratch, TMP: scratch, TMPDIR: scratch } });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  const stagedDist = process.argv[3];
  if (stagedDist) {
    await context.route(url => url.origin === origin && url.pathname === '/', route => route.fulfill({ path: join(stagedDist, 'index.html') }));
    await context.route(url => url.origin === origin && url.pathname.startsWith('/bundle/'),
      route => route.fulfill({ path: join(stagedDist, 'bundle', basename(new URL(route.request().url()).pathname)) }));
  }
  await context.addInitScript(({ snapshot, agent, prompt, reply }) => {
    const Native = window.EventSource;
    window.EventSource = class extends EventTarget {
      constructor(url, options) {
        super();
        const path = new URL(url, location.href).pathname;
        const transcript = path === `/api/agents/${agent.id}/terminal`;
        if (path !== '/api/stream' && !transcript) return new Native(url, options);
        this.readyState = 1;
        if (transcript) window.suggestionFixture = (type, data) => this.emit(type, data);
        queueMicrotask(() => {
          this.dispatchEvent(new Event('open'));
          this.emit(transcript ? 'init' : 'snapshot', transcript ?
            { agentId: agent.id, entries: [prompt, reply], truncated: false } : snapshot);
        });
      }
      emit(type, data) { this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) })); }
      close() { this.readyState = 2; }
    };
  }, { snapshot, agent, prompt, reply });
  await context.route('**/api/access', route => route.fulfill({ json: { local: true, remote: false, messages: true, terminal: true } }));
  await context.route('**/api/snapshot', route => route.fulfill({ json: snapshot }));
  await context.route('**/api/messages/*/image-input', route => route.fulfill({ json: { native: true, maxBytes: 32_000 } }));
  await context.route('**/api/messages/*/skills', route => route.fulfill({ json: { skills: [] } }));
  const sent = [];
  await context.route('**/api/messages', async route => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ status: 201, json: { id: 'fixture-message', agentId: agent.id, status: 'delivered' } });
  });
  const [office, chat] = await Promise.all([context.newPage(), context.newPage()]);
  office.setDefaultTimeout(7_000);
  chat.setDefaultTimeout(7_000);
  await Promise.all([office.goto(`${origin}/?lang=en`), chat.goto(`${origin}/?view=chat&agent=${agent.id}&lang=en`)]);
  const editor = chat.locator('#chat-center-message');
  const shortcut = chat.locator('.ui-msg__prediction-hint');
  const emit = (type, value) => chat.evaluate(([type, value]) => window.suggestionFixture(type, value), [type, value]);
  const complete = (id, text = reply.text) => emit('completed-turn', { id, reply: text });
  await editor.waitFor();
  await chat.waitForFunction(() => !!window.suggestionFixture);
  await office.locator('button[aria-controls="office-tools"]').click();
  await office.locator('button[aria-controls="ui-settings"]').click();
  const preference = office.getByRole('switch', { name: 'Show reply suggestions' });
  await preference.waitFor();
  assert.equal(await preference.getAttribute('aria-checked'), 'false');
  await complete('disabled-turn');
  assert.equal(await shortcut.isVisible(), false);
  await preference.click();
  await office.locator('#ui-settings [role="switch"][aria-checked="true"][aria-labelledby="ui-sw-show-reply-suggestions"]').waitFor();
  await emit('append', [{ ...reply, id: 'fragment' }]);
  await chat.getByText(reply.text, { exact: true }).last().waitFor();
  assert.equal(await shortcut.isVisible(), false, 'A response fragment must not trigger the suggestion');
  await complete('final-turn');
  await shortcut.waitFor();
  assert.equal(await editor.getAttribute('placeholder'), suggestion);
  await editor.click();
  assert.equal(await editor.inputValue(), '', 'Click should only focus the field');
  await editor.press('Tab');
  assert.equal(await editor.inputValue(), suggestion);
  assert.deepEqual(sent, []);
  await editor.press('Tab');
  assert.equal(await editor.evaluate(el => document.activeElement === el), false);
  await editor.fill('Can you show the first failure?');
  const delivered = chat.waitForResponse(response => response.url().endsWith('/api/messages') && response.status() === 201);
  await editor.press('Enter');
  await delivered;
  assert.deepEqual(sent, [{ agentId: agent.id, text: 'Can you show the first failure?' }]);
  await chat.waitForFunction(() => !document.querySelector('#chat-center-message').value);
  await complete('final-turn');
  assert.equal(await shortcut.isVisible(), false, 'A repeated turn must not reappear');
  await complete('approval', 'The list only updates after reloading, but first I need your approval.');
  assert.equal(await shortcut.isVisible(), false);
  await complete('new-turn');
  await shortcut.waitFor();
  await editor.press('Escape');
  assert.equal(await shortcut.isVisible(), false);
  assert.equal(await editor.inputValue(), '');
  await editor.fill('My own draft');
  await complete('draft-turn');
  assert.equal(await editor.inputValue(), 'My own draft');
  await editor.fill('');
  assert.equal(await shortcut.isVisible(), false);
  await chat.setViewportSize({ width: 390, height: 760 });
  await complete('narrow-turn');
  await shortcut.waitFor();
  assert.equal(await editor.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
  await preference.click();
  await shortcut.waitFor({ state: 'hidden' });
  console.log('Chat suggestions: default off, final replies only, Tab inserts without sending, click does not accept, duplicates and approvals ignored, drafts preserved.');
} finally {
  await browser?.close();
  await rm(scratch, { recursive: true, force: true, maxRetries: 3 });
}
