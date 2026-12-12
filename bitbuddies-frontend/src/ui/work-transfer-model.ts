import type { AgentInfo, TerminalEntry } from '../../../shared/types';
import { providerOf } from './provider';

export const TRANSFER_MAX = 6000;
export const transferKey = (agent: AgentInfo, mock: boolean): string =>
  'bitbuddies:work-transfer:' + JSON.stringify([mock, providerOf(agent), agent.account, agent.sessionId]);

export function dueForTransfer(agent: AgentInfo, path: string, threshold: number): boolean {
  return !!agent.sessionId && !!path && !agent.projectInferred && agent.kind === 'main' && agent.status !== 'offline' &&
    agent.stats.tokensIn + agent.stats.tokensOut >= threshold;
}

export function transferExcerpt(entries: Iterable<TerminalEntry>): { request?: string; reply?: string } {
  let request: string | undefined, reply: string | undefined;
  for (const entry of entries) {
    if (entry.kind === 'user' && entry.text.trim()) { request = entry.text.trim().slice(0, 1700); reply = undefined; }
    if (entry.kind === 'assistant' && entry.text.trim()) reply = entry.text.trim().slice(0, 3200);
  }
  return { request, reply };
}
