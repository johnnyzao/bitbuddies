import { expect, test } from 'vitest';
import type { AgentInfo, PermissionRequestInfo } from '../../../shared/types';
import { liveChatQuestion, terminalChatQuestion } from './chat-question';

const ticket: PermissionRequestInfo = {
  id: 'permission-1', questionUseId: 'claude-call-1', tool: 'AskUserQuestion',
  title: 'Question', text: 'Question', icon: '?', createdAt: 1, expiresAt: 20,
  questions: [{ index: 0, question: 'Which color?', options: [{ index: 0, label: 'Blue' }] }],
};
const agent = { id: 'claude-session-1', status: 'waiting', permission: ticket } as AgentInfo;

test('only an open Claude question ticket enables the chat form', () => {
  expect(liveChatQuestion(agent, 19)).toBe(ticket);
  expect(liveChatQuestion(agent, 20)).toBeUndefined();
  expect(liveChatQuestion({ ...agent, status: 'offline' }, 19)).toBeUndefined();
  expect(liveChatQuestion({ ...agent, permission: undefined }, 19)).toBeUndefined();
  expect(liveChatQuestion({ ...agent, permission: { ...ticket, tool: 'Bash' } }, 19)).toBeUndefined();
  expect(liveChatQuestion({ ...agent, permission: { ...ticket, provider: 'codex' } }, 19)).toBeUndefined();
});

test('Antigravity ask_question tickets are answerable in the chat, other providers keep their own tool', () => {
  const antigravity = { ...ticket, tool: 'ask_question', provider: 'antigravity' as const };
  expect(liveChatQuestion({ ...agent, permission: antigravity }, 19)).toBe(antigravity);
  expect(liveChatQuestion({ ...agent, permission: { ...antigravity, provider: undefined } }, 19)).toBeUndefined();
  expect(liveChatQuestion({ ...agent, permission: { ...antigravity, provider: 'codex' } }, 19)).toBeUndefined();
});

test('a background job question is shown in the chat without an office ticket', () => {
  const questions = ticket.questions!;
  const asking = { id: 'claude-job-1', status: 'waiting',
    activity: { id: 'ask', kind: 'ask', icon: '❓', text: 'Asking for an answer', at: 1, questions } } as AgentInfo;
  expect(terminalChatQuestion(asking)).toBe(questions);
  expect(terminalChatQuestion({ ...asking, status: 'working' })).toBeUndefined();
  expect(terminalChatQuestion({ ...asking, permission: ticket })).toBeUndefined();
  expect(terminalChatQuestion({ ...asking, activity: { ...asking.activity!, kind: 'read' } })).toBeUndefined();
});
