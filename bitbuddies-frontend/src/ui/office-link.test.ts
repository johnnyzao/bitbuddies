import { describe, expect, it, vi } from 'vitest';
import { officeLink, openOfficeLink } from './office-link';

describe('office launch links', () => {
  it('consumes both one-shot keys but preserves Circuit, demo and anchor state', () => {
    const link = officeLink(new URL('http://localhost/office?agent=old&from=circuit&mock=1&delivery=the%2Ffile#room'));
    expect(link).toEqual({ intent: { kind: 'delivery', id: 'the/file' }, remaining: '/office?from=circuit&mock=1#room' });
    expect(officeLink(new URL('http://localhost/?from=circuit'))).toBeUndefined();
  });

  it('schedules a launch at most once if several snapshots arrive together', () => {
    let tick: () => void = () => { throw new Error('not subscribed'); };
    const queue: (() => void)[] = [];
    const off = vi.fn(), go = vi.fn();
    openOfficeLink({ kind: 'agent', id: 'a' }, {
      ready: () => false, awaitSnapshot: run => { tick = run; return off; }, defer: run => queue.push(run), navigate: go,
    });
    tick();
    tick();
    expect(off).toHaveBeenCalledOnce();
    expect(go).not.toHaveBeenCalled();
    expect(queue).toHaveLength(1);
    queue[0]();
    expect(go).toHaveBeenCalledWith({ kind: 'agent', id: 'a' });
  });
});
