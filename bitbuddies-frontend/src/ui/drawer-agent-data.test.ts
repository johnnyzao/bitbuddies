import { describe, expect, it } from 'vitest';
import type { AgentInfo, Provider } from '../../../shared/types';
import { agentActivity, agentCommands, agentCounters, agentTeam, agentWaitingNotice, terminalInDrawer } from './drawer-agent-data';

const session = {
  id: 's',
  provider: 'claude' as Provider,
  live: true,
  feature: true,
  transcript: true,
  openId: null,
  interactive: false,
  takeover: false,
  replay: false,
  access: { remote: false, terminal: true },
};

const wired = {
  id: 's', kind: 'main', provider: 'codex', status: 'working', startedAt: 1_000,
  stats: { toolCalls: 7, tokensIn: 100, tokensOut: 25, subagents: 0 },
} as AgentInfo;

describe('agent drawer model', () => {
  it('distinguishes blocked remote and timelapse from a current transcript', () => {
    expect(terminalInDrawer(session)).toMatchObject({ enabled: true, expanded: false, badge: 'live' });
    expect(terminalInDrawer({ ...session, access: { remote: true, terminal: false } })).toMatchObject({
      enabled: false, hint: "The terminal isn't enabled for remote access (BITBUDDIES_REMOTE_ALLOW).",
    });
    expect(terminalInDrawer({ ...session, feature: false, replay: true }).hint).toMatch(/^Return to the live office to use the terminal/);
    expect(terminalInDrawer({ ...session, live: false }).enabled).toBe(false);
  });

  it('opens external Antigravity transcripts without granting an interactive terminal', () => {
    expect(terminalInDrawer({ ...session, openId: 's', feature: false })).toMatchObject({
      enabled: true, expanded: true, label: 'Close terminal',
    });
    expect(terminalInDrawer({ ...session, interactive: false, provider: 'antigravity' })).toMatchObject({
      enabled: true, expanded: false, badge: 'live', label: 'Open terminal',
    });
    expect(terminalInDrawer({ ...session, transcript: false, provider: 'antigravity' }).enabled).toBe(false);
    expect(terminalInDrawer({ ...session, provider: 'antigravity', access: { remote: true, terminal: false } }).enabled).toBe(false);
    expect(terminalInDrawer({ ...session, interactive: true, provider: 'antigravity' })).toMatchObject({
      enabled: true, expanded: false, badge: 'interactive',
    });
    expect(terminalInDrawer({ ...session, takeover: true, transcript: false }).badge).toBe('in another terminal');
    expect(terminalInDrawer({ ...session, interactive: true }).badge).toBe('interactive');
  });

  it('keeps zero counted lines distinct from missing counters and displays the provider approval label', () => {
    expect(agentCounters(wired, 7_000)).toMatchObject({ edits: null, modeLabel: 'Approvals', usage: { tools: '7', cost: null } });
    expect(agentCounters({ ...wired, stats: { ...wired.stats, linesRemoved: 2 } }, 7_000).edits).toEqual({ plus: '+0', minus: '−2' });
  });

  it('appends elapsed time only when a running activity does not already state it', () => {
    const activity = {
      id:'a', at: 1_000, kind:'run' as const, icon:'A', durationMs: 4_000, text: 'Task',
    };
    expect(agentActivity({ ...wired, activity }, 10_000).time).toMatch(/ · levou /);
    expect(agentActivity({ ...wired, activity: {...activity, text: 'Task in 4 s'} }, 10_000).time).not.toMatch(/ · levou /);
  });

  it('names the Dot only when the office registry linked the session to its request', () => {
    expect(agentActivity(wired, 10_000).origin).toBe('');
    expect(agentActivity({ ...wired, dot: { name: 'Salazar', requestId: 'dot_1' } }, 10_000).origin).toMatch(/Salazar/);
  });

  it('distinguishes a live foreground command from reading the last known agent state', () => {
    const shell = { id: 'tool', kind: 'shell' as const, label: 'Build', startedAt: 1_000, background: false };
    const actor = { ...wired, statusSince: 7_000, shells: [shell] };
    expect(agentCommands(actor, true, [actor], 20_000)).toMatchObject({ status: 'shell', since: 1_000, wait: { label: expect.stringContaining('terminal command') }, jobs: [shell] });
    expect(agentCommands(actor, false, [actor], 20_000)).toEqual({ status: 'working', since: 7_000, wait: null, jobs: [] });
  });

  it('keeps teams tied to their owner and does not provide fallback actions where access is absent', () => {
    const child = { ...wired, id: 'child', kind: 'sub' as const, parentId: 's' };
    expect(agentTeam(wired, [child], () => undefined)).toMatchObject({ title: 'Subagents', rows: [child], count: '1' });
    expect(agentTeam(child, [wired], () => wired)).toMatchObject({ title: 'Owner', rows: [wired], count: '' });
    const question = { id: 'ask', kind: 'ask' as const, text: 'Question', icon: '?', at: 1,
      questions: [{ index: 0, question: 'Choose', options: [{ index: 0, label: 'This one' }] }] };
    const agent: AgentInfo = { ...wired, account: 'Work account', status: 'waiting', activity: question };
    const input = { agent, live: true, provider: 'claude' as const, inlinePermission: false, canAnswerLocally: false };
    expect(agentWaitingNotice(input)).toMatchObject({ show: true, question, showHint: false });
    expect(agentWaitingNotice({ ...input, canAnswerLocally: true }).showHint).toBe(true);
    expect(agentWaitingNotice({ ...input, inlinePermission: true, canAnswerLocally: true })).toMatchObject({ show: false, showHint: false });
    expect(agentWaitingNotice({ ...input, provider: 'codex', canAnswerLocally: true })).toMatchObject({ show: true, question: undefined, showHint: false });
    expect(agentWaitingNotice({ ...input, live: false })).toMatchObject({ show: false, question: undefined, showHint: false });
  });
});
