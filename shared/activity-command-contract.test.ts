import { expect, it } from 'vitest';
import { describeCommand, looksPortuguese } from './activity-command';

it.each([
  ['git -C /fixture/logs diff', 'git', /changes/],
  ['npm run typecheck --silent', 'run', /types/],
  ['pnpm run build', 'run', /Building/],
  ['node --test ./fixture/health.test.mjs', 'test', /tests/],
  ['python -m unittest', 'test', /tests/],
  ['npx vite --host localhost', 'run', /server/],
  ['npm run preview', 'run', /preview/],
  ['ruff check ./fixture', 'run', /linter/],
  ['poetry add check-demo', 'run', /dependencies/],
  ['docker compose version', 'run', /Docker/],
  ['ls ./fixture', 'read', /folders/],
  ['rg --glob "*.ts" --regexp "done" .', 'search', /done/],
  ['tail -n 3 -f /fixture/trace.log', 'read', /trace\.log/],
  ['jq . < /fixture/config.json', 'read', /Filtering|Reading/],
  ['wc -l /fixture/a.txt /fixture/b.txt /fixture/c.txt', 'read', /3 files/],
  ['echo hello >/fixture/summary.txt', 'write', /summary\.txt/],
  ['sed -i -e s/first/second/ ./fixture/report.txt', 'edit', /report\.txt/],
  ['curl https://docs.example.test/hello', 'web', /docs\.example\.test/],
  ['lsof -i :4747', 'run', /4747/],
  ['go run ./fixture/main.go', 'run', /main\.go/],
  ['sh ./fixture/report.sh', 'run', /report\.sh/],
] as const)('describes the intent of %s without executing commands', (command, kind, expected) => {
  const activity = describeCommand(command);
  expect(activity.kind).toBe(kind);
  expect(activity.text).toMatch(expected);
  expect(activity.detail).toBe(command);
});

it('finds the meaningful operation after setup, in nested shells, and in a continued line', () => {
  const expected = describeCommand('git status');
  for (const command of [
    'cd /fixture && git status',
    'bash -lc "git status"',
    'git \\\nstatus',
    '# setup\n(fixtureFlag=1 git status)',
  ]) {
    const result = describeCommand(command);
    expect([result.kind, result.text]).toEqual([expected.kind, expected.text]);
  }
});

it('uses a supplied Portuguese caption for an unknown program without printing a token', () => {
  const detail = 'fixture-program --token forgedForThisTest599';
  const alternative = 'A organizar os ficheiros do projeto';
  expect(looksPortuguese(alternative)).toBe(true);
  const result = describeCommand(detail, alternative);
  expect(result.kind).toBe('run');
  expect(result.text).toBe(alternative);
  expect(JSON.stringify(result)).not.toContain('forgedForThisTest599');
  expect(describeCommand('unfamiliar-program --help').text).toContain('unfamiliar-program');
});
