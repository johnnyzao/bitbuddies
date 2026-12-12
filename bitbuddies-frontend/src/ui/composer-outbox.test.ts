import { describe, expect, it, vi } from 'vitest';
import type { OutboxMessage } from '../../../shared/types';
import { ComposerOutbox } from './composer-outbox';
import { canSend, POLL_LIMIT_MS, sendStatusText } from './composer-model';

const item = (id: string, status: OutboxMessage['status']): OutboxMessage =>
  ({ id, agentId: 'a', status, createdAt: 1, updatedAt: 1 });
function waiter<T>() {
  let done!: (value: T) => void;
  const task = new Promise<T>(resolve => { done = resolve; });
  return { task, done };
}
function fixture(session?: { read: () => string | null; write: (snapshot: string) => void }) {
  let now = 10;
  const outstanding: Array<() => void> = [];
  const channel = {
    clock: () => now,
    later: (_: number, run: () => void) => { outstanding.push(run); },
    send: vi.fn<() => Promise<{ message: OutboxMessage } | { error: string }>>(),
    state: vi.fn<() => Promise<OutboxMessage | null>>(),
  };
  const render = vi.fn();
  return { channel, render, outbox: new ComposerOutbox(channel, render, session),
    advance: (ms: number) => { now += ms; },
    tick: async () => { outstanding.shift()?.(); await Promise.resolve(); } };
}

describe('agent drafts and receipts', () => {
  it('submits the draft once, applies the receipt to that agent and retains an edit made meanwhile', async () => {
    const { channel, outbox, tick } = fixture();
    const receipt = waiter<{ message: OutboxMessage }>();
    channel.send.mockReturnValueOnce(receipt.task);
    channel.state.mockResolvedValueOnce(item('m1','delivered'));
    outbox.edit('a', '  note  ');
    outbox.edit('b', 'another draft');
    const clear = vi.fn();
    const sending = outbox.submit('a', outbox.draft('a'), 'codex', clear);
    await outbox.submit('a', 'unexpected', 'codex', clear);
    outbox.edit('a', 'continued draft');
    receipt.done({ message:item('m1','queued') });
    await sending;
    await tick();
    expect(channel.send).toHaveBeenCalledExactlyOnceWith('a','  note');
    expect(outbox.receipts('a')).toMatchObject([{ provider:'codex', status:{ phase:'delivered',id:'m1' } }]);
    expect(outbox.draft('a')).toBe('continued draft');
    expect(outbox.draft('b')).toBe('another draft');
    expect(clear).not.toHaveBeenCalled();
  });

  it('keeps a late failure independently of a later delivered message', async () => {
    const { channel, outbox, tick } = fixture();
    const old = waiter<OutboxMessage>();
    channel.send.mockResolvedValueOnce({message:item('old','queued')}).mockResolvedValueOnce({message:item('new','delivered')});
    channel.state.mockReturnValueOnce(old.task);
    await outbox.submit('a','first','claude',vi.fn());
    await tick();
    await outbox.submit('a','second','claude',vi.fn());
    old.done(item('old','failed'));
    await old.task;
    expect(outbox.receipts('a')).toMatchObject([
      { status: { id: 'old', phase: 'failed' }, text: 'first' },
      { status: { id: 'new', phase: 'delivered' } },
    ]);
  });

  it('recovers the failed message after reloading without replacing a newer draft or resending', async () => {
    let snapshot = '';
    const session = { read: () => snapshot || null, write: (data: string) => { snapshot = data; } };
    const original = fixture(session);
    original.channel.send.mockResolvedValueOnce({ message: item('a1', 'queued') })
      .mockResolvedValueOnce({ message: item('b2', 'delivered') });
    original.outbox.edit('a', 'message A');
    await original.outbox.submit('a', 'message A', 'claude', vi.fn());
    original.outbox.edit('a', 'message B');
    await original.outbox.submit('a', 'message B', 'claude', vi.fn());
    original.outbox.edit('a', 'draft C');
    expect(snapshot).not.toContain('message B');

    const restored = fixture(session);
    restored.channel.state.mockResolvedValueOnce(item('a1', 'failed'));
    await restored.tick();
    const [failed] = restored.outbox.receipts('a');
    expect(failed.status.phase).toBe('failed');
    expect(restored.outbox.recover('a', failed)).toBeUndefined();
    expect(restored.outbox.draft('a')).toBe('draft C');
    restored.outbox.edit('a', '');
    expect(restored.outbox.recover('a', failed)).toBe('message A');
    expect(restored.channel.state).toHaveBeenCalledExactlyOnceWith('a1');
    expect(restored.channel.send).not.toHaveBeenCalled();
  });

  it.each(['missing', 'offline', 'server'] as const)('reconciles an uncertain %s receipt after reconnection', async reason => {
    const { channel, outbox, tick, advance } = fixture();
    channel.send.mockResolvedValueOnce({ message: item('m', 'sent') });
    if (reason === 'missing') channel.state.mockResolvedValueOnce(null);
    else if (reason === 'offline') channel.state.mockRejectedValueOnce(new Error('Disconnected'));
    else channel.state.mockResolvedValueOnce(item('m', 'uncertain'));
    channel.state.mockResolvedValueOnce(item('m', 'delivered'));
    await outbox.submit('a', 'prompt', 'claude', vi.fn());
    advance(POLL_LIMIT_MS);
    await tick();
    const [receipt] = outbox.receipts('a');
    expect(receipt.status.phase).toBe('uncertain');
    expect(sendStatusText(receipt.status, 10 + POLL_LIMIT_MS)).toMatch(/unconfirmed/i);
    await tick();
    expect(receipt.status.phase).toBe('delivered');
    expect(receipt.text).toBeUndefined();
    expect(channel.state.mock.calls).toEqual([['m'], ['m']]);
    expect(channel.send).toHaveBeenCalledOnce();
  });

  it('removes only the accepted draft and lets the user retry a refusal', async () => {
    const { channel, outbox } = fixture();
    channel.send.mockResolvedValueOnce({ error:'not available' }).mockResolvedValueOnce({message:item('m','sent')});
    outbox.edit('a','draft');
    const clear = vi.fn();
    await outbox.submit('a',outbox.draft('a'),'claude',clear);
    expect(outbox.draft('a')).toBe('draft');
    expect(clear).not.toHaveBeenCalled();
    await outbox.submit('a',outbox.draft('a'),'claude',clear);
    expect(outbox.draft('a')).toBe('');
    expect(clear).toHaveBeenCalledTimes(1);
  });

  it.each(['claude', 'codex', 'antigravity'] as const)('sends an image-only draft to %s and keeps it on refusal', async provider => {
    const { channel, outbox } = fixture();
    const files = [{ mime: 'image/png' as const, data: 'fixture' }];
    const attachments = { encode: vi.fn().mockResolvedValue(files), clear: vi.fn(), error: 'Could not read the images.' };
    channel.send.mockResolvedValueOnce({ error: 'not available' }).mockResolvedValueOnce({ message: item('m', 'delivered') });
    await outbox.submit('a', '', provider, vi.fn(), attachments);
    expect(channel.send).toHaveBeenLastCalledWith('a', '', files);
    expect(attachments.clear).not.toHaveBeenCalled();
    await outbox.submit('a', '', provider, vi.fn(), attachments);
    expect(attachments.clear).toHaveBeenCalledOnce();
  });

  it('keeps the image and text drafts when the terminal rejects an asynchronous upload', async () => {
    const { channel, outbox, tick } = fixture();
    const attachments = { encode: vi.fn().mockResolvedValue([{ mime: 'image/png', data: 'fixture' }]), clear: vi.fn(), error: 'unreadable' };
    outbox.edit('a', 'screenshot');
    channel.send.mockResolvedValueOnce({ message: item('m', 'sent') });
    channel.state.mockResolvedValueOnce(item('m', 'failed'));
    await outbox.submit('a', 'screenshot', 'claude', vi.fn(), attachments);
    expect(outbox.busy('a')).toBe(true);
    await tick();
    expect(outbox.busy('a')).toBe(false);
    expect(outbox.draft('a')).toBe('screenshot');
    expect(attachments.clear).not.toHaveBeenCalled();
  });

  it.each(['é', '🐱'])('applies the Antigravity UTF-8 limit at the boundary for %s', async character => {
    const exact = character.repeat(20_000 / new TextEncoder().encode(character).length);
    expect(canSend(exact, 'antigravity')).toBe(true);
    expect(canSend(exact + 'a', 'antigravity')).toBe(false);
    expect(canSend(exact + 'a', 'codex')).toBe(true);
    const { channel, outbox } = fixture();
    outbox.edit('a', exact + 'a');
    await outbox.submit('a', exact + 'a', 'antigravity', vi.fn());
    expect(channel.send).not.toHaveBeenCalled();
    expect(outbox.draft('a')).toBe(exact + 'a');
  });
});
