import { expect, it } from 'vitest';
import type { AgentInfo, Notice } from '../../../shared/types';
import { admittedToBulletin, replyState } from './bulletin-reading';

const request: Notice = { id: 'help', level: 'alert', agentId: 'desk', at: 20, text: 'Needs a reply' };
const find = (status: AgentInfo['status'], permission?: AgentInfo['permission']) => (id: string) =>
  id === 'desk' ? { status, permission, account: 'quiet' } : undefined;

it('allows actionable notices for a muted account and suppresses their informational equivalents', () => {
  const inbox = find('waiting');
  expect(admittedToBulletin(request, ['quiet'], inbox)).toBe(true);
  expect(admittedToBulletin({ ...request, level: 'warn' }, ['quiet'], inbox)).toBe(false);
  expect(admittedToBulletin({ ...request, level: 'warn', agentId: 'gone' }, ['quiet'], inbox)).toBe(true);
  expect(admittedToBulletin({ ...request, level: 'warn' }, ['other'], inbox)).toBe(true);
});

it('keeps the notice but withholds Reply until a waiting agent has an actual request', () => {
  const permission: AgentInfo['permission'] = {
    id: 'run', provider: 'codex', tool: 'Bash', title: 'Run', text: 'Check the fixtures',
    icon: '…', createdAt: 20, expiresAt: 200, input: 'npm test',
  };
  expect(replyState(request, find('waiting'))).toBe('waiting');
  expect(replyState(request, find('waiting', permission))).toBe('reply');
  expect(replyState(request, find('working', permission))).toBe('retire');
  expect(replyState({ ...request, agentId: 'gone' }, find('waiting'))).toBe('retire');
  expect(replyState({ ...request, level: 'warn' }, find('waiting', permission))).toBe('none');
});
