import { MISSING_DEBOUNCE_MS } from '../constants';
import { modeFor, type Mode } from './behavior';
import type { Character } from './character';
import { countShells, latestShellDone, shellLabel, shellStage, shellWaitSince } from './shell';

export function reportMode(actor: Character, at: number, excluded: boolean, parent?: Character): Mode {
  if (actor.leaving) return 'leave';
  const { kind, status, shells } = actor.info;
  const parentGone = parent ? parent.leaving || parent.gone : false;
  if (kind === 'sub' && status === 'done' && !actor.delivered && !excluded && !parentGone) return 'deliver';
  const missing = actor.missingSince !== null && at >= actor.missingSince + MISSING_DEBOUNCE_MS;
  const projected = modeFor(excluded ? 'offline' : status, { kind, missing, parentGone, shells, now: at });
  return actor.delivered && projected === 'deliver' ? 'leave' : projected;
}

export function projectShell(actor: Character, now: number): void {
  if (actor.mode === 'shell') {
    const report = actor.info;
    const since = Math.min(now, shellWaitSince(report));
    if (!actor.shellEnteredAt) actor.shellEnteredAt = now;
    actor.shellSince = since;
    actor.shellCount = Math.max(1, countShells(report.shells, report.status !== 'shell'));
    actor.shellStage = shellStage(now - since);
    const label = shellLabel(report);
    if (label === actor.shellLabel) return;
    actor.shellLabel = label;
    actor.shellTextKey = -1;
  } else {
    actor.shellSince = 0;
    actor.shellCount = 0;
    actor.shellStage = null;
    actor.shellEnteredAt = 0;
  }
}

const available = new Set<Mode>(['idle', 'shell']);
const terminal = new Set<Mode>(['leave', 'deliver']);

export function applyReportMode(actor: Character, next: Mode, at: number, hooks: {
  leaveGroup(former: Mode): void;
  cancelRoute(): void;
}): boolean {
  const former = actor.mode;
  if (actor.leaving || former === next) return false;
  actor.mode = next;
  if (former === 'idle') actor.nextOutingAt = 0;
  if (actor.icon === 'zzz') actor.setIcon(null, 0, at);
  projectShell(actor, at);

  if (actor.gathering) {
    const maintainGroup = available.has(former) && available.has(next);
    if (maintainGroup) return true;
    hooks.leaveGroup(former);
  }
  if (!terminal.has(next) && !(actor.reactUntil <= at)) return true;
  actor.reactUntil = 0;
  hooks.cancelRoute();
  return true;
}

export function observeAgentReport(actor: Character, at: number, hooks: {
  completedTurn(): void;
  delegated(): void;
  completedShell(success: boolean): void;
}): void {
  const { activity, kind, status } = actor.info;
  const ordinaryNotice = activity && activity.id !== actor.lastActivityId;
  if (ordinaryNotice) {
    const prior = actor.lastActivityId;
    actor.lastActivityId = activity.id;
    if (prior !== null) {
      actor.activityChangedAt = at;
      if (activity.kind === 'done') {
        actor.setIcon('check', 2_600, at);
        if (kind === 'main') hooks.completedTurn();
      } else if (activity.kind === 'error') actor.setIcon('sweat', 2_200, at);
      else if (activity.kind === 'delegate' && kind === 'main' && status === 'working') hooks.delegated();
    }
  }
  const completion = latestShellDone(actor.info);
  if (completion && completion.at > actor.shellDoneAt) {
    actor.shellDoneAt = completion.at;
    hooks.completedShell(!completion.error);
  }
}
