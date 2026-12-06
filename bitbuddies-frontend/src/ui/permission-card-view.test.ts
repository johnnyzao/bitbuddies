import { expect, it } from 'vitest';
import type { PermissionRequestInfo } from '../../../shared/types';
import { destinationLabel, permissionCardView } from './permission-card-view';

const requester = { kind: 'sub', background: true } as const;
const ticket: PermissionRequestInfo = {
  id: 'example', tool: 'Bash', title: 'Bash', icon: '', text: 'Local action',
  createdAt: 0, expiresAt: 35_000, queued: 2,
  suggestions: [{ index: 0, rules: ['example'], destination: 'session' }],
};

it('projects consistent controls for Codex without mutating a supplied suggestion', () => {
  const codex = permissionCardView({ ...ticket, provider: 'codex' }, requester, 29_500, false);
  expect(codex).toMatchObject({ mode: 'perm', codex: true, showSuggestions: false, suggestions: [],
    timer: 'Office reply window: 6 s left', options: { reasonRequired: true, interrupt: false } });
  expect(ticket.suggestions).toHaveLength(1);
});

it('separates provider guidance from the temporary refusal draft', () => {
  const initial = permissionCardView(ticket, requester, 0, false);
  const draft = permissionCardView(ticket, requester, 0, true);
  expect(initial.showSuggestions).toBe(true);
  expect(draft.showSuggestions).toBe(false);
  expect(initial.options.reasonRequired).toBe(false);
  expect(initial.options.note).toMatch(/background/);
  expect(draft.queue).toBe('+2 requests waiting behind this one');
  expect(destinationLabel('constructor')).toBe('constructor');
});

it('keeps question deadlines short without replacing the accessible timer or its handoff text', () => {
  const ask = { ...ticket, tool: 'AskUserQuestion', expiresAt: 240_000,
    questions: [{ index: 0, question: 'Choose a color', options: [{ index: 0, label: 'Green' }] }] };
  expect(permissionCardView(ask, requester, 0, false)).toMatchObject({
    description: 'Only the first reply counts, here or in the terminal.',
    timer: 'Office reply window: 4 min left', timerCompact: '4 min',
  });
  expect(permissionCardView(ask, requester, 239_500, false)).toMatchObject({
    timer: 'Less than a minute to reply here', timerCompact: '1 s',
  });
  expect(permissionCardView(ask, requester, 240_000, false)).toMatchObject({
    timer: 'Returning control to the terminal…', timerCompact: undefined,
  });
  expect(permissionCardView(ticket, requester, 0, false).timerCompact).toBeUndefined();
});
