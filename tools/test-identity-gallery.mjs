import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { allSprites, loadInventory } from '../identity/assets/workspace/concept/catalogo/mobiliario/collection.js';
import { agents, groupProjects, projects } from '../identity/escritorio/painel/demo.mjs';

const output = new URL('../dist/gallery/', import.meta.url);
const built = path => new URL(path, output);
const read = path => readFileSync(built(path), 'utf8');
const catalog = 'identity/assets/workspace/concept/catalogo/mobiliario/';

test('the BitBuddies variants, states and anchors match all published PNGs', () => {
  const { furniture, totalFurniture } = loadInventory();
  const manifest = JSON.parse(read(catalog + 'manifest.json'));
  const specs = [...allSprites(furniture)];
  assert.equal(furniture.length, 46);
  assert.equal(totalFurniture, 137);
  assert.equal(specs.length, totalFurniture);
  assert.equal(manifest.entries, furniture.length);
  assert.deepEqual(specs, manifest.sprites.map(({ bounds, sha256, ...spec }) => spec));
  assert.deepEqual(readdirSync(built(catalog + 'png/')).sort(), specs.map(spec => spec.filename).sort());
  for (const sprite of manifest.sprites) {
    const file = readFileSync(built(catalog + 'png/' + sprite.filename));
    assert.equal(file.readUInt32BE(16), sprite.width, sprite.filename);
    assert.equal(file.readUInt32BE(20), sprite.height, sprite.filename);
    assert.equal(createHash('sha256').update(file).digest('hex'), sprite.sha256, sprite.filename);
  }
});

test('the Doca searches without accents and retains context and unfiltered totals', () => {
  const groups = (query, ...hidden) => groupProjects(projects, agents, query, new Set(hidden));
  const [office] = groups('  PESQUISA   OFfice ');
  assert.equal(office.project.id, 'mapa');
  assert.deepEqual(office.nodes.map(node => [node.agent.id, node.children.map(a => a.id), node.subTotal, node.hits]),
    [['bitbuddies', ['arco'], 4, 1]]);
  assert.deepEqual(office.tasks, groups('')[0].tasks);
  assert.deepEqual(groups('cóórdínáté')[0].nodes[0].children.map(a => a.id), ['lume', 'arco', 'dobra-solar', 'austral']);
  assert.deepEqual(groups('script-inexistente'), []);
  assert.deepEqual(groups('pesquisa', 'claude'), []);
  assert.deepEqual(groups('pesquisa', 'codex')[0].nodes[0].children.map(a => a.id), ['arco']);
});

test('the built gallery does not ship retired comparisons or the application notice', () => {
  for (const removed of [
    'HABBLAUD-LICENSE.txt',
    'identity/inventario-assets-iguais.html',
    'identity/docs/design/PARIDADE-HABBLAUD.md',
    'identity/docs/design/PARIDADE-HABBLAUD-POSES-ROBOS.md',
    'identity/selo-01/assets/elenco-humano.png',
  ]) assert.equal(existsSync(built(removed)), false, removed);
  assert.doesNotMatch(read('identity/index.html'), /HABBLAUD-LICENSE|inventario-assets-iguais\.html/i);
  assert.doesNotMatch(read(catalog + 'collection.js'), /\bfetch\(/i);
  for (const notice of [
    'identity/assets/brand/fonts/pixelifysans-OFL.txt',
    'identity/assets/brand/fonts/jersey15-OFL.txt',
    'identity/assets/brand/concept/crista-motion/fonts/bytesized-OFL.txt',
    'identity/assets/brand/concept/crista-motion/fonts/tiny5-OFL.txt',
    'identity/landing/axial/vendor/LICENSE',
    'identity/landing/axial/ferramentas-logos/SIMPLE-ICONS-LICENSE.md',
  ]) assert.ok(read(notice).trim().length, notice);
});

test('the published Identity opens the Circuit growth catalog as a local HTML file', () => {
  const entry = 'circuit/catalogo-crescimento/index.html';
  const page = built('identity/' + entry);
  assert.ok(read('identity/index.html').includes(`href="${entry}"`));
  const html = readFileSync(page, 'utf8');
  assert.match(html, /id="btn-full"/);
  const css = read('identity/circuit/catalogo-crescimento/style.css');
  for (const [, path] of (html + css).matchAll(/(?:href="|src="|url\(")([^"]+)"/g)) {
    assert.ok(existsSync(new URL(path, page)), path);
  }
});

test('the Circuit R09 prototype is kept in the source archive, not the published gallery', () => {
  const archive = 'identity/circuit/r09-proposta-ui/';
  const source = new URL('../' + archive, import.meta.url);
  assert.match(readFileSync(new URL('index.html', source), 'utf8'), /BitBuddies Circuit · Proposta UI/);
  assert.equal(existsSync(new URL('assets/HABBLAUD-LICENSE.txt', source)), false);
  for (const notice of ['pixelifysans-OFL.txt', 'jersey15-OFL.txt']) {
    assert.match(readFileSync(new URL('assets/' + notice, source), 'utf8'), /SIL OPEN FONT LICENSE/);
  }
  assert.equal(existsSync(built(archive)), false);
});

test('the published identity links to the interactive Circuit icon board and its local assets', () => {
  const entry = 'icones/circuito/index.html';
  const board = built('identity/' + entry);
  const html = readFileSync(board, 'utf8');
  assert.ok(read('identity/index.html').includes(`href="${entry}"`));
  assert.ok(read('identity/icones/index.html').includes('href="circuito/index.html"'));
  assert.ok(html.includes('href="../../index.html"'));
  for (const [, path] of html.matchAll(/(?:href="|src="|url\(")([^"]+)"/g)) {
    const asset = new URL(path, board);
    assert.ok(asset.href.startsWith(output.href), path);
    assert.ok(existsSync(asset), path);
  }
  assert.match(html, /A aguardar instruções/);
  for (const id of ['play', 'step', 'rest']) assert.ok(html.includes(`id="${id}"`));

  const sandbox = { window: {} };
  runInNewContext(read('identity/icones/circuito/icons.js'), sandbox);
  const { activity, states, presence, Painter } = sandbox.window.BB_ICONS;
  assert.equal(Object.keys(states).length, 6);
  assert.equal(Object.keys(presence).length, 6);
  assert.equal(activity.blank.frames, 1);
  const painter = new Painter(16);
  activity.blank.draw(painter, 0);
  const pixels = Array.from(painter.render());
  assert.equal(pixels.length, 256);
  const columns = Array.from({ length: 16 }, (_, x) => pixels.some((color, i) => color && i % 16 === x));
  assert.equal(columns.filter((on, x) => on && !columns[x - 1]).length, 3);
});

test('current examples load independent human sprites without linking to the retired archive', () => {
  const index = read('identity/index.html');
  const present = index.match(/<section id="estudos"[\s\S]+?<\/section>/)?.[0];
  const archive = index.match(/<section id="arquivo-historico"[\s\S]+?<\/section>/)?.[0];
  assert.ok(present);
  assert.equal(archive, undefined);
  assert.doesNotMatch(index, /href="#arquivo-historico"|Other examples|\?exemplo=despacho/);
  assert.match(present, /componentes\/rounds\/index\.html/);
  for (const route of ['notificacoes/', 'atividade/', 'escritorio/entrada/', 'escritorio/painel/', 'escritorio/aneis-selecao/']) {
    assert.ok(!present.includes(`href="${route}`), route);
  }
  for (const path of ['selo-01/preview.js','icones/index.html',
    'assets/workspace/concept/catalogo/catalog.js','assets/workspace/concept/catalogo/mobiliario/furniture.js']) {
    const example = read(`identity/${path}`);
    assert.match(example, /human-previews\//, path);
    assert.doesNotMatch(example, /sprites-escritorio\/robots|elenco-bitbuddies\//, path);
  }
  const rounds = read('identity/componentes/rounds/index.html');
  assert.doesNotMatch(rounds, /Estudos anteriores|href="\.\.\/index\.html"/);
  assert.equal(existsSync(built('identity/componentes/index.html')), false);
  for (const entry of ['r01/index.html', 'r02/index.html', 'r03/index.html', 'r04/index.html', 'quotas/index.html', 'arranque/index.html']) {
    assert.ok(rounds.includes(`href="${entry}"`), entry);
    assert.equal(existsSync(built(`identity/componentes/rounds/${entry}`)), true, entry);
  }
  const atlas = readFileSync(built('identity/assets/agents/human-previews/cast.png'));
  assert.deepEqual([atlas.readUInt32BE(16), atlas.readUInt32BE(20)], [240, 408]);
  assert.equal(existsSync(built('identity/assets/agents/concept/sprites-escritorio/robots.js')), true);
});
