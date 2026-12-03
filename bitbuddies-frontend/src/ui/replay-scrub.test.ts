import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReplayScrub } from './timelapse-session';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('recording scrub leases', () => {
  it('uses the latest range position and commits a release immediately', () => {
    const timeline = new ReplayScrub(() => Date.now());
    const commits = vi.fn();
    timeline.submit(false, () => commits(1));
    vi.advanceTimersByTime(40);
    timeline.submit(false, () => commits(2));
    timeline.submit(false, () => commits(3));
    expect(commits.mock.calls).toEqual([[1]]);
    vi.advanceTimersByTime(80);
    expect(commits.mock.calls).toEqual([[1], [3]]);
    timeline.submit(false, () => commits(4));
    timeline.submit(true, () => commits(5));
    vi.runAllTimers();
    expect(commits.mock.calls).toEqual([[1], [3], [5]]);
  });

  it('discards the pending seek when the recording switches or closes', () => {
    const timeline = new ReplayScrub(() => Date.now());
    const previous = vi.fn(), next = vi.fn();
    timeline.submit(true, () => {});
    timeline.submit(false, previous);
    timeline.cancel();
    vi.runAllTimers();
    timeline.submit(true, next);
    expect(previous).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledOnce();
  });
});
