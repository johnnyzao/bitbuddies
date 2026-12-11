import type { AgentInfo, OfficeSnapshot } from '../../../shared/types';
import type { OfficeDotView } from '../net/office-dot';
import { orderAgents, orderRooms } from './dock-order';
import { groupRooms, type AgentNode, type RoomGroup } from './model';

export type DockEmpty = { kind: 'search'; query: string } | { kind: 'accounts' | 'sessions' };

export type DotDockNode = AgentNode & { project: string };

function dotMembers(agents: readonly AgentInfo[], dot: OfficeDotView): Set<string> {
  const tickets = new Map(dot.requests.filter(request => request.sessionId).map(request => [request.requestId, request.sessionId]));
  const selected = new Set(agents.filter(agent =>
    agent.kind === 'main' && agent.dot?.name === dot.name && tickets.get(agent.dot.requestId) === agent.sessionId,
  ).map(agent => agent.id));
  // Keep the hierarchy reported by the real session: the Dot never replaces parentId.
  for (const agent of agents) if (agent.kind === 'sub' && agent.parentId && selected.has(agent.parentId)) selected.add(agent.id);
  return selected;
}

export function dockView(
  snapshot: Pick<OfficeSnapshot, 'rooms' | 'agents' | 'accounts'> | null,
  query: string, muted: readonly string[], officeIsEmpty: () => boolean, dot: OfficeDotView | null = null,
) {
  const search = query.trim();
  const hidden = new Set(muted);
  const accounts = snapshot && snapshot.accounts.length > 1 ? snapshot.accounts : [];
  const filter = { query: search, hiddenAccounts: hidden };
  const delegated = snapshot && dot ? dotMembers(snapshot.agents, dot) : new Set<string>();
  const ordinary = snapshot && delegated.size ? { ...snapshot, agents: snapshot.agents.filter(agent => !delegated.has(agent.id)) } : snapshot;
  const groups = orderRooms(groupRooms(ordinary, filter), group => group.room.id);
  const dotNodes: DotDockNode[] = snapshot && delegated.size
    ? groupRooms({ ...snapshot, agents: snapshot.agents.filter(agent => delegated.has(agent.id)) }, filter)
      .flatMap(group => group.nodes.map(node => ({ ...node, project: group.room.name })))
      .sort((a, b) => b.agent.startedAt - a.agent.startedAt)
    : [];
  const arranging = new Map(groups.map(group => [group.room.id, orderAgents(group.room.id, group.nodes, node => node.agent.sessionId)]));
  let empty: DockEmpty | null = null;
  if (!groups.length && !dotNodes.length) {
    const filtering = search !== '' || hidden.size > 0;
    if (filtering || !officeIsEmpty()) {
      empty = filtering && snapshot?.agents.length
        ? search ? { kind: 'search', query: search } : { kind: 'accounts' }
        : { kind: 'sessions' };
    }
  }
  return { accounts, groups, arranging, empty, dotNodes };
}

export function dockRoomPresence(room: RoomGroup): number {
  return room.agents.reduce((total, agent) => total + Number(agent.status !== 'offline'), 0);
}

export function toggleDockAccount(hidden: readonly string[], account: string): string[] {
  const toggled = new Set(hidden);
  if (!toggled.delete(account)) toggled.add(account);
  return [...toggled];
}
