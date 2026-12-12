import type { AccountInfo, AgentInfo, AgentStatus, OfficeSnapshot, RoomInfo, TaskItem } from '../../../shared/types';
import { tr } from '../../../shared/i18n';
import { teamSeat } from './intelligence-hierarchy';
import { normalizeSearch } from './format';
import { shellCounterWaits, shellDoneKind } from './shell-presentation';

export * from './shell-presentation';

const state = {
  waiting: { label: tr("Needs you"), line: tr("Needs you"), priority: 0 },
  shell: { label: tr("Waiting on shell"), line: tr("Waiting for the shell to finish"), priority: 1 },
  working: { label: tr("Working"), line: tr("Working…"), priority: 2 },
  idle: { label: tr("Idle"), line: tr("Waiting for instructions"), priority: 3 },
  done: { label: tr("Done"), line: tr("Finished the task"), priority: 4 },
  offline: { label: tr("Leaving"), line: tr("Leaving the office"), priority: 5 },
} satisfies Record<AgentStatus, { label: string; line: string; priority: number }>;

export const STATUS_LABEL = Object.fromEntries(Object.entries(state).map(([key, info]) => [key, info.label])) as Record<AgentStatus, string>;
export const statusLabel = (status: AgentStatus): string => STATUS_LABEL[status];

export function activityFallback({ status, waitingFor }: Pick<AgentInfo, 'status' | 'waitingFor'>): string {
  return status === 'waiting' && waitingFor ? tr("Needs you: {0}", [waitingFor]) : state[status]?.line ?? state.idle.line;
}

/** The snapshot retains the last recorded event, which need not be current once the agent rests. */
export function currentAgentActivity({ status, activity }: Pick<AgentInfo, 'status' | 'activity'>): AgentInfo['activity'] {
  if (status === 'idle' && activity?.kind !== 'done' && !shellDoneKind(activity)) return undefined;
  return activity;
}

export const roleLabel = ({ kind, role }: Pick<AgentInfo, 'kind' | 'role'>): string =>
  role || (kind === 'main' ? tr("Main agent") : tr("Subagent"));
export const isPresent = ({ status }: Pick<AgentInfo, 'status'>): boolean => status !== 'offline';

export interface Counters {
  rooms: number;
  agents: number;
  working: number;
  subagents: number;
  waiting: number;
  shells: number;
}

export function computeCounters(office: Pick<OfficeSnapshot, 'rooms' | 'agents'> | null, now = Date.now()): Counters {
  const waiters = shellCounterWaits(office?.agents ?? [], now);
  const blocked = new Set<string>();
  let shells = 0;
  for (const { wait, agent } of waiters) {
    shells += wait.jobs.length || 1;
    if (wait.foreground) blocked.add(agent.id);
  }

  const counts: Counters = { rooms: office?.rooms.length ?? 0, agents: 0, working: 0, subagents: 0, waiting: 0, shells };
  for (const member of office?.agents ?? []) {
    if (!isPresent(member)) continue;
    counts.agents += 1;
    if (member.kind === 'sub' && member.status !== 'done') counts.subagents += 1;
    switch (member.status) {
      case 'working': if (!blocked.has(member.id)) counts.working += 1; break;
      case 'waiting': counts.waiting += 1; break;
    }
  }
  return counts;
}

export const waitingAgents = (agents: readonly AgentInfo[]): AgentInfo[] =>
  agents.filter(agent => agent.status === 'waiting').sort((first, second) => first.statusSince - second.statusSince);

export interface TaskProgress {
  completed: number;
  inProgress: number;
  total: number;
}

function countTasks(tasks: Iterable<Pick<TaskItem, 'status'>>, out: TaskProgress): TaskProgress {
  for (const { status } of tasks) {
    out.total += 1;
    if (status === 'in_progress') out.inProgress += 1;
    if (status === 'completed') out.completed += 1;
  }
  return out;
}

const noTasks = (): TaskProgress => ({ completed: 0, inProgress: 0, total: 0 });

export const taskProgress = (tasks: readonly Pick<TaskItem, 'status'>[]): TaskProgress => countTasks(tasks, noTasks());

export function aggregateTasks(agents: readonly Pick<AgentInfo, 'tasks'>[]): TaskProgress {
  const total = noTasks();
  for (const agent of agents) countTasks(agent.tasks, total);
  return total;
}

export interface AgentFilter {
  query: string;
  hiddenAccounts: ReadonlySet<string>;
}

export interface AgentNode {
  agent: AgentInfo;
  subs: AgentInfo[];
  subTotal: number;
}

export interface RoomGroup {
  room: RoomInfo;
  accounts: string[];
  nodes: AgentNode[];
  agents: AgentInfo[];
  tasks: TaskProgress;
  matches: number;
}

type Search = (member: AgentInfo, room?: RoomInfo, account?: AccountInfo) => boolean;
function queryMatcher(raw: string): Search {
  const query = normalizeSearch(raw);
  if (!query) return () => true;
  const words = query.split(/\s+/);
  return (member, room, account) => {
    const fields = [member.name, roleLabel(member), member.title, room?.name, room?.path, member.activity?.text, member.dot?.name];
    if (account) fields.push(account.short, account.name, account.email, account.id, account.provider === 'codex' ? 'Codex' : undefined);
    if (member.status === 'shell') fields.push(statusLabel('shell'));
    for (const job of member.shells ?? []) fields.push('shell ' + job.label);
    const searchable = normalizeSearch(fields.filter(field => field).join(' \u0001 '));
    return words.every(word => searchable.includes(word));
  };
}

export const matchesQuery = (member: AgentInfo, room: RoomInfo | undefined, account: AccountInfo | undefined, query: string): boolean =>
  queryMatcher(query)(member, room, account);

const arrival = (a: AgentInfo, b: AgentInfo) => a.startedAt - b.startedAt || a.id.localeCompare(b.id);

function appendRow<T>(table: Map<string, T[]>, key: string, value: T): void {
  const row = table.get(key);
  if (row) row.push(value);
  else table.set(key, [value]);
}

export function groupRooms(office: Pick<OfficeSnapshot, 'rooms' | 'agents' | 'accounts'> | null, filter?: AgentFilter): RoomGroup[] {
  if (!office) return [];
  const users = new Map(office.accounts.map(account => [account.id, account]));
  const allowed = (agent: AgentInfo) => !filter?.hiddenAccounts.has(agent.account);
  const find = queryMatcher(filter?.query ?? '');
  const filtered = Boolean(filter?.query.trim() || filter?.hiddenAccounts.size);
  const teams = new Map<string, AgentInfo[]>();
  for (const member of office.agents) appendRow(teams, member.roomId, member);

  return office.rooms.slice().sort((a, b) => a.slot - b.slot).flatMap(room => {
    const members = teams.get(room.id)?.sort(arrival) ?? [];
    const resident = new Set(members.map(agent => agent.id));
    const roots: AgentInfo[] = [];
    const reports = new Map<string, AgentInfo[]>();
    const accepts = (agent: AgentInfo) => allowed(agent) && find(agent, room, users.get(agent.account));

    for (const member of members) {
      const seat = teamSeat(member);
      const supervisor = seat && !seat.orchestrator ? seat.leaderId : member.kind === 'sub' ? member.parentId : undefined;
      if (supervisor && resident.has(supervisor)) appendRow(reports, supervisor, member);
      else roots.push(member);
    }
    let matches = 0;
    const nodes = roots.flatMap(member => {
      const direct = reports.get(member.id) ?? [];
      // The circuit has two levels. Keep native children of a worker next to that worker.
      const children = teamSeat(member)?.orchestrator
        ? direct.flatMap(child => teamSeat(child) ? [child, ...reports.get(child.id) ?? []] : [child])
        : direct;
      const directMatch = accepts(member);
      const subs = children.filter(directMatch ? allowed : accepts);
      if (!directMatch && subs.length === 0) return [];
      matches += subs.length + Number(directMatch);
      return [{ agent: member, subs, subTotal: children.length }];
    });
    if (filtered && !nodes.length) return [];

    return [{ room, accounts: accountsOf(members, office.accounts), nodes, agents: members, tasks: aggregateTasks(members), matches }];
  });
}

export function accountsOf(agents: readonly Pick<AgentInfo, 'account'>[], order: readonly Pick<AccountInfo, 'id'>[]): string[] {
  const pending = new Set(agents.map(member => member.account));
  const result = order.flatMap(account => pending.delete(account.id) ? [account.id] : []);
  return result.concat(Array.from(pending));
}

export function sortByUrgency(agents: readonly AgentInfo[]): AgentInfo[] {
  return agents.slice().sort((a, b) => state[a.status].priority - state[b.status].priority || arrival(a, b));
}

export function shortcutHint(accounts: readonly Pick<AccountInfo, 'short'>[]): string {
  const accepted = accounts.flatMap(account => {
    const key = account.short.toLowerCase();
    return /^[a-z0-9]{1,3}$/.test(key) ? [key] : [];
  });
  const last = accepted.pop();
  if (last === undefined) return '';
  return accepted.length ? tr("shortcuts {0} or {1}", [accepted.join(', '), last]) : tr("shortcut {0}", [last]);
}

export function mergeHistory<T extends { id: string; at: number }>(
  history: readonly T[], live: readonly T[], limit = 200, at = Infinity,
): T[] {
  const entries = new Map<string, T>();
  for (const stream of [history, live]) {
    stream.forEach(item => { if (item.at <= at) entries.set(item.id, item); });
  }
  const sorted = Array.from(entries.values());
  sorted.sort((a, b) => a.at - b.at);
  return sorted.slice(-limit);
}
