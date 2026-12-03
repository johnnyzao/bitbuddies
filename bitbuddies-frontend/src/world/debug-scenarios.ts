import type { Activity, AgentInfo, AgentStatus, RoomInfo } from '../../../shared/types';
import { hash32 } from '../../../shared/hash';
import type { SpawnOptions } from './debug';
import type { Sim } from './sim/sim';

const FIXTURE_NAMES = ['Lia', 'Otávio', 'Bruna', 'Caio', 'Iara', 'Rui', 'Nina', 'Davi', 'Tais', 'Ivo'];
const nameAt = (index: number) => FIXTURE_NAMES[index % FIXTURE_NAMES.length];

export class DebugScenarios {
  private sequence = 0;

  constructor(private readonly sim: Sim, private readonly now: () => number) {}

  next(): number { return ++this.sequence; }
  activity(kind: Activity['kind'], icon: string, text: string, tool?: string): Activity {
    const activity: Activity = { id: `dbg-act-${this.next()}`, kind, icon, text, at: this.now() };
    if (tool !== undefined) activity.tool = tool;
    return activity;
  }

  private venue(name: string): RoomInfo {
    for (const { info } of this.sim.rooms.values()) if (info.name === name) return info;
    const existing = this.sim.injected.rooms.find(room => room.name === name);
    if (existing) return existing;
    const used = new Set(this.sim.injected.rooms.map(room => room.slot));
    for (const { slot } of this.sim.rooms.values()) used.add(slot);
    let slot = 0;
    while (used.has(slot)) slot++;
    const id = `/debug/${name}`;
    const room = { id, name, path: id, slot, seed: hash32(id), createdAt: this.now() };
    this.sim.injected.rooms.push(room);
    return room;
  }

  private participant(fields: Pick<AgentInfo, 'id' | 'name' | 'roomId' | 'kind' | 'account' | 'sessionId' | 'title'> &
    Partial<Pick<AgentInfo, 'status' | 'parentId'>>): AgentInfo {
    const main = fields.kind === 'main';
    const at = this.now();
    const look = this.sequence % 2 ? 'f' : 'm';
    const agent: AgentInfo = {
      ...fields, look, role: main ? 'Main agent' : 'Explore', status: fields.status ?? 'working', recent: [],
      startedAt: at, lastEventAt: at, statusSince: at, seed: hash32(fields.id),
      stats: { toolCalls: 0, tokensIn: 0, tokensOut: 0, subagents: 0 },
      tasks: main ? [
        { id: '1', title: 'Test the world', status: 'in_progress' },
        { id: '2', title: 'Revisar', status: 'pending' },
      ] : [],
      activity: { id: `dbg-act-${this.next()}`, kind: 'edit', icon: '✏️', text: 'Editing world.ts', at },
    };
    this.sim.injected.agents.push(agent);
    return agent;
  }

  spawn(options: SpawnOptions, setShell: (agent: AgentInfo, shell: NonNullable<SpawnOptions['shell']>) => void): string {
    const room = this.venue(options.project ?? `test-project-${this.sequence + 1}`);
    const number = this.next();
    const sessionId = `dbg-sess-${number}`;
    const accounts = Array.from(this.sim.accounts.keys());
    const account = options.account ?? (accounts.length ? accounts[number % accounts.length] : '.claude');
    const shared = { roomId: room.id, account, sessionId };
    const id = `dbg:${number}`;
    const main = this.participant({ ...shared, id, kind: 'main', name: options.name ?? nameAt(number),
      status: options.status ?? 'working', title: `Test session ${number}` });
    if (options.shell) {
      setShell(main, options.shell);
      main.activity = this.activity('run', '💻', 'Executing em segundo plano', 'Bash');
    }
    for (let count = 0; count < (options.subs ?? 0); count++) {
      const kid = this.next();
      this.participant({ ...shared, id: `${sessionId}:sub${kid}`, kind: 'sub', parentId: id, name: nameAt(kid), title: 'Investigar o bug' });
    }
    return id;
  }

  editInjected(id: string, visit: (agent: AgentInfo) => AgentInfo): boolean {
    const roster = this.sim.injected.agents;
    const index = roster.findIndex(agent => agent.id === id);
    if (index < 0) return false;
    roster[index] = visit(roster[index]);
    return true;
  }

  status(id: string, status: AgentStatus, waitingFor?: string): boolean {
    return this.editInjected(id, previous => {
      const changedAt = this.now();
      const activity = status === 'waiting' ? this.activity('wait', '✋', 'Needs you') :
        status === 'done' || status === 'idle' ? this.activity('done', '✅', 'Finished') : this.activity('run', '💻', 'Running tests');
      return { ...previous, status, statusSince: changedAt,
        waitingFor: status === 'waiting' ? waitingFor ?? 'approve a permission' : undefined, activity };
    });
  }

  end(id: string): void {
    const roster = this.sim.injected.agents;
    const room = roster.find(agent => agent.id === id)?.roomId;
    this.sim.injected.agents = roster.filter(agent => agent.id !== id && agent.parentId !== id);
    if (room && !this.sim.injected.agents.some(agent => agent.roomId === room)) {
      this.sim.injected.rooms = this.sim.injected.rooms.filter(venue => venue.id !== room);
    }
  }
}
