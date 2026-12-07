import { describe, expect, it } from 'vitest';
import type { AgentInfo } from '../../../shared/types';
import { readAgentRow } from './agent-row-reading';
import { hoverAgent } from './hover-agent-view';

const agent: AgentInfo = {
  id:'claude-a', name:'Ada', kind:'main', status:'idle', statusSince: 1_000,
  roomId:'lab', sessionId:'session-a', role:'Main', look:'f', seed:7,
  startedAt:1_000, lastEventAt:1_000, account:'a', title:'  Fixture work  ',
  activity:{ id:'brief', kind:'other', at:1_000, icon:'•', text:'Reviewed the fixture' },
  recent:[], tasks:[], stats:{ toolCalls:0, tokensIn:0, tokensOut:0, subagents:0 },
};

describe('agent row projection', () => {
  it('only replaces the role chip at the idle boundary and retains the spoken role', () => {
    expect(readAgentRow(agent, undefined, 60_999, [], true).subtitle).toBeNull();
    const waiting = readAgentRow(agent, undefined, 61_000, [], true);
    expect(waiting.subtitle).toMatchObject({ label:'idle 1 min' });
    expect(waiting.task).toBe('Fixture work');
    expect(waiting.spoken).toMatch(/Ada, main agent, a, .*Waiting for instructions/);
  });
  it('keeps a subagent role and announces the Codex provider', () => {
    const coworker: AgentInfo = { ...agent, kind:'sub', role:'Reviewer', provider:'codex' };
    const row = readAgentRow(coworker, undefined, 620_000, [agent], false);
    expect(row.subtitle).toBeNull();
    expect(row.spoken).toContain('subagent Reviewer, a (Codex)');
    expect(row.done).toBe(false);
  });

  it.each(['claude', 'codex', 'antigravity'] as const)('shows idle rather than a historical command for %s', provider => {
    const activity = { id: 'command', kind: 'run' as const, at: 992, icon: '⚙️', text: 'Running a command' };
    const idle = { ...agent, provider, activity, recent: [activity] };
    const row = readAgentRow(idle, undefined, 61_000, [], true);
    expect(row.activity).toBeUndefined();
    expect(row.fallback).toBe('Waiting for instructions');
    expect(row.spoken).toContain(row.fallback);
    expect(row.spoken).not.toContain(activity.text);
    expect(hoverAgent(idle, [], 61_000)).toMatchObject({ activity: undefined, fallback: row.fallback });
    expect(idle.recent).toEqual([activity]);
    expect(readAgentRow({ ...idle, status: 'working' }, undefined, 61_000, [], true).activity).toBe(activity);
  });

  it('keeps questions that require an answer and explicit completion signals', () => {
    const activity = { id: 'ask', kind: 'ask' as const, at: 992, icon: '❓', text: 'Asking for an answer' };
    const waiting = { ...agent, activity, status: 'waiting' as const };
    expect(readAgentRow(waiting, undefined, 61_000, [], true).activity).toBe(activity);
    const done = { ...activity, kind: 'done' as const };
    const shellDone = { ...activity, kind: 'run' as const, tool: 'ShellDone' };
    for (const result of [done, shellDone]) {
      expect(readAgentRow({ ...agent, activity: result }, undefined, 61_000, [], true).activity).toBe(result);
    }
  });
});
