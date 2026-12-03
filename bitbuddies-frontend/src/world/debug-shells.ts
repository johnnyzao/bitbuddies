import { SPECIAL, type ShellOutcome } from '../../../shared/activity';
import type { Activity, AgentInfo, AgentStatus, ShellJob } from '../../../shared/types';
import type { ShellJobInput, SpawnOptions } from './debug';

const DEFAULT_LABEL = 'Run the test suite';
const PRESERVED_STATUS = new Set<AgentStatus>(['waiting', 'offline', 'done']);
const RESULTS = { completed: 'ok', failed: 'failed', killed: 'killed' } as const satisfies Record<string, ShellOutcome>;
type Result = keyof typeof RESULTS;

export function debugJobs(inputs: readonly ShellJobInput[], id: () => string, now: () => number): ShellJob[] {
  return inputs.map(input => ({
    id: input.id ?? id(),
    label: input.label ?? DEFAULT_LABEL,
    command: input.command ?? 'npm test',
    startedAt: input.startedAt ?? now() - ((input.ageMinutes ?? 0) * 60_000) - ((input.ageSeconds ?? 0) * 1000),
    background: input.background ?? true,
    kind: input.kind ?? 'shell',
  }));
}

export function spawnJobInputs(plan: NonNullable<SpawnOptions['shell']>): ShellJobInput[] {
  return Array.from({ length: Math.max(1, Math.floor(plan.count ?? 1)) }, (_, index) => ({
    label: index ? `${plan.label ?? DEFAULT_LABEL} (${index + 1})` : plan.label,
    command: plan.command,
    ageMinutes: Math.max(0, (plan.ageMinutes ?? 0) - 0.5 * index),
    background: plan.background ?? true,
    kind: plan.kind,
  }));
}

function assignStatus(agent: AgentInfo, status: AgentStatus, at: () => number): void {
  if (agent.status !== status) {
    agent.status = status;
    agent.statusSince = at();
  }
}

export function applyDebugJobs(agent: AgentInfo, jobs: ShellJob[], now: () => number): void {
  agent.shells = jobs;
  if (PRESERVED_STATUS.has(agent.status)) return;
  let background = false;
  let earliest = Infinity;
  for (const job of jobs) {
    background ||= job.background;
    if (Number.isFinite(job.startedAt) && job.startedAt < earliest) earliest = job.startedAt;
  }
  if (background) {
    assignStatus(agent, 'shell', now);
    agent.statusSince = Math.min(agent.statusSince, earliest);
  } else {
    const empty = agent.status === 'shell' ? 'idle' : agent.status;
    assignStatus(agent, jobs.length ? 'working' : empty, now);
  }
}

export function ageDebugJobs(agent: AgentInfo, milliseconds: number): void {
  if (!agent.shells?.length) return;
  agent.shells = agent.shells.map(shell => ({ ...shell, startedAt: shell.startedAt - milliseconds }));
  if (agent.status === 'shell') agent.statusSince -= milliseconds;
}

export function finishDebugJobs(agent: AgentInfo, id: string, at: number, result: Result, all: boolean, after: AgentStatus): void {
  const queue = (agent.shells ?? []).slice().sort((a, b) => a.startedAt - b.startedAt);
  const completed = queue.splice(0, all ? queue.length : 1);
  const first = completed[0];
  const duration = first === undefined ? undefined : at - first.startedAt;
  const detail = completed.map(job => job.command ?? job.label).join(' | ') || undefined;
  const activity: Activity = { id, at, ...SPECIAL.shellDone(first?.label, RESULTS[result], duration, detail) };
  if (result === 'completed' && duration !== undefined) activity.durationMs = duration;
  agent.activity = activity;
  agent.recent = [...(agent.recent ?? []).slice(-29), activity];
  agent.shells = queue;
  assignStatus(agent, queue.some(job => job.background) ? 'shell' : queue.length ? 'working' : after, () => at);
}
