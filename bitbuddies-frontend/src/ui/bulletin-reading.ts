import type { AgentInfo, Notice } from '../../../shared/types';

type OfficeAgent = Pick<AgentInfo, 'status' | 'account' | 'permission'>;
type FindAgent = (id: string) => OfficeAgent | undefined;

export function admittedToBulletin(notice: Notice, muted: readonly string[], lookup: FindAgent): boolean {
  if (!muted.length || !notice.agentId || notice.level === 'alert') return true;
  const owner = lookup(notice.agentId)?.account;
  return !owner || !muted.includes(owner);
}

export function replyState(notice: Notice, lookup: FindAgent): 'none' | 'waiting' | 'reply' | 'retire' {
  if (notice.level !== 'alert' || !notice.agentId) return 'none';
  const owner = lookup(notice.agentId);
  if (owner?.status !== 'waiting') return 'retire';
  return owner.permission ? 'reply' : 'waiting';
}
