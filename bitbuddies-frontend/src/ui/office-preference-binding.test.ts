import { describe, expect, it, vi } from 'vitest';
import { connectOfficePreferences, DEFAULT_PREFS, PREFS_KEY } from './prefs';

describe('office preference binding', () => {
  it('initializes the world without a preference write and applies changes before invalidating', () => {
    const calls: string[] = [];
    const backing = new Map([[PREFS_KEY, JSON.stringify({ daylight: 'night', feedOpen: false })]]);
    const storage = {
      getItem: (key: string) => backing.get(key) ?? null,
      setItem(key: string, value: string) { calls.push('save'); backing.set(key, value); },
    };
    const world = vi.fn(() => { calls.push('world'); });
    const prefs = connectOfficePreferences(storage, world, () => { calls.push('invalidate'); });
    expect(prefs.read()).toMatchObject({ daylight: 'night', feedOpen: false });
    expect(calls).toEqual([]);
    prefs.start();
    expect(calls).toEqual(['world']);
    expect(world).toHaveBeenLastCalledWith(expect.objectContaining({ daylight: 'night', dayNight: true }));
    prefs.change({ daylight: 'day', showNames: false });
    expect(calls).toEqual(['world', 'save', 'world', 'invalidate']);
    expect(JSON.parse(backing.get(PREFS_KEY)!)).toMatchObject({ daylight: 'day', showNames: false, feedOpen: false });
    expect(world).toHaveBeenLastCalledWith(expect.objectContaining({ daylight: 'day', dayNight: false, showNames: false }));
  });

  it('keeps ephemeral preferences usable without storage', () => {
    const world = vi.fn();
    const prefs = connectOfficePreferences(null, world, vi.fn());
    const snapshot = prefs.read();
    expect(snapshot).toEqual(DEFAULT_PREFS);
    prefs.change({ theme: 'none' });
    expect(prefs.read()).not.toBe(snapshot);
    expect(snapshot.theme).toBe('auto');
    expect(world).toHaveBeenCalledWith(expect.objectContaining({ theme: 'none' }));
  });

  it('ignores obsolete keys and never adopts another application’s settings', () => {
    const foreign = 'example-editor:prefs';
    const unrelated = '{"showNames":false}';
    const cache = new Map([[foreign, unrelated]]);
    const storage = {
      getItem: (key: string) => cache.get(key) ?? null,
      setItem: (key: string, value: string) => { cache.set(key, value); },
    };
    expect(connectOfficePreferences(storage, vi.fn(), vi.fn()).read()).toEqual(DEFAULT_PREFS);
    cache.set(PREFS_KEY, JSON.stringify({
      animateTrafficWithReducedMotion: false, worldVisitNotify: true, selectionMotion: 'still',
      daylight: 'night', liveliness: 'lively', showNames: false, dayNight: false,
    }));
    const scene = vi.fn();
    const settings = connectOfficePreferences(storage, scene, vi.fn());
    settings.change({ sound: true });
    expect(cache.get(foreign)).toBe(unrelated);
    expect(JSON.parse(cache.get(PREFS_KEY)!)).toEqual({
      ...DEFAULT_PREFS, showNames: false, sound: true, daylight: 'night', liveliness: 'lively',
    });
    expect(scene).toHaveBeenLastCalledWith({
      showNames: false, bubbles: DEFAULT_PREFS.bubbles, liveliness: 'lively', dayNight: true,
      daylight: 'night', theme: 'auto',
    });
  });

  it.each(['auto', 'none', 'christmas', 'halloween'] as const)('restores a %s theme alongside bounded audio settings', theme => {
    const replay = JSON.stringify({ theme, sound: true, sounds: { volume: 9, keys: false, social: 'invalid' } });
    const settings = connectOfficePreferences({ getItem: () => replay, setItem: vi.fn() }, vi.fn(), vi.fn());
    expect(DEFAULT_PREFS.sound).toBe(false);
    expect(settings.read()).toMatchObject({
      theme, sound: true, sounds: { volume: 1, keys: false, social: DEFAULT_PREFS.sounds.social },
    });
    const readQuiet = { getItem: () => '{"sounds":{"volume":-50}}', setItem: vi.fn() };
    expect(connectOfficePreferences(readQuiet, vi.fn(), vi.fn()).read().sounds.volume).toBe(0);
    const malformed = { getItem: () => '{"sounds":true,"daylight":"later","liveliness":3,"sound":"on"}', setItem: vi.fn() };
    expect(connectOfficePreferences(malformed, vi.fn(), vi.fn()).read()).toEqual(DEFAULT_PREFS);
  });
});
