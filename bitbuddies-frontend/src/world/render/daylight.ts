// dia/noite cycle (pure): day stage, light level and multiplication colors of the outside and the outside
// interiors by local time, effective time (preference, ?hour= URL) and parameter reading.
// The drawing (light map, halos) is in lighting.ts.
import type { DaylightMode } from '../api';
import {
  clockHour as wrapHour, daylightOverride as parseHourParam, lightPhase as phaseOf,
  mixLight as mixRgb, NO_TINT as WHITE, readOfficeLight as ambientAt, windowRay as sunbeamAt,
} from './office-light-timeline';

export { ambientAt, mixRgb, parseHourParam, phaseOf, sunbeamAt, WHITE, wrapHour };

export type { DaylightMode };
export type DayPhase = 'madrugada' | 'amanhecer' | 'dia' | 'entardecer' | 'noite';

export type Rgb = readonly [number, number, number];

export interface Ambient {
  hour: number;
  phase: DayPhase;
  /** 0 = full day, 1 = closed night. */
  night: number;
  /** 0 .. 1: amanhecer/entardecer. hot tone strength */
  warm: number;
  /** Multiplication on the outside area (gramado, street, gardens). */
  outside: Rgb;
  /** Multiplication on lit interiors (rooms with people, corridor, reception). */
  inside: Rgb;
  /** Multiplication over empty common areas at night (watchlight). */
  dim: Rgb;
}

/** Time used when the cycle is fixed on "always day" / "always night". */
export const FIXED_DAY_HOUR = 13.5;
export const FIXED_NIGHT_HOUR = 22.5;
export const DAYLIGHT_TRANSITION_MS = 1_200;
const RECALC_MS = 4_000;


/** The transition seen in the previous reserve most of the time at dusk. */
const FROM = [0, 0.08, 0.92, 1];
const HOURS = [FIXED_DAY_HOUR, 16.25, 20, FIXED_NIGHT_HOUR];

function interpolate(value: number, from: readonly number[], to: readonly number[]): number {
  const i = value <= from[1] ? 0 : value <= from[2] ? 1 : 2;
  const t = (value - from[i]) / (from[i + 1] - from[i]);
  return to[i] + (to[i + 1] - to[i]) * t;
}

export class DaylightCycle {
  private mode: DaylightMode | undefined;
  private override: number | null = null;
  private calculatedAt = -Infinity;
  private target = ambientAt(12);
  private transition?: (now: number) => Ambient;

  update(now: number, mode: DaylightMode, override: number | null, date: Date): Ambient {
    const changed = this.mode !== mode || this.override !== override;
    if (changed || (mode === 'auto' && override === null && now - this.calculatedAt >= RECALC_MS)) {
      const current = this.transition?.(now) ?? this.target;
      const first = this.mode === undefined;
      const target = ambientAt(effectiveHour(mode, override, date));
      this.mode = mode;
      this.override = override;
      this.calculatedAt = now;
      this.target = target;
      if (first || current.hour === target.hour) this.transition = undefined;
      else this.transition = this.tween(current.hour, target, now, changed);
    }
    const ambient = this.transition?.(now) ?? this.target;
    if (ambient === this.target) this.transition = undefined;
    return ambient;
  }

  private tween(hour: number, target: Ambient, start: number, changed: boolean): (now: number) => Ambient {
    const useDusk = changed && [hour, target.hour].every((h) => h >= FIXED_DAY_HOUR && h <= FIXED_NIGHT_HOUR);
    const from = useDusk ? interpolate(hour, HOURS, FROM) : hour;
    const distance = useDusk ? interpolate(target.hour, HOURS, FROM) - from : ((target.hour - hour + 36) % 24) - 12;
    const duration = useDusk ? DAYLIGHT_TRANSITION_MS * Math.abs(distance) : DAYLIGHT_TRANSITION_MS;
    return (now) => {
      if (now >= start + duration) return target;
      const value = from + (distance * Math.max(0, now - start)) / duration;
      return ambientAt(useDusk ? interpolate(value, FROM, HOURS) : value);
    };
  }
}

/** Neutral environment (full day): multiplying by it does not change anything. */
export function isNeutral(a: Ambient): boolean {
  return a.night < .005 && Math.min(...a.outside, a.inside[2]) >= 254;
}

const fixedHours: Record<Exclude<DaylightMode, 'auto'>, number> = { day: FIXED_DAY_HOUR, night: FIXED_NIGHT_HOUR };

/** URL and debug controls can override both a fixed preference and the recorded wall clock. */
export function effectiveHour(mode: DaylightMode, override: number | null, date: Date): number {
  if (typeof override === 'number' && Number.isFinite(override)) return wrapHour(override);
  const fixed = fixedHours[mode as keyof typeof fixedHours];
  if (typeof fixed === 'number') return fixed;
  return date.getHours() + date.getMinutes() / 60 + date.getSeconds() / 3600;
}

/** Cycle mode from the world options (`dayNight` is the old switch, still accepted). */
export function daylightModeOf({ daylight, dayNight }: { daylight?: DaylightMode; dayNight: boolean }): DaylightMode {
  const known = daylight === 'auto' || Object.hasOwn(fixedHours, daylight ?? '');
  return daylight && known ? daylight : (dayNight ? 'auto' : 'day');
}

export function rgbCss(c: Rgb): string {
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}
