// Admission policy for sound cues. Voice definitions are independent of this clock.
import type { SoundCueKind } from '../world/api';

export type SoundCategory = 'alerts' | 'keys' | 'elevator' | 'social';
export type SoundKind = 'chime' | 'pop' | SoundCueKind;

export const SOUND_CATEGORIES: readonly SoundCategory[] = ['alerts', 'keys', 'elevator', 'social'];

export const CATEGORY_OF: Readonly<Record<SoundKind, SoundCategory>> = {
  chime: 'alerts',
  pop: 'alerts',
  keys: 'keys',
  elevator: 'elevator',
  pingpong: 'social',
  table: 'social',
  arcade: 'social',
};

/** Cooldown per cue, measured against the last sound on its shared channel. */
export const MIN_GAP_MS: Readonly<Record<SoundKind, number>> = {
  chime: 1_200,
  pop: 1_200,
  keys: 600,
  elevator: 1_500,
  pingpong: 200,
  table: 200,
  arcade: 450,
};

const channelFor = (kind: SoundKind): SoundKind => kind === 'pop' ? 'chime' : kind === 'table' ? 'pingpong' : kind;

/** Busy-room sound limit. The request chime is exempt from the rolling count. */
export const MAX_PER_SECOND = 7;

export interface SoundSettings {
  /** User volume from zero to one. */
  volume: number;
  alerts: boolean;
  keys: boolean;
  elevator: boolean;
  social: boolean;
}

export const DEFAULT_SOUND_SETTINGS: SoundSettings = { volume: 0.6, alerts: true, keys: true, elevator: true, social: true };

/** Load each audio preference independently, retaining the default for an invalid value. */
export function sanitizeSoundSettings(raw: unknown): SoundSettings {
  const settings = { ...DEFAULT_SOUND_SETTINGS };
  if (raw === null || typeof raw !== 'object') return settings;
  const values = raw as Record<string, unknown>;
  const level = values.volume;
  if (typeof level === 'number' && Number.isFinite(level)) settings.volume = Math.min(1, Math.max(0, level));
  for (const channel of SOUND_CATEGORIES) {
    const value = values[channel];
    if (typeof value === 'boolean') settings[channel] = value;
  }
  return settings;
}

/** Master volume curve: the slider is perceptually linear. */
export function masterGain(volume: number): number {
  const v = Math.min(1, Math.max(0, volume));
  return v * v;
}

/** Record only voices that were admitted. Expiring the window never clears a channel cooldown. */
class CueLedger {
  private readonly lastByChannel: Partial<Record<SoundKind, number>> = {};
  private stamps: number[] = [];

  cooling(kind: SoundKind, now: number): boolean {
    const last = this.lastByChannel[channelFor(kind)];
    return last !== undefined && now - last < MIN_GAP_MS[kind];
  }

  slotsUsed(now: number): number {
    const first = this.stamps.findIndex(at => !(now - at >= 1_000));
    if (first < 0) this.stamps = [];
    else if (first > 0) this.stamps = this.stamps.slice(first);
    return this.stamps.length;
  }

  accept(kind: SoundKind, now: number): void {
    this.lastByChannel[channelFor(kind)] = now;
    this.stamps.push(now);
  }
}

export class SoundScheduler {
  private activeSettings: SoundSettings | null = null;
  private readonly ledger = new CueLedger();

  configure(enabled: boolean, settings: SoundSettings): void {
    this.activeSettings = enabled ? settings : null;
  }

  allowed(kind: SoundKind): boolean {
    const settings = this.activeSettings;
    return !!settings && settings.volume > 0 && settings[CATEGORY_OF[kind]];
  }

  /** Return the effective gain if the cue is admitted. Only the attention chime can play out of sight. */
  decide(kind: SoundKind, now: number, opts: { hidden?: boolean; gain?: number } = {}): number | null {
    const settings = this.activeSettings;
    if (!settings || !this.allowed(kind) || (opts.hidden && kind !== 'chime')) return null;
    if (this.ledger.cooling(kind, now)) return null;
    const used = this.ledger.slotsUsed(now);
    if (used >= MAX_PER_SECOND && kind !== 'chime') return null;
    const gain = masterGain(settings.volume) * Math.min(1, Math.max(0, opts.gain ?? 1));
    if (gain <= 0.0005) return null;
    this.ledger.accept(kind, now);
    return gain;
  }
}
