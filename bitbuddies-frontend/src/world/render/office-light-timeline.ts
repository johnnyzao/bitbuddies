import type { Ambient, DayPhase, Rgb } from './daylight';

const zeroToOne = (n: number) => Math.min(1,Math.max(0,n));
const blend = (low: number, high: number, ratio: number) => low + (high - low) * ratio;

type Stop = { hour: number; darkness: number; warmth: number; tint: Rgb };
const stop = (hour: number, darkness: number, warmth: number, tint: Rgb): Stop => ({hour,darkness,warmth,tint});
export const NO_TINT: Rgb = [255,255,255];
const lateNight: Rgb = [70,84,140];
const table: readonly Stop[] = [
  stop(0,1,0,lateNight), stop(4.5,1,0,[72,86,142]),
  stop(5.25,.86,.25,[104,100,156]), stop(5.9,.56,.8,[190,146,168]),
  stop(6.5,.2,1,[255,208,174]), stop(7.25,0,.35,[255,238,220]),
  stop(8,0,0,NO_TINT), stop(16.25,0,0,NO_TINT),
  stop(17.25,.04,.45,[255,236,206]), stop(18,.24,1,[255,202,162]),
  stop(18.6,.55,.75,[194,148,164]), stop(19.25,.85,.3,[110,108,162]),
  stop(20,1,0,[80,96,150]), stop(24,1,0,lateNight),
];

const lamp: Rgb = [244,220,184];
const sunlight: Rgb = [255,222,184];
const unattended: Rgb = [138,144,180];
const phases = [
  { until:5, name:'madrugada' }, { until:7, name:'amanhecer' },
  { until:17, name:'dia' }, { until:19, name:'entardecer' },
] as const;

export function clockHour(hour: number): number {
  return Number.isFinite(hour) ? ((hour % 24) + 24) % 24 : 0;
}

/** Rebase the physical clock onto a live or recorded timestamp, retaining its seconds on a forced dial. */
export function updateOfficeWallClock(dial: Date, instant: number, override: number | null): void {
  dial.setTime(instant);
  if (override === null) return;
  const minutes = Math.round(override * 60);
  const hour = Math.floor(minutes / 60) % 24;
  dial.setHours(hour, minutes % 60);
}

export function lightPhase(hour: number): DayPhase {
  const wrapped = clockHour(hour);
  return phases.find(phase=>wrapped<phase.until)?.name ?? 'noite';
}

export function mixLight(from: Rgb, to: Rgb, ratio: number): Rgb {
  const percent = zeroToOne(ratio);
  const channel = (index: 0 | 1 | 2) => Math.round(blend(from[index],to[index],percent));
  return [channel(0),channel(1),channel(2)];
}

/** Locate the active interval before sampling. The midnight boundary has matching end colours. */
export function readOfficeLight(hour: number): Ambient {
  const wrapped = clockHour(hour);
  let lower = 0, upper = table.length-1;
  while (upper-lower > 1) {
    const midpoint = (lower+upper) >>> 1;
    if (wrapped < table[midpoint].hour) upper = midpoint;
    else lower = midpoint;
  }
  const prior = table[lower], next = table[upper];
  const fraction = (wrapped-prior.hour)/(next.hour-prior.hour);
  const darkness = blend(prior.darkness,next.darkness,fraction);
  const warmth = blend(prior.warmth,next.warmth,fraction);
  const outdoor = mixLight(prior.tint,next.tint,fraction);
  const indoor = mixLight(mixLight(NO_TINT,lamp,darkness),sunlight,warmth*(1-darkness)*.55);
  return {hour:wrapped,phase:lightPhase(wrapped),night:darkness,warm:warmth,outside:outdoor,inside:indoor,dim:mixLight(NO_TINT,unattended,darkness)};
}

function glowNear(hour: number, peak: number): number {
  return 1-Math.abs(hour-peak)/1.6;
}

/** Projects the daytime light vector onto a north-facing window. */
export function windowRay(at: number): { len: number; skew: number; alpha: number } | null {
  const hour = clockHour(at), entry = hour-6.1, exit = 18.4-hour;
  if (entry <= 0 || exit <= 0) return null;
  const bearing = zeroToOne((hour-6)/12)*Math.PI;
  const floor = 18+(1-Math.sin(bearing))*70;
  const strongest = Math.max(0,glowNear(hour,7.2),glowNear(hour,17.2));
  return {len:Math.round(floor),skew:-Math.cos(bearing)*.9,alpha:Math.min(1,entry/.6,exit/.6)*(.12+.2*strongest)};
}

/** Accepts an hour or an hour and two minute digits, without accepting partial numbers. */
export function daylightOverride(search: string | null | undefined): number | null {
  if (!search) return null;
  let value: string | null;
  try { value = new URLSearchParams(search).get('hora'); }
  catch { return null; }
  if (value === null) return null;
  const parts = value.split(/[:h]/i).map(part=>part.trim());
  if (parts.length > 2 || !/^\d{1,2}$/.test(parts[0])) return null;
  const [whole, fraction=''] = parts;
  if (fraction && !/^\d{2}$/.test(fraction)) return null;
  const hour = Number(whole), minute = Number(fraction);
  if (hour*60+minute > 24*60 || minute > 59) return null;
  return clockHour(hour+minute/60);
}
