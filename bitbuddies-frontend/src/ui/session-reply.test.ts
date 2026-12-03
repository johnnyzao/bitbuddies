import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Activity, AgentInfo } from '../../../shared/types';
import type { CodexTab } from './codex-workspace';
import { completedReply, completedWorkspaceReply, hasSeenCompletedReply, markVisibleReply, workspaceReplyAt } from './session-reply';

const prompt = { id: 'prompt', kind: 'prompt', at: 1 } as Activity;
const reply = { id: 'reply', kind: 'respond', at: 2 } as Activity;
const done = { id: 'done', kind: 'done', at: 3 } as Activity;
const agent = {
  kind: 'main', account: 'qa', sessionId: 'session', status: 'idle', statusSince: 3, recent: [prompt, reply],
} as AgentInfo;

afterEach(() => vi.unstubAllGlobals());

describe('reply seen on the dock', () => {
  it('links the indication to the last response of a finished turn', () => {
    expect(completedReply(agent)).toBe(reply);
    expect(completedReply({ ...agent, status: 'working' })).toBeUndefined();
    expect(completedReply({ ...agent, status: 'waiting' })).toBeUndefined();
    expect(completedReply({ ...agent, permission: {} as AgentInfo['permission'] })).toBeUndefined();
    expect(completedReply({ ...agent, recent: [...agent.recent, { ...prompt, id: 'next', at: 4 }] })).toBeUndefined();
    expect(completedReply({ ...agent, statusSince: 1 })).toBeUndefined();
    expect(completedReply({ ...agent, recent: [prompt, reply, done] })).toBe(reply);
    expect(completedReply({ ...agent, statusSince: 4, recent: [prompt, reply, done, { ...done, id: 'next', at: 4 }] })).toBeUndefined();
  });

  it('records the answer only when the end is visible and preserves the isolation between shifts and sessions', () => {
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key), setItem: (key: string, value: string) => saved.set(key, value) });
    const element = {};
    const page = { hidden: true, hasFocus: () => true, elementFromPoint: () => element };
    vi.stubGlobal('document', page);
    const body = {
      contains: (target: unknown) => target === element,
      getBoundingClientRect: () => ({ top: 0, bottom: 60, left: 0, width: 100, height: 60 }),
    } as HTMLElement;
    const scroll = (bottom: number) => ({ getBoundingClientRect: () => ({ top: 0, bottom }) }) as HTMLElement;

    expect(markVisibleReply(agent, reply, body, scroll(80))).toBe(false);
    page.hidden = false;
    expect(markVisibleReply(agent, { ...reply, id: 'older' }, body, scroll(80))).toBe(false);
    expect(markVisibleReply(agent, reply, body, scroll(40))).toBe(false);
    expect(markVisibleReply(agent, reply, body, scroll(80))).toBe(true);
    expect(markVisibleReply(agent, reply, body, scroll(80))).toBe(false);
    expect(saved.size).toBe(1);
    expect(hasSeenCompletedReply(agent)).toBe(true);
    expect(hasSeenCompletedReply({ ...agent, sessionId: 'othersession' })).toBe(false);
    expect(hasSeenCompletedReply({ ...agent, statusSince: 5, recent: [prompt, { ...reply, id: 'next', at: 4 }] })).toBe(false);
  });

  it('identifies when a response was recorded by Central', () => {
    expect(workspaceReplyAt('1234-1796065776108-12')).toBe(1796065776108);
    expect(workspaceReplyAt('unknown')).toBe(0);
  });

  it('links the Central message to the completed shift only when the session is available', () => {
    const currentAgent = { ...agent, statusSince: 1796065776108 };
    const message = { role: 'assistant', id: '1234-1796065776108-12', text: 'Reply' } as const;
    const tab = { status: 'idle', intervention: null, error: null, messages: [message] } as CodexTab;

    expect(completedWorkspaceReply(currentAgent, tab)).toBe(reply);
    expect(completedWorkspaceReply({ ...currentAgent, statusSince: currentAgent.statusSince + 1 }, tab)).toBeUndefined();
    expect(completedWorkspaceReply(currentAgent, { ...tab, status: 'queued' })).toBeUndefined();
    expect(completedWorkspaceReply(currentAgent, { ...tab, intervention: { id: 'review', title: '', detail: '', questions: [] } })).toBeUndefined();
  });
});
