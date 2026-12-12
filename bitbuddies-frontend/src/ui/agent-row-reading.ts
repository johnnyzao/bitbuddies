import { tr } from '../../../shared/i18n';
import type { AccountInfo, AgentInfo } from '../../../shared/types';
import { teamRole } from './intelligence-hierarchy';
import { formatDuration } from './format';
import { activityFallback, currentAgentActivity, shellLine, shellWaitIn, statusLabel } from './model';
import { hasSeenCompletedReply } from './session-reply';

export function readAgentRow(
  actor: AgentInfo, account: AccountInfo | undefined,
  at: number, roster: readonly AgentInfo[], live: boolean,
) {
  const waiter = shellWaitIn(actor, roster, at);
  const presence = waiter ? 'shell' : actor.status;
  const isLead = actor.kind === 'main';
  const role = teamRole(actor);
  const canRest = !role && isLead && actor.status === 'idle' && !!actor.statusSince;
  const span = canRest ? at - actor.statusSince : 0;
  const idle = span >= 60_000 ? formatDuration(span) : null;
  const done = live && !waiter && hasSeenCompletedReply(actor);
  const task = actor.title?.trim() ?? '';
  const activity = currentAgentActivity(actor);
  const fallback = activityFallback(actor);

  const identity = role ?? (isLead ? tr('main agent') : tr('subagent {0}', [actor.role]));
  const tool = actor.provider === 'codex' ? ' (Codex)' : '';
  const accountName = (account?.name ?? actor.account) + tool;
  const work = waiter
    ? tr('{0}, for {1}', [shellLine(waiter, at).label, formatDuration(at - waiter.since)])
    : activity?.text ?? fallback;
  let spoken = [actor.name, identity, accountName, statusLabel(presence)].join(', ');
  if (work) spoken += ': ' + work;
  if (done) spoken += ' · ' + tr('No action needed');

  return {
    presence, waiter, done, task, activity, fallback, spoken,
    subtitle: idle === null ? null : {
      label: tr('idle {0}', [idle]), details: tr('Idle for {0}', [idle]),
    },
  };
}
