import { expect, it } from 'vitest';
import { describePrompt, describeShellJob, describeTool, SHELL_DONE_TOOL, SPECIAL } from './activity';
import { maskSecrets } from './activity-redaction';
import { ALARM_MS, bannerOf, describeGitHubEvent, PARTY_MS, RoomEffects } from './github';
import { DEMO_CODEX_PERMISSION_MS, DEMO_PERMISSION_MS, demoCodexPermission, demoPermission } from './demo/permission';

it.each([
  'Authorization: Bearer fixtureValue924', 'password=fixtureValue924',
  'https://bot:fixtureValue924@office.example.test/path', 'auth --token fixtureValue924',
])('does not expose test credential text in an activity caption %#', input => {
  expect(maskSecrets(input)).not.toContain('fixtureValue924');
  expect(JSON.stringify(describePrompt(input))).not.toContain('fixtureValue924');
  expect(JSON.stringify(describeShellJob('Bash', { command: input }))).not.toContain('fixtureValue924');
});

it.each([
  ['Read', { file_path: '/fixture/config.ts' }, 'read'],
  ['Edit', { file_path: '/fixture/theme.ts' }, 'edit'],
  ['Grep', { pattern: 'blueprint' }, 'search'],
  ['Bash', { command: 'npm run typecheck' }, 'run'],
  ['FutureTool', null, 'other'],
] as const)('shows a real caption for %s without requiring a valid tool payload', (tool, payload, kind) => {
  const shown = describeTool(tool, payload);
  expect(shown.kind).toBe(kind);
  expect(shown.text.trim()).not.toBe('');
});

it('marks a completed shell as successful or failed for consumers of the activity timeline', () => {
  for (const outcome of ['ok', 'failed', 'killed'] as const) {
    const finished = SPECIAL.shellDone('Fixture command', outcome, 81_000);
    expect(finished.tool).toBe(SHELL_DONE_TOOL);
    expect(Boolean(finished.error)).toBe(outcome !== 'ok');
    expect(finished.text.includes('1min 21s')).toBe(outcome === 'ok');
  }
});

it('keeps a standing CI alarm underneath a short celebration and clears it on a recovery', () => {
  const signals = new RoomEffects();
  const start = 10_000;
  const red = { kind: 'ci_failed', workflow: 'Unit checks' } as const;
  expect(signals.apply('workspace', { kind: 'ci_passed' }, start)).toBe(false);
  expect(signals.apply('workspace', red, start, 'person-1')).toBe(true);
  expect(signals.get('workspace', start)).toMatchObject({ kind: 'alarm', until: start + ALARM_MS });
  expect(signals.apply('workspace', { kind: 'pr_merged', number: 31 }, start + 5)).toBe(true);
  expect(signals.get('workspace', start + 5)?.kind).toBe('party');
  expect(signals.get('workspace', start + 5 + PARTY_MS)?.kind).toBe('alarm');
  expect(signals.apply('workspace', { kind: 'ci_passed' }, start + 7 + PARTY_MS)).toBe(true);
  expect(signals.get('workspace', start + 7 + 2 * PARTY_MS)).toBeUndefined();
  expect(signals.prune(start + ALARM_MS)).toBe(true);
  expect(bannerOf(red)).toBeTruthy();
  expect(JSON.stringify(describeGitHubEvent(red, 'Nina', 'Workspace'))).toContain('Unit checks');
});

it.each([.02, .38, .68, .87, .97])('creates complete synthetic approval requests at random fraction %s', value => {
  const now = 800_000;
  const context = { files: ['app/example.ts'], commands: ['npm run check'] };
  const claude = demoPermission('fixture-claude', context, () => value, now);
  const codex = demoCodexPermission('fixture-codex', context, () => value, now);
  const form = demoPermission('fixture-question', context, () => value, now, 'question');
  expect(claude).toMatchObject({ id: 'fixture-claude', expiresAt: now + DEMO_PERMISSION_MS });
  expect(codex).toMatchObject({ id: 'fixture-codex', provider: 'codex', expiresAt: now + DEMO_CODEX_PERMISSION_MS });
  expect(form.tool).toBe('AskUserQuestion');
  expect(form.questions?.some(question => question.multiSelect)).toBe(true);
  for (const draft of [claude, codex, form]) expect([draft.title, draft.text, draft.icon].every(Boolean)).toBe(true);
});
