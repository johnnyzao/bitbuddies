import { describe, expect, it } from 'vitest';
import { timeBreakdown } from './daystats-comparison';

const time = { waiting: 120_000, working: 180_000, idle: 0, shell: 60_000 };

describe('day comparison breakdown', () => {
  it('totals only visible slots and excludes empty status rows', () => {
    expect(timeBreakdown(time, new Set(['idle', 'shell', 'waiting']))).toEqual([
      { status: 'waiting', label: 'Waiting on you', value: '2 min' },
      { status: 'shell', label: 'Waiting on shell', value: '1 min' },
      { label: 'Total', value: '3 min' },
    ]);
  });

  it('distinguishes a completed empty period from a future one', () => {
    expect(timeBreakdown(time, new Set(['idle']))).toEqual([{ label: 'Total', value: '0 s' }]);
    expect(timeBreakdown(time, new Set(['idle']), true)).toEqual([]);
  });
});
