import type { AgentInfo, OfficeSnapshot, RoomInfo } from '../../../shared/types';
import type { OfficeStore } from './store';

type PlantAgent = Pick<AgentInfo, 'id' | 'sessionId' | 'roomId' | 'kind' | 'parentId' | 'account'
  | 'name' | 'look' | 'seed' | 'appearanceSeed' | 'provider' | 'status' | 'statusSince' | 'startedAt' | 'lastEventAt'>
  & { tokensIn: number; tokensOut: number };
type Floor = { rooms: Omit<RoomInfo, 'path' | 'effect'>[]; agents: PlantAgent[] };
type Machine = { origin: string; name: string; online: boolean; binding?: string; floor?: Floor };

export type ExecutorAction = 'chat' | 'terminal' | 'deliveries' | 'preview';
export type ExecutorSession = { machine: Machine; agent: PlantAgent };

const PROJECTION = 'executor:';
const projectedId = (origin: string, id: string): string => PROJECTION + JSON.stringify([origin, id]);

export function executorSessionUrl(target: ExecutorSession, action: ExecutorAction): string {
  const url = new URL('/', target.machine.origin);
  url.search = new URLSearchParams({
    view: 'chat', agent: target.agent.id, session: target.agent.sessionId,
    'executor-action': action, 'executor-binding': target.machine.binding ?? '',
  }).toString();
  return url.href;
}

export function parseExecutorAction(params: URLSearchParams): { action: ExecutorAction; session: string } | undefined {
  const action = params.get('executor-action');
  const session = params.get('session');
  if (!session || !['chat', 'terminal', 'deliveries', 'preview'].some(item => item === action)) return;
  return { action: action as ExecutorAction, session };
}

export function decodePlant(body: unknown, current: string, previous: readonly Machine[] = []): Machine[] {
  const rows = (body as { machines?: unknown } | null)?.machines;
  if (!Array.isArray(rows)) return [];
  const scheme = new URL(current).protocol;
  const seen = new Set([current]);
  return rows.flatMap(row => {
    if (typeof row?.name !== 'string' || typeof row.origin !== 'string') return [];
    try {
      const { protocol, origin } = new URL(row.origin);
      if (origin !== row.origin || scheme !== protocol || seen.has(origin)) return [];
      seen.add(origin);
      const online = row.online === true && /^[a-f0-9]{64}$/.test(row.binding) && Array.isArray(row.rooms) && Array.isArray(row.agents);
      return [{ origin, name: row.name, online, binding: online ? row.binding as string : undefined, floor: online ? { rooms: row.rooms, agents: row.agents }
        : previous.find(machine => machine.origin === origin)?.floor }];
    } catch { return []; }
  });
}

export function projectPlant(local: OfficeSnapshot | null, machines: readonly Machine[]): OfficeSnapshot | null {
  if (!local || machines.length === 0) return local;
  const rooms = [...local.rooms];
  const agents = [...local.agents];
  const roomIds = new Set(rooms.map(room => room.id));
  const agentIds = new Set(agents.map(agent => agent.id));
  let slot = Math.max(0, ...rooms.map(room => room.slot)) + 1;
  for (const { origin, name, online, floor } of machines) {
    if (!floor) continue;
    const mapped = new Set<string>();
    for (const room of [...floor.rooms].sort((a, b) => a.slot - b.slot)) {
      const id = projectedId(origin, room.id);
      if (roomIds.has(id)) continue;
      roomIds.add(id);
      mapped.add(room.id);
      rooms.push({ ...room, id, name: room.name + ' · ' + name, path: '', slot: slot++ });
    }
    for (const source of floor.agents) {
      const id = projectedId(origin, source.id);
      if (agentIds.has(id) || !mapped.has(source.roomId)) continue;
      agentIds.add(id);
      agents.push({
        id, roomId: projectedId(origin, source.roomId), sessionId: projectedId(origin, source.sessionId),
        parentId: source.parentId ? projectedId(origin, source.parentId) : undefined,
        kind: source.kind, provider: source.provider, name: source.name, look: source.look, role: '', account: '',
        seed: source.seed, appearanceSeed: source.appearanceSeed, status: online ? source.status : 'offline',
        statusSince: source.statusSince, lastEventAt: source.lastEventAt, startedAt: source.startedAt,
        tasks: [], recent: [], stats: { toolCalls: 0, tokensIn: source.tokensIn, tokensOut: source.tokensOut, subagents: 0 },
      });
    }
  }
  // This is a canvas projection, never the action store or the scene published to Circuit.
  return { ...local, rooms, agents };
}

export class ExecutorPlant {
  machines: readonly Machine[] = [];
  private readonly listeners = new Set<() => void>();
  private abort?: AbortController;

  constructor(private readonly local: OfficeStore, private readonly current: string) {}

  get mock(): boolean { return this.local.mock; }
  get snapshot(): OfficeSnapshot | null {
    return this.local.replaying ? this.local.snapshot : projectPlant(this.local.snapshot, this.machines);
  }

  isProjected(type: 'agent' | 'room', id: string): boolean {
    return id.startsWith(PROJECTION) && !(type === 'agent' ? this.local.agent(id) : this.local.room(id));
  }

  target(id: string): ExecutorSession | undefined {
    if (!this.isProjected('agent', id) || this.local.replaying) return;
    for (const machine of this.machines) {
      const agent = machine.floor?.agents.find(agent => projectedId(machine.origin, agent.id) === id);
      if (agent) return { machine, agent };
    }
  }

  on(_event: 'snapshot', listener: (snapshot: OfficeSnapshot) => void): () => void {
    const publish = () => {
      const frame = this.snapshot;
      if (frame) listener(frame);
    };
    return this.subscribe(publish);
  }

  subscribe(listener: () => void): () => void {
    const off = this.local.on('snapshot', listener);
    this.listeners.add(listener);
    return () => { off(); this.listeners.delete(listener); };
  }

  start(): void {
    if (this.abort) return;
    const abort = this.abort = new AbortController();
    const refresh = async () => {
      let next: readonly Machine[];
      try {
        const response = await fetch('/api/office-plant', { cache: 'no-store', credentials: 'same-origin',
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(6000)]) });
        if ([401, 403, 404, 421].includes(response.status)) next = [];
        else if (response.ok) next = decodePlant(await response.json(), this.current, this.machines);
        else next = this.machines.map(row => ({ ...row, online: false }));
      } catch {
        next = this.machines.map(row => ({ ...row, online: false }));
      }
      if (abort.signal.aborted) return;
      this.machines = next;
      for (const listener of this.listeners) listener();
      timer = setTimeout(() => { void refresh(); }, 4000);
    };
    let timer: ReturnType<typeof setTimeout>;
    abort.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
    void refresh();
  }

  stop(): void {
    this.abort?.abort();
    this.abort = undefined;
    this.machines = [];
    for (const listener of this.listeners) listener();
  }
}
