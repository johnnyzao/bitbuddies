import { afterEach, describe, expect, it, vi } from 'vitest';
import { TerminalConfirmation } from './terminal-confirmation';

afterEach(() => vi.useRealTimers());

describe('destructive terminal controls', () => {
  it('accepts only a repeated action within its deadline', () => {
    vi.useFakeTimers();
    const refresh = vi.fn();
    const confirmation = new TerminalConfirmation<string>(3000, refresh);
    expect(confirmation.accept('stop')).toBe(false);
    expect(confirmation.accept('takeover')).toBe(false);
    expect(confirmation.isArmed('stop')).toBe(false);
    vi.advanceTimersByTime(2999);
    expect(confirmation.accept('takeover')).toBe(true);
    vi.advanceTimersByTime(100);
    expect(refresh).toHaveBeenCalledTimes(2);
    expect(confirmation.accept('takeover')).toBe(false);
    vi.advanceTimersByTime(3000);
    expect(confirmation.isArmed('takeover')).toBe(false);
    expect(confirmation.accept('takeover')).toBe(false);
  });
});
