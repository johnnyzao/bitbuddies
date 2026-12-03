import { expect, it } from 'vitest';
import { describePrompt, describeShellJob, describeTool, describeWaitingFor, SPECIAL } from './activity';
import { describeCommand } from './activity-command';
import { maskSecrets } from './activity-redaction';

const sample = 'FixtureKey422x7Party';
const slackShape = ['https://hooks.slack.com/services', 'T00000001', 'B00000002', 'z9'.repeat(12)].join('/');

it.each([
  ['git show refs/heads/draft', 'git', /git|commit|changes/i],
  ['head -c 6 /fixture/index.csv | wc -l', 'read', /index\.csv/],
  ['grep -n "note; echo /" /fixture/agenda.md', 'search', /note/],
  ['cat <<EOF\necho /fixture\nEOF', 'read', /Reading|contents/i],
  ['FOCUS=paper bash -c "ls /fixture" && sed -i s/a/b/ /fixture/agenda.md', 'read', /folder|listing/i],
] as const)('presents the first actual command without executing any of its shell syntax %#', (input, kind, title) => {
  const caption = describeCommand(input);
  expect(caption.kind).toBe(kind);
  expect(caption.text).toMatch(title);
});

it.each([
  ['TOKEN="two fixture words"', 'two fixture words', 'TOKEN='],
  ['curl --password "' + sample + '" https://studio.example.test', sample, 'studio.example.test'],
  ['https://studio.example.test/?token=' + sample + '&mode=preview', sample, 'mode=preview'],
  ['postgres://preview:' + sample + '@db.example.test/agenda', sample, 'db.example.test'],
  [slackShape, 'z9'.repeat(12), 'hooks.slack.com'],
  ['npm_' + 'e1'.repeat(18), 'e1'.repeat(18), 'npm_'],
  ['hf_' + 'p3'.repeat(18), 'p3'.repeat(18), 'hf_'],
  ['{"password":"' + sample + '","max_tokens":800}', sample, 'max_tokens'],
] as const)('redacts credential-shaped synthetic data without losing unrelated context %#', (line, secret, context) => {
  expect(maskSecrets(line)).not.toContain(secret);
  expect(maskSecrets(line)).toContain(context);
  expect(maskSecrets(line)).toContain('***');
  expect(JSON.stringify(describePrompt(line))).not.toContain(secret);
});
 
it('keeps task-list totals and ignores a malformed question without renumbering surviving answers', () => {
  expect(describeTool('TodoWrite', { todos: [{ content: 'Cover sheet' }, 4, null,
    { content: 'Publish', status: 'pending' }, { content: 'Write', status: 'completed' }] }).detail).toBe('1/3 done');
  const prompt = describeTool('AskUserQuestion', { questions: [
    { question: '', options: [] },
    { question: 'Where should the agenda be filed?', header: 'Folder', options: [null, { label: 'Incoming', description: 'Unreviewed' }] },
    { question: 'Which notes should be merged?', multiSelect: true, options: [{ label: 'Office' }, { label: 'Events' }] },
  ] });
  expect(prompt).toMatchObject({ kind: 'ask' });
  expect(prompt.questions?.[0].question).toBe('Where should the agenda be filed?');
  expect(prompt.questions?.map(({ index, multiSelect, options }) => [index, !!multiSelect, options.map(({ index, label }) => [index, label])]))
    .toEqual([[1, false, [[1, 'Incoming']]], [2, true, [[0, 'Office'], [1, 'Events']]]]);
  expect(describeTool('AskUserQuestion', { questions: [] }).questions).toBeUndefined();
});

it('preserves useful shell markers and short captions while keeping the diagnostic command separate', () => {
  const original = 'Publish the revised reading list to the rehearsal gallery';
  const monitor = describeShellJob('Monitor', { ws: { url: 'wss://studio.example.test/agenda' } });
  expect(monitor).toEqual({ kind: 'monitor', label: 'Listening to studio.example.test', command: 'wss://studio.example.test/agenda' });
  const wait = SPECIAL.waitingShell(original, 4, 'test report');
  const finish = SPECIAL.shellDone(original, 'ok', 257_000);
  expect(wait).toMatchObject({ tool: 'ShellWait', kind: 'wait', detail: 'test report' });
  expect(wait.text).toMatch(/4 shells/);
  expect(finish.text).toMatch(/\(4min 17s\)$/);
  expect(Math.max(wait.text.length, finish.text.length)).toBeLessThanOrEqual(46);
  expect(describeWaitingFor('WORKER REQUEST')).toContain("worker's request");
  expect(describeWaitingFor(undefined)).toBe('answer in the terminal');
  expect(SPECIAL.cleared().kind).toBe('compact');
  expect(SPECIAL.rejected('Archive').text).toContain('Archive');
});
