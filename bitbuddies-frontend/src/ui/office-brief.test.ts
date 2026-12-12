import { expect, it } from 'vitest';
import type { AgentInfo, DeliveryInfo, PermissionRequestInfo } from '../../../shared/types';
import { attentionQueue, nextInQueue } from './attention';
import { waitingTarget } from './counter-focus';
import { initialChatAgent } from './chat-window-model';
import { changesSince, interventions, observe, QUIET_AFTER, sessionKey } from './office-brief-model';
import { goalProgress, projectEvidence, type ProjectGoal } from './project-goal-model';

const now = 1_000_000;
const agent = (id: string, extra: Partial<AgentInfo> = {}) => ({
  id, sessionId: 'session-' + id, account: 'one', status: 'working', statusSince: 1, lastEventAt: 1, ...extra,
} as AgentInfo);
const card = (id: string, createdAt: number, time: number, queued = 0) => agent(id, {
  status: 'waiting', permission: { id, createdAt, expiresAt: now + time, queued } as PermissionRequestInfo,
});

it('prioritizes expiring cards then queued work then age without losing keyboard rotation', () => {
  const members = [card('old', 1, 200_000), card('queue', 2, 200_000, 3), card('soon', 3, 60_000),
    card('urgent', 4, 15_000), card('expired', 5, 0), card('tie', 1, 200_000)];
  const { requests } = attentionQueue(members, now, []);
  expect(requests.map(a => a.id)).toEqual(['urgent', 'soon', 'queue', 'old', 'tie']);
  expect(nextInQueue(requests, 'tie')?.id).toBe('urgent');
  expect(waitingTarget(members, 'soon', now)?.id).toBe('queue');
  expect(initialChatAgent(members, null, now)).toBe('urgent');
  expect(interventions(members, now, [], true).map(x => x.reason)).toEqual(['deadline', 'deadline', 'queued', 'request', 'request', 'session']);
  expect(interventions(members, now, [], false).every(row => row.reason === 'session')).toBe(true);
});

it('distinguishes real commands from a gap in activity and ignores hidden, idle and recent work', () => {
  const rows = interventions([agent('old'), agent('new', { statusSince: now - 20 }),
    agent('recent', { lastEventAt: now - QUIET_AFTER + 1 }), agent('hidden', { account: 'two' }),
    agent('idle', { status: 'idle' }), agent('shell', { status: 'shell' }),
    agent('fg', { shells: [{ id: 'command', label: 'build', kind: 'shell', startedAt: 1, background: false }] })], now, ['two'], true);
  expect(rows.map(x => [x.agent.id, x.reason])).toEqual([['old', 'quiet'], ['shell', 'shell'], ['fg', 'shell']]);
});

it('compares session identities without storing text or inferring completion from disappearance', () => {
  const first = [agent('deleted'), agent('reused'), agent('done'), agent('unchanged', { task: 'private' }), agent('approval')];
  const after = [agent('reused', { sessionId: 'replacement' }), agent('done', { status: 'done' }),
    agent('unchanged'), card('approval', 23, 1000), agent('hidden', { account: 'other' })];
  const before = observe(first, [], now);
  expect(JSON.stringify([...before])).not.toContain('private');
  const changes = changesSince(before, observe(after, ['other'], now));
  expect([...changes.values()]).toEqual(['appeared', 'finished', 'request']);
  expect(changes.has(sessionKey(first[0]))).toBe(false);
  expect(changes.has(sessionKey(first[1]))).toBe(false);
});

it('checks evidence across engines, preserving original indices and excluding stale or ambiguous links', () => {
  const goal: ProjectGoal = { path: '/app', room: 'App', account: 'codex', title: 'Release', revision: 'r2',
    recommendation: { account: 'codex', id: 'review', label: 'Review' },
    checks: ['ok', 'old', 'missing', 'bad', 'duplicate'].map(id => ({
      label: id, result: { id, label: id, account: 'claude', revision: id === 'old' ? 'r1' : 'r2',
        outcome: id === 'bad' ? 'failed' : 'passed' },
    })) };
  const deliveries = ['ok', 'old', 'missing', 'bad', 'duplicate', 'duplicate'].map(id => ({
    id, account: 'claude', sessionId: 'other', project: id === 'missing' ? '/other' : '/app',
  } as DeliveryInfo));
  const evidence = projectEvidence(goal, deliveries, []);
  const progress = goalProgress(goal, [], evidence);
  expect(progress.verified).toBe(1);
  expect(progress.items.map(row => row.index)).toEqual([3, 1, 2, 4, 0]);
  expect(progress.items.filter(row => row.missing).map(row => row.index)).toEqual([2, 4]);
  expect(goalProgress(goal, ['claude'], evidence).verified).toBe(0);
  expect(projectEvidence(goal, deliveries.map(row => ({ ...row, account: 'another' })), []).size).toBe(0);
});
