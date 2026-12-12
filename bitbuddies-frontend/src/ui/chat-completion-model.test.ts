import { afterEach, expect, it, vi } from 'vitest';
import type { Activity, AgentInfo } from '../../../shared/types';
import { ChatCompletions } from './chat-completion-model';

const finished = (id: string, at: number): AgentInfo => ({
  id, name: id, sessionId: id, kind: 'main', account: 'work', status: 'idle', statusSince: at,
  recent: [
    { id: `prompt-${at}`, kind: 'prompt', at: at - 2 },
    { id: `reply-${at}`, kind: 'respond', at: at - 1 },
    { id: `done-${at}`, kind: 'done', at },
  ] as Activity[],
} as AgentInfo);

afterEach(() => vi.unstubAllGlobals());

it('lists existing unread replies without sounding a new alert on the first snapshot', () => {
  const completions = new ChatCompletions();
  const older = finished('older', 10);
  const newer = finished('newer', 20);
  const approval = { ...finished('permission', 30), status: 'waiting' as const };
  const empty = { ...finished('empty', 35), recent: [] };
  expect(completions.update([older, approval, empty, newer], [])).toEqual({ unread: [newer, older], newReplies: 0 });
});

it('alerts once per new reply and drops sessions while they work or after they leave', () => {
  const completions = new ChatCompletions();
  const first = finished('session', 10);
  const latest = finished('session', 20);
  completions.update([{ ...first, status: 'working' }], []);
  expect(completions.update([first], [])).toEqual({ unread: [first], newReplies: 1 });
  expect(completions.update([first], []).newReplies).toBe(0);
  expect(completions.update([{ ...first, status: 'working' }], []).unread).toEqual([]);
  expect(completions.update([latest], [])).toEqual({ unread: [latest], newReplies: 1 });
  expect(completions.update([], [])).toEqual({ unread: [], newReplies: 0 });
});

it('respects hidden accounts and removes replies already read in the transcript', () => {
  const completions = new ChatCompletions();
  const agent = finished('session', 10);
  completions.update([], []);
  expect(completions.update([agent], ['work'])).toEqual({ unread: [], newReplies: 0 });
  expect(completions.update([agent], [])).toEqual({ unread: [agent], newReplies: 0 });
  vi.stubGlobal('localStorage', { getItem: () => JSON.stringify([9, 'reply-10']) });
  expect(completions.update([agent], [])).toEqual({ unread: [], newReplies: 0 });
  expect(completions.update([finished('session', 20)], []).newReplies).toBe(1);
});
