import { describe, expect, it, vi } from 'vitest';
import type { PermissionRequestInfo } from '../../../shared/types';
import { PermissionInteraction } from './permission-interaction';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(yes => { resolve = yes; });
  return { promise, resolve };
}
const allow = { behavior: 'allow' } as const;
const notice = () => 'no connection';
const details = (id: string, input = ''): PermissionRequestInfo => ({
  id, input, tool: 'Bash', title: 'Bash', text: 'Change', icon: '', createdAt: 1, expiresAt: 2,
});

describe('permission reply lifecycle', () => {
  it('does not request private details or send a decision when the access policy disallows it', () => {
    const channel = { details: vi.fn(async () => details('req')), send: vi.fn(async () => undefined) };
    const gate = new PermissionInteraction(channel, () => false);
    gate.bind('a', 'req');
    gate.readDetails(vi.fn());
    expect(gate.denyDraft(true)).toBe(false);
    expect(gate.submit(allow, notice, vi.fn())).toBeUndefined();
    expect(gate.detail).toBeUndefined();
    expect(channel.details).not.toHaveBeenCalled();
    expect(channel.send).not.toHaveBeenCalled();
  });

  it('discards an old private detail after lockout even if the request has not changed', async () => {
    const first = deferred<PermissionRequestInfo>();
    let access = true;
    const channel = { details: vi.fn(() => first.promise).mockResolvedValueOnce(details('other')),
      send: vi.fn(async () => undefined) };
    const gate = new PermissionInteraction(channel, () => access);
    const notify = vi.fn();
    gate.bind('a', 'req');
    gate.readDetails(notify);
    await Promise.resolve();
    expect(gate.detail).toBeUndefined();
    access = false;
    gate.readDetails(notify);
    access = true;
    gate.readDetails(notify);
    access = false;
    gate.readDetails(notify);
    first.resolve(details('req', 'private'));
    await first.promise;
    expect(gate.detail).toBeUndefined();
    expect(notify).not.toHaveBeenCalled();
  });

  it('posts one decision at a time and ignores a late acknowledgement after switching agents', async () => {
    const old = deferred<string | undefined>();
    const channel = { details: vi.fn(async () => details('req')), send: vi.fn(() => old.promise) };
    const gate = new PermissionInteraction(channel, () => true);
    const pending = vi.fn();
    gate.bind('original', 'req');
    expect(gate.denyDraft(true)).toBe(true);
    const submitted = gate.submit(allow, notice, pending);
    expect(gate.submit(allow, notice, pending)).toBeUndefined();
    expect(pending).toHaveBeenCalledTimes(1);
    gate.bind('next', 'req');
    old.resolve(undefined);
    expect(await submitted).toBeUndefined();
    expect(gate.blocked).toBe(false);
    expect(gate.drafting).toBe(false);
    expect(channel.send).toHaveBeenCalledExactlyOnceWith('req', allow);
  });

  it('allows a retry after a refused decision but not after the server accepts it', async () => {
    const channel = {
      details: vi.fn(async () => details('req')),
      send: vi.fn<() => Promise<string | undefined>>().mockResolvedValueOnce('denied').mockResolvedValueOnce(undefined),
    };
    const gate = new PermissionInteraction(channel, () => true);
    gate.bind('a', 'req');
    const rejected = await gate.submit(allow, notice, vi.fn());
    expect(rejected?.error).toBe('denied');
    expect(gate.blocked).toBe(false);
    const accepted = await gate.submit(allow, notice, vi.fn());
    expect(accepted?.stillCurrent()).toBe(true);
    expect(gate.blocked).toBe(true);
    gate.bind('b', 'new');
    expect(accepted?.stillCurrent()).toBe(false);
  });
});
