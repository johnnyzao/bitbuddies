import type { SoundCategory, SoundKind, SoundSettings } from '../audio/scheduler';
import type { UiPrefs } from './prefs';

type Settings = Pick<UiPrefs, 'sound' | 'sounds'>;
type Gesture = { kind: 'master' } | { kind: 'category'; category: SoundCategory }
  | { kind: 'volume'; percent: string } | { kind: 'volume-commit' };
type SoundEdit = { change?: Partial<Settings>; audition?: SoundKind };

export const categorySample: Readonly<Record<SoundCategory, SoundKind>> = {
  alerts: 'chime', keys: 'keys', elevator: 'elevator', social: 'pingpong',
};

export function soundEdit({ sound, sounds }: Settings, gesture: Gesture): SoundEdit {
  switch (gesture.kind) {
    case 'master':
      return sound ? { change: { sound: false } } : { change: { sound: true }, audition: 'pop' };
    case 'volume':
      return { change: { sounds: { ...sounds, volume: Number(gesture.percent) / 100 } } };
    case 'volume-commit':
      return { audition: 'pop' };
    case 'category': {
      const { category } = gesture;
      const current = sounds[category];
      return {
        change: { sounds: { ...sounds, [category]: !current } },
        audition: current ? undefined : categorySample[category],
      };
    }
  }
}

export function volumeDisplay({ volume }: SoundSettings, active: boolean, slider: string): string {
  return active ? slider : String(Math.round(volume * 100));
}
