import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5847/').origin;
const bundle = process.argv[3] && process.argv[3] !== '-' ? resolve(process.argv[3]) : undefined;
const screenshot = process.argv[4] && process.argv[4] !== '-' ? resolve(process.argv[4]) : undefined;
const signalScreenshot = process.argv[5] && resolve(process.argv[5]);
const runtime = fileURLToPath(new URL('../.runtime/', import.meta.url));
await mkdir(runtime, { recursive: true });
const scratch = await mkdtemp(resolve(runtime, 'check-work-transfer-'));
Object.assign(process.env, { TMP: scratch, TEMP: scratch, TMPDIR: scratch });
let browser;

const providers = ['codex', 'claude', 'antigravity'];
const folder = 'C:/FixtureProjects/transfer-fixture';
const room = { id: 'transfer-fixture', path: folder, name: 'Projeto de exemplo', seed: 346, slot: 1, createdAt: 1 };
const labels = { codex: 'Codex', claude: 'Claude Code', antigravity: 'Antigravity' };
const access = { local: true, remote: false, messages: true, permissions: true, terminal: true, spawn: true };
const agent = (provider, suffix, tokens) => ({
  id: `${provider}-${suffix}`, kind: 'main', account: provider, provider, sessionId: `session-${provider}-${suffix}`, roomId: room.id,
  name: suffix === 'source' ? 'Lioz' : 'Jacinto', look: 'm', seed: suffix === 'source' ? 99 : 59, role: 'main', status: 'idle',
  startedAt: Date.now() - 15000, lastEventAt: Date.now() - 100, statusSince: Date.now() - 100, recent: [], tasks: [],
  stats: { tokensIn: tokens, tokensOut: 0, toolCalls: 1, subagents: 0 },
  ...(suffix === 'target' && provider === 'claude' ? { claudeJobId: 'claude-job' } : {}),
});

try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const provider of providers) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'pt-PT' });
    page.setDefaultTimeout(13_000);
    const src = agent(provider, 'source', 5_000_000), dest = agent(provider, 'target', 0);
    if (provider === 'codex') Object.assign(src, { status: 'waiting', waitingFor: 'Confirmar alteração',
      permission: { id: 'existing-request', provider, tool: 'Bash', title: 'Confirmar alteração', text: 'Pedido sintético',
        icon: '', createdAt: Date.now() - 1500, expiresAt: Date.now() + 120_000 } });
    const lower = agent(provider, 'below-threshold', 4_999_999);
    const snapshot = { rev: 1, serverTime: Date.now(), rooms: [room], agents: [src, dest, lower],
      accounts: [{ id: provider, provider, short: 'B', name: labels[provider], color: '#58a6ff', configDir: '', sessions: 3, usageStatus: 'disabled' }],
      meta: { demo: false, startedAt: 1, version: '1.0.0', sources: [], messages: true, terminal: true },
    };
    const reviewed = 'Continue the synthetic task from the reviewed text only.';
    const launches = [];
    let dismissals = 0;
    let launched = false;
    await page.addInitScript(({ snapshot, id }) => {
      const RealEventSource = window.EventSource;
      window.EventSource = class TestEventSource extends EventTarget {
        readyState = 0;
        constructor(url, options) {
          super();
          const path = new URL(url, location.href).pathname;
          if (path !== '/api/stream' && !path.includes('/terminal')) return new RealEventSource(url, options);
          if (path === '/api/stream') window.transferFixtureDismiss = () => this.dispatchEvent(new MessageEvent('snapshot', {
            data: JSON.stringify({ ...snapshot, rev: snapshot.rev + 1, agents: snapshot.agents.filter(agent => agent.id !== id) }),
          }));
          setTimeout(() => {
            if (this.readyState === 2) return;
            this.readyState = 1;
            this.dispatchEvent(new Event('open'));
            if (path === '/api/stream') this.dispatchEvent(new MessageEvent('snapshot', { data: JSON.stringify(snapshot) }));
            else this.dispatchEvent(new MessageEvent('init', { data: JSON.stringify({ agentId: id, entries: [
              { kind: 'user', id: 'u1', at: Date.now() - 1000, text: 'Confirma o inventário e deixa o teste de restauro para o próximo turno.' },
              { kind: 'assistant', id: 'a1', at: Date.now() - 500, text: 'Inventário confirmado. Falta executar o teste de restauro.' },
              { kind: 'thinking', id: 'private', at: Date.now() - 300, text: 'private-canary' },
            ], truncated: false }) }));
          }, 60);
        }
        close() { this.readyState = 2; }
      };
    }, { snapshot, id: src.id });
    if (bundle) await page.route(url => url.origin === origin && (url.pathname === '/' || /^\/(bundle|assets)\//.test(url.pathname)), async route => {
      const { pathname } = new URL(route.request().url());
      const file = resolve(bundle, pathname === '/' ? 'index.html' : '.' + pathname);
      if (file.startsWith(bundle + sep) && existsSync(file)) await route.fulfill({ path: file });
      else await route.continue();
    });
    await page.route(`${origin}/api/access`, route => route.fulfill({ json: access }));
    await page.route(`${origin}/api/bitbuddies/codex/overview`, route => route.fulfill({ json: {
      ready: true, root: 'C:/FixtureProjects', projects: ['transfer-fixture'], attachments: false,
      tabs: launched ? [{ id: 'codex-job', project: 'transfer-fixture', thread: dest.sessionId, status: 'working', error: null, attachmentIds: [] }] : [],
    } }));
    await page.route(`${origin}/api/bitbuddies/codex`, route => {
      assert.equal(provider, 'codex');
      launches.push(route.request().postDataJSON());
      launched = true;
      return route.fulfill({ json: { id: 'codex-job' } });
    });
    await page.route(`${origin}/api/spawn`, route => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { available: true } });
      assert.equal(provider, 'claude');
      launches.push(route.request().postDataJSON());
      return route.fulfill({ json: { id: 'claude-launch', status: 'queued' } });
    });
    await page.route(`${origin}/api/spawn/claude-launch`, route => route.fulfill({ json: { id: 'claude-launch', status: 'opened', how: 'cli', jobId: 'claude-job' } }));
    await page.route(`${origin}/api/antigravity/sessions`, route => {
      assert.equal(provider, 'antigravity');
      launches.push(route.request().postDataJSON());
      return route.fulfill({ json: { id: 'agy-launch', status: 'queued' } });
    });
    await page.route(`${origin}/api/antigravity/sessions/agy-launch`, route => route.fulfill({ json: { id: 'agy-launch', status: 'opened', agentId: dest.id } }));
    await page.route(`${origin}/api/agents/${src.id}/dismiss`, async route => {
      assert.equal(route.request().method(), 'POST');
      dismissals++;
      if (dismissals === 1) return route.fulfill({ status: 500, json: { error: 'Synthetic dismissal failure' } });
      await page.evaluate(() => window.transferFixtureDismiss());
      await route.fulfill({ status: 204 });
    });

    const ready = async () => {
      await page.waitForFunction(() => window.bitbuddies?.store.liveSnapshot?.agents.length === 3);
      await page.evaluate(id => {
        const { world } = window.bitbuddies;
        world.debug.setHour(13);
        world.debug.fastForward();
        world.debug.lookAtRoom(id, 3.2);
      }, room.id);
    };
    await page.goto(`${origin}/?lang=pt-PT`);
    await ready();
    const button = page.locator(`.ui-work-transfer-marker[data-agent="${src.id}"]`);
    await button.waitFor();
    assert.equal(await page.locator(`.ui-work-transfer-marker[data-agent="${lower.id}"], .ui-agent-tired`).count(), 0);
    assert.match(await button.getAttribute('aria-label'), /Lioz/);
    const review = page.locator('.ui-work-transfer');
    const pulse = button.locator('.ui-work-transfer-marker__pulse');
    assert.equal(await pulse.evaluate(el => getComputedStyle(el).animationName), 'work-transfer-pulse');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await pulse.evaluate(el => getComputedStyle(el).animationName), 'work-transfer-pulse');
    if (provider === 'codex') {
      const approval = await page.waitForFunction(id => {
        const head = window.bitbuddies.world.screenPositionOf(id), canvas = document.querySelector('#world');
        if (!head || !canvas) return;
        const { width } = canvas.getBoundingClientRect();
        const scale = canvas.width / width;
        const x = Math.max(0, Math.round((head.x - 12) * scale)), y = Math.max(0, Math.round((head.y - 44) * scale));
        const scan = canvas.getContext('2d').getImageData(x, y, Math.ceil(24 * scale), Math.ceil(43 * scale));
        for (let i = 0; i < scan.data.length; i += 4) {
          if (scan.data[i] >= 234 && scan.data[i + 1] >= 157 && scan.data[i + 1] <= 175 &&
              scan.data[i + 2] >= 138 && scan.data[i + 2] <= 155) {
            return { x: (x + (i / 4) % scan.width + .5) / scale, y: (y + Math.floor(i / 4 / scan.width) + .5) / scale };
          }
        }
      }, src.id).then(result => result.jsonValue());
      const bounds = await button.boundingBox();
      assert.ok(approval.x < bounds.x || approval.x > bounds.x + bounds.width, 'The permission and transfer have separate targets');
      if (signalScreenshot) {
        const center = await page.evaluate(id => window.bitbuddies.world.screenPositionOf(id), src.id);
        await page.screenshot({ path: signalScreenshot, clip: {
          x: Math.round(center.x - 176), y: Math.round(center.y - 94), width: 328, height: 190,
        } });
      }
      await page.evaluate(() => document.querySelector('#ui').addEventListener('bitbuddies:permission-focus',
        event => { window.transferFixturePermission = event.detail; }, { once: true }));
      await page.mouse.click(approval.x, approval.y);
      await page.waitForFunction(id => window.transferFixturePermission === id, src.id);
      await review.waitFor({ state: 'hidden' });
      await page.evaluate(() => window.bitbuddies.world.select(null));
      await button.waitFor();
    }
    await button.focus();
    await page.keyboard.press('Enter');
    await review.waitFor();
    assert.match(await review.innerText(), new RegExp(labels[provider]));
    const draft = review.locator('textarea');
    await page.waitForFunction(() => document.querySelector('.ui-work-transfer textarea').value.includes('Inventário confirmado'));
    assert.doesNotMatch(await draft.inputValue(), /private-canary/);
    assert.deepEqual(launches, [], 'No engine request is sent during review');
    if (provider === 'codex' && screenshot) await review.screenshot({ path: screenshot, animations: 'disabled' });
    await draft.fill(reviewed);
    await review.locator('.ui-work-transfer__send').click();
    await page.locator('.ui-work-pass').waitFor({ state: 'visible' });
    assert.equal(launches.length, 1);
    assert.deepEqual(launches[0], provider === 'codex' ? { project: 'transfer-fixture', text: reviewed }
      : { folder, prompt: reviewed, ...(provider === 'claude' ? { inOffice: true } : {}) });
    await button.waitFor({ state: 'hidden' });
    await page.keyboard.press('Escape');
    await button.waitFor({ state: 'hidden' });

    const resetTransferDecision = () => page.evaluate(() => {
      for (const key of Object.keys(localStorage)) if (key.startsWith('bitbuddies:work-transfer:')) localStorage.removeItem(key);
    });
    await resetTransferDecision();
    await page.reload();
    await ready();
    await button.click();
    await review.getByRole('button', { name: 'Continuar nesta sessão', exact: true }).click();
    await review.waitFor({ state: 'hidden' });
    await button.waitFor({ state: 'hidden' });
    assert.equal(launches.length, 1, 'Keeping the source session must not launch another');
    await page.reload();
    await ready();
    await button.waitFor({ state: 'hidden' });
    assert.equal(dismissals, 0, 'Continuing must not dismiss the source session');

    await resetTransferDecision();
    await page.reload();
    await ready();
    await button.click();
    const dismiss = review.getByRole('button', { name: 'Dispensar', exact: true });
    const confirmDismissal = review.getByRole('button', { name: 'Confirmar?', exact: true });
    await draft.fill('');
    assert.equal(await dismiss.isEnabled(), true, 'A transfer draft is not required for dismissal');
    await dismiss.click();
    await confirmDismissal.waitFor();
    assert.equal(dismissals, 0, 'The first click only asks for confirmation');
    await draft.focus();
    await dismiss.waitFor();
    await dismiss.click();
    await confirmDismissal.click();
    await dismiss.waitFor();
    assert.match(await review.getByRole('status').innerText(), /Synthetic dismissal failure/);
    assert.equal(await review.isVisible(), true, 'A failed dismissal leaves the review open for a retry');
    await dismiss.click();
    await confirmDismissal.click();
    await review.waitFor({ state: 'hidden' });
    await button.waitFor({ state: 'hidden' });
    assert.equal(dismissals, 2);
    assert.equal(launches.length, 1, 'Dismissal must not launch another session');
    await page.close();
    console.log(`${labels[provider]}: separate head marker, threshold, motion, review, transfer, continue and dismiss passed.`);
  }
} finally {
  try { await browser?.close(); }
  finally { await rm(scratch, { recursive: true, force: true }); }
}
