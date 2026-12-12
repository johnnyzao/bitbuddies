import { describe, expect, it } from 'vitest';
import type { OfficeSnapshot } from '../../../shared/types';
import { DEFAULT_SOUND_SETTINGS, SOUND_CATEGORIES } from '../audio/scheduler';
import { emptyOverlayReading, offlineCopy, splashReading } from './office-overlay-content';
import { categorySample, soundEdit, volumeDisplay } from './sound-settings-model';

describe('office sound gestures', () => {
  const sounds = { ...DEFAULT_SOUND_SETTINGS, volume: 0.37 };
  const prefs = { sound: true, sounds };

  it('auditions once on enable or slider release, not while dragging', () => {
    expect(soundEdit(prefs, { kind: 'master' })).toEqual({ change: { sound: false } });
    expect(soundEdit({ ...prefs, sound: false }, { kind: 'master' })).toEqual({ change: { sound: true }, audition: 'pop' });
    const drag = soundEdit(prefs, { kind: 'volume', percent: '45' });
    expect(drag).toEqual({ change: { sounds: { ...sounds, volume: 0.45 } } });
    expect(sounds.volume).toBe(0.37);
    expect(soundEdit(prefs, { kind: 'volume-commit' })).toEqual({ audition: 'pop' });
    expect(volumeDisplay(sounds, true, '45')).toBe('45');
    expect(volumeDisplay(sounds, false, '45')).toBe('37');
  });

  it.each(SOUND_CATEGORIES)('toggles only the %s channel and samples when enabling it', category => {
    expect(soundEdit(prefs, { kind: 'category', category })).toMatchObject({
      change: { sounds: { ...sounds, [category]: false } }, audition: undefined,
    });
    expect(soundEdit({ ...prefs, sounds: { ...sounds, [category]: false } }, { kind: 'category', category })).toEqual({
      change: { sounds }, audition: categorySample[category],
    });
  });
});

describe('office status layers', () => {
  const snapshot = { agents: [], accounts: [], rooms: [] } as unknown as OfficeSnapshot;
  const empty = { snapshot, connection: 'open', replaying: false, mock: false } as const;

  it('reads an empty office only in live or demo, with no second link from demo', () => {
    const ownOffice = emptyOverlayReading(empty);
    const demo = emptyOverlayReading({ ...empty, connection: 'mock', mock: true });
    expect(ownOffice).toMatchObject({ linkToDemo: true });
    expect(demo?.linkToDemo).toBe(false);
    expect(demo?.hint).not.toEqual(ownOffice?.hint);
    const inaccessible = { ...snapshot, meta: { sources: [{ ok: false }] } } as OfficeSnapshot;
    expect(emptyOverlayReading({ ...empty, snapshot: inaccessible })?.hint).not.toEqual(ownOffice?.hint);
    expect(emptyOverlayReading({ ...empty, connection: 'closed' })).toBeNull();
    expect(emptyOverlayReading({ ...empty, replaying: true })).toBeNull();
    expect(emptyOverlayReading({ ...empty, snapshot: null })).toBeNull();
  });

  it('presents startup and later disconnection differently', () => {
    const unloaded = { connection: 'connecting', snapshot: null } as const;
    expect(splashReading(unloaded, 0)).toEqual({ finished: false, warning: false, text: 'Connecting to the office…' });
    expect(splashReading({ ...unloaded, connection: 'closed' }, 250)).toMatchObject({ warning: true, text: expect.stringMatching(/Retrying/) });
    expect(splashReading(unloaded, 8_000)).toMatchObject({ warning: true, text: expect.stringMatching(/keep trying/) });
    expect(splashReading({ connection: 'closed', snapshot }, 9_000)).toEqual({ finished: true, warning: false, text: 'Connected' });
    expect(offlineCopy({ kind: 'warning', wakeIn: 1000, cachedOffice: true, retryIn: 5 })).toEqual({
      explanation: 'BitBuddies has been disconnected for a while. The office shows the last known state.',
      action: ' Retrying in 5 s.',
    });
    expect(offlineCopy({ kind: 'warning', wakeIn: 1000, cachedOffice: false, retryIn: null }).action).toBe(' Trying to reconnect…');
  });
});
