import type { Activity, AgentInfo } from '../../../shared/types';
import type { CodexTab } from './codex-workspace';

const seenInPage = new Map<string, string>();

function isTurnEvent(event: Activity): boolean {
  return event.kind === 'prompt' || event.kind === 'respond' || event.kind === 'done';
}

export function completedReply(agent: AgentInfo): Activity | undefined {
  if (agent.kind !== 'main' || agent.status !== 'idle' || agent.permission) return;
  const end = agent.recent.findLastIndex(isTurnEvent);
  const last = agent.recent[end];
  // An unanswered shift can end without registering a new request in the history.
  const reply = last?.kind === 'done'
    ? agent.recent.findLast((event, index) => index < end && isTurnEvent(event))
    : last;
  if (reply?.kind === 'respond' && reply.at <= agent.statusSince) return reply;
}

function storageKey(agent: AgentInfo): string {
  return `bitbuddies.seen-reply.${JSON.stringify([agent.provider ?? 'claude', agent.account, agent.sessionId])}`;
}

function replyKey(reply: Activity): string {
  return JSON.stringify([reply.at, reply.id]);
}

export function hasSeenCompletedReply(agent: AgentInfo): boolean {
  const reply = completedReply(agent);
  if (!reply) return false;
  const key = storageKey(agent);
  const value = replyKey(reply);
  if (seenInPage.get(key) === value) return true;
  try { return localStorage.getItem(key) === value; } catch { return false; }
}

export function workspaceReplyAt(id: string): number {
  // Central message identifiers include the time of recording the response.
  return Number(/^\d+-(\d{13})-\d+$/.exec(id)?.[1] ?? 0);
}

export function completedWorkspaceReply(agent: AgentInfo, tab: CodexTab): Activity | undefined {
  if (tab.status !== 'idle' || tab.intervention || tab.error) return;
  const message = tab.messages.at(-1);
  if (message?.role === 'assistant' && workspaceReplyAt(message.id) >= agent.statusSince) return completedReply(agent);
}

export function markVisibleReply(agent: AgentInfo, reply: Activity, body: HTMLElement, scroll: HTMLElement): boolean {
  if (completedReply(agent) !== reply || hasSeenCompletedReply(agent) || document.hidden || !document.hasFocus()) return false;
  const end = body.getBoundingClientRect();
  const clip = scroll.getBoundingClientRect();
  if (!end.width || !end.height || end.bottom - 1 < clip.top || end.bottom - 1 > clip.bottom) return false;
  const atEnd = document.elementFromPoint(end.left + end.width / 2, end.bottom - 1);
  if (!atEnd || !body.contains(atEnd)) return false;

  const key = storageKey(agent);
  const value = replyKey(reply);
  seenInPage.set(key, value);
  try { localStorage.setItem(key, value); } catch { /* The page keeps the state in memory. */ }
  return true;
}
