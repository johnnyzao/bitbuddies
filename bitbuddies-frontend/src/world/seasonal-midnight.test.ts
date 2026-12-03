import { expect, it } from 'vitest';
import { seasonalThemeFor } from './api';

it.each([
  [9, 1, 'none', 'halloween'], [10, 1, 'halloween', 'christmas'], [11, 27, 'christmas', 'none'],
] as const)('switches the seasonal world at local midnight entering month %s day %s', (month, day, previous, next) => {
  const opens = new Date(2028, month, day, 0, 0, 0, 0);
  const closes = new Date(opens.getTime() - 1);
  expect(seasonalThemeFor(undefined, closes)).toBe(previous);
  expect(seasonalThemeFor('auto', opens)).toBe(next);
  for (const setting of ['none', 'christmas', 'halloween'] as const) {
    expect(seasonalThemeFor(setting, closes)).toBe(setting);
    expect(seasonalThemeFor(setting, opens)).toBe(setting);
  }
});
