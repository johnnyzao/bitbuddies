import type { AppearanceParts } from '../../../shared/appearance';
import type { DemoPermissionKind } from '../../../shared/demo/permission';
import { DemoSimulator } from '../../../shared/demo/simulator';
import { tr } from '../../../shared/i18n';
import type { MessageImage, MessageSettings } from '../../../shared/messages';
import type {
  Activity, AgentDetail, AgentInfo, BankedResetConsumeResult, BankedResetCredit,
  BankedResetsSnapshot, FeedItem, OfficeSnapshot, OutboxMessage,
  PermissionDecision, PermissionRequestInfo, RoomInfo,
} from '../../../shared/types';
import { DecisionReceipts } from './decision-receipts';
import { OfficeStream, type EventSourceLike, type StreamMessages } from './office-stream';

export { RECONNECT_BASE_MS, RECONNECT_MAX_MS, reconnectDelay, type EventSourceLike } from './office-stream';

export type ConnectionState = 'connecting' | 'open' | 'closed' | 'mock';

export interface StoreEvents extends StreamMessages {
  receipt: void;
  connection: ConnectionState;
  update: { build: string; current: string };
}

/** Rendering ports shared by the private office and a network-free Circuit visit. */
export type OfficeViewStore = Pick<OfficeStore,
  'snapshot' | 'mock' | 'replaying' | 'connection' | 'agent' | 'room' | 'feed' | 'on'>;

export interface StoreOptions {
  mock?: boolean;
  search?: string;
  /** URL of the browser entry, not the dynamically imported application chunk. */
  entryUrl?: string;
  eventSource?: (url: string) => EventSourceLike;
}

type ListenerSets = { [K in keyof StoreEvents]: Set<(payload: StoreEvents[K]) => void> };
type Frame = { data: OfficeSnapshot; received: number };
type CharacterUpdate = { name: string; seed: number; parts: AppearanceParts };
type ServerMessage = { message: OutboxMessage } | { error: string };

export function pageBuild(moduleUrl = import.meta.url): string | undefined {
  try {
    const path = new URL(moduleUrl).pathname;
    return path.match(/\/bundle\/(main-[\w-]+)\.js$/)?.[1];
  } catch {
    return undefined;
  }
}

export function mockOptionsFrom(search: string): { speed: number; sessions: number; seed?: number; codexNoQuota?: boolean } {
  const query = new URLSearchParams(search);
  const readNumber = (key: string) => Number(query.get(key)?.trim() || NaN);
  const speed = readNumber('speed');
  const sessions = readNumber('sessions');
  const seed = readNumber('seed');
  return {
    speed: Number.isFinite(speed) && speed > 0 ? Math.min(speed, 50) : 1,
    sessions: Number.isFinite(sessions) && sessions >= 0 ? Math.min(Math.floor(sessions), 40) : 12,
    ...(Number.isFinite(seed) && seed >= 0 ? { seed: Math.floor(seed) } : {}),
    ...(query.get('noquota') === '1' ? { codexNoQuota: true } : {}),
  };
}

const agentEndpoint = (id: string) => '/api/agents/' + encodeURIComponent(id);
const permissionEndpoint = (id: string) => '/api/permissions/' + encodeURIComponent(id);

function request(path: string, method: 'PUT' | 'POST' | 'DELETE', body: object): Promise<Response> {
  return fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function optionalJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

function errorText(body: unknown): string | undefined {
  if (!body || typeof body !== 'object' || !('error' in body)) return undefined;
  return typeof body.error === 'string' ? body.error : undefined;
}

export class OfficeStore {
  feed: FeedItem[] = [];
  connection: ConnectionState = 'connecting';
  pageBuildId: string | undefined;

  readonly mock: boolean;
  private readonly query: string;
  private readonly stream: OfficeStream;
  private readonly listeners: ListenerSets = {
    receipt: new Set(), snapshot: new Set(), feed: new Set(), notice: new Set(), connection: new Set(), update: new Set(),
  };
  private liveFrame?: Frame;
  private replayFrame?: OfficeSnapshot;
  private displayed: OfficeSnapshot | null = null;
  private readonly agents = new Map<string, AgentInfo>();
  private readonly rooms = new Map<string, RoomInfo>();
  private mockCodexCredits?: BankedResetCredit[];
  private notifiedUpdate = false;
  private simulation?: { engine: DemoSimulator; interval: ReturnType<typeof setInterval> };
  readonly receipts = new DecisionReceipts(() => this.publish('receipt', undefined), async id => {
    const response = await fetch(permissionEndpoint(id) + '/receipt', { cache: 'no-store', signal: AbortSignal.timeout(4500) });
    return response.ok ? (await response.json()).status : undefined;
  });
  private readonly pending = new Map<string, OutboxMessage>();
  private messageNumber = 0;

  constructor(options: StoreOptions = {}) {
    this.pageBuildId = pageBuild(options.entryUrl);
    this.mock = options.mock === true;
    this.query = options.search ?? globalThis.location?.search ?? '';
    const accept: { [K in keyof StreamMessages]: (value: StreamMessages[K]) => void } = {
      snapshot: frame => this.applySnapshot(frame),
      feed: batch => this.acceptFeed(batch),
      notice: notice => this.publish('notice', notice),
    };
    this.stream = new OfficeStream(options.eventSource ?? (path => new EventSource(path)), {
      state: state => this.setConnection(state),
      message: (key, value) => accept[key](value),
    });
  }

  get snapshot(): OfficeSnapshot | null { return this.displayed; }
  get liveSnapshot(): OfficeSnapshot | null { return this.liveFrame?.data ?? null; }
  get replaying(): boolean { return this.replayFrame !== undefined; }
  get nextRetryAt(): number | null { return this.stream.retryAt; }

  on<K extends keyof StoreEvents>(event: K, listener: (value: StoreEvents[K]) => void): () => void {
    const subscribers: Set<(value: StoreEvents[K]) => void> = this.listeners[event];
    subscribers.add(listener);
    return () => { subscribers.delete(listener); };
  }

  connect(): void {
    if (this.mock) this.startSimulation();
    else this.stream.start();
  }

  disconnect(): void {
    this.receipts.clear();
    this.stream.stop();
    if (this.simulation) clearInterval(this.simulation.interval);
    this.simulation = undefined;
  }

  reconnectNow(): void {
    if (!this.mock) this.stream.reconnect();
  }

  agent(id: string): AgentInfo | undefined { return this.agents.get(id); }
  room(id: string): RoomInfo | undefined { return this.rooms.get(id); }

  agentsInRoom(id: string): AgentInfo[] {
    return this.displayed?.agents.filter(agent => agent.roomId === id) ?? [];
  }

  async agentHistory(id: string): Promise<Activity[]> {
    if (!this.mock && !this.replaying) {
      const response = await fetch(agentEndpoint(id));
      if (response.ok) return ((await response.json()) as AgentDetail).history;
    }
    return this.agent(id)?.recent ?? [];
  }

  async setDemo(enabled: boolean): Promise<boolean> {
    return this.mock || (await request('/api/demo', 'POST', { enabled })).ok;
  }

  async checkUpdates(): Promise<boolean> {
    return !this.mock && (await request('/api/updates/check', 'POST', {})).ok;
  }

  pushReplay(frame: OfficeSnapshot): void {
    if (!this.replaying && this.liveFrame) this.liveFrame = { ...this.liveFrame, received: Date.now() };
    this.replayFrame = frame;
    this.show(frame);
  }

  stopReplay(): void {
    if (!this.replaying) return;
    this.replayFrame = undefined;
    const live = this.liveFrame;
    if (!live) {
      this.show(null);
      return;
    }
    const received = Date.now();
    const adjusted = { ...live.data, serverTime: live.data.serverTime + received - live.received };
    this.liveFrame = { data: adjusted, received };
    this.show(adjusted);
  }

  async permissionDetail(agentId: string, id: string): Promise<PermissionRequestInfo | undefined> {
    const permission = this.agent(agentId)?.permission;
    const match = permission?.id === id ? permission : undefined;
    if (this.mock || match?.input !== undefined) return match;
    const response = await fetch(permissionEndpoint(id));
    return response.ok ? (await response.json()) as PermissionRequestInfo : undefined;
  }

  simulateRequest(kind: DemoPermissionKind, hidden: readonly string[] = []): string | undefined {
    const engine = this.simulation?.engine;
    if (!engine) return undefined;
    const now = Date.now();
    const codex = kind === 'permission' ? engine.forcePermission(now, kind, 'codex', 120_000, hidden) : undefined;
    const agent = codex ?? engine.forcePermission(now, kind, 'claude', 120_000, hidden);
    if (agent) this.applySnapshot(engine.snapshot(now));
    return agent;
  }

  async decidePermission(id: string, decision: PermissionDecision): Promise<string | undefined> {
    const owner = this.liveSnapshot?.agents.find(agent => agent.permission?.id === id);
    const record = owner && this.receipts.begin(owner, id, decision.behavior);
    if (!this.mock) {
      let response: Response;
      try {
        response = await request(permissionEndpoint(id) + '/decision', 'POST', decision);
      } catch {
        record?.('unknown');
        return tr('No confirmation. Check this session before trying again.');
      }
      if (!response.ok) {
        record?.(response.status === 404 || response.status === 409 || response.status >= 500 ? 'unknown' : undefined);
        return errorText(await optionalJson(response)) ?? tr("Couldn't reply (error {0}).", [response.status]);
      }
      record?.(id.startsWith('demo:p:') ? 'simulated' : decision.behavior === 'terminal' ? 'terminal'
        : owner?.permission?.provider === 'codex' ? 'confirming' : 'received');
      return;
    }
    const engine = this.simulation?.engine;
    if (!engine?.decidePermission(id, decision)) {
      record?.();
      return tr("This request has already been answered.");
    }
    record?.('simulated');
    this.applySnapshot(engine.snapshot());
    return undefined;
  }

  saveCharacter(id: string, character: CharacterUpdate): Promise<string | undefined> {
    return this.changeCharacter(id, 'PUT', character);
  }

  resetCharacter(id: string): Promise<string | undefined> {
    return this.changeCharacter(id, 'DELETE', {});
  }

  private async changeCharacter(id: string, method: 'PUT' | 'DELETE', payload: object): Promise<string | undefined> {
    if (this.mock || this.replaying) return tr("Return to the live office to edit this character.");
    const response = await request(agentEndpoint(id) + '/character', method, payload).catch(() => undefined);
    if (!response) return tr("No connection to BitBuddies.");
    if (response.ok) return undefined;
    return errorText(await optionalJson(response)) ?? tr("Couldn't save the character (error {0}).", [response.status]);
  }

  async sendMessage(agentId: string, text: string, images?: MessageImage[], settings?: MessageSettings, receptionNotes = false): Promise<ServerMessage> {
    if (this.mock) return this.stageDemoMessage(agentId, text || tr('Image attachment'));
    const response = await request('/api/messages', 'POST', { agentId, text, ...(images?.length && { images }), ...(settings && { settings }), ...(receptionNotes && { receptionNotes }) });
    const body = await optionalJson(response);
    if (response.status === 201 && body && typeof body === 'object') return { message: body as OutboxMessage };
    const detail = errorText(body);
    return { error: detail === 'Invalid chat images.' ? tr('Invalid chat images.')
      : detail === 'Attach images in the session terminal.' ? tr('Attach images in the session terminal.')
      : detail === 'Model selection is unavailable for this session.' ? tr('Model selection is unavailable for this session.')
      : response.status === 413 && images?.length ? tr('These images are too large to send through BitBuddies.')
      : detail ?? tr('error {0}', [response.status]) };
  }

  async chatImageLimit(agentId: string): Promise<number> {
    if (this.mock) return 64 * 1024 * 1024;
    const url = '/api/messages/' + encodeURIComponent(agentId) + '/image-input';
    const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(5_000) });
    if (!response.ok) return 0;
    const { native, maxBytes } = await response.json();
    return native === true && Number.isSafeInteger(maxBytes) && maxBytes > 0 ? maxBytes : 0;
  }

  async messageStatus(id: string): Promise<OutboxMessage | null> {
    if (this.mock) {
      const message = this.pending.get(id);
      return message ? { ...message } : null;
    }
    const response = await fetch('/api/messages/' + encodeURIComponent(id), {
      cache: 'no-store', signal: AbortSignal.timeout(5_000),
    });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error(tr('error {0}', [response.status]));
    return (await response.json()) as OutboxMessage;
  }

  private ensureMockCodexCredits(now: number): BankedResetCredit[] {
    if (!this.mockCodexCredits) {
      const day = 24 * 60 * 60_000;
      this.mockCodexCredits = [
        {
          id: 'mock-credit-1',
          resetType: 'codexRateLimits',
          status: 'available',
          grantedAt: now - 5 * day,
          expiresAt: now + 9 * day,
          title: tr('Promotional reset'),
        },
        {
          id: 'mock-credit-2',
          resetType: 'codexRateLimits',
          status: 'available',
          grantedAt: now - 2 * day,
          expiresAt: now + 26 * day,
          title: tr('Compensation reset'),
        },
      ];
    }
    return this.mockCodexCredits;
  }

  async codexBankedResets(): Promise<{ data?: BankedResetsSnapshot; error?: string }> {
    if (this.mock) {
      const now = Date.now();
      const credits = this.ensureMockCodexCredits(now).map(credit => ({ ...credit }));
      return {
        data: {
          availableCount: credits.length,
          credits,
          fetchedAt: now,
        },
      };
    }
    const response = await fetch('/api/bitbuddies/codex/banked-resets').catch(() => undefined);
    if (!response) return { error: tr("No connection to BitBuddies.") };
    const body = await optionalJson(response);
    if (response.ok && body && typeof body === 'object') {
      return { data: body as BankedResetsSnapshot };
    }
    return { error: errorText(body) ?? tr("Couldn't load banked resets (error {0}).", [response.status]) };
  }

  async useCodexBankedReset(creditId?: string): Promise<{ data?: BankedResetConsumeResult; error?: string }> {
    if (this.mock) {
      const now = Date.now();
      const credits = this.ensureMockCodexCredits(now);
      const index = creditId ? credits.findIndex(credit => credit.id === creditId) : 0;
      if (index < 0 || credits.length === 0) {
        return {
          data: {
            outcome: 'noCredit',
            snapshot: { availableCount: credits.length, credits: credits.map(c => ({ ...c })), fetchedAt: now },
          },
        };
      }
      credits.splice(index, 1);
      return {
        data: {
          outcome: 'reset',
          snapshot: {
            availableCount: credits.length,
            credits: credits.map(credit => ({ ...credit })),
            fiveHour: { utilization: 0, resetsAt: now + 5 * 60 * 60_000 },
            fetchedAt: now,
          },
        },
      };
    }
    const idempotencyKey = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `reset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    const payload = creditId ? { creditId, idempotencyKey } : { idempotencyKey };
    const response = await request('/api/bitbuddies/codex/banked-resets/use', 'POST', payload).catch(() => undefined);
    if (!response) return { error: tr("No connection to BitBuddies.") };
    const body = await optionalJson(response);
    if (response.ok && body && typeof body === 'object') {
      return { data: body as BankedResetConsumeResult };
    }
    return { error: errorText(body) ?? tr("Couldn't apply the banked reset (error {0}).", [response.status]) };
  }

  private stageDemoMessage(agentId: string, text: string): ServerMessage {
    const agent = this.agent(agentId);
    if (!agent) return { error: tr("the office could not find this agent") };
    if (agent.status === 'offline' || agent.kind !== 'main' || !agent.canMessage) {
      return { error: tr("message delivery is unavailable for this session") };
    }
    const now = Date.now();
    const id = 'mock-' + now.toString(36) + '-' + ++this.messageNumber;
    const message = { id, agentId, status: 'queued', createdAt: now, updatedAt: now } satisfies OutboxMessage;
    this.pending.set(id, message);
    const engine = this.simulation?.engine;
    setTimeout(() => {
      const delivered = engine === this.simulation?.engine && !!engine?.receiveMessage(agentId, text);
      this.pending.set(id, {
        ...message,
        status: delivered ? 'delivered' : 'failed',
        updatedAt: Date.now(),
        ...(delivered ? {} : { error: tr('the agent left the office') }),
      });
      if (delivered && engine) this.applySnapshot(engine.snapshot());
    }, 1000);
    return { message: { ...message } };
  }

  private publish<K extends keyof StoreEvents>(event: K, payload: StoreEvents[K]): void {
    for (const listener of this.listeners[event]) {
      try {
        listener(payload);
      } catch (error) {
        console.error('[office store] Listener failed for ' + event, error);
      }
    }
  }

  private setConnection(state: ConnectionState): void {
    if (this.connection === state) return;
    this.connection = state;
    this.publish('connection', state);
  }

  private applySnapshot(data: OfficeSnapshot): void {
    const previous = this.liveFrame?.data;
    if (previous && previous.meta.startedAt === data.meta.startedAt && data.rev < previous.rev) return;
    this.liveFrame = { data, received: Date.now() };
    if (!this.replaying) this.show(data);

    const build = data.meta.build;
    const current = this.pageBuildId;
    if (!this.mock && !this.notifiedUpdate && current && build && current !== build) {
      this.notifiedUpdate = true;
      this.publish('update', { build, current });
    }
  }

  private show(frame: OfficeSnapshot | null): void {
    this.displayed = frame;
    this.agents.clear();
    for (const agent of frame?.agents ?? []) this.agents.set(agent.id, agent);
    this.rooms.clear();
    for (const room of frame?.rooms ?? []) this.rooms.set(room.id, room);
    if (frame) this.publish('snapshot', frame);
  }

  private acceptFeed(batch: FeedItem[]): void {
    if (!batch.length) return;
    const seen = new Set(this.feed.map(item => item.id));
    const additions: FeedItem[] = [];
    for (const item of batch) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      additions.push(item);
    }
    if (additions.length) {
      this.feed = [...this.feed, ...additions].slice(-200);
      this.publish('feed', additions);
    }
  }

  private startSimulation(): void {
    if (this.simulation) return;
    const engine = new DemoSimulator(mockOptionsFrom(this.query));
    const interval = setInterval(() => {
      const now = Date.now();
      const result = engine.tick(now);
      if (result.changed) this.applySnapshot(engine.snapshot(now));
      this.acceptFeed(result.feed);
      for (const notice of result.notices) this.publish('notice', notice);
    }, 250);
    this.simulation = { engine, interval };
    this.setConnection('mock');
    this.applySnapshot(engine.snapshot());
  }
}
