import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { chromium } from 'playwright-core';

const source = await readFile(new URL('../bitbuddies-frontend/src/ui/clipboard.ts', import.meta.url), 'utf8');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage();
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== 'http://clipboard.test') return route.abort();
    return url.pathname === '/clipboard.js'
      ? route.fulfill({ contentType: 'text/javascript', body: stripTypeScriptTypes(source) })
      : route.fulfill({
        contentType: 'text/html',
        body: '<button id="outside">Copy</button><dialog><button id="inside">Copy</button></dialog>',
      });
  });
  await page.goto('http://clipboard.test/');
  const results = await page.evaluate(async () => {
    const { copyText } = await import('/clipboard.js');
    const text = 'fixture\r\n' + 'tracked line\n'.repeat(900) + 'end 🧪';
    const dialog = document.querySelector('dialog');
    const inside = document.querySelector('#inside');
    const outside = document.querySelector('#outside');
    const clipboard = [];
    const calls = [];
    let behavior = 'success';
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      get: () => behavior === 'missing' ? undefined : {
        async writeText(value) {
          if (behavior === 'success') clipboard.push(value);
          else throw new Error('Synthetic denial');
        },
      },
    });
    document.execCommand = command => {
      const source = document.activeElement;
      const transfer = new DataTransfer();
      const event = new ClipboardEvent('copy', { cancelable: true, clipboardData: transfer });
      source.dispatchEvent(event);
      calls.push({
        command, exact: transfer.getData('text/plain') === text,
        selected: source.selectionStart === 0 && source.selectionEnd === source.value.length,
        modal: dialog.contains(source), prevented: event.defaultPrevented,
      });
      if (behavior === 'throw') throw new Error('Synthetic unsupported command');
      return behavior !== 'false';
    };
    outside.focus();
    const primary = await copyText(text);
    const exactPrimary = clipboard.length === 1 && clipboard[0] === text;
    behavior = 'missing';
    const bodyFallback = await copyText(text);
    const bodyFocus = document.activeElement === outside;
    dialog.showModal();
    inside.focus();
    behavior = 'denied';
    const modalFallback = await copyText(text);
    behavior = 'throw';
    const thrown = await copyText(text);
    behavior = 'false';
    const refused = await copyText(text);
    const dialogFocus = document.activeElement === inside;
    return {
      exactPrimary, primary, bodyFallback, bodyFocus, modalFallback, thrown, refused, dialogFocus,
      calls, cleaned: !document.querySelector('textarea'),
    };
  });
  assert.deepEqual(results, {
    exactPrimary: true, primary: true, bodyFallback: true, bodyFocus: true,
    modalFallback: true, thrown: false, refused: false, dialogFocus: true,
    calls: [false, true, true, true].map(modal => ({
      command: 'copy', exact: true, selected: true, modal, prevented: true,
    })),
    cleaned: true,
  });
  console.log('Chrome verified full text, Clipboard API and dialog fallback, failure, cleanup, and focus.');
} finally {
  await browser.close();
}
