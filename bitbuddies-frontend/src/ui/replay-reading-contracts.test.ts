import { expect, it } from 'vitest';
import { dayLabel, replayTimeLabel } from './replay-readout';
import { hourTicks } from './replay-track';
import { TIMELAPSE_ICONS } from './timelapse';

it('keeps the replay launcher legible on the native menu grid and labels dates relative to local midnight', () => {
  const icon = TIMELAPSE_ICONS.timelapse;
  expect(icon).toContain('viewBox="0 0 16 16"');
  expect(icon).toMatch(/width="16".*height="16"/);
  expect(icon).toContain('fill="currentColor"');
  const today = '2026-07-01';
  expect(dayLabel(today, today)).toBe('Today');
  expect(dayLabel('2026-06-30', today)).toBe('Yesterday');
  expect(dayLabel('2026-06-28', today)).toMatch(/Jun 28/i);
  const local = new Date(2026, 6, 1, 21, 6, 54).getTime();
  expect(replayTimeLabel(local)).toBe('21:06');
});

it('keeps only whole civil hours and thins the ruler for a day-length selection', () => {
  const time = (h: number, m = 0) => new Date(2026, 6, 1, h, m).getTime();
  expect(hourTicks(time(13, 36), time(16, 20))).toEqual([14, 15, 16].map(hour => time(hour)));
  expect(hourTicks(time(8, 8), time(8, 57))).toEqual([]);
  const marks = hourTicks(time(1, 28), time(23, 4));
  expect(marks).toEqual([4, 8, 12, 16, 20].map(hour => time(hour)));
});
