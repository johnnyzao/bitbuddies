import { afterEach, expect, it, vi } from 'vitest';
import { ambientAt, DaylightCycle, isNeutral, mixRgb, parseHourParam, sunbeamAt, wrapHour } from './daylight';

afterEach(() => vi.unstubAllGlobals());

const brightness = (channels: readonly number[]) =>
  channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;

it('keeps occupied rooms warmer and brighter than the outdoors, including across midnight', () => {
  const early = ambientAt(-1 / 3600);
  const late = ambientAt(1 / 3600);
  for (const zone of ['inside', 'outside', 'dim'] as const) {
    expect(Math.abs(brightness(early[zone]) - brightness(late[zone]))).toBeLessThan(1);
  }
  expect(early.night).toBe(1);
  expect(isNeutral(early)).toBe(false);
  expect(early.outside[2] - early.outside[0]).toBeGreaterThan(40);
  expect(early.inside[0]).toBeGreaterThan(early.inside[2]);
  expect(brightness(early.inside)).toBeGreaterThan(200);
  expect(brightness(early.inside)).toBeGreaterThan(brightness(early.dim));
  expect(brightness(early.dim)).toBeGreaterThan(brightness(early.outside));
  expect(brightness(ambientAt(1.5).outside)).toBeLessThan(brightness(ambientAt(20.5).outside));
  expect(ambientAt(6.48).warm).toBeGreaterThan(.9);
  expect(ambientAt(6.48).outside[0] - ambientAt(6.48).outside[2]).toBeGreaterThan(60);
  expect(ambientAt(18.01).warm).toBeGreaterThan(.9);
  expect(ambientAt(13).warm).toBe(0);
  expect(ambientAt(23.7).warm).toBe(0);
  expect(sunbeamAt(6.15)!.alpha).toBeLessThan(sunbeamAt(7.1)!.alpha);
});

it.each([
  ['?mock=1&hora=3h', 3], ['?hora=04:09', 4.15], ['?hora=08H23', 8 + 23 / 60],
  ['?hora=25h05', null], ['?hora=-2', null], ['?hora=', null], [null, null], ['', null],
] as const)('handles the clock override %s without partially accepting invalid hours', (query, expected) => {
  const hour = parseHourParam(query);
  if (expected === null) expect(hour).toBeNull();
  else expect(hour).toBeCloseTo(expected);
});

it('rounds each light channel independently and never extrapolates', () => {
  const amber = [180, 95, 35] as const;
  const mist = [37, 110, 228] as const;
  expect(mixRgb(amber, mist, .5)).toEqual([109, 103, 132]);
  expect(mixRgb(amber, mist, -2)).toEqual(amber);
  expect(mixRgb(amber, mist, 1.01)).toEqual(mist);
  expect(wrapHour(Infinity)).toBe(0);
  expect(wrapHour(Number.NaN)).toBe(0);
});

it('holds automatic light between clock samples and animates a new sample', () => {
  const clock = new DaylightCycle();
  const before = new Date(2027, 0, 12, 6, 8);
  const after = new Date(2027, 0, 12, 6, 20);
  const start = 731;
  expect(clock.update(start, 'auto', null, before).hour).toBeCloseTo(6 + 8 / 60);
  expect(clock.update(start + 3_999, 'auto', null, after).hour).toBeCloseTo(6 + 8 / 60);
  expect(clock.update(start + 4_000, 'auto', null, after).hour).toBeCloseTo(6 + 8 / 60);
  expect(clock.update(start + 4_600, 'auto', null, after).hour).toBeCloseTo(6 + 14 / 60);
  expect(clock.update(start + 5_200, 'auto', null, after).hour).toBeCloseTo(6 + 20 / 60);
});

it('animates even with reduced motion and reverses the dusk transition without jumping', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const time = new Date(2027, 0, 12, 9);
  const clock = new DaylightCycle();
  const day = clock.update(399, 'day', null, time);
  clock.update(800, 'night', null, time);
  const dusk = clock.update(1_100, 'night', null, time);
  expect(dusk.phase).toBe('entardecer');
  expect(dusk.hour).toBeGreaterThan(day.hour);
  expect(clock.update(1_100, 'day', null, time)).toEqual(dusk);
  expect(clock.update(1_400, 'day', null, time)).toEqual(day);
  clock.update(1_700, 'night', null, time);
  expect(clock.update(2_900, 'night', null, time).night).toBe(1);
  clock.update(3_200, 'day', null, time);
  expect(clock.update(4_100, 'day', null, time)).toEqual(dusk);
});

it('takes the midnight route between two forced clock readings despite a fixed daylight preference', () => {
  const time = new Date(2027, 0, 12, 9);
  const clock = new DaylightCycle();
  const forced = clock.update(0, 'auto', 23.75, time);
  expect(clock.update(55, 'day', 23.75, time)).toEqual(forced);
  clock.update(320, 'day', .25, time);
  expect(clock.update(920, 'day', .25, time)).toEqual(ambientAt(0));
  expect(clock.update(1_520, 'day', .25, time)).toEqual(ambientAt(.25));
});
