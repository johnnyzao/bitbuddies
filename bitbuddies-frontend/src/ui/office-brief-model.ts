import type { AgentInfo, AgentStatus } from '../../../shared/types';
import { attentionQueue, DEADLINE_WINDOW } from './attention';
import { shellWait } from './shell-presentation';

export const QUIET_AFTER = 5 * 60_000;
export const AWAY_AFTER = 30_000;

type Reason = 'deadline' | 'queued' | 'request' | 'session' | 'shell' | 'quiet';
export interface Intervention { agent: AgentInfo; reason: Reason; since: number }

export function interventions(agents: readonly AgentInfo[], now: number, hidden: readonly string[], canAnswer: boolean): Intervention[] {
  const { requests, sessions } = attentionQueue(agents, now, hidden, canAnswer);
  const items: Intervention[] = requests.map(agent => {
    const card = agent.permission!;
    return { agent, since: card.createdAt, reason: card.expiresAt - now <= DEADLINE_WINDOW ? 'deadline'
      : card.queued ? 'queued' : 'request' };
  });
  for (const agent of sessions) items.push({ agent, reason: 'session', since: agent.statusSince });
  const seen = new Set(items.map(item => item.agent.id));
  const other: Intervention[] = [];
  for (const agent of agents) {
    if (seen.has(agent.id) || hidden.includes(agent.account)) continue;
    const wait = shellWait(agent, now);
    const since = Math.max(agent.lastEventAt, agent.statusSince);
    if (wait) other.push({ agent, reason: 'shell', since: wait.since });
    else if (agent.status === 'working' && since > 0 && now - since >= QUIET_AFTER) {
      other.push({ agent, reason: 'quiet', since });
    }
  }
  return items.concat(other.sort((a, b) => a.since - b.since));
}

// Compare only observations in this tab. Never retain conversation, tool input or paths.
type Observation = { status: AgentStatus; last: number; card?: string };
export const sessionKey = (agent: AgentInfo) => JSON.stringify([agent.account, agent.provider, agent.sessionId, agent.id]);
export function observe(agents: readonly AgentInfo[], hidden: readonly string[], now: number) {
  const visible = new Map<string, Observation>();
  for (const agent of agents) {
    if (agent.status === 'offline' || hidden.includes(agent.account) || !agent.sessionId) continue;
    const card = agent.permission && agent.permission.expiresAt > now ? agent.permission.id : undefined;
    visible.set(sessionKey(agent), { status: agent.status, last: agent.lastEventAt, card });
  }
  return visible;
}

export type Change = 'appeared' | 'request' | 'waiting' | 'finished' | 'updated';
export function changesSince(before: ReturnType<typeof observe>, after: ReturnType<typeof observe>) {
  const changes = new Map<string, Change>();
  for (const [key, next] of after) {
    const prev = before.get(key);
    if (next.card && next.card !== prev?.card) changes.set(key, 'request');
    else if (!prev) changes.set(key, 'appeared');
    else if (next.status === 'waiting' && prev.status !== 'waiting') changes.set(key, 'waiting');
    else if (next.status === 'done' && prev.status !== 'done') changes.set(key, 'finished');
    else if (next.last > prev.last || next.status !== prev.status || prev.card !== next.card) changes.set(key, 'updated');
  }
  return changes;
}
