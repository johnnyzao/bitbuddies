import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

// Exercise the real drawer with a simulated question, without sending to a real agent.
const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:5847/').origin;
const stylesheet = process.argv[3];
const runtime = fileURLToPath(new URL('../.runtime/', import.meta.url));
await mkdir(runtime, { recursive: true });
const scratch = await mkdtemp(join(runtime, 'question-browser-'));
let browser;

async function checkHierarchy(form) {
  const card = form.locator('..');
  const timer = card.getByRole('timer');
  assert.match((await timer.textContent()).trim(), /^\d+ (min|s)$/);
  assert.match(await timer.getAttribute('aria-label'), /Office reply window|Less than a minute|Tempo para responder|Menos de um minuto/);
  const layout = await card.evaluate(async card => {
    await document.fonts.ready;
    const select = selector => card.querySelector(selector);
    const bounds = selector => select(selector).getBoundingClientRect();
    const style = selector => getComputedStyle(select(selector));
    if (!select('.ui-perm-ask__opt-text .ui-ask__desc')) {
      const description = document.createElement('span');
      description.className = 'ui-ask__desc';
      description.textContent = 'Description sample';
      select('.ui-perm-ask__opt-text').append(description);
    }
    const head = bounds('.ui-perm__head');
    const title = bounds('.ui-perm__title');
    const timer = bounds('.ui-perm__timer');
    const note = bounds('.ui-perm__what');
    const prompt = style('.ui-perm-ask__legend .ui-ask__question');
    const option = style('.ui-perm-ask__opt-text strong');
    const desc = style('.ui-perm-ask__opt-text .ui-ask__desc');
    return {
      inlineTimer: timer.left >= title.right - 1 && timer.top < title.bottom && timer.bottom > title.top,
      fullNote: note.top >= Math.max(title.bottom, timer.bottom) - 1 && Math.abs(note.width - head.width) < 1,
      prompt: [prompt.fontFamily, prompt.fontSize], option: [option.fontFamily, option.fontSize], desc: desc.fontFamily,
      hasOptionFont: [...document.fonts].some(face => face.family.includes('Jersey 15') && face.status === 'loaded'),
    };
  });
  assert.ok(layout.inlineTimer && layout.fullNote, JSON.stringify(layout));
  assert.match(layout.prompt[0], /^system-ui/);
  assert.equal(layout.prompt[1], '17px');
  assert.match(layout.option[0], /Jersey 15/);
  assert.equal(layout.option[1], '21px');
  assert.match(layout.desc, /^system-ui/);
  assert.ok(layout.hasOptionFont);
}

async function checkContrast(form) {
  const rows = await form.locator('.ui-perm-ask__opt').evaluateAll(options => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    function luminance(color) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, alpha] = ctx.getImageData(0, 0, 1, 1).data;
      const [red, green, blue] = [r, g, b].map(byte => {
        const n = byte / 255;
        return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
      });
      return { light: 0.2126 * red + 0.7152 * green + 0.0722 * blue, alpha };
    }
    return options.flatMap(row => {
      const background = luminance(getComputedStyle(row).backgroundColor);
      return Array.from(row.querySelectorAll('strong, .ui-ask__desc'), label => {
        const text = luminance(getComputedStyle(label).color).light;
        const paper = background.light;
        return {
          label: label.textContent,
          opaque: background.alpha === 255,
          contrast: (Math.max(text, paper) + 0.05) / (Math.min(text, paper) + 0.05),
        };
      });
    });
  });
  assert.ok(rows.length > 0);
  for (const { label, opaque, contrast } of rows) {
    assert.ok(opaque, `The option background depends on the office backdrop: ${label}`);
    assert.ok(contrast >= 4.5, `Low contrast for ${label}: ${contrast.toFixed(2)}:1`);
  }
  return Math.min(...rows.map(row => row.contrast));
}

try {
  browser = await chromium.launch({ channel: 'chrome', headless: true,
    env: { ...process.env, TEMP: scratch, TMP: scratch, TMPDIR: scratch } });
  for (const [theme, hour, width] of [['dia', '12h', 319], ['noite', '03h', 1440]]) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 740 }, locale: 'pt-PT' });
    page.setDefaultTimeout(10_000);
    if (stylesheet) await page.route('**/bundle/app-*.css', route => route.fulfill({ path: stylesheet }));
    await page.goto(`${origin}/?mock=1&seed=306&hora=${hour}&lang=pt-PT`);
    await page.waitForFunction(theme => document.documentElement.dataset.theme === theme, theme);
    await page.getByRole('button', { name: /^(Simulate question|Simular pergunta)$/ }).click();
    const form = page.locator('.ui-perm-ask');
    await form.waitFor();
    await page.setViewportSize({ width, height: 740 });
    await checkHierarchy(form);
    const initialContrast = await checkContrast(form);

    const radio = form.getByRole('radio').first();
    await page.keyboard.press('Tab');
    await radio.focus();
    assert.equal(await radio.locator('..').evaluate(row => getComputedStyle(row).outlineStyle), 'solid');
    await radio.press('Space');
    assert.ok(await radio.isChecked());
    const checks = form.getByRole('checkbox');
    for (const index of [0, 1]) await checks.nth(index).check();
    assert.ok(await checks.nth(0).isChecked() && await checks.nth(1).isChecked());
    const custom = form.getByRole('textbox').first();
    await custom.fill('Alternativa');
    assert.equal(await radio.isChecked(), false);
    assert.ok(await form.locator('input[type="radio"][value="other"]').isChecked());
    const selectedContrast = await checkContrast(form);

    await page.getByRole('button', { name: /^✓ (Answer|Responder)$/ }).click();
    await form.waitFor({ state: 'hidden' });
    console.log(`${theme} (${width}px): header, fonts, focus and answer passed, contrast ≥ ${Math.min(initialContrast, selectedContrast).toFixed(2)}:1.`);
    await page.close();
  }
} finally {
  try { await browser?.close(); }
  finally { await rm(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
}
