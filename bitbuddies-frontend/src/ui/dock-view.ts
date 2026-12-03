import type { OfficeSnapshot } from '../../../shared/types';
import { orderAgents, orderRooms } from './dock-order';
import { groupRooms, type RoomGroup } from './model';

export type DockEmpty = { kind: 'search'; query: string } | { kind: 'accounts' | 'sessions' };

export function dockView(snapshot: Pick<OfficeSnapshot, 'rooms' | 'agents' | 'accounts'> | null, query: string, muted: readonly string[], officeIsEmpty: () => boolean) {
  const search = query.trim();
  const hidden = new Set(muted);
  const accounts = snapshot && snapshot.accounts.length > 1 ? snapshot.accounts : [];
  const groups = orderRooms(groupRooms(snapshot, { query: search, hiddenAccounts: hidden }), group => group.room.id);
  const arranging = new Map(groups.map(group => [group.room.id, orderAgents(group.room.id, group.nodes, node => node.agent.sessionId)]));
  let empty: DockEmpty | null = null;
  if (!groups.length) {
    const filtering = search !== '' || hidden.size > 0;
    if (filtering || !officeIsEmpty()) {
      empty = filtering && snapshot?.agents.length
        ? search ? { kind: 'search', query: search } : { kind: 'accounts' }
        : { kind: 'sessions' };
    }
  }
  return { accounts, groups, arranging, empty };
}

export function dockRoomPresence(room: RoomGroup): number {
  return room.agents.reduce((total, agent) => total + Number(agent.status !== 'offline'), 0);
}

export function toggleDockAccount(hidden: readonly string[], account: string): string[] {
  const toggled = new Set(hidden);
  if (!toggled.delete(account)) toggled.add(account);
  return [...toggled];
}
