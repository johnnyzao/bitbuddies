import { describe, expect, it } from 'vitest';
import { contextLevel, contextShare } from './chat-context-level';

describe('context level', () => {
  it('follows the share of the window and stays unknown without a limit', () => {
    expect(contextLevel({ used: 30_000, limit: 200_000, measuredAt: 1 })).toBe('ok');
    expect(contextLevel({ used: 150_000, limit: 200_000, measuredAt: 1 })).toBe('near');
    expect(contextLevel({ used: 190_000, limit: 200_000, measuredAt: 1 })).toBe('over');
    expect(contextLevel({ used: 58_000, measuredAt: 1 })).toBe('unknown');
    expect(contextLevel(undefined)).toBe('unknown');
    expect(contextShare({ used: 500_000, limit: 400_000, measuredAt: 1 })).toBe(1);
    expect(contextShare({ lastCompaction: { at: 2 }, limit: 400_000, measuredAt: 2 })).toBeUndefined();
  });
});
