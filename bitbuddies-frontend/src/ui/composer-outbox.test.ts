import { describe, expect, it, vi } from 'vitest';
import type { OutboxMessage } from '../../../shared/types';
import { ComposerOutbox } from './composer-outbox';

const item = (id: string, status: OutboxMessage['status']): OutboxMessage =>
  ({ id, agentId: 'a', status, createdAt: 1, updatedAt: 1 });
function waiter<T>() {
  let done!: (value: T) => void;
  const task = new Promise<T>(resolve => { done = resolve; });
  return { task, done };
}
function fixture() {
  const outstanding: Array<() => void> = [];
  const channel = {
    clock: () => 10,
    later: (_: number, run: () => void) => { outstanding.push(run); },
    send: vi.fn<() => Promise<{ message: OutboxMessage } | { error: string }>>(),
    state: vi.fn<() => Promise<OutboxMessage | null>>(),
  };
  const render = vi.fn();
  return { channel, render, outbox: new ComposerOutbox(channel, render),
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
    expect(outbox.receipt('a')).toMatchObject({ provider:'codex', status:{ phase:'delivered',id:'m1' } });
    expect(outbox.draft('a')).toBe('continued draft');
    expect(outbox.draft('b')).toBe('another draft');
    expect(clear).not.toHaveBeenCalled();
  });

  it('does not replace a new receipt with a late poll from the preceding message', async () => {
    const { channel, outbox, tick } = fixture();
    const old = waiter<OutboxMessage>();
    channel.send.mockResolvedValueOnce({message:item('old','queued')}).mockResolvedValueOnce({message:item('new','delivered')});
    channel.state.mockReturnValueOnce(old.task);
    await outbox.submit('a','first','claude',vi.fn());
    await tick();
    await outbox.submit('a','second','claude',vi.fn());
    old.done(item('old','failed'));
    await old.task;
    expect(outbox.receipt('a').status).toMatchObject({ id:'new', phase:'delivered' });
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
});
