import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5847/').origin;
const bundle = process.argv[3] && resolve(process.argv[3]);
const runtime = fileURLToPath(new URL('../.runtime/', import.meta.url));
await mkdir(runtime, { recursive: true });
const scratch = await mkdtemp(resolve(runtime, 'check-office-ideas-'));
const previous = { TMP: process.env.TMP, TEMP: process.env.TEMP, TMPDIR: process.env.TMPDIR };
Object.assign(process.env, { TMP: scratch, TEMP: scratch, TMPDIR: scratch });
let browser;

async function newOfficePage() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'pt-PT' });
  page.setDefaultTimeout(9_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.text().startsWith('[ui] fails to render')) errors.push(message.text()); });
  if (bundle) await page.route(url => url.origin === origin && (url.pathname === '/' || /^\/(bundle|assets)\//.test(url.pathname)), async route => {
    const { pathname } = new URL(route.request().url());
    const file = resolve(bundle, pathname === '/' ? 'index.html' : '.' + pathname);
    if (file.startsWith(bundle + sep) && existsSync(file)) await route.fulfill({ path: file });
    else await route.continue();
  });
  return { page, errors };
}

try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const { page, errors } = await newOfficePage();
  await page.goto(`${origin}/?mock=1&seed=306&hora=03h&lang=pt-PT`);
  const menu = page.locator('.on-call-menu__trigger');
  await menu.waitFor();
  const tool = async name => {
    await menu.click();
    await page.locator('#office-tools').getByRole('button', { name, exact: true }).click();
  };

  await page.getByRole('button', { name: /^(Simulate question|Simular pergunta)$/ }).click();
  const drawer = page.locator('.ui-perm');
  await drawer.waitFor();
  await page.locator('.ui-bulletin-next').click();
  await page.keyboard.press('Alt+j');
  assert.ok(await drawer.isVisible());
  await tool('Mini-Boletim');
  const mini = page.locator('#mini-bulletin');
  await mini.waitFor();
  assert.match(await mini.locator('.ui-mini-bulletin__count').innerText(), /[1-9]/);
  const detach = mini.getByRole('button', { name: 'Destacar' });
  if (await detach.isVisible()) {
    await detach.click({ trial: true });
    await detach.click();
    await page.waitForFunction(() => window.documentPictureInPicture?.window?.document.querySelector('.ui-mini-bulletin__count')?.textContent);
    await page.evaluate(() => window.documentPictureInPicture.window.close());
    await mini.waitFor();
  }
  await mini.getByRole('button', { name: 'Abrir pedido' }).click();
  await drawer.locator('input[type="radio"]').first().check();
  const checks = drawer.getByRole('checkbox');
  if (await checks.count()) await checks.first().check();
  await drawer.getByRole('button', { name: /^✓ (Answer|Responder)$/ }).click();
  await drawer.waitFor({ state: 'hidden' });
  assert.match(await mini.innerText(), /Não há decisões pendentes/);

  const goals = page.locator('.ui-goal-agent');
  await goals.getByRole('button', { name: 'Registar objetivo' }).click();
  const editor = page.locator('.ui-goal-editor');
  await editor.getByLabel('Objetivo do projeto').fill('Verificar inventário');
  await editor.getByLabel('Revisão a verificar').fill('42ab19');
  await editor.getByLabel('Verificações, uma por linha').fill('Guardar inventário\nRestaurar inventário');
  await editor.getByRole('button', { name: 'Guardar objetivo' }).click();
  await editor.waitFor({ state: 'hidden' });
  assert.match(await goals.innerText(), /0 de 2 verificações confirmadas/);
  await tool('Passagem de Turno');
  const handoff = page.locator('.ui-handoff');
  await handoff.locator('.ui-goal-handoff').getByText('Verificar inventário', { exact: true }).waitFor();
  await handoff.getByRole('button', { name: 'Fechar', exact: true }).click();
  await handoff.waitFor({ state: 'hidden' });

  await page.evaluate(() => window.bitbuddies.world.debug.lookAt(40, 5, 2.5));
  const review = page.locator('#review-room');
  await page.locator('.ui-review-launch').click();
  await review.waitFor();
  await review.getByRole('button', { name: 'Sobreposição' }).click();
  await review.getByRole('slider', { name: 'Divisor entre antes e depois' }).fill('26');
  assert.equal(await review.locator('.ui-review-compare__stage').evaluate(el => el.style.getPropertyValue('--review-wipe')), '74%');
  await review.getByRole('button', { name: 'Píxeis alterados' }).click();
  assert.match(await review.locator('.ui-review-compare__info').innerText(), /336 de .* píxeis alterados/);
  assert.ok(await review.locator('#mini-bulletin').isVisible(), 'Mini bulletin follows the review dialog');
  await review.getByRole('button', { name: 'Voltar à sala' }).click();
  await review.waitFor({ state: 'hidden' });
  await page.setViewportSize({ width: 390, height: 740 });
  assert.ok(await mini.isVisible());
  assert.deepEqual(errors, []);
  console.log('Office ideas: shared goal, request shortcut, live queue, review overlay, pixel diff and portable mini bulletin passed.');

  const second = await newOfficePage();
  const office = second.page;
  let fixtures = [];
  await office.route(url => url.origin === origin && url.pathname === '/api/deliveries', route => route.fulfill({ json: { deliveries: fixtures } }));
  await office.goto(`${origin}/?lang=pt-PT`);
  await office.waitForFunction(() => window.bitbuddies?.store.liveSnapshot?.agents.some(agent => agent.kind === 'main'));
  const target = await office.evaluate(() => {
    const { store, world } = window.bitbuddies;
    const { rooms, agents, accounts } = store.liveSnapshot;
    const agent = agents.find(item => item.kind === 'main' && rooms.some(room => room.id === item.roomId && room.path) && accounts.some(account => account.id === item.account));
    const room = rooms.find(item => item.id === agent?.roomId);
    if (!room || !agent) throw Error('A main session and a project folder are required for the local goal test');
    world.select({ type: 'agent', id: agent.id });
    return { path: room.path, accounts: accounts.map(account => account.id), account: agent.account };
  });
  const delivered = (id, provider, project, account) => ({ id, provider, project, account, headline: id, text: id, request: '', sessionId: id,
    startedAt: Date.now() - 500, finishedAt: Date.now(), tools: 1, edited: 0, attachments: [] });
  fixtures = [delivered('Recommendation fixture', 'codex', target.path, target.account),
    delivered('Result fixture', 'claude', target.path, target.accounts.find(id => id !== target.account) ?? target.account),
    delivered('Other project fixture', 'claude', target.path + '/other-project', target.account)];
  const localGoal = office.locator('.ui-goal-agent');
  const localEditor = office.locator('.ui-goal-editor');
  await localGoal.getByRole('button', { name: 'Registar objetivo' }).click();
  await localEditor.getByLabel('Objetivo do projeto').fill('Revisão de teste isolada');
  await localEditor.getByLabel('Revisão a verificar').fill('r1');
  await localEditor.getByLabel('Verificações, uma por linha').fill('Confirmar resultado');
  await localEditor.getByLabel('Entrega com a recomendação (opcional)').selectOption('Recommendation fixture');
  assert.equal(await localEditor.getByRole('option', { name: /Other project fixture/ }).count(), 0);
  await localEditor.getByRole('button', { name: 'Guardar objetivo' }).click();
  for (const [revision, outcome, expected] of [['r2', 'passed', 'different'], ['r1', 'failed', 'failed'], ['r1', 'passed', 'passed']]) {
    await localGoal.getByRole('button', { name: 'Registar resultado' }).click();
    await localEditor.getByLabel('Revisão testada').fill(revision);
    await localEditor.getByLabel('Resultado', { exact: true }).selectOption(outcome);
    await localEditor.getByLabel('Entrega com o resultado').selectOption('Result fixture');
    await localEditor.getByRole('button', { name: 'Guardar resultado' }).click();
    await localGoal.locator(`[data-result=${expected}]`).waitFor();
    assert.equal(await localGoal.locator('progress').getAttribute('value'), expected === 'passed' ? '1' : '0');
  }
  assert.deepEqual(second.errors, []);
  console.log('Local goals: delivery linking, project boundary, revision mismatch, failed and verified results passed in an isolated browser.');
} finally {
  try { await browser?.close(); }
  finally {
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
    await rm(scratch, { recursive: true, force: true });
  }
}
