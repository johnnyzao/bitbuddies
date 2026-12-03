import type { Activity, AgentInfo, AgentStatus, OfficeSnapshot, ShellJob } from '../../../shared/types';
import { SHELL_DONE_TOOL } from '../../../shared/activity';
import { tr } from '../../../shared/i18n';
import { formatElapsed } from './format';

export const FOREGROUND_WAIT_MS = 10_000;
export const FOREGROUND_SHOW_MS = 2_000;

type ShellState = Pick<AgentInfo, 'status' | 'shells' | 'statusSince'>;
export interface ShellWait {
  jobs: ShellJob[];
  main?: ShellJob;
  since: number;
  foreground: boolean;
}

const running = (agent: Pick<ShellState, 'shells'>): readonly ShellJob[] => agent.shells ?? [];
const waitingForeground = (job: ShellJob, now: number): boolean => !job.background && now >= job.startedAt + FOREGROUND_WAIT_MS;
const startOrder = (a: ShellJob, b: ShellJob): number => a.startedAt - b.startedAt || a.id.localeCompare(b.id);

function makeWait(jobs: ShellJob[], now: number, statusSince: number, foreground: boolean): ShellWait {
  jobs.sort(startOrder);
  let main = jobs[0];
  for (const job of jobs) {
    if (job.kind !== 'shell') continue;
    main = job;
    break;
  }
  return { jobs, main, since: Math.min(now, main?.startedAt ?? statusSince), foreground };
}

export function shellWait(agent: ShellState, now: number): ShellWait | null {
  if (agent.status === 'shell') return makeWait(Array.from(running(agent)), now, agent.statusSince, false);
  if (agent.status !== 'working') return null;
  const blocking = running(agent).filter(job => waitingForeground(job, now));
  return blocking.length ? makeWait(blocking, now, agent.statusSince, true) : null;
}

function backgroundBelow(root: string, office: readonly AgentInfo[]): ShellJob[] {
  const children = new Map<string, AgentInfo[]>();
  office.forEach(member => {
    if (!member.parentId) return;
    if (children.has(member.parentId)) children.get(member.parentId)!.push(member);
    else children.set(member.parentId, [member]);
  });
  const pending = Array.from(children.get(root) ?? []);
  const seen = new Set([root]);
  const jobs: ShellJob[] = [];
  while (pending.length) {
    const descendant = pending.pop()!;
    if (seen.has(descendant.id)) continue;
    seen.add(descendant.id);
    for (const job of running(descendant)) if (job.background) jobs.push(job);
    for (const child of children.get(descendant.id) ?? []) pending.push(child);
  }
  return jobs;
}

export function shellWaitIn(agent: AgentInfo, office: readonly AgentInfo[], now: number): ShellWait | null {
  return agent.status === 'shell' && running(agent).length === 0
    ? makeWait(backgroundBelow(agent.id, office), now, agent.statusSince, false)
    : shellWait(agent, now);
}

export const displayStatus = (agent: ShellState, now: number): AgentStatus =>
  shellWait(agent, now) === null ? agent.status : 'shell';

export function visibleShells(agent: Pick<ShellState, 'shells'>, now: number): ShellJob[] {
  return running(agent).filter(job => job.background || job.kind === 'monitor' || now >= job.startedAt + FOREGROUND_SHOW_MS).sort(startOrder);
}

function shellOwner(member: AgentInfo, agents: ReadonlyMap<string, AgentInfo>): string {
  const visited = new Set([member.id]);
  let cursor = member;
  while (cursor.parentId && !visited.has(cursor.parentId)) {
    visited.add(cursor.parentId);
    const parent = agents.get(cursor.parentId);
    if (!parent) break;
    if (parent.status === 'shell' && !running(parent).length) return parent.id;
    cursor = parent;
  }
  return member.id;
}

export function shellCounterWaits(office: readonly AgentInfo[], now: number): { agent: AgentInfo; wait: ShellWait }[] {
  const online = new Map(office.filter(member => member.status !== 'offline').map(member => [member.id, member]));
  const jobs = new Map<string, ShellJob[]>();
  const blocking = new Set<string>();
  const addJob = (id: string, job: ShellJob) => {
    if (jobs.has(id)) jobs.get(id)!.push(job);
    else jobs.set(id, [job]);
  };
  for (const member of online.values()) {
    let owner: string | undefined;
    for (const job of running(member)) {
      if (job.background) {
        owner ??= shellOwner(member, online);
        addJob(owner, job);
      } else if (member.status === 'shell') {
        addJob(member.id, job);
      } else if (member.status === 'working' && waitingForeground(job, now)) {
        addJob(member.id, job);
        blocking.add(member.id);
      }
    }
  }
  const waits = [];
  for (const agent of online.values()) {
    const collected = jobs.get(agent.id) ?? [];
    if (!collected.length && !(agent.status === 'shell' && !running(agent).length)) continue;
    waits.push({ agent, wait: makeWait(collected, now, agent.statusSince, blocking.has(agent.id)) });
  }
  return waits.sort((a, b) => a.wait.since - b.wait.since
    || a.agent.startedAt - b.agent.startedAt || a.agent.id.localeCompare(b.agent.id));
}

export const shellWaitingAgents = (agents: readonly AgentInfo[], now: number): AgentInfo[] =>
  shellCounterWaits(agents, now).map(({ agent }) => agent);

export const hasRunningShells = (office: Pick<OfficeSnapshot, 'agents'> | null): boolean =>
  office?.agents.some(member => member.status !== 'offline' && (member.status === 'shell' || running(member).length > 0)) ?? false;

export function shellKindLabel({ kind, background }: Pick<ShellJob, 'kind' | 'background'>): string {
  return kind === 'monitor' ? 'monitor' : background ? tr("background") : tr("foreground");
}

export interface ShellLine {
  label: string;
  time: string;
  count: string;
  text: string;
}

export function shellLine({ main, foreground, since, jobs }: ShellWait, now: number): ShellLine {
  const time = formatElapsed(now - since);
  const label = main?.label?.trim() || (foreground ? tr("Command still running") : tr("Waiting for the shell result"));
  const multi = jobs.length > 1;
  const suffix = multi ? ' (' + jobs.length + ' shells)' : '';
  return { label, time, count: multi ? '×' + jobs.length : '', text: ['⏳ ' + label, time + suffix].join(' · ') };
}

export function shellBoxText({ foreground, jobs }: Pick<ShellWait, 'foreground' | 'jobs'>): string {
  if (foreground) return tr("The turn will resume when the active terminal command returns.");
  if (jobs.length > 1) return tr("The turn is over. {0} shell jobs are still running and their results arrive separately.", [jobs.length]);
  return tr("The turn is over. The next update will be the shell result.");
}

export type ShellStage = 'popcorn' | 'spin' | 'cobweb' | 'nap';
export interface ShellStageInfo {
  stage: ShellStage;
  from: number;
  emoji: string;
  text: string;
  help: string;
}

function milestone(stage: ShellStage, minutes: number, emoji: string, text: string, help: string): ShellStageInfo {
  return { stage, from: minutes * 60_000, emoji, text, help };
}

export const SHELL_STAGES: readonly ShellStageInfo[] = [
  milestone('popcorn', 0, '🍿', tr("Popcorn at the desk"),
    tr("First three minutes. The terminal is still busy and the character settles in with popcorn.")),
  milestone('spin', 3, '🪑', tr("The chair gets a turn"),
    tr("From minute three, the wait shows in the chair animation. The character fidgets and sometimes turns around.")),
  milestone('cobweb', 10, '🕸️', tr("A web starts to settle"),
    tr("Look for a web at ten minutes. It spreads if the wait reaches twenty.")),
  milestone('nap', 25, '😴', tr("Asleep at the desk"),
    tr("At twenty-five minutes the character finally nods off at the desk.")),
];

export function shellStage(elapsed: number): ShellStageInfo & { nextIn: number | null } {
  const age = Math.max(0, elapsed);
  const next = SHELL_STAGES.findIndex(milestone => milestone.from > age);
  return next < 0
    ? { ...SHELL_STAGES[SHELL_STAGES.length - 1], nextIn: null }
    : { ...SHELL_STAGES[next - 1], nextIn: SHELL_STAGES[next].from - age };
}

export function shellDoneKind(event: Pick<Activity, 'tool' | 'error'> | undefined): 'ok' | 'fail' | null {
  return event?.tool === SHELL_DONE_TOOL ? event.error ? 'fail' : 'ok' : null;
}
