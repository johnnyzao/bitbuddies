import { expect, it } from 'vitest';
import { DEFAULT_SOUND_SETTINGS, SoundScheduler } from './scheduler';

it('mutes an enabled soundboard when disabled and does not queue a sound for a muted or hidden cue', () => {
  const scheduler = new SoundScheduler();
  scheduler.configure(true, { ...DEFAULT_SOUND_SETTINGS, volume: 1 });
  expect(scheduler.decide('elevator', 20_000, { gain: 4 })).toBe(1);
  scheduler.configure(false, DEFAULT_SOUND_SETTINGS);
  expect(scheduler.decide('chime', 24_000)).toBeNull();
  scheduler.configure(true, { ...DEFAULT_SOUND_SETTINGS, volume: 0 });
  expect(scheduler.decide('chime', 24_000)).toBeNull();
  scheduler.configure(true, DEFAULT_SOUND_SETTINGS);
  expect(scheduler.decide('pop', 24_000, { hidden: true })).toBeNull();
  expect(scheduler.decide('keys', 24_000, { hidden: true })).toBeNull();
  expect(scheduler.decide('pop', 24_001)).toBeGreaterThan(0);
});
