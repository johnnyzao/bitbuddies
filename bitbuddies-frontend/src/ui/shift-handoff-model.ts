import type { AgentInfo, DeliveryInfo, FeedItem, OfficeSnapshot } from '../../../shared/types';

const DAY = 86_400_000;
const KEY = 'bitbuddies:shift-handoff:consulted';

export class HandoffConsultations {
  private readonly memory = new Map<string, number>();

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null) {}

  private key(hidden: readonly string[]): string {
    return KEY + ':' + JSON.stringify([...new Set(hidden)].sort());
  }

  private latest(key: string): number {
    let stored = 0;
    try { stored = Number(this.storage?.getItem(key)); } catch { /* Continue without storage. */ }
    return Math.max(this.memory.get(key) ?? 0, Number.isFinite(stored) ? stored : 0);
  }

  window(now: number, hidden: readonly string[]): { from: number; to: number; first: boolean } {
    const saved = this.latest(this.key(hidden));
    return saved > 0 && saved <= now
      ? { from: saved, to: now, first: false }
      : { from: now - DAY, to: now, first: true };
  }

  consult(through: number, hidden: readonly string[]): void {
    const key = this.key(hidden);
    const next = Math.max(this.latest(key), through);
    this.memory.set(key, next);
    try { this.storage?.setItem(key, String(next)); } catch { /* Keep the in-memory checkpoint. */ }
  }
}

export type HandoffRow =
  | { kind: 'activity'; at: number; id: string; event: FeedItem }
  | { kind: 'delivery'; at: number; id: string; delivery: DeliveryInfo };

export interface HandoffProject {
  id: string;
  name: string;
  rows: HandoffRow[];
}

const normalizeDirectory = (path: string) => {
  const cleaned = path.replaceAll('\\', '/').replace(/\/+$/, '');
  return /^[a-z]:\//i.test(cleaned) ? cleaned.toLowerCase() : cleaned;
};

export function handoffProjects(options: {
  snapshot: Pick<OfficeSnapshot, 'rooms' | 'agents'>;
  feed: readonly FeedItem[];
  deliveries: readonly DeliveryInfo[];
  from: number;
  to: number;
  hidden: readonly string[];
}): HandoffProject[] {
  const { snapshot, feed, deliveries, from, to, hidden } = options;
  const agents = new Map(snapshot.agents.map(agent => [agent.id, agent]));
  const rooms = new Map(snapshot.rooms.map(room => [room.id, room]));
  const paths = new Map(snapshot.rooms.map(room => [normalizeDirectory(room.path), room]));
  const excluded = new Set(hidden);
  const inWindow = (at: number) => at > from && at <= to;
  const rows = new Map<string, HandoffProject>();

  const add = (id: string, name: string, row: HandoffRow) => {
    let group = rows.get(id);
    if (!group) rows.set(id, group = { id, name, rows: [] });
    group.rows.push(row);
  };

  // Keep the latest useful event per session, and use the live projection to backfill
  // sessions that no longer appear in the initial activity feed.
  const events = new Map<string, FeedItem>();
  const accept = (event: FeedItem) => {
    const { activity, agentId } = event;
    if (!inWindow(activity.at) || excluded.has(event.account ?? agents.get(agentId)?.account ?? '')) return;
    if (activity.kind === 'think' || activity.kind === 'ask' || activity.kind === 'wait') return;
    const previous = events.get(agentId);
    if (!previous || previous.activity.at < activity.at) events.set(agentId, event);
  };
  for (const event of feed) accept(event);
  for (const agent of snapshot.agents) {
    const room = rooms.get(agent.roomId);
    for (const activity of [agent.activity, ...agent.recent]) if (activity) accept({
      id: `${agent.id}:${activity.id}`, agentId: agent.id, agentName: agent.name,
      roomId: agent.roomId, roomName: room?.name ?? '', account: agent.account, activity,
    });
  }

  for (const delivery of deliveries) {
    if (!inWindow(delivery.finishedAt) || excluded.has(delivery.account)) continue;
    const known = delivery.agentId ? agents.get(delivery.agentId) : undefined;
    const agent = known?.account === delivery.account && known.sessionId === delivery.sessionId ? known : undefined;
    const path = normalizeDirectory(delivery.project ?? '');
    const room = (agent && rooms.get(agent.roomId)) || (path && paths.get(path));
    // Historical feeds retain the original project id after the room leaves the map.
    const historical = path && feed.find(item => normalizeDirectory(item.roomId) === path);
    add(room ? room.id : historical ? historical.roomId : path || '',
      (room ? room.name : historical ? historical.roomName : '') || path.split('/').at(-1) || '',
      { kind: 'delivery', at: delivery.finishedAt, id: delivery.id, delivery });
    const covered = agent?.id ?? delivery.agentId;
    const prior = covered ? events.get(covered) : undefined;
    if (prior && prior.activity.at <= delivery.finishedAt && (prior.account ?? agents.get(prior.agentId)?.account) === delivery.account) {
      events.delete(prior.agentId);
    }
  }

  for (const event of events.values()) {
    add(event.roomId, rooms.get(event.roomId)?.name ?? event.roomName,
      { kind: 'activity', at: event.activity.at, id: event.id, event });
  }
  for (const project of rows.values()) project.rows.sort((a, b) => b.at - a.at);
  return [...rows.values()].sort((a, b) => b.rows[0].at - a.rows[0].at);
}

export type HandoffDecision = { agent: AgentInfo; route: 'request' | 'session' };

export function handoffDecisions(agents: readonly AgentInfo[], now: number, hidden: readonly string[]): HandoffDecision[] {
  const excluded = new Set(hidden);
  const pending: HandoffDecision[] = [];
  for (const agent of agents) {
    if (excluded.has(agent.account) || agent.status === 'offline' || agent.status === 'done') continue;
    if (agent.permission && agent.permission.expiresAt > now) pending.push({ agent, route: 'request' });
    else if (agent.status === 'waiting') pending.push({ agent, route: 'session' });
  }
  return pending.sort((a, b) => (a.agent.permission?.createdAt ?? a.agent.statusSince) - (b.agent.permission?.createdAt ?? b.agent.statusSince));
}
