import { describe, expect, it, vi } from 'vitest';
import type { DayStatsResponse, StatsDaysResponse } from '../../../shared/daystats';
import { DayStatsSession, type DaySource } from './daystats-session';

const first = '2026-10-19';
const second = '2026-10-20';
const calendar: StatsDaysResponse = { today: second, tz: 'UTC', days: [second, first], demoDays: [second], demoAvailable: true };
const report = (date: string, source: DayStatsResponse['source'] = 'real'): DayStatsResponse =>
  ({ source, demoAvailable: true, today: second, stats: { day: date } }) as DayStatsResponse;

describe('day reports', () => {
  it('uses the available calendar for the selected source', async () => {
    const source: DaySource = { days: vi.fn(async () => calendar), day: vi.fn(async (date, _, mode) => report(date, mode)) };
    const session = new DayStatsSession(source, 'UTC', { open: () => false, change: () => {} });
    await session.browse(first);
    expect(session.report?.stats.day).toBe(first);
    await session.switchTo('demo');
    expect(source.day).toHaveBeenLastCalledWith(second, 'UTC', 'demo', expect.any(AbortSignal));
    expect(session.report?.source).toBe('demo');
  });

  it('does not replace a newer report when a superseded request resolves', async () => {
    let respond!: (report: DayStatsResponse) => void;
    const day = vi.fn<DaySource['day']>()
      .mockImplementationOnce(() => new Promise(resolve => { respond = resolve; }))
      .mockImplementationOnce(async date => report(date));
    const session = new DayStatsSession({ days: async () => calendar, day }, 'UTC', { open: () => false, change: () => {} });
    const pending = session.refresh(true);
    await Promise.resolve();
    const stale = day.mock.calls[0][3];
    await session.browse(first);
    expect(stale?.aborted).toBe(true);
    respond(report(second));
    await pending;
    expect(session.report?.stats.day).toBe(first);
  });
});
