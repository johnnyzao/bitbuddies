import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { test, type TestContext } from 'node:test';
import { TimelineReplay } from '../bitbuddies-frontend/src/net/timeline';
import { createStaticHandler } from '../bitbuddies-frontend/tools/static';
import { parseTimeline } from '../shared/timeline';
import { generateDemoTimeline, parseArgs, sessionsAt } from './demo-timeline';
import { coverageReport, translationCalls } from './i18n-check';
import { changelogSection, releaseCommand, unwrapMarkdown, type ReleaseEnvironment } from './release';

function syntheticDirectory(t: TestContext): string {
  const parent = resolve(import.meta.dirname, '..', '.runtime');
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, 'tooling-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('development files keep cache validators, HEAD, immutable assets, directory and error responses', async t => {
  const root = syntheticDirectory(t);
  mkdirSync(join(root, 'bundle'));
  mkdirSync(join(root, 'section'));
  writeFileSync(join(root, 'index.html'), '<title>Fixture</title>');
  writeFileSync(join(root, 'section', 'index.html'), '<title>Section</title>');
  writeFileSync(join(root, 'bundle', 'sample-0.js'), 'export{}');
  const serve = createStaticHandler(root);
  const server = createServer((req, res) => serve(req, res, new URL(req.url!, 'http://localhost').pathname));
  await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok));
  t.after(() => {
    server.closeAllConnections();
    return new Promise<void>(ok => server.close(() => ok()));
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const get = (path: string, init?: RequestInit) => fetch('http://127.0.0.1:' + address.port + path, { redirect: 'manual', ...init });

  const page = await get('/section/');
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('cache-control'), 'no-cache');
  assert.equal(page.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(page.headers.get('x-frame-options'), 'DENY');
  assert.equal(page.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(await page.text(), '<title>Section</title>');
  const etag = page.headers.get('etag');
  const modified = page.headers.get('last-modified');
  assert.ok(etag);
  assert.ok(etag.startsWith('W/'));
  assert.ok(modified);

  const match = await get('/section/', { headers: { 'If-None-Match': '"unrelated", ' + etag.slice(2) } });
  assert.equal(match.status, 304);
  assert.equal(await match.text(), '');
  assert.equal((await get('/section/', { method: 'HEAD', headers: { 'If-Modified-Since': modified } })).status, 304);
  const head = await get('/section/', { method: 'HEAD', headers: { 'If-None-Match': '"unrelated"', 'If-Modified-Since': modified } });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-length'), page.headers.get('content-length'));
  assert.equal(await head.text(), '');

  const cache = await get('/bundle/sample-0.js', { method: 'HEAD' });
  assert.equal(cache.status, 200);
  assert.equal(cache.headers.get('cache-control'), 'public, max-age=31536000, immutable');
  const redirect = await get('/section?x=1');
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.get('location'), '/section/?x=1');
  const notFound = await get('/absent');
  assert.equal(notFound.status, 404);
  assert.equal(notFound.headers.get('cache-control'), 'no-store');
  assert.equal((await get('/%XX')).status, 400);
  const methodNotAllowed = await get('/', { method: 'POST' });
  assert.equal(methodNotAllowed.status, 405);
  assert.equal(methodNotAllowed.headers.get('allow'), 'GET, HEAD');
});

test('the offline timeline preserves the attendance profile, midnight, reproducibility and overwrite rules', t => {
  const root = syntheticDirectory(t);
  const settings = parseArgs(['--date', '2026-02-10', '--start', '23:54', '--hours', '.2',
    '--sessions', '7', '--pace', '.25', '--seed', '142', '--data-dir', join(root, 'first')]);
  assert.equal(settings.startMin, 1434);
  assert.throws(() => parseArgs(['--start', '24:00']), /--start/);
  assert.throws(() => parseArgs(['--hours', '25']), /--hours/);
  assert.deepEqual([0, .2, .44, .68, 1].map(at => sessionsAt(at, 20)), [4, 20, 7, 20, 0]);

  const first = generateDemoTimeline(settings);
  const second = generateDemoTimeline({ ...settings, dataDir: join(root, 'second') });
  assert.equal(first.files.length, 2);
  assert.throws(() => generateDemoTimeline(settings), /already exists/);
  generateDemoTimeline({ ...settings, force: true });
  assert.ok(first.files.every((path, i) => readFileSync(path).equals(readFileSync(second.files[i]))));
  for (const [i, path] of first.files.entries()) {
    const raw = readFileSync(path, 'utf8');
    const records = parseTimeline(raw);
    assert.equal(records[0]?.t, 'k');
    assert.equal(records.length, raw.trimEnd().split('\n').length);
    if (i === 1) assert.equal(records.at(-1)?.t, 'end');
    const replay = new TimelineReplay(`2026-02-${10 + i}`, records);
    assert.ok(replay.hasDemo);
    assert.equal(replay.hasReal, false);
  }
});

test('translation coverage finds literal calls and reports missing and unused entries without throwing', () => {
  const code = [
    '// tr("comment")', 'const fake = \'tr("inside text")\';', 'const name = "test";',
    'tr("one\\nline");', 'catalog.tr(`two`);', 'tr(`dynamic ${name}`);', 'tr(name);',
  ].join('\n');
  const hits = translationCalls('synthetic.ts', code);
  assert.deepEqual(hits, [{ key: 'one\nline', line: 4 }, { key: 'two', line: 5 }]);
  const keys = new Map(hits.map(({ key, line }) => [key, [`synthetic.ts:${line}`]]));
  assert.deepEqual([...coverageReport(keys, 'pt-PT', {
    'pt-PT': { 'one\nline': 'uma linha', 'unused': 'antigo' },
    fr: {},
  })], ['pt-PT: 1/2 messages translated', '  missing: "two" (synthetic.ts:5)', '  unused:  "unused"']);
});

function releaseFixture(overrides: { branch?: string; dirty?: boolean; exists?: boolean; remote?: string; markdown?: string } = {}) {
  const events: string[][] = [];
  const output: string[] = [];
  const errors: string[] = [];
  const notes: string[] = [];
  const env: ReleaseEnvironment = {
    version: () => '2.0.0',
    changelog: () => overrides.markdown ?? '## [2.0.0]\n\n- Synthetic\n  release.\n\n## [1.0.0]\nOld',
    run(command, args) {
      events.push([command, ...args]);
      if (command === 'gh') return 'https://example.invalid/synthetic-release';
      if (args.includes('--abbrev-ref')) return overrides.branch ?? 'main';
      if (args[0] === 'status') return overrides.dirty ? ' M synthetic' : '';
      if (args.includes('--verify')) {
        if (overrides.exists) return 'synthetic-tag';
        throw new Error('simulated missing tag');
      }
      if (args[1] === 'HEAD') return 'synthetic-sha';
      if (args[1] === 'origin/main') return overrides.remote ?? 'synthetic-sha';
      return '';
    },
    withNotes(markdown, use) {
      notes.push(markdown);
      return use('/synthetic-release-notes.md');
    },
    print: text => output.push(text),
    error: text => errors.push(text),
  };
  return { env, events, output, errors, notes };
}

test('the release command still prepares notes and runs annotated tag, push and GitHub release in order', () => {
  const { env, events, output, errors, notes } = releaseFixture();
  assert.equal(releaseCommand([], env), 0);
  assert.deepEqual(events, [
    ['git', 'rev-parse', '--abbrev-ref', 'HEAD'],
    ['git', 'status', '--porcelain'],
    ['git', 'fetch', '--quiet', '--tags', 'origin'],
    ['git', 'rev-parse', 'HEAD'],
    ['git', 'rev-parse', 'origin/main'],
    ['git', 'rev-parse', '--quiet', '--verify', 'refs/tags/v2.0.0'],
    ['git', 'tag', '-a', 'v2.0.0', '-m', 'BitBuddies v2.0.0'],
    ['git', 'push', 'origin', 'v2.0.0'],
    ['gh', 'release', 'create', 'v2.0.0', '--verify-tag', '--title', 'BitBuddies v2.0.0', '--notes-file', '/synthetic-release-notes.md'],
  ]);
  assert.deepEqual(notes, ['- Synthetic release.\n']);
  assert.deepEqual(output, ['BitBuddies v2.0.0\n\n- Synthetic release.\n', '✓ Published release: https://example.invalid/synthetic-release']);
  assert.deepEqual(errors, []);
});

test('release dry run and failed preflights cannot tag, push or create a release', () => {
  const dry = releaseFixture();
  assert.equal(releaseCommand(['--dry-run'], dry.env), 0);
  assert.equal(dry.events.length, 6);
  assert.deepEqual(dry.notes, []);
  assert.match(dry.output.at(-1)!, /nothing was published/);

  for (const [input, count, message] of [
    [{ branch: 'feature' }, 1, /publish from main/],
    [{ dirty: true }, 2, /pending changes/],
    [{ remote: 'another-sha' }, 5, /differs from origin/],
    [{ exists: true }, 6, /already exists/],
    [{ markdown: '## [Unreleased]\nSynthetic' }, 0, /does not have the section/],
  ] as const) {
    const failed = releaseFixture(input);
    assert.equal(releaseCommand([], failed.env), 1);
    assert.equal(failed.events.length, count);
    assert.deepEqual(failed.notes, []);
    assert.match(failed.errors[0], message);
  }
});

test('release notes retain Markdown block boundaries', () => {
  const lines = ['## [v2.0.0] - 2026-02-10', '### Changes', '- One', ' continued',
    '', '~~~ts', 'const a = 1;', '~~~', '', '| A | B |', '| - | - |', '', '[link]: https://example.invalid'];
  const section = changelogSection(lines.join('\r\n'), '2.0.0');
  assert.equal(unwrapMarkdown(section!), ['### Changes', '- One continued', '', '~~~ts',
    'const a = 1;', '~~~', '', '| A | B |', '| - | - |'].join('\n'));
});
