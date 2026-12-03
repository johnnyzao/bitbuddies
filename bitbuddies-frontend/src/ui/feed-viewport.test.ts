import { describe, expect, it } from 'vitest';
import { FeedViewport } from './feed-viewport';

describe('following activity on the tape', () => {
  it('does not jump away from older rows when the pointer leaves', () => {
    const viewport = new FeedViewport();
    viewport.pointer(true);
    viewport.measure({ scrollTop: 1, scrollHeight: 450, clientHeight: 150 });
    viewport.pointer(false);
    expect(viewport.acceptsEntries(true)).toBe(false);
    viewport.measure({ scrollTop: 276, scrollHeight: 450, clientHeight: 150 });
    expect(viewport.acceptsEntries(true)).toBe(true);
  });

  it('keeps new activity available to a collapsed tape even while held', () => {
    const viewport = new FeedViewport();
    viewport.pointer(true);
    expect(viewport.held).toBe(true);
    expect(viewport.acceptsEntries(false)).toBe(true);
    viewport.followTail();
    expect(viewport.acceptsEntries(true)).toBe(true);
  });
});
