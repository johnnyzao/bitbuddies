import { tr } from './i18n';

export const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const ZONE_NAME = /^[a-z][a-z0-9_+-]*(\/[a-z0-9_+-]+){0,2}$/i;

const clocks = new Map<string, Intl.DateTimeFormat>();
function clock(zone: string): Intl.DateTimeFormat {
  const cached = clocks.get(zone);
  if (cached) {
    clocks.delete(zone);
    clocks.set(zone, cached);
    return cached;
  }
  const created = new Intl.DateTimeFormat('en-GB-u-ca-gregory-nu-latn', {
    timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23', timeZoneName: 'longOffset',
  });
  if (clocks.size >= 64) clocks.delete(clocks.keys().next().value!);
  clocks.set(zone, created);
  return created;
}

function readClock(at: number, zone: string): ReadonlyMap<string, string> {
  const fields = new Map<string, string>();
  for (const part of clock(zone).formatToParts(at)) {
    if (part.type !== 'literal') fields.set(part.type, part.value);
  }
  return fields;
}

export function canonicalTimeZone(zone: string): string | null {
  if (zone.length > 64 || !ZONE_NAME.test(zone)) return null;
  try { return clock(zone).resolvedOptions().timeZone; } catch { return null; }
}

export const isValidTimeZone = (zone: string): boolean => canonicalTimeZone(zone) !== null;

export function systemTimeZone(): string {
  const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  return zone && isValidTimeZone(zone) ? zone : 'UTC';
}

export function dayKeyOf(at: number, zone: string): string {
  const reading = readClock(at, zone);
  return ['year', 'month', 'day'].map(field => reading.get(field)).join('-');
}

export const localHourOf = (at: number, zone: string): number => Number(readClock(at, zone).get('hour'));

export function parseDayKey(key: string): { y: number; m: number; d: number } | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || key < '1970-01-01') return null;
  const [y, m, d] = key.split('-').map(Number);
  const stamp = Date.UTC(y, m - 1, d);
  return new Date(stamp).toISOString().slice(0, 10) === key ? { y, m, d } : null;
}

export function addDays(key: string, days: number): string {
  const date = parseDayKey(key);
  if (!date) return key;
  return new Date(Date.UTC(date.y, date.m - 1, date.d + days)).toISOString().split('T')[0];
}

function offset(reading: ReadonlyMap<string, string>): number {
  const match = /^GMT([+-])(\d\d):(\d\d)(?::(\d\d))?$/.exec(reading.get('timeZoneName') ?? '');
  if (!match) return 0;
  const seconds = Number(match[2]) * 3600 + Number(match[3]) * 60 + Number(match[4] ?? 0);
  return seconds * (match[1] === '-' ? -1000 : 1000);
}

// A repeat can yield two real midnights. Try both offsets and keep the first.
// For a skipped midnight (or even a skipped date), search for the calendar jump.
export function dayStart(key: string, zone: string): number {
  const date = parseDayKey(key);
  if (!date) throw new RangeError(tr("invalid day: {0}", [key]));
  const nominal = Date.UTC(date.y, date.m - 1, date.d);
  const offsets = new Set([-DAY_MS, 0, DAY_MS].map(delta => offset(readClock(nominal + delta, zone))));
  let earliest = Infinity;
  for (const rule of offsets) {
    const candidate = nominal - rule;
    if (dayKeyOf(candidate, zone) === key && dayKeyOf(candidate - 1, zone) !== key) {
      earliest = Math.min(earliest, candidate);
    }
  }
  if (earliest !== Infinity) return earliest;

  let low = nominal - DAY_MS;
  let high = nominal + DAY_MS;
  while (high - low > 1) {
    const test = low + Math.floor((high - low) / 2);
    if (dayKeyOf(test, zone) >= key) high = test;
    else low = test;
  }
  return high;
}

export const dayRange = (key: string, zone: string) => ({
  start: dayStart(key, zone), end: dayStart(addDays(key, 1), zone),
});

export function hourStart(at: number): number {
  return Math.floor(at / HOUR_MS) * HOUR_MS;
}

/** A UTC bucket is labelled by the civil day of its center, not its first instant. */
export const hourCenter = (bucket: number): number => bucket + HOUR_MS / 2;

export function withinReportDay(bucket: number, start: number, end: number): boolean {
  const offset = hourCenter(bucket) - start;
  return offset >= 0 && offset < end - start;
}

export function* reportHourStarts(start: number, end: number): Iterable<number> {
  const left = Math.ceil((start - HOUR_MS / 2) / HOUR_MS);
  const right = (end - HOUR_MS / 2) / HOUR_MS;
  for (let hour = left; hour < right; hour++) yield hour * HOUR_MS;
}

export function forEachHour(from: number, to: number, use: (hour: number, elapsed: number) => void): void {
  for (let hour = hourStart(from); hour < to && to > from; hour += HOUR_MS) {
    use(hour, Math.min(to, hour + HOUR_MS) - Math.max(from, hour));
  }
}

export function mergeIntervals(intervals: ReadonlyArray<readonly [number, number]>): Array<[number, number]> {
  const sweep: Array<[number, number]> = [];
  for (const [open, close] of intervals) {
    if (open < close) sweep.push([open, 1], [close, -1]);
  }
  sweep.sort(([a, x], [b, y]) => a - b || y - x);
  let depth = 0;
  let began = 0;
  const union: Array<[number, number]> = [];
  for (const [at, transition] of sweep) {
    if (depth === 0) began = at;
    depth += transition;
    if (depth === 0) union.push([began, at]);
  }
  return union;
}
