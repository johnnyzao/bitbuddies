export const activityStates = ['working', 'waiting', 'shell', 'idle'] as const;
export type ActivityState = typeof activityStates[number];
export const activityHourMs = 3_600_000;
export type ActivityHour = { at: number; from: string; to: string; day: string; ms: readonly number[] };

export const totalActivity = (durations: readonly number[]): number => durations.reduce((n, ms) => n + ms, 0);

export function decodeActivityHours(value: unknown): ActivityHour[] {
  if (!value || typeof value !== 'object' || !('hours' in value) || !Array.isArray(value.hours)) return [];
  const found = new Map<number, ActivityHour>();
  for (const row of value.hours.slice(0, 31 * 25)) {
    if (!row || typeof row !== 'object' || !Number.isSafeInteger(row.at) || row.at < 0 || !row.ms) continue;
    if (typeof row.from !== 'string' || typeof row.to !== 'string' || typeof row.day !== 'string' ||
        !/^\d{2}:\d{2}$/.test(row.from) || !/^\d{2}:\d{2}$/.test(row.to) || !/^\d{4}-\d{2}-\d{2}$/.test(row.day)) continue;
    const ms = activityStates.map(state => row.ms[state] as number);
    if (ms.some(amount => !Number.isSafeInteger(amount) || amount < 0)) continue;
    const total = totalActivity(ms);
    if (total > 0 && total <= activityHourMs) found.set(row.at, { at: row.at, from: row.from, to: row.to, day: row.day, ms });
  }
  return [...found.values()].sort((a, b) => a.at - b.at);
}

export function activitySelection(hours: readonly ActivityHour[], at: number | null): number[] {
  const selected = at === null ? hours : hours.filter(hour => hour.at === at);
  return activityStates.map((_, i) => selected.reduce((amount, hour) => amount + hour.ms[i], 0));
}

// Exclusive to ?mock=1. The office never infers real states from a session duration.
export function demoActivityHours(start: number, now: number): ActivityHour[] {
  const from = Math.max(start, now - 3 * activityHourMs);
  if (!Number.isFinite(from) || now <= from) return [];
  const stamp = (at: number) => new Date(at).toISOString();
  const out: ActivityHour[] = [];
  for (let at = Math.floor(from / activityHourMs) * activityHourMs; at < now; at += activityHourMs) {
    const end = at + activityHourMs;
    const observed = Math.min(end, now) - Math.max(at, from);
    const work = Math.floor(observed * ((at / activityHourMs) % 2 ? .54 : .65));
    const wait = Math.floor(observed * .17);
    const shell = Math.floor(observed * .1);
    out.push({ at, from: stamp(at).slice(11, 16), to: stamp(end).slice(11, 16), day: stamp(at).slice(0, 10),
      ms: [work, wait, shell, observed - work - wait - shell] });
  }
  return out;
}

export type PlotClip = 'open' | 'hour' | 'state';
export const plotDuration: Record<PlotClip, number> = { open: 740, hour: 400, state: 220 };
export type Plot = { shares: readonly number[]; offsets: readonly number[]; growth: readonly number[]; lift: number };
const unit = (value: number) => Math.max(0, Math.min(1, value));
const phase = (time: number, from: number, to: number) => unit((time - from) / (to - from));
const ease = (value: number) => 1 - (1 - value) ** 3;
const mix = (start: number, end: number, weight: number) => start + (end - start) * weight;

export function chartPlot(ms: readonly number[], marked: number, hours: number): Plot {
  const total = totalActivity(ms);
  return { shares: ms.map(amount => total ? amount / total : 0), offsets: ms.map((_, i) => i === marked ? 2 : 0),
    growth: Array<number>(hours).fill(1), lift: 0 };
}

export function activityMotion(kind: PlotClip, time: number, from: Plot, target: Plot): Plot {
  const open = kind === 'open';
  const blend = ease(phase(time, kind === 'hour' ? 35 : 0, plotDuration[kind]));
  const sweep = ease(phase(time, 0, 400));
  const settle = phase(time,350,520);
  let cursor = 0;
  const shares = target.shares.map((share, i) => {
    const amount = open ? Math.min(share, Math.max(0, sweep - cursor)) : mix(from.shares[i], share, blend);
    cursor += share;
    return amount;
  });
  return { shares, offsets: target.offsets.map((end, i) => mix(from.offsets[i], end, open ? ease(phase(time, 350, 520)) : blend)),
    growth: target.growth.map((end, i) => {
      const delay = Math.min(160, i * 74);
      return open ? ease(phase(time, 90 + delay, 430 + delay)) : mix(from.growth[i] ?? end, end, blend);
    }), lift: open ? (settle > 0 && settle < 1 ? -2 * Math.sin(Math.PI * settle) : 0) : mix(from.lift, 0, blend) };
}
