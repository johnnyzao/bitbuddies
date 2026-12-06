import { describe, expect, it } from 'vitest';
import type { AgentInfo } from '../../../shared/types';
import { nextPermissionAgent } from './permission';
import { goalCheckState, goalProjectKey, readProjectGoals, type ProjectGoal } from './project-goal-model';
import { pendingRequestAgents } from './request-queue';
import { highlightPixelChanges } from './review-image-comparison';

describe('office requests', () => {
  it('skips expired, hidden and departed requests and keeps a stable rotation', () => {
    const make = (id: string, createdAt: number, status = 'waiting', account = 'visible', expiresAt = 100) =>
      ({ id, status, account, permission: { id: id + '-request', createdAt, expiresAt } }) as AgentInfo;
    const queue = pendingRequestAgents([
      make('late', 44), make('hidden', 7, 'waiting', 'hidden'), make('expired', 3, 'waiting', 'visible', 50),
      make('done', 6, 'done'), make('early', 24), make('tie', 44),
    ], 50, ['hidden']);
    expect(queue.map(agent => agent.id)).toEqual(['early', 'late', 'tie']);
    expect(nextPermissionAgent(queue, 'tie')?.id).toBe('early');
  });
});

describe('project goal results', () => {
  it('does not count missing, hidden, failed or mismatched evidence as verified', () => {
    const goal: ProjectGoal = { path: 'C:\\Projects\\Quinas', room: 'Quinas', account: 'codex', title: 'Verify inventory', revision: 'r1', checks: [] };
    const passed = { label: 'Save', result: { id: 'a', account: 'claude', label: 'Test result', revision: 'r1', outcome: 'passed' as const } };
    expect(goalCheckState(goal, passed, [])).toBe('passed');
    expect(goalCheckState(goal, passed, ['claude'])).toBe('pending');
    expect(goalCheckState(goal, { ...passed, result: { ...passed.result, revision: 'r2' } }, [])).toBe('different');
    expect(goalCheckState(goal, { ...passed, result: { ...passed.result, outcome: 'failed' } }, [])).toBe('failed');
    expect(readProjectGoals([{ ...goal, checks: [passed, { label: 'Restore', result: { outcome: 'passed' } }] }])[0].checks[1].result).toBeUndefined();
    expect(goalProjectKey(goal.path)).toBe('c:/projects/quinas');
    expect(goalProjectKey('/code/Quinas')).not.toBe(goalProjectKey('/code/quinas'));
  });
});

it('marks actual pixel changes, including alpha, but ignores fully transparent color bytes', () => {
  const before = new Uint8ClampedArray([200, 200, 200, 255, 0, 0, 0, 0, 100, 100, 100, 0, 0, 0, 0, 255]);
  const after = new Uint8ClampedArray([200, 200, 200, 255, 255, 255, 255, 0, 100, 100, 100, 128, 40, 0, 0, 255]);
  expect(highlightPixelChanges(before, after)).toBe(2);
  expect([...after.slice(0, 4)]).toEqual([80, 80, 80, 255]);
  expect([...after.slice(8)]).toEqual([255, 227, 149, 255, 255, 227, 149, 255]);
});
