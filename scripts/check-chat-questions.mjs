import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5847/').origin;
const at = Date.now();
const id = 'chat-question-fixture';
const room = { id: 'question-room', name: 'Question fixture', path: '/fixtures/chat-question', slot: 0, seed: 1, createdAt: at };
const agent = { id, sessionId: id, account: '.claude', kind: 'main', provider: 'claude', roomId: room.id, name: 'Question fixture',
  look: 'm', role: 'Developer', status: 'waiting', waitingFor: 'reply in the terminal', startedAt: at,
  statusSince: at, lastEventAt: at, recent: [], tasks: [], stats: {}, seed: 5 };
const questions = [
  { index: 0, header: 'Format', question: 'Choose a format', options: [
    { index: 0, label: 'Outline', description: 'Headings and short notes' }, { index: 1, label: 'Essay' },
  ] },
  { index: 1, header: 'Sections', question: 'Choose sections', multiSelect: true, options: [
    { index: 0, label: 'Summary' }, { index: 1, label: 'Examples' },
  ] },
];
const call = { kind: 'tool', id: 'question-call', at, title: 'AskUserQuestion', tool: 'AskUserQuestion',
  input: JSON.stringify({ questions }), inputKind: 'json', questions };
const permission = { id: 'office-question', questionUseId: call.id, tool: call.tool, title: call.title,
  text: 'Question', icon: '?', createdAt: at, expiresAt: at + 120_000, questions };
const office = '/api/stream';
const transcript = `/api/agents/${id}/terminal`;
let rev = 0;
const frame = active => ({ rev: ++rev, serverTime: Date.now(), rooms: [room], accounts: [], ptys: [],
  agents: [active ? { ...agent, permission } : agent], meta: { demo: false, terminal: true, version: 'test', sources: [], startedAt: at } });
const runtime = fileURLToPath(new URL('../.runtime/', import.meta.url));
await mkdir(runtime, { recursive: true });
const scratch = await mkdtemp(join(runtime, 'chat-question-browser-'));
let browser;

try {
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    env: { ...process.env, TEMP: scratch, TMP: scratch, TMPDIR: scratch } });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  page.setDefaultTimeout(12_000);
  await page.addInitScript(({ office, transcript, id, call, initial }) => {
    const Native = window.EventSource;
    const streams = new Map();
    window.pushChatFixture = (path, type, value) =>
      streams.get(path)?.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(value) }));
    window.EventSource = class extends EventTarget {
      constructor(url, options) {
        super();
        const path = new URL(url, location.href).pathname;
        if (path !== office && path !== transcript) return new Native(url, options);
        streams.set(path, this);
        this.readyState = 1;
        queueMicrotask(() => {
          this.dispatchEvent(new Event('open'));
          if (path === office) window.pushChatFixture(path, 'snapshot', initial);
          else window.pushChatFixture(path, 'init', { agentId: id, entries: [call], truncated: false });
        });
      }
      close() { this.readyState = 2; }
    };
  }, { office, transcript, id, call, initial: frame(false) });
  let submissions = 0;
  await page.route('**/api/permissions/**', async route => {
    const req = route.request();
    if (req.method() !== 'POST') return route.fulfill({ json: permission });
    assert.equal(new URL(req.url()).pathname, '/api/permissions/office-question/decision');
    assert.deepEqual(req.postDataJSON(), { behavior: 'answer', answers: [
      { question: 0, other: 'Short memo' }, { question: 1, options: [0, 1] },
    ] });
    submissions++;
    await route.fulfill({ json: { ok: true } });
  });
  await page.goto(origin + '/?lang=en');
  await page.waitForFunction(id => window.bitbuddies?.store.liveSnapshot?.agents.some(agent => agent.id === id), id);
  await page.evaluate(id => window.bitbuddies.world.select({ type: 'agent', id }), id);
  await page.locator('#ui-drawer .ui-term-cta').click();
  const chat = page.locator('.ui-chat-center');
  const row = chat.locator('[data-key="tool:question-call"]');
  const form = chat.locator('.ui-chat-question');
  await row.getByText('Headings and short notes').waitFor();
  assert.equal(await chat.locator('.ui-term__in--json').count(), 0);
  assert.equal(await form.count(), 0);
  assert.match(await chat.locator('.ui-term__status-text').textContent(), /answer in Claude Code/);
  await chat.getByRole('radio', { name: 'No tools' }).click();
  assert.ok(await row.isVisible());

  // The hook can arrive before Claude writes the tool call to the transcript.
  await page.evaluate(({ transcript, id }) => window.pushChatFixture(transcript, 'init',
    { agentId: id, entries: [], truncated: false }), { transcript, id });
  await row.waitFor({ state: 'detached' });
  await page.evaluate(({ office, frame }) => window.pushChatFixture(office, 'snapshot', frame), { office, frame: frame(true) });
  await chat.locator('.ui-term__scroll > .ui-chat-question').waitFor();
  const submit = form.getByRole('button', { name: 'Send answers' });
  assert.ok(await submit.isDisabled());
  const outline = form.getByRole('radio', { name: /Outline/ });
  await outline.check();
  await page.evaluate(({ transcript, call }) => window.pushChatFixture(transcript, 'append', [call]), { transcript, call });
  await row.locator('.ui-chat-question').waitFor();
  assert.ok(await outline.isChecked());
  await form.getByRole('checkbox', { name: 'Summary' }).check();
  await form.getByRole('checkbox', { name: 'Examples' }).check();
  await form.getByRole('textbox').first().fill('Short memo');
  assert.ok(await submit.isEnabled());
  await submit.click();
  await form.getByRole('status').getByText('Answered').waitFor();
  assert.ok(await submit.isDisabled());
  assert.equal(submissions, 1);
  await page.evaluate(({ transcript, call, at }) => window.pushChatFixture(transcript, 'append',
    [{ kind: 'result', id: 'question-result', toolUseId: call.id, at, text: 'Fixture answer received' }]), { transcript, call, at });
  await form.waitFor({ state: 'detached' });
  await row.getByText('Fixture answer received').waitFor();
  await row.getByText('Headings and short notes').waitFor();
  console.log('Chat questions: readable fallback, all filters, inline choices, one answer, and transcript result passed.');
} finally {
  try { await browser?.close(); }
  finally { await rm(scratch, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 }); }
}
