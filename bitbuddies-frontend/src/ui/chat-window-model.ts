// Reading for the chat window sidebar: who needs an answer, the live sessions per project
// and one line per subscription. Kept free of DOM so the grouping can be tested.
import type { AccountInfo, AgentInfo, OfficeSnapshot, Provider } from '../../../shared/types';
import { attentionQueue } from './attention';
import { groupRooms, type AgentNode } from './model';
import { PROVIDER_NAME, providerOf } from './provider';

export interface ChatWindowProject {
  id: string;
  name: string;
  nodes: AgentNode[];
}

export interface ChatWindowSubscription {
  id: string;
  provider: Provider;
  label: string;
  /** Five-hour window when known, otherwise the weekly one. Percent 0–100. */
  used?: number;
  window?: 'fiveHour' | 'sevenDay';
}

export interface ChatWindowReading {
  attention: AgentInfo[];
  projects: ChatWindowProject[];
  subscriptions: ChatWindowSubscription[];
  activeSubscription?: ChatWindowSubscription;
}

export function readChatWindow(office: Pick<OfficeSnapshot, 'rooms' | 'agents' | 'accounts'> | null,
  query = '', now = Date.now(), hidden: readonly string[] = [], subscriptionId?: string): ChatWindowReading {
  if (!office) return { attention: [], projects: [], subscriptions: [] };
  const subscriptions = readSubscriptions(office.accounts);
  const activeSubscription = subscriptions.find(item => item.id === subscriptionId);
  // Filter before grouping so a matching worker can appear without a leader from another account.
  const visible = activeSubscription
    ? { ...office, agents: office.agents.filter(agent => agent.account === activeSubscription.id) }
    : office;
  const groups = groupRooms(visible, { query, hiddenAccounts: new Set() });
  const projects = groups.filter(group => group.nodes.length).map(group => ({ id: group.room.id, name: group.room.name, nodes: group.nodes }));
  const listed = new Set(projects.flatMap(project => project.nodes.flatMap(node => [node.agent.id, ...node.subs.map(sub => sub.id)])));
  const queue = attentionQueue(visible.agents.filter(agent => listed.has(agent.id)), now, hidden);
  const attention = [...queue.requests, ...queue.sessions];
  return { attention, projects, subscriptions, activeSubscription };
}

/** Engine and plan, as the office's quota cards name them; the account name only separates two accounts of one engine. */
export function readSubscriptions(accounts: readonly AccountInfo[]): ChatWindowSubscription[] {
  const perProvider = new Map<Provider, number>();
  for (const account of accounts) perProvider.set(providerOf(account), (perProvider.get(providerOf(account)) ?? 0) + 1);
  return accounts.map(account => {
    const provider = providerOf(account);
    const parts = [PROVIDER_NAME[provider]];
    if ((perProvider.get(provider) ?? 0) > 1) parts.push(account.name);
    if (account.plan) parts.push(account.plan);
    const five = account.usage?.fiveHour?.utilization;
    const week = account.usage?.sevenDay?.utilization;
    const used = five ?? week;
    return {
      id: account.id,
      provider,
      label: parts.join(' · '),
      ...(used !== undefined && { used: Math.round(Math.min(100, Math.max(0, used))), window: five !== undefined ? 'fiveHour' as const : 'sevenDay' as const }),
    };
  });
}

/** The session the window opens first: the next intervention, else the latest main session. */
export function initialChatAgent(agents: readonly AgentInfo[], requested?: string | null, now = Date.now(), hidden: readonly string[] = []): string | undefined {
  if (requested && agents.some(agent => agent.id === requested)) return requested;
  const queue = attentionQueue(agents, now, hidden);
  const waiting = queue.requests[0] ?? queue.sessions[0];
  if (waiting) return waiting.id;
  return agents.filter(agent => agent.kind === 'main' && agent.status !== 'offline' && !hidden.includes(agent.account))
    .sort((first, second) => second.lastEventAt - first.lastEventAt)[0]?.id;
}

/** Agents that started needing an answer, or appeared, since the previous reading (for the sidebar motion). */
export function chatWindowChanges(before: ReadonlyMap<string, AgentInfo['status']>, agents: readonly AgentInfo[]): { alerted: string[]; arrived: string[] } {
  const alerted: string[] = [];
  const arrived: string[] = [];
  if (!before.size) return { alerted, arrived };
  for (const agent of agents) {
    const previous = before.get(agent.id);
    if (previous === undefined) arrived.push(agent.id);
    else if (agent.status === 'waiting' && previous !== 'waiting') alerted.push(agent.id);
  }
  return { alerted, arrived };
}
