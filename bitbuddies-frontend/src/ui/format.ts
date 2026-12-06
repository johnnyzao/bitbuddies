// Text projection for durations, local dates, agent identifiers, and quota readings.
import { intlLocale, tr } from '../../../shared/i18n';

const [SECOND, MINUTE, HOUR, DAY] = [1_000, 60_000, 3_600_000, 86_400_000] as const;
const captionLocale = intlLocale();
const numbers = (options: Intl.NumberFormatOptions) => new Intl.NumberFormat(captionLocale, options).format;
const integer = numbers({ maximumFractionDigits: 0 });
const tokens = numbers({ maximumFractionDigits: 1 });
const dollars = numbers({ style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Keep a 24-hour clock at any width, including locales that prefer AM/PM.
const clockFace = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
const dates = (fields: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(captionLocale, fields).format;
const time = dates(clockFace);
const secondsTime = dates({ ...clockFace, second: '2-digit' });
const weekday = dates({ weekday: 'short' });
const dateAndTime = dates({ ...clockFace, day: '2-digit', month: 'short' });

const ageBands = [
  [DAY, (n: number) => tr("{0} d ago", [n])],
  [HOUR, (n: number) => tr("{0} h ago", [n])],
  [MINUTE, (n: number) => tr("{0} min ago", [n])],
  [SECOND, (n: number) => tr("{0} s ago", [n])],
] as const;

/** Relative time in the past: "now", "there is 5 s", "there is 3 min", "there is 2 h", "there 4 d". */
export function relativeTime(at: number, now: number): string {
  const age = now - at;
  if (!Number.isFinite(age) || age < 5 * SECOND) return tr("now");
  const [unit, caption] = ageBands.find(([unit]) => age >= unit) ?? ageBands[ageBands.length - 1];
  return caption(Math.floor(age / unit));
}

const durationUnits = [
  { label: 's', size: SECOND }, { label: 'min', size: MINUTE }, { label: 'h', size: HOUR }, { label: 'd', size: DAY },
] as const;
const twoDigits = (number: number) => String(number).padStart(2, '0');

function renderDuration(milliseconds: number, compact: boolean, lastUnit = durationUnits.length - 1): string {
  const elapsed = Math.max(milliseconds, 0);
  const next = durationUnits.findIndex(unit => unit.size > elapsed);
  const index = next === -1 ? lastUnit : Math.min(lastUnit, Math.max(0, next - 1));
  const primary = durationUnits[index];
  const main = Math.floor(elapsed / primary.size);
  const gap = compact ? '' : ' ';
  const first = `${main}${gap}${primary.label}`;
  if (index < 2) return first;
  const secondary = durationUnits[index - 1];
  const remainder = Math.floor((elapsed % primary.size) / secondary.size);
  if (!remainder) return first;
  if (compact && primary.label === 'h') return first + twoDigits(remainder);
  return `${first}${gap}${remainder}${gap}${secondary.label}`;
}

/** Legible duration in at most two units. */
export const formatDuration = (ms: number): string => renderDuration(ms, false);

/** Time budget across several agents uses hours even once it exceeds a calendar day. */
export const formatAgentHours = (ms: number): string => renderDuration(Number.isFinite(ms) ? ms : 0, false, 2);

/**
 * Chronometer of something that is still running: " 0:07", " 12:31", " 1:02:10"; from 1 day, " 1 d 2 h".
 * Switches every second (good for "time running"); negative values (times out of sync) have seen " 0:00".
 */
export function formatElapsed(ms: number): string {
  const v = Number.isFinite(ms) ? Math.max(0, ms) : 0;
  if (v >= DAY) return formatDuration(v);
  const seconds = Math.floor((v % MINUTE) / SECOND);
  const minutes = Math.floor((v % HOUR) / MINUTE);
  const hours = Math.floor(v / HOUR);
  const clock = hours ? [String(hours), twoDigits(minutes), twoDigits(seconds)] : [String(minutes), twoDigits(seconds)];
  return clock.join(':');
}

/** Countdown: "in 2 h 10 min", "in 5 min", "in less than 1 min", "now". */
export function formatCountdown(target: number, now: number): string {
  const diff = target - now;
  if (diff <= 0) return tr("now");
  if (diff < MINUTE) return tr("in less than 1 min");
  return tr("in {0}", [formatDuration(diff)]);
}

const localMidnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);
export const calendarDayDiff = (later: number, reference: number): number =>
  Math.round((localMidnight(later) - localMidnight(reference)) / DAY);

type ResetDay = 'same' | 'next' | 'later';
function resetDay(at: number, now: number): ResetDay {
  const difference = calendarDayDiff(at, now);
  if (difference <= 0) return 'same';
  return difference === 1 ? 'next' : 'later';
}

export function formatResetAt(at: number, now: number): string {
  if (!Number.isFinite(at) || at <= now) return '';
  const face = time(at);
  switch (resetDay(at, now)) {
    case 'same': return tr('at {0}', [face]);
    case 'next': return tr('tomorrow at {0}', [face]);
    case 'later': return [weekday(at), face].join(', ');
  }
}

function formatPastResetAt(at: number, now: number): string {
  const face = time(at);
  const daysAgo = calendarDayDiff(now, at);
  if (daysAgo <= 0) return tr('at {0}', [face]);
  if (daysAgo === 1) return tr('yesterday at {0}', [face]);
  return [weekday(at), face].join(', ');
}

/** Compact duration for minimum spaces: "45 s", "29 min", "1 h29", "2 h", "3 d4h". */
export const compactDuration = (ms: number): string => renderDuration(ms, true);

export const FIVE_HOURS_MS = 5 * HOUR;
export const WEEK_MS = 7 * DAY;

/** Presentation of a usage window (5 h or week), already considering the age of the numbers. */
export interface UsageWindowView {
  /** Percentage 0–100 ; null when the window renewed after reading (current usage is unknown). */
  pct: number | null;
  /** The window has restarted since the numbers were read. */
  renewed: boolean;
  /** Next reboot: "in 1 h 29 min" (less than 24 h), "tomorrow, 13:49 " or "qui., 13:49 "; "" if unknown. */
  reset: string;
  /** Compact count to restart ("1 h29"), for small screens; "" if unknown. */
  resetShort: string;
  /** Full sentence for tips and screen readers. */
  summary: string;
}

/**
 * `windowMs` is the duration of the window (5 h or 7 d): without restart time, numbers read there are more than
 * that no longer worth (the window certainly renewed).
 */
export function usageWindowView(win: { utilization: number; resetsAt?: number } | undefined, fetchedAt: number, now: number, windowMs: number): UsageWindowView | null {
  if (!win) return null;
  const scheduled = typeof win.resetsAt === 'number' && Number.isFinite(win.resetsAt) ? win.resetsAt : null;
  const current = scheduled === null ? !(now - fetchedAt >= windowMs) : !(scheduled <= now);
  if (!current) {
    const reset = tr("renewed");
    const summary = scheduled === null
      ? tr("The limit reset after the last reading. Current usage is not available.")
      : tr("The limit reset {0}. Current usage is not available.", [formatPastResetAt(scheduled, now)]);
    return {
      pct: null,
      renewed: true,
      reset,
      resetShort: reset,
      summary,
    };
  }
  const pct = clampPercent(win.utilization);
  if (scheduled === null) return { pct, renewed: false, reset: '', resetShort: '', summary: tr("{0}% used", [pct]) };
  const remaining = scheduled - now;
  const countdown = formatCountdown(scheduled, now);
  const reset = remaining < DAY ? countdown : upcomingQuotaDay(scheduled, now);
  return {
    pct,
    renewed: false,
    reset,
    resetShort: compactDuration(remaining),
    summary: tr("{0}% used · resets {1} ({2})", [pct, formatResetAt(scheduled, now), countdown]),
  };
}

function upcomingQuotaDay(scheduled: number, now: number): string {
  const face = time(scheduled);
  return resetDay(scheduled, now) === 'next' ? tr('tomorrow, {0}', [face]) : [weekday(scheduled), face].join(', ');
}

export const formatClock = (at: number, precise = true): string => precise ? secondsTime(at) : time(at);
export const formatDateTime = (at: number): string => dateAndTime(at);

/** Tokens compactos: "850", "12,3 k", "1,2 M". */
export function formatTokens(n: number): string {
  const quantity = Math.max(0, n);
  const unit = tokenScales.find(scale => quantity < scale.below) ?? tokenMillions;
  return unit.print(quantity / unit.divisor) + unit.suffix;
}

const tokenMillions = { below: Infinity, divisor: 1_000_000, suffix: ' M', print: tokens };
const tokenScales = [
  { below: 1_000, divisor: 1, suffix: '', print: integer },
  { below: tokenMillions.divisor, divisor: 1_000, suffix: ' k', print: tokens },
];

/** Entire number with 1000 separator: "12.345 ". */
export function formatInt(n: number): string {
  return integer(n);
}

/** Cost in dollars: "US $ 1,23". */
export function formatUSD(n: number): string {
  return dollars(n).replaceAll('\u00a0', ' ');
}

/** Percentage of use limited to 0–100 and rounded. */
export function clampPercent(v: number | undefined): number {
  if (v === undefined || !Number.isFinite(v)) return 0;
  return Math.round(Math.min(100, Math.max(0, v)));
}

export type UsageLevel = 'ok' | 'warn' | 'crit';

/** Use color range: green < 50%, amber 50–80%, red >= 80%. */
export function usageLevel(utilization: number): UsageLevel {
  if (utilization >= 80) return 'crit';
  if (utilization >= 50) return 'warn';
  return 'ok';
}

/** "1 Agent", "3 Agents" */
export function plural(n: number, singular: string, pluralForm: string): string {
  return `${formatInt(n)} ${n === 1 ? singular : pluralForm}`;
}

/** Remove accents and normalize for searches ("John" -> "joao"). */
export function normalizeSearch(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

const asciiWord = /^[a-z]+/i;
const shortNumber = /^\d{1,2}$/;

function capitalizeWord(word: string): string {
  const lower = word.toLowerCase();
  return lower[0].toUpperCase() + lower.slice(1);
}

function gptModelLabel(model: string): string | undefined {
  const [provider, version, ...qualifiers] = model.split('-');
  if (!/^gpt$/i.test(provider) || !version || !/^\d+(?:\.\d+)?[a-z]?$/i.test(version)) return;
  if (qualifiers.some(word => !/^[a-z][a-z0-9]*$/i.test(word))) return;
  return [`GPT-${version}`, ...qualifiers.map(capitalizeWord)].join(' ');
}

function claudeModelLabel(model: string): string | undefined {
  for (const prefix of model.matchAll(/claude-/gi)) {
    const tail = model.slice(prefix.index + prefix[0].length);
    const fields = tail.split('-');
    let familyAt = 0;
    if (shortNumber.test(fields[0])) {
      if (shortNumber.test(fields[1] ?? '') && asciiWord.test(fields[2] ?? '')) familyAt = 2;
      else if (asciiWord.test(fields[1] ?? '')) familyAt = 1;
    }
    const familyField = fields[familyAt] ?? '';
    const family = asciiWord.exec(familyField)?.[0];
    if (!family) continue;

    const version = fields.slice(0, familyAt);
    if (!version.length && family === familyField) {
      const major = fields[familyAt + 1]?.match(/^\d{1,2}(?!\d)/)?.[0];
      if (major) {
        version.push(major);
        if (major === fields[familyAt + 1]) {
          const minor = fields[familyAt + 2]?.match(/^\d{1,2}(?!\d)/)?.[0];
          if (minor) version.push(minor);
        }
      }
    }
    return [capitalizeWord(family), version.join('.')].filter(Boolean).join(' ');
  }
}

/** Present known model identifiers without changing unrecognized display names. */
export function prettyModel(model: string | undefined): string {
  return model ? gptModelLabel(model) ?? claudeModelLabel(model) ?? model : '—';
}

const PERMISSION_LABELS: Record<string, string> = {
  default: tr("Default (asks)"),
  acceptEdits: tr("Accepts edits"),
  plan: tr("Plan mode"),
  bypassPermissions: tr("No confirmations"),
  dontAsk: tr("Doesn't ask"),
  auto: tr("Automatic"),
};

export function permissionLabel(mode: string | undefined): string {
  if (!mode) return '—';
  return PERMISSION_LABELS[mode] ?? mode;
}

/** Shortens home directory paths: "/ Users/ana/projetos/x " -> "~/ projetos/x ". */
export function shortPath(path: string): string {
  return path.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, '~').replace(/^[A-Za-z]:\\Users\\[^\\]+(?=\\|$)/, '~');
}
