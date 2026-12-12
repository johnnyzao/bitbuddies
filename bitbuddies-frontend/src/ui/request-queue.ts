import type { AgentInfo } from '../../../shared/types';
import { tr } from '../../../shared/i18n';
import { access } from '../net/access';
import type { UiContext } from './context';
import { focusPermission } from './permission';
import { attentionQueue, nextInQueue } from './attention';

export function pendingRequestAgents(agents: readonly AgentInfo[], now: number, hidden: readonly string[]): AgentInfo[] {
  return attentionQueue(agents, now, hidden).requests;
}

export function officeRequestQueue(ctx: UiContext): AgentInfo[] {
  const { store } = ctx;
  if (ctx.visit || ctx.root.hidden || store.replaying || (!store.mock && (store.connection !== 'open' || !access().permissions))) return [];
  return pendingRequestAgents(store.liveSnapshot?.agents ?? [], ctx.now(), ctx.prefs.hiddenAccounts);
}

export function focusNextRequest(ctx: UiContext): void {
  const { store } = ctx;
  if (ctx.root.hidden || ctx.visit) return;
  if (store.replaying) return ctx.announce(tr('Return to the live office to review requests.'));
  if (!store.mock && store.connection !== 'open') return ctx.announce(tr('Reconnect to the office to check pending requests.'));
  const { requests, sessions } = attentionQueue(store.liveSnapshot?.agents ?? [], ctx.now(), ctx.prefs.hiddenAccounts,
    store.mock || access().permissions);
  const selected = ctx.selection();
  const current = selected?.type === 'agent' ? selected.id : undefined;
  const next = nextInQueue(requests, current);
  if (next) return focusPermission(ctx, next.id);
  const target = nextInQueue(sessions, current);
  if (!target) return ctx.announce(tr('No pending replies in the visible sessions.'));
  ctx.select({ type: 'agent', id: target.id }, { focus: true });
  ctx.announce(tr('No open cards here. Check the session for {0}.', [target.name]));
}
