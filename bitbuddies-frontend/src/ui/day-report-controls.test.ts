import { describe, expect, it } from 'vitest';
import type { DayStatsResponse, StatsDaysResponse } from '../../../shared/daystats';
import { reportDays } from './day-report-controls';

const calendar: StatsDaysResponse = {
  today: '2026-12-03', tz: 'UTC', demoAvailable: true,
  days: ['2026-12-03', '2026-12-02'],
  demoDays: ['2026-12-03', '2026-11-30'],
};
const report = { today: calendar.today, stats: { day: '2026-12-02' }, source: 'real' } as DayStatsResponse;

describe('day menu availability', () => {
  it('chooses the calendar of the loaded report and retains the current day even if it is absent', () => {
    expect(reportDays(report, calendar)).toEqual(calendar.days);
    expect(reportDays({ ...report, source: 'demo' }, calendar)).toEqual(['2026-12-02', ...calendar.demoDays!]);
    expect(reportDays(report)).toEqual(['2026-12-02', calendar.today]);
  });
});
