import type { Activity, AgentStatus, ShellJob } from '../../../../shared/types';
import { hash32 } from '../../../../shared/hash';
import { SHELL_DONE_TOOL } from '../../../../shared/activity';
import { tr } from '../../../../shared/i18n';
import type { Dir, IconName } from '../../art/api';
import { PROCESS_SWITCH_MS } from '../../art/bitbuddies-processes';

export { SHELL_DONE_TOOL };
export type ShellStage = 'popcorn' | 'restless' | 'cobweb' | 'nap';

const MINUTE = 60_000;
export const SHELL_RESTLESS_MS = 3 * MINUTE;
export const SHELL_COBWEB_MS = 10 * MINUTE;
export const SHELL_COBWEB_BIG_MS = 20 * MINUTE;
export const SHELL_NAP_MS = 25 * MINUTE;
export const FOREGROUND_WAIT_MS = 10_000;

export const SPIN_MS = 800;
export const SPIN_GAP_MIN_MS = 15_000;
export const SPIN_GAP_MAX_MS = 25_000;
export const YAWN_MS = 1_300;
export const YAWN_GAP_MIN_MS = 18_000;
export const YAWN_GAP_MAX_MS = 32_000;

export const STORM_LIFT = 3;
export const SHELL_BUBBLE_ENTER_MS = 6_000;
export const SHELL_BUBBLE_EVERY_MS = 30_000;
export const SHELL_BUBBLE_SHOW_MS = 4_000;

const milestones: ReadonlyArray<[ShellStage, number]> = [
  ['nap', SHELL_NAP_MS], ['cobweb', SHELL_COBWEB_MS], ['restless', SHELL_RESTLESS_MS],
];

export const shellStage = (elapsed: number): ShellStage =>
  milestones.find(([, from]) => elapsed >= from)?.[0] ?? 'popcorn';

export function cobwebScale(ageMs: number): 0 | 1 | 2 {
  if (ageMs >= SHELL_COBWEB_BIG_MS) return 2;
  return ageMs >= SHELL_COBWEB_MS ? 1 : 0;
}

const modulo = (value: number, period: number): number => ((value % period) + period) % period;

export function hourglassIcon(elapsed: number): IconName {
  return modulo(elapsed, 2 * PROCESS_SWITCH_MS) >= PROCESS_SWITCH_MS ? 'hourglass_flip' : 'hourglass';
}

const noJobs: readonly ShellJob[] = [];
const expected = (job: ShellJob, onlyForeground: boolean) => !onlyForeground || job.background === false;

export function oldestShell(jobs: readonly ShellJob[] | undefined, onlyForeground: boolean): ShellJob | null {
  let earliest = Infinity;
  let match: ShellJob | null = null;
  for (const job of jobs ?? noJobs) {
    if (!expected(job, onlyForeground) || !Number.isFinite(job.startedAt) || job.startedAt >= earliest) continue;
    earliest = job.startedAt;
    match = job;
  }
  return match;
}

export function countShells(jobs: readonly ShellJob[] | undefined, onlyForeground: boolean): number {
  const running = jobs ?? noJobs;
  return onlyForeground ? running.reduce((count, row) => count + Number(row.background === false), 0) : running.length;
}

export function foregroundWaiting(jobs: readonly ShellJob[] | undefined, now: number): boolean {
  const cutoff = now - FOREGROUND_WAIT_MS;
  return (jobs ?? noJobs).some(job => job.background === false && Number.isFinite(job.startedAt) && job.startedAt < cutoff);
}

type ShellView = { status: AgentStatus; shells?: readonly ShellJob[] };

export const shellWaitSince = (agent: ShellView & { statusSince: number }): number =>
  oldestShell(agent.shells, agent.status !== 'shell')?.startedAt ?? agent.statusSince;

export function shellLabel(agent: ShellView): string {
  const tool = oldestShell(agent.shells, agent.status !== 'shell');
  const label = tool?.label?.trim();
  if (label) return label;
  if (tool?.kind === 'monitor') return tr("Monitoring a process");
  return agent.status === 'shell' ? tr("Background command") : tr("Terminal command");
}

export function latestShellDone(view: { activity?: Activity; recent?: readonly Activity[] }): Activity | null {
  const log = view.recent ?? [];
  let completed = view.activity?.tool === SHELL_DONE_TOOL ? view.activity : null;
  for (let cursor = log.length - 1; cursor >= 0; cursor -= 1) {
    const event = log[cursor];
    if (event.tool === SHELL_DONE_TOOL && (completed === null || event.at > completed.at)) completed = event;
  }
  return completed;
}

const secondsOf = (ms: number) => Math.floor(Math.max(0, ms) / 1000);

export function formatShellAge(ms: number): string {
  const seconds = secondsOf(ms);
  if (seconds < 60) return seconds + ' s';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + ' min';
  return Math.floor(minutes / 60) + ' h ' + String(minutes % 60).padStart(2, '0');
}

export function shellAgeKey(ms: number): number {
  const seconds = secondsOf(ms);
  return seconds < 60 ? seconds : 60 + Math.floor(seconds / 60);
}

export const shellBubbleText = (label: string, ms: number): string =>
  [label, formatShellAge(ms)].join(' · ');

function fadedEnvelope(now: number, width: number): number {
  if (now < 0 || now >= width) return 0;
  if (now < 150) return now / 150;
  return Math.min(1, (width - now) / 400);
}

export function shellBubbleAlpha(elapsed: number, offset = 0): number {
  if (elapsed < SHELL_BUBBLE_ENTER_MS) return fadedEnvelope(elapsed, SHELL_BUBBLE_ENTER_MS);
  const cadence = SHELL_BUBBLE_EVERY_MS;
  const repeated = elapsed - cadence - modulo(offset, cadence);
  return repeated < 0 ? 0 : fadedEnvelope(modulo(repeated, cadence), SHELL_BUBBLE_SHOW_MS);
}

export function unitHash(seed: number, index: number, salt: number): number {
  const marker = hash32([salt, seed, index].join('|'));
  const whitened = Math.imul(marker ^ marker >>> 15, 0x85ebca6b);
  return ((whitened ^ whitened >>> 13) >>> 0) / 0x100000000;
}

function preceding(starts: readonly number[], instant: number): number {
  let from = 0;
  let to = starts.length;
  while (from < to) {
    const middle = Math.floor((from + to) / 2);
    if (starts[middle] <= instant) from = middle + 1;
    else to = middle;
  }
  return starts[from - 1] ?? -Infinity;
}

const schedules = new Map<string, number[]>();
export function periodicPhase(age: number, start: number, end: number, firstDelay: number, min: number, max: number, duration: number, seed: number, salt: number): number {
  if (age < start || age >= end) return -1;
  const key = [seed, salt, start, end, firstDelay, min, max].join('/');
  let marks = schedules.get(key);
  if (!marks) {
    let point = start + firstDelay;
    marks = [];
    for (let index = 0; point < end && index < 10_000; index += 1) {
      marks.push(point);
      const gap = min + (max - min) * unitHash(seed, index, salt);
      if (!(gap > 0)) break;
      point += gap;
    }
    if (schedules.size >= 128) schedules.delete(schedules.keys().next().value!);
    schedules.set(key, marks);
  }
  const elapsed = age - preceding(marks, age);
  return elapsed >= 0 && elapsed < duration ? elapsed / duration : -1;
}

export const spinPhase = (age: number, seed: number): number =>
  periodicPhase(age, SHELL_RESTLESS_MS, SHELL_COBWEB_MS, 2500, SPIN_GAP_MIN_MS, SPIN_GAP_MAX_MS, SPIN_MS, seed, 1);

export const yawnPhase = (age: number, seed: number): number =>
  periodicPhase(age, SHELL_COBWEB_MS, SHELL_NAP_MS, 4000, YAWN_GAP_MIN_MS, YAWN_GAP_MAX_MS, YAWN_MS, seed, 2);

const compass: readonly Dir[] = ['up', 'right', 'down', 'left'];

export function spinDir(phase: number, base: Dir): Dir {
  if (phase < 0) return base;
  const quarter = Math.min(4, Math.floor(phase * 4) + 1);
  return compass[(compass.indexOf(base) + quarter) % compass.length];
}
