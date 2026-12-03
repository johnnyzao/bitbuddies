import { describe, expect, it } from 'vitest';
import type { AgentInfo } from '../../../shared/types';
import { readAgentRow } from './agent-row-reading';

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
    expect(waiting.spoken).toMatch(/Ada, main agent, a, .*Reviewed the fixture/);
  });
  it('keeps a subagent role and announces the Codex provider', () => {
    const coworker: AgentInfo = { ...agent, kind:'sub', role:'Reviewer', provider:'codex' };
    const row = readAgentRow(coworker, undefined, 620_000, [agent], false);
    expect(row.subtitle).toBeNull();
    expect(row.spoken).toContain('subagent Reviewer, a (Codex)');
    expect(row.done).toBe(false);
  });
});
