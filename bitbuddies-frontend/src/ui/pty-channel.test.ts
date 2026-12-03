import { describe, expect, it, vi } from 'vitest';
import { PtyChannel } from './pty-channel';

const microtasks = async () => { for (let i = 0; i < 10; i++) await Promise.resolve(); };

describe('PTY connection commands', () => {
  it('coalesces and orders input within one session without borrowing text from another', async () => {
    let finish!: () => void;
    const hold = new Promise<void>(resolve => { finish = resolve; });
    const sent: [string, string][] = [];
    const transport = {
      input: async (id: string, text: string) => {
        sent.push([id, text]);
        if (text === 'one line') await hold;
      },
      resize: vi.fn(),
    };
    const release = vi.fn();
    const old = new PtyChannel('first', transport, release);
    old.write('one');
    old.write(' line');
    await microtasks();
    old.write('original');
    old.leave();
    old.write('ignored');
    const next = new PtyChannel('second', transport);
    next.write('only second');
    await microtasks();
    expect(sent).toEqual([['first', 'one line'], ['second', 'only second']]);
    expect(release).not.toHaveBeenCalled();
    expect(old.reopen()).toBe(true);
    old.write(' after reopening');
    finish();
    await microtasks();
    expect(sent).toEqual([['first', 'one line'], ['second', 'only second'], ['first', 'original after reopening']]);
    old.leave();
    expect(release).toHaveBeenCalledWith(old);
  });

  it('does not send a size from a detached connection or more text to a session that exited', async () => {
    vi.useFakeTimers();
    try {
      const input = vi.fn(async () => {}), resize = vi.fn(async () => {});
      const previous = new PtyChannel('A', { input, resize });
      previous.fit(100, 25);
      previous.leave();
      const channel = new PtyChannel('B', { input, resize });
      channel.fit(89, 40);
      channel.fit(90, 50);
      await vi.advanceTimersByTimeAsync(121);
      expect(resize.mock.calls).toEqual([['B', 90, 50]]);
      channel.write('not sent');
      channel.exit();
      channel.fit(60, 10);
      await vi.runAllTimersAsync();
      expect(channel.reopen()).toBe(false);
      expect(resize).toHaveBeenCalledTimes(1);
      expect(input).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
