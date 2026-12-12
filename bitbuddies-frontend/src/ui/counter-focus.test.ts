import { describe, expect, it } from 'vitest';
import { ShellFocus, waitingTarget } from './counter-focus';
import type { AgentInfo } from '../../../shared/types';

describe('counter navigation', () => {
  it('resumes the shell rotation, skips the selected slot once, and resets when the queue clears', () => {
    const shell = new ShellFocus();
    const queue = ['a', 'b', 'c'].map(id => ({ id }));
    expect(shell.take(queue)).toBe('a');
    expect(shell.take(queue, 'b')).toBe('c');
    expect(shell.take([{ id: 'b' }], 'b')).toBe('b');
    expect(shell.take([])).toBeUndefined();
    shell.clear();
    expect(shell.take(queue)).toBe('a');
  });

  it('targets answerable prompts before the oldest other wait', () => {
    const older = { id: 'older', status: 'waiting', lastEventAt: 0, statusSince: 0 } as AgentInfo;
    const prompt = { id: 'prompt', status: 'waiting', lastEventAt: 5, statusSince: 5, permission: { createdAt: 5, expiresAt: 30 } } as AgentInfo;
    expect(waitingTarget([older, prompt], 'older', 10)).toEqual({ id: 'prompt', permission: true });
    expect(waitingTarget([older], 'older')).toEqual({ id: 'older', permission: false });
    expect(waitingTarget([])).toBeUndefined();
  });
});
