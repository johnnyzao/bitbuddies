import { expect, it } from 'vitest';
import { ANSWER_OTHER_MAX } from '../../../shared/answers';
import type { AgentInfo, AskQuestion, PermissionRequestInfo } from '../../../shared/types';
import { nextPermissionAgent, permissionAgents, permissionCount } from './permission';
import { destinationLabel, expiryText, isQuestionRequest, permissionCardView } from './permission-card-view';
import { buildAnswers, type AskChoice } from './permission-questions';

const approval = { id: 'copy-plan', tool: 'Review', title: 'Review', text: 'Publish an internal draft', icon: '…',
  createdAt: 27_000, expiresAt: 109_000 } satisfies PermissionRequestInfo;

it('stays stable across same-time approvals and does not rotate into departed work', () => {
  const candidate = (id: string, status: AgentInfo['status'], createdAt: number) =>
    ({ id, status, permission: { ...approval, createdAt } }) as AgentInfo;
  const agents = [candidate('a', 'waiting', 35), candidate('out', 'offline', 9), candidate('b', 'waiting', 35),
    candidate('finished', 'done', 3), candidate('older', 'waiting', 18)];
  expect(permissionCount(agents)).toBe(3);
  expect(permissionAgents(agents).map(row => row.id)).toEqual(['older', 'a', 'b']);
  expect(nextPermissionAgent(agents, 'a')?.id).toBe('b');
  expect(nextPermissionAgent(agents, 'b')?.id).toBe('older');
  expect(nextPermissionAgent(agents, 'out')?.id).toBe('older');
  expect(nextPermissionAgent(agents.filter(row => row.status !== 'waiting'))).toBeUndefined();
  expect(agents.map(row => row.id)).toEqual(['a', 'out', 'b', 'finished', 'older']);
});

it('shows provider-appropriate controls and hands the request back at its deadline', () => {
  const permission = { ...approval, suggestions: [{ index: 4, destination: 'localSettings', rules: ['Read(agenda.md)'] }] };
  const host = { kind: 'main' } as const;
  const claude = permissionCardView(permission, host, 100_000, false);
  const codex = permissionCardView({ ...permission, provider: 'codex' }, host, 108_700, false);
  expect(claude.options).toMatchObject({ always: true, interrupt: true, reasonRequired: false });
  expect(claude.timer).toBe('Less than a minute to reply here');
  expect(codex.options).toMatchObject({ always: false, interrupt: false, reasonRequired: true, note: expect.stringMatching(/Codex.*terminal/) });
  expect(codex.timer).toBe('Office reply window: 1 s left');
  const antigravity = permissionCardView({ ...permission, provider: 'antigravity',
    suggestions: [{ index: 0, destination: 'antigravity', rules: ['Run rm'] }] }, host, 100_000, false);
  expect(antigravity.options).toMatchObject({ always: true, interrupt: false, terminal: false });
  expect(antigravity.suggestions).toEqual([{ index: 0, destination: 'antigravity', rules: ['Run rm'] }]);
  expect(expiryText(approval.expiresAt, approval.expiresAt)).toMatch(/^Returning control to the terminal/);
  expect(expiryText(approval.expiresAt, 0)).toMatch(/1 min left$/);
  expect(['session', 'localSettings', 'userSettings', 'antigravity', 'futureDesk'].map(destinationLabel)).toEqual([
    'this session only', 'Private to your project settings', 'in all projects', 'saved by Antigravity', 'futureDesk',
  ]);
});

it('requires every visible question and encodes sparse option ids instead of display positions', () => {
  const form: AskQuestion[] = [
    { index: 3, question: 'Where should the report go?', options: [{ index: 7, label: 'Inbox' }] },
    { index: 8, question: 'Which files should travel?', multiSelect: true, options: [{ index: 2, label: 'Plan' }, { index: 9, label: 'Agenda' }] },
  ];
  const request = { ...approval, tool: 'AskUserQuestion', questions: form };
  expect(isQuestionRequest(request)).toBe(true);
  for (const draft of [{ ...request, provider: 'codex' as const }, { ...request, questions: [] }, approval, undefined]) {
    expect(isQuestionRequest(draft)).toBe(false);
  }
  const picked = new Map<number, AskChoice>([[3, { options: [7], otherOn: true, otherText: '  Archive  ' }]]);
  expect(buildAnswers(form, picked)).toBeUndefined();
  picked.set(8, { options: [9, 0, 2], otherOn: true, otherText: ' ' });
  expect(buildAnswers(form, picked)).toBeUndefined();
  picked.set(8, { options: [9, 0, 2], otherOn: true, otherText: ' with the cover ' });
  expect(buildAnswers(form, picked)).toEqual([{ question: 3, other: 'Archive' }, { question: 8, options: [2, 9], other: 'with the cover' }]);
  picked.set(3, { options: [], otherOn: true, otherText: 'x'.repeat(ANSWER_OTHER_MAX + 41) });
  expect(buildAnswers(form, picked)).toBeUndefined();
  for (const unit of ['🎹', 'x', 'é']) {
    const otherText = unit.repeat(ANSWER_OTHER_MAX);
    picked.set(3, { options: [], otherOn: true, otherText });
    expect(buildAnswers(form, picked)?.[0].other).toBe(otherText);
    picked.set(3, { options: [], otherOn: true, otherText: otherText + unit });
    expect(buildAnswers(form, picked)).toBeUndefined();
  }
});
