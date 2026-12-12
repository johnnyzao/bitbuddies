import { parseAppearanceParts, type AppearanceParts } from '../../../shared/appearance';
import { hash32 } from '../../../shared/hash';
import { tr } from '../../../shared/i18n';
import type { Activity, ActivityKind, AgentInfo, AgentKind, AgentStatus, FeedItem, OfficeSnapshot, Provider, RoomInfo } from '../../../shared/types';
import type { ConnectionState, OfficeViewStore, StoreEvents } from '../net/store';
import type { RemoteInteriorPeer } from '../world';

export interface CircuitVisitRoom {
  name: string;
  slot?: number;
  seed?: number;
}

export interface CircuitVisitAgent {
  room: number;
  name: string;
  status: Exclude<AgentStatus, 'offline'>;
  kind?: AgentKind;
  provider?: Provider;
  look?: 'f' | 'm';
  seed?: number;
  appearanceSeed?: number;
  parts?: AppearanceParts;
  activityKind?: ActivityKind;
}

export interface CircuitVisitState {
  officeId: string;
  officeName: string;
  visitorName: string;
  interior?: {
    rooms: CircuitVisitRoom[];
    agents?: CircuitVisitAgent[];
  };
  interiorPeers?: RemoteInteriorPeer[];
}

function activityLabel(kind: ActivityKind): string {
  switch (kind) {
    case 'prompt': return tr("Prompt");
    case 'think': return tr("Thinking");
    case 'respond': return tr("Responding");
    case 'read': return tr("Reading");
    case 'search': return tr("Searching");
    case 'edit': return tr("Editing");
    case 'write': return tr("Writing");
    case 'run': return tr("Running");
    case 'test': return tr("Testing");
    case 'git': return 'Git';
    case 'web': return tr("Browsing web");
    case 'browser': return tr("Browser");
    case 'plan': return tr("Planning");
    case 'delegate': return tr("Delegating");
    case 'communicate': return tr("Communicating");
    case 'ask': return tr("Asking");
    case 'mcp': return 'MCP';
    case 'skill': return tr("Skill");
    case 'wait': return tr("Waiting");
    case 'error': return tr("Error");
    case 'compact': return tr("Compacting");
    case 'done': return tr("Done");
    case 'other': return tr("Working");
  }
}


const feedCapacity = 200;
const agentCapacity = 30;

/**
 * Builds display data from the Circuit allowlist, never from the owner's OfficeStore.
 * Frames carry only the latest kind, so record changes once, at observation time.
 */
export class VisitStore implements OfficeViewStore {
  readonly mock = false;
  readonly replaying = false;
  snapshot: OfficeSnapshot | null = null;
  connection: ConnectionState = 'connecting';
  feed: FeedItem[] = [];
  private readonly subscribers: { [K in keyof StoreEvents]: Set<(value: StoreEvents[K]) => void> } = {
    receipt: new Set(), snapshot: new Set(), feed: new Set(), connection: new Set(), update: new Set(), notice: new Set(),
  };
  private agents = new Map<string, AgentInfo>();
  private rooms = new Map<string, RoomInfo>();
  private eventNumber = 0;

  on<K extends keyof StoreEvents>(event: K, callback: (value: StoreEvents[K]) => void): () => void {
    const listeners = this.subscribers[event];
    listeners.add(callback);
    return () => { listeners.delete(callback); };
  }

  agent(id: string): AgentInfo | undefined { return this.agents.get(id); }
  room(id: string): RoomInfo | undefined { return this.rooms.get(id); }

  update(state: CircuitVisitState, now = Date.now()): void {
    const previous = this.snapshot;
    const connection = Array.isArray(state.interior?.agents) ? 'open' : 'closed';
    const rooms: RoomInfo[] = (state.interior?.rooms ?? []).map((room, index) => {
      const roomKey = room.slot === undefined ? String(index) : `slot:${room.slot}`;
      const id = `visit:${state.officeId}:room:${roomKey}`;
      return {
        id, name: room.name, path: '', slot: room.slot ?? index,
        seed: room.seed ?? hash32(`${id}:${room.name}`),
        createdAt: this.rooms.get(id)?.createdAt ?? now,
      };
    });

    const occurrences = new Map<string, number>();
    const agents = new Map<string, AgentInfo>();
    const fresh: FeedItem[] = [];
    for (const publicAgent of state.interior?.agents ?? []) {
      const room = rooms[publicAgent.room];
      if (!room) continue;
      const seed = publicAgent.seed ?? hash32(`${room.id}:${publicAgent.name}`);
      const key = JSON.stringify([room.id, seed, publicAgent.name, publicAgent.kind ?? 'main']);
      const occurrence = occurrences.get(key) ?? 0;
      occurrences.set(key, occurrence + 1);
      const id = `visit:agent:${key}:${occurrence}`;
      const prior = this.agents.get(id);
      const kind = publicAgent.activityKind;
      const text = kind && activityLabel(kind);
      let activity: Activity | undefined;
      let recent = prior?.recent ?? [];
      if (kind && text) {
        activity = prior?.activity?.kind === kind ? prior.activity
          : { id: `visit:event:${++this.eventNumber}`, kind, icon: '·', text, at: now };
        if (activity !== prior?.activity) {
          recent = [...recent, activity].slice(-agentCapacity);
          fresh.push({ id: activity.id, activity, agentId: id, agentName: publicAgent.name, roomId: room.id, roomName: room.name });
        }
      }
      const parts = parseAppearanceParts(publicAgent.parts);
      agents.set(id, {
        id, roomId: room.id, seed, activity, recent,
        kind: publicAgent.kind ?? 'main',
        ...(publicAgent.provider ? { provider: publicAgent.provider } : {}),
        name: publicAgent.name,
        look: publicAgent.look ?? ((seed & 1) ? 'f' : 'm'),
        role: '', sessionId: id, account: '', tasks: [],
        status: publicAgent.status,
        statusSince: prior?.status === publicAgent.status ? prior.statusSince : now,
        startedAt: prior?.startedAt ?? now,
        lastEventAt: activity?.at ?? prior?.lastEventAt ?? now,
        stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
        ...(publicAgent.appearanceSeed !== undefined ? { appearanceSeed: publicAgent.appearanceSeed } : {}),
        ...(parts ? { parts } : {}),
      });
    }

    this.agents = agents;
    this.rooms = new Map(rooms.map(room => [room.id, room]));
    this.snapshot = {
      rev: (previous?.rev ?? 0) + 1,
      serverTime: now,
      rooms,
      agents: [...agents.values()],
      accounts: [],
      meta: { demo: false, sources: [], startedAt: previous?.meta.startedAt ?? now, version: 'circuit-visit' },
    };
    if (fresh.length) this.feed = [...this.feed, ...fresh].slice(-feedCapacity);
    if (this.connection !== connection) {
      this.connection = connection;
      for (const listener of this.subscribers.connection) listener(connection);
    }
    for (const listener of this.subscribers.snapshot) listener(this.snapshot);
    if (fresh.length) for (const listener of this.subscribers.feed) listener(fresh);
  }
}
