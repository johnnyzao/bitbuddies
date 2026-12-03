// "My day": pure panel functions (without DOM ), tested in ui/daystats-model.test.ts. Receive DayStats from
// API ( shared/daystats.ts ) and return what the screen draws: highlights, stacked bars by status with scale
// common, columns per hour with "round" axis, participation of accounts, ranking of waits and labels.
import {
  TIMED_STATUSES,
  totalMs,
  type AccountDayStats,
  type DayStats,
  type HourDayStats,
  type RoomDayStats,
  type StatsSource,
  type StatusMs,
  type TimedStatus,
  type WaitDayStats,
} from '../../../shared/daystats';
import { formatAgentHours, formatInt, formatTokens, formatUSD, plural } from './format';
import { intlLocale, tr } from '../../../shared/i18n';

/** Status labels on the panel (the same office vocabulary, from the point of view you expect). */
export const STATUS_TEXT: Record<TimedStatus, string> = {
  waiting: tr("Waiting on you"),
  working: tr("Working"),
  idle: tr("Idle"),
  shell: tr("Waiting on shell"),
};

/**
 * Agent time: "12 s", "3 min", "2 h 10 min" and, after one day, "27 h 5 min" (the sum of several agents goes
 * from 24 h without turning "days").
 */
export const formatAgentTime = formatAgentHours;

/** Visible statuses (the legend turns on and off each), always in the order of stacking. */
export type Visible = ReadonlySet<TimedStatus>;

export const ALL_VISIBLE: Visible = new Set(TIMED_STATUSES);

export function visibleTotal(ms: StatusMs, visible: Visible): number {
  let time = 0;
  for (const metric of TIMED_STATUSES) if (visible.has(metric)) time += ms[metric];
  return time;
}

export interface Segment {
  status: TimedStatus;
  ms: number;
  /** Width (or height) in % of scale. */
  pct: number;
}

/** Pieces of a stacked bar (only visible and non-empty status) in % `scale` . */
export function segments(ms: StatusMs, visible: Visible, scale: number): Segment[] {
  if (!(scale > 0)) return [];
  return measure(ms, visible).slices(scale);
}

function measure(ms: StatusMs, visible: Visible) {
  const active: Array<[TimedStatus, number]> = [];
  let total = 0;
  for (const status of TIMED_STATUSES) {
    if (!visible.has(status)) continue;
    const time = ms[status];
    total += time;
    if (time > 0) active.push([status, time]);
  }
  return {
    total,
    slices: (scale: number): Segment[] =>
      scale > 0 ? active.map(([status, ms]) => ({ status, ms, pct: (ms / scale) * 100 })) : [],
    caption: () => active.map(([status, time]) =>
      STATUS_TEXT[status].toLowerCase() + ' ' + formatAgentTime(time)).join(', ') || tr("no time recorded"),
  };
}

/** Phrase with each status (for screen readers and tables): "Waiting for you 12 min, working 1 h 5 min". */
export function statusSummary(ms: StatusMs, visible: Visible = ALL_VISIBLE): string {
  return measure(ms, visible).caption();
}

// ---------------------------------------------------------------- destaques

export interface Highlights {
  waiting: string;
  waitingMs: number;
  /** " 12 min · Marina in store, to 14:32" (or empty, without waiting). */
  longest: string;
  /** "Someone waited for you during 35 min" (clock time). */
  wall: string;
  waits: string;
  working: string;
  sessions: string;
  subagents: string;
  tokens: string;
  tokensDetail: string;
  /** "—" when transcripts did not bring cost. */
  cost: string;
  costHint: string;
  prompts: string;
  /** "84 tools · 6 completed tasks" */
  activity: string;
}

/**
 * `codex` = some Codex account worked on the day: the cost is only that of Claude Code (Codex does not record
 * cost, only tokens), and the tip says so.
 */
export function highlights(stats: DayStats, clock: (t: number) => string, codex = false): Highlights {
  const { totals: total, waits: [longest] } = stats;
  const { waiting, working } = total.ms;
  const { tokensIn, tokensOut, costUSD, prompts, toolCalls, tasksDone } = total.counts;
  const tokens = tokensIn + tokensOut;
  const money = costUSD > 0;
  const waits = total.waits > 0 || total.waits < 0 ? plural(total.waits, tr("wait"), tr("waits"))
    : waiting > 0 ? tr("only waits of a few seconds") : tr("no waits");
  const longestCaption = longest ? tr("{0} · {1} in {2}, at {3}{4}", [
    formatAgentTime(longest.ms), longest.agentName, longest.roomName, clock(longest.start), longest.ongoing ? tr(" (still waiting)") : '',
  ]) : '';
  return {
    waiting: formatAgentTime(waiting), waitingMs: waiting, longest: longestCaption,
    wall: total.waitWallMs > 0 ? tr("Office sessions spent {0} waiting for your input.", [formatAgentTime(total.waitWallMs)]) : '',
    waits, working: formatAgentTime(working), sessions: formatInt(total.sessions),
    subagents: plural(total.subagents, tr("subagent"), tr("subagents")),
    tokens: formatTokens(tokens),
    tokensDetail: tr("{0} in · {1} out", [formatTokens(tokensIn), formatTokens(tokensOut)]),
    cost: money ? formatUSD(costUSD) : '—',
    costHint: spendingNotice(money, tokens > 0, codex),
    prompts: formatInt(prompts),
    activity: `${plural(toolCalls, tr("tool"), tr("tools"))} · ${plural(tasksDone, tr("task completed"), tr("tasks completed"))}`,
  };
}

function spendingNotice(foundCost: boolean, foundTokens: boolean, codexIncluded: boolean): string {
  if (!foundCost && !foundTokens) return tr("No spending recorded");
  if (codexIncluded) return foundCost ? tr("The displayed cost is from Claude Code. Codex reports token counts here.") : tr("Codex doesn't record cost, only tokens");
  return foundCost ? tr("Amount reported by Claude Code") : tr("No cost was reported in these conversations.");
}

// --------------------------------------------------------------------------------

export interface RoomRow {
  id: string;
  name: string;
  ms: StatusMs;
  total: number;
  segments: Segment[];
  /** "12 min waiting for you" */
  waiting: string;
  /** " 3 h 10 min in total" */
  totalText: string;
  label: string;
}

/** Bars per project: common scale (the largest visible total), in the order of API (who else waited for you first). */
export function roomRows(rooms: readonly RoomDayStats[], visible: Visible): RoomRow[] {
  let peak = 0;
  const points = [];
  for (const room of rooms) {
    const bar = measure(room.ms, visible);
    peak = Math.max(peak, bar.total);
    if (totalMs(room.ms) > 0) points.push({ room, bar });
  }
  return points.map(({ room: { id, name, ms }, bar }) => ({
    id, name, ms, total: bar.total,
    segments: bar.slices(peak),
    waiting: tr("{0} waiting on you", [formatAgentTime(ms.waiting)]),
    totalText: tr("{0} total", [formatAgentTime(bar.total)]),
    label: name + ': ' + bar.caption(),
  }));
}

// ---------------------------------------------------------------- por hora

export interface AxisScale {
  /** Top of the axis (ms). */
  max: number;
  /** Marks (ms), from bottom to top, without zero. */
  ticks: number[];
}

// Preset ruler shapes in minutes. Longer days repeat the full-day spacing.
const rulers = [
  [5, 1], [10, 2], [15, 3], [20, 4], [30, 3], [45, 3], [60, 4], [90, 3],
  [120, 2], [180, 3], [240, 4], [300, 2], [360, 3], [480, 4], [600, 2],
  [720, 4], [960, 4], [1200, 4], [1440, 4],
] as const;

/** Vertical axis "round" to `value` (agent ms in one hour; passes 60 min with multiple agents). */
export function niceAxis(value: number): AxisScale {
  const minutes = Math.max(1, value / 60_000);
  if (!Number.isFinite(minutes)) return { max: minutes, ticks: [minutes] };
  const [cap, marks] = rulers.find(([limit]) => minutes <= limit) ?? [Math.ceil(minutes / 1440) * 1440, 4];
  const unit = cap / marks;
  const ticks: number[] = [];
  for (let mark = 1; mark <= marks; mark++) ticks.push(mark * unit * 60_000);
  return { max: cap * 60_000, ticks };
}

/** Short label of an axis mark: "30 min", "1 h", "1 h 30", "2 h". */
export function axisLabel(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  const label = minutes < 60 ? [minutes, 'min'] : [Math.floor(minutes / 60), 'h'];
  const remainder = minutes % 60;
  if (label[1] === 'h' && remainder) label.push(`0${remainder}`.slice(-2));
  return label.join(' ');
}

export interface HourColumn {
  t: number;
  hour: number;
  ms: StatusMs;
  total: number;
  segments: Segment[];
  /** "14h–15h" */
  range: string;
  label: string;
  /** Time in progress (only today). */
  now: boolean;
  /** Time has not yet arrived (today, after now). */
  future: boolean;
  /** X-axis label in this column (every `every` hours). */
  tick: boolean;
}

export function hourColumns(hours: readonly HourDayStats[], visible: Visible, now: number, every = 3): { columns: HourColumn[]; axis: AxisScale } {
  let peak = 0;
  const points = hours.map(source => {
    const bar = measure(source.ms, visible);
    peak = Math.max(peak, bar.total);
    return { source, bar };
  });
  const axis = niceAxis(peak);
  const columns = points.map(({ source: { t, hour, ms }, bar }, index) => {
    const until = points[index + 1]?.source.t ?? t + 3_600_000;
    const range = hour + 'h–' + ((hour + 1) % 24) + 'h';
    return {
      t, hour, ms, total: bar.total, range,
      segments: bar.slices(axis.max),
      label: range + ': ' + bar.caption(),
      now: t <= now && now < until,
      future: now < t,
      tick: hour % every === 0,
    };
  });
  return { columns, axis };
}

// ---------------------------------------------------------------- por conta

export interface AccountCard {
  id: string;
  name: string;
  short: string;
  color: string;
  /** Participation in working time of the day ( 0–100 ). */
  share: number;
  shareText: string;
  working: string;
  waiting: string;
  sessions: string;
  tokens: string;
  /** null = Codex account (it does not save cost: the card shows only the tokens). */
  cost: string | null;
  /** Conta do Codex (chip vazado). */
  codex: boolean;
}

/** `isCodex` tells which accounts are Codex (the day protocol does not bring the tool: it comes from snapshot or id). */
export function accountCards(accounts: readonly AccountDayStats[], isCodex: (id: string) => boolean = () => false): AccountCard[] {
  let totalWork = 0;
  const active: AccountDayStats[] = [];
  for (const account of accounts) {
    totalWork += account.ms.working;
    if (totalMs(account.ms) > 0 || account.counts.tokensIn > 0) active.push(account);
  }
  return active.map(({ id, name, short, color, ms, counts, sessions, subagents }): AccountCard => {
    const share = totalWork > 0 ? Math.round(ms.working / totalWork * 100) : 0;
    const codex = isCodex(id);
    const team = plural(sessions, tr("session"), tr("sessions"));
    const extra = subagents ? ` · ${formatInt(subagents)} sub` : '';
    return {
      id, name, short, color, share, codex,
      shareText: tr("{0}% of the day's work", [share]),
      working: formatAgentTime(ms.working), waiting: formatAgentTime(ms.waiting), sessions: team + extra,
      tokens: formatTokens(counts.tokensIn + counts.tokensOut),
      cost: codex ? null : counts.costUSD > 0 ? formatUSD(counts.costUSD) : '—',
    };
  });
}

// ---------------------------------------------------------------- maiores esperas

export interface WaitRow {
  key: string;
  rank: number;
  duration: string;
  /** Width of the bar (% of the longest wait). */
  pct: number;
  agentName: string;
  roomName: string;
  account: string;
  /** "14:32–14:44" */
  when: string;
  reason?: string;
  ongoing: boolean;
  label: string;
}

export function waitRows(waits: readonly WaitDayStats[], clock: (t: number) => string): WaitRow[] {
  const longest = waits.reduce((maximum, next) => Math.max(maximum, next.ms), 1);
  return waits.map(({ agentId, start, end, ms, agentName, roomName, account, reason, ongoing }, index): WaitRow => {
    const rank = index + 1;
    const duration = formatAgentTime(ms);
    const began = clock(start);
    const when = ongoing ? tr("since {0}", [began]) : began + '–' + clock(end);
    const extra = [reason ? tr(", for {0}", [reason]) : '', ongoing ? tr(", still waiting") : ''];
    return {
      key: `${agentId}|${start}`, rank, duration, pct: Math.max(2, ms / longest * 100),
      agentName, roomName, account, when, ongoing: !!ongoing,
      label: tr("#{0}: {1}, {2} in {3}, {4}{5}{6}", [rank, duration, agentName, roomName, when, ...extra]),
      ...(reason ? { reason } : {}),
    };
  });
}

// ---------------------------------------------------------------- tables (the accessible twin of each graph)

/** Status table lines: [name, each visible status..., total]. */
export function statusTable<T extends { ms: StatusMs }>(items: readonly T[], name: (item: T) => string, visible: Visible): { head: string[]; rows: string[][] } {
  const statuses = TIMED_STATUSES.filter(status => visible.has(status));
  const head = statuses.map(status => STATUS_TEXT[status]).concat('Total');
  const rows: string[][] = [];
  for (const item of items) {
    const cells = [name(item)];
    for (const status of statuses) {
      const duration = item.ms[status];
      cells.push(duration > 0 ? formatAgentTime(duration) : '—');
    }
    cells.push(formatAgentTime(visibleTotal(item.ms, visible)));
    rows.push(cells);
  }
  return { head, rows };
}

// ---------------------------------------------------------------- days, URLs and update

const weekdayFmt = new Intl.DateTimeFormat(intlLocale(), { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'UTC' });

/** "Today", "Yesterday" or "qui., 01/10" (the date of "AAAA - MM - DD ", without depending on the spindle). */
export function dayLabel(day: string, today: string): string {
  if (day === today) return tr("Today");
  const [y, m, d] = day.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d);
  const [ty, tm, td] = today.split('-').map(Number);
  if (Date.UTC(ty, tm - 1, td) - t === 86_400_000) return tr("Yesterday");
  return weekdayFmt.format(t);
}

export function statsUrl(day: string, tz: string, source?: StatsSource): string {
  const q = new URLSearchParams({ day, tz });
  if (source) q.set('source', source);
  return `/api/stats?${q}`;
}

export function daysUrl(tz: string): string {
  return `/api/stats/days?${new URLSearchParams({ tz })}`;
}

/** The panel updates itself only open and today. */
export function shouldRefresh(open: boolean, day: string, today: string): boolean {
  return open && day === today;
}

/** Don't you have anything to show for the day? */
export function isEmptyDay(stats: DayStats): boolean {
  return totalMs(stats.totals.ms) === 0 && stats.totals.counts.tokensIn === 0 && stats.waits.length === 0;
}
