import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const markup = read('./scene/index.html');
const panelScript = read('./scene/server-panel.js');
const config = { configured: true, url: 'https://circuit.local', hostPublicUrl: 'https://invite.example' };

function setup(replies, copy = async () => {}) {
  class Control extends EventTarget {
    hidden = false;
    open = false;
    value = '';
    setAttribute() {}
    focus() { this.focused = true; }
    select() { this.selected = true; }
    showModal() { this.open = true; }
    close() { this.open = false; }
  }
  const elements = new Map([...markup.matchAll(/id="(street-server[^"]*)"/gu)].map(([, id]) =>
    [id, Object.assign(new Control(), { hidden: markup.match(new RegExp(`id="${id}"[^>]*>`, 'u'))[0].includes(' hidden') })]));
  const window = {}, requests = [], changes = [], clipboard = [];
  runInNewContext(panelScript, { window, URL, AbortSignal,
    fetch: async (url, init) => { requests.push([url, init.method, init.body]); return replies.shift(); },
    navigator: { clipboard: { writeText: async value => { await copy(value); clipboard.push(value); } } },
  });
  const get = name => elements.get('street-server' + (name ? '-' + name : ''));
  const act = async (name, type = 'click') => { get(name).dispatchEvent(new Event(type)); await setImmediate(); };
  const view = window.CircuitServerPanel.mount({ getElementById: id => elements.get(id) }, {
    onOpen() {},
    onConnectionChanged() { changes.push(true); view.setAvailable(false); },
  });
  return { view, get, act, requests, changes, clipboard };
}
const json = (data, status = 200) => Response.json(data, { status });

test('only the street has a server trigger, hidden until street access is granted', () => {
  const entry = markup.slice(markup.indexOf('id="circuit-entry"'), markup.indexOf('<section class="scene"'));
  assert.doesNotMatch(entry, /street-server/u);
  const toolbar = markup.match(/<section class="scene"[^>]*hidden>\s*<div class="circuit-street-tools">([\s\S]*?)<\/div>/u)?.[1];
  assert.ok(toolbar);
  assert.match(toolbar, /<button id="street-server"[^>]*hidden>/u);
  assert.match(toolbar, /<button id="street-visits"[^>]*hidden>/u);
  for (const page of ['login', 'register', 'google']) assert.doesNotMatch(read('./scene/' + page + '/index.html'), /street-server/u);
  const scene = read('./scene/circuit.js');
  assert.match(scene, /setAvailable\(canEnter && !visit && !snapshot\?\.ownOffice\)/u);
  assert.match(scene, /if \(state === 'signed_out'\) \{ showAccount\(/u);
});

test('the street shows the current server and copies the public invite without mutating config', async () => {
  const { view, get, act, requests, clipboard } = setup([json(config)]);
  assert.equal(get('').hidden, true);
  view.setAvailable(true);
  await act('');
  assert.equal(get('current').value, config.url);
  assert.equal(get('invite').hidden, false);
  await act('copy');
  assert.deepEqual(clipboard, [config.hostPublicUrl]);
  assert.deepEqual(requests.map(([, method]) => method), ['GET']);
  view.setAvailable(false);
  assert.equal(view.open, false);
});

test('managed servers keep invite access but do not offer edits', async () => {
  const { view, get, act } = setup([json({ ...config, managedByEnv: true })]);
  view.setAvailable(true);
  await act('');
  assert.equal(get('actions').hidden, true);
  assert.equal(get('invite').hidden, false);
});

test('switching stays on the street on error and resumes the account flow on success', async () => {
  const { view, get, act, requests, changes } = setup([
    json({ configured: true, url: config.url }),
    json({ error: 'circuit_incompatible_protocol' }, 502), json(config),
  ]);
  view.setAvailable(true);
  await act('');
  assert.equal(get('no-invite').hidden, false);
  await act('change');
  get('next').value = 'http://example.test';
  await act('form', 'submit');
  assert.equal(requests.length, 1);
  get('next').value = 'https://example.test';
  await act('form', 'submit');
  assert.equal(view.open, true);
  assert.match(get('status').textContent, /não é compatível/u);
  assert.deepEqual(changes, []);
  await act('form', 'submit');
  assert.equal(view.open, false);
  assert.deepEqual(changes, [true]);
  assert.deepEqual(requests[2], ['/api/circuit/config', 'POST', '{"url":"https://example.test"}']);
});

test('disconnecting uses the existing local config route and returns to the account flow', async () => {
  const { view, act, requests, changes } = setup([json(config), json({ configured: false })]);
  view.setAvailable(true);
  await act('');
  await act('disconnect');
  assert.deepEqual(requests.map(([, method]) => method), ['GET', 'DELETE']);
  assert.deepEqual(changes, [true]);
});
