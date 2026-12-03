import { describe, expect, it } from 'vitest';
import { seasonalThemeFor } from './api';
import {
  ambientAt, DAYLIGHT_TRANSITION_MS, DaylightCycle, daylightModeOf, effectiveHour,
  FIXED_DAY_HOUR, FIXED_NIGHT_HOUR, isNeutral, parseHourParam, phaseOf, sunbeamAt, wrapHour,
} from './render/daylight';

describe('office calendar', () => {
  it.each([
    [9, 30, 'none'], [10, 1, 'halloween'], [10, 31, 'halloween'], [11, 1, 'christmas'],
    [12, 26, 'christmas'], [12, 27, 'none'], [1, 1, 'none'],
  ])('selects the local calendar theme for %s/%s', (month, day, expected) => {
    const date = new Date(2026, month - 1, day, 12);
    expect(seasonalThemeFor(undefined, date)).toBe(expected);
    expect(seasonalThemeFor('auto', date)).toBe(expected);
    for (const fixed of ['christmas', 'halloween', 'none'] as const) expect(seasonalThemeFor(fixed, date)).toBe(fixed);
  });
});

describe('office lighting', () => {
  it.each([
    [0, 'madrugada'], [4.99, 'madrugada'], [5, 'amanhecer'], [7, 'dia'], [17, 'entardecer'], [19, 'noite'],
  ])('selects the appropriate phase at %sh across day boundaries', (hour, expected) => {
    for (const difference of [-48, -24, 0, 24, 48]) {
      expect(wrapHour(hour + difference)).toBeCloseTo(hour);
      expect(phaseOf(hour + difference)).toBe(expected);
    }
  });

  it('keeps sunlight neutral at noon and transitions gradually across both halves of the day', () => {
    expect(isNeutral(ambientAt(12))).toBe(true);
    expect(ambientAt(1).outside[2]).toBeGreaterThan(ambientAt(1).outside[0]);
    expect(ambientAt(18).outside[0]).toBeGreaterThan(ambientAt(18).outside[2]);
    for (let minute = 4 * 60; minute < 20 * 60; minute++) {
      const before = ambientAt(minute / 60), after = ambientAt((minute + 1) / 60);
      expect(Math.abs(after.night - before.night)).toBeLessThan(.03);
      if (minute < 8 * 60) expect(after.night).toBeLessThanOrEqual(before.night);
      if (minute >= 16 * 60 + 15) expect(after.night).toBeGreaterThanOrEqual(before.night);
    }
  });

  it('projects no rays overnight and mirrors the morning and afternoon direction', () => {
    expect(sunbeamAt(5)).toBeNull();
    expect(sunbeamAt(21)).toBeNull();
    const morning = sunbeamAt(7.5)!, midday = sunbeamAt(12)!, evening = sunbeamAt(17)!;
    expect(morning.skew).toBeLessThan(0);
    expect(evening.skew).toBeGreaterThan(0);
    expect(midday.len).toBeLessThan(Math.min(morning.len, evening.len));
    expect(midday.alpha).toBeLessThan(Math.min(morning.alpha, evening.alpha));
  });

  it.each([
    ['?hora=9', 9], ['?hora=06h45', 6.75], ['?hora=19%3A15', 19.25], ['?hora=24%3A00', 0],
    ['?hour=3', null], ['?hora=4hello', null], ['?hora=8%3A4', null], ['?hora=3h60', null], ['?hora=24h10', null],
  ])('interprets the debug override %s as %s', (query, expected) => {
    expect(parseHourParam(query)).toBe(expected);
  });

  it('preserves the clock preference precedence and animates a forced day/night change', () => {
    const wall = new Date(2026, 5, 13, 6, 24, 0);
    expect(effectiveHour('auto', null, wall)).toBeCloseTo(6.4);
    expect(effectiveHour('night', 27.5, wall)).toBe(3.5);
    expect(daylightModeOf({ dayNight: false })).toBe('day');
    expect(daylightModeOf({ dayNight: true })).toBe('auto');
    expect(daylightModeOf({ dayNight: false, daylight: 'night' })).toBe('night');
    const cycle = new DaylightCycle();
    expect(cycle.update(0, 'day', null, wall).hour).toBe(FIXED_DAY_HOUR);
    cycle.update(10, 'night', null, wall);
    const middle = cycle.update(10 + DAYLIGHT_TRANSITION_MS / 2, 'night', null, wall);
    expect(middle.phase).toBe('entardecer');
    expect(cycle.update(10 + DAYLIGHT_TRANSITION_MS, 'night', null, wall).hour).toBe(FIXED_NIGHT_HOUR);
  });
});
