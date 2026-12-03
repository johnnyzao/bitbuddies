import type { MarkedDescription } from '../activity';
import { answerSummary, ASK_TOOL, checkAnswers } from '../answers';
import { tr } from '../i18n';
import type { PermissionDecision, PermissionRequestInfo } from '../types';

export type DemoDecision = { deliverTo: 'terminal' } | { deliverTo: 'office'; record: MarkedDescription };

export function interpretDemoDecision(request: PermissionRequestInfo, action: PermissionDecision): DemoDecision | undefined {
  const { behavior, message, suggestion, interrupt } = action;
  const question = request.tool === ASK_TOOL;
  if (request.provider === 'codex') {
    const claudeOnly = behavior === 'answer' || suggestion !== undefined || Boolean(interrupt);
    if (claudeOnly || behavior === 'deny' && !message?.trim()) return undefined;
  }
  if (behavior === 'terminal') return { deliverTo: 'terminal' };

  const tool = 'PermissionRequest';
  if (behavior === 'allow' && !question) {
    return { deliverTo: 'office', record: {
      tool, kind: 'other', icon: '✅', detail: request.title,
      text: suggestion === undefined ? tr("Approved in BitBuddies") : tr("Approved in BitBuddies (always allow)"),
    } };
  }
  if (behavior === 'deny') {
    return { deliverTo: 'office', record: {
      tool, kind: 'wait', icon: '🚫', text: tr("Denied in BitBuddies"),
      detail: message ? [request.title, message].join(' — ') : request.title,
    } };
  }
  if (behavior === 'answer' && question) {
    const fields = request.questions ?? [];
    const validated = checkAnswers(fields, action.answers);
    if (!validated) return undefined;
    return { deliverTo: 'office', record: {
      tool, kind: 'other', icon: '💬', text: tr("Answered in BitBuddies"), detail: answerSummary(fields, validated),
    } };
  }
  return undefined;
}
