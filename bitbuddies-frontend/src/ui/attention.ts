import type { AgentInfo } from '../../../shared/types';

export type AttentionRoute = 'request' | 'session';

export function attentionRoute(agent: AgentInfo, now: number, hidden: readonly string[], canAnswer = true): AttentionRoute | undefined {
  if (agent.status === 'offline' || agent.status === 'done' || hidden.includes(agent.account)) return;
  if (agent.permission && agent.permission.expiresAt > now) return canAnswer ? 'request' : 'session';
  if (agent.status === 'waiting') return 'session';
}

export const DEADLINE_WINDOW = 60_000;

export function nextInQueue(queue: readonly AgentInfo[], current?: string): AgentInfo | undefined {
  if (!queue.length) return;
  return queue[(queue.findIndex(agent => agent.id === current) + 1) % queue.length];
}

function compareRequests(a: AgentInfo, b: AgentInfo, now: number): number {
  const first = a.permission!, second = b.permission!;
  if (Math.min(first.expiresAt, second.expiresAt) <= now + DEADLINE_WINDOW && first.expiresAt !== second.expiresAt) {
    return first.expiresAt - second.expiresAt;
  }
  return (second.queued ?? 0) - (first.queued ?? 0) || first.createdAt - second.createdAt;
}

export function attentionQueue(agents: readonly AgentInfo[], now: number, hidden: readonly string[], canAnswer = true) {
  const requests: AgentInfo[] = [], sessions: AgentInfo[] = [];
  for (const agent of agents) {
    const route = attentionRoute(agent, now, hidden, canAnswer);
    if (route === 'request') requests.push(agent);
    if (route === 'session') sessions.push(agent);
  }
  requests.sort((a, b) => compareRequests(a, b, now));
  sessions.sort((a, b) => a.statusSince - b.statusSince);
  return { requests, sessions };
}
