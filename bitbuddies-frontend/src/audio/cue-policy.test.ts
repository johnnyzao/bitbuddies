import { expect, it } from 'vitest';
import { DEFAULT_SOUND_SETTINGS, SoundScheduler, masterGain, sanitizeSoundSettings, type SoundKind } from './scheduler';

it.each([
  ['keys', 'keys'], ['chime', 'alerts'], ['pop', 'alerts'], ['elevator', 'elevator'],
  ['arcade', 'social'], ['table', 'social'], ['pingpong', 'social'],
] as const)('starts silent and honors the category for %s', (cue, category) => {
  const controller = new SoundScheduler();
  expect(controller.decide(cue, 1_000)).toBeNull();
  controller.configure(true, { ...DEFAULT_SOUND_SETTINGS, [category]: false });
  expect(controller.decide(cue, 1_000)).toBeNull();
  controller.configure(true, { ...DEFAULT_SOUND_SETTINGS, volume: .5 });
  expect(controller.decide(cue, 1_000, { gain: .5 })).toBe(.125);
});

it.each([
  ['pop', 'chime', 1_200], ['pingpong', 'table', 200], ['keys', 'keys', 600],
  ['elevator', 'elevator', 1_500], ['arcade', 'arcade', 450],
] as const)('shares the cooldown between %s and %s', (first, next, gap) => {
  const controller = new SoundScheduler();
  controller.configure(true, DEFAULT_SOUND_SETTINGS);
  const start = 1_999;
  expect(controller.decide(first, start)).not.toBeNull();
  expect(controller.decide(next, start + gap - 1)).toBeNull();
  expect(controller.decide(next, start + gap)).not.toBeNull();
});

it('does not count rejected or muted cues, and admits the attention bell while hidden', () => {
  const controller = new SoundScheduler();
  controller.configure(true, DEFAULT_SOUND_SETTINGS);
  for (const [cue, time] of [['table', 0], ['keys', 0], ['arcade', 0], ['elevator', 0],
    ['pingpong', 210], ['table', 420], ['arcade', 460]] as [SoundKind, number][]) {
    expect(controller.decide(cue, time)).not.toBeNull();
  }
  expect(controller.decide('pingpong', 630)).toBeNull();
  expect(controller.decide('chime', 630, { hidden: true })).not.toBeNull();
  expect(controller.decide('keys', 1_000, { hidden: true })).toBeNull();
  expect(controller.decide('keys', 1_000, { gain: 0 })).toBeNull();
  expect(controller.decide('keys', 1_000)).not.toBeNull();
});

it('clamps the volume, discards corrupt preferences, and converts volume to gain', () => {
  expect(sanitizeSoundSettings({ volume: -4, alerts: false, keys: 'no', social: false })).toEqual({
    ...DEFAULT_SOUND_SETTINGS, volume: 0, alerts: false, social: false,
  });
  expect(sanitizeSoundSettings({ volume: 17 }).volume).toBe(1);
  expect(sanitizeSoundSettings({ volume: Infinity })).toEqual(DEFAULT_SOUND_SETTINGS);
  expect([-1, 0, .5, 1, 2].map(masterGain)).toEqual([0, 0, .25, 1, 1]);
});
