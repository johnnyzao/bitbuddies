import type { AgentContext } from '../../../shared/types';

export type ContextLevel = 'ok' | 'near' | 'over' | 'unknown';

export function contextShare(context?: AgentContext): number | undefined {
  return context?.used !== undefined && context.limit ? Math.min(1, context.used / context.limit) : undefined;
}

/** No engine publishes its compaction point yet, so the warning follows the share of the window. */
export function contextLevel(context?: AgentContext): ContextLevel {
  const share = contextShare(context);
  if (share === undefined) return 'unknown';
  return share >= .9 ? 'over' : share >= .75 ? 'near' : 'ok';
}
