import type { AgentInfo } from '../../../shared/types';
import { tr } from '../../../shared/i18n';
import { access } from '../net/access';
import type { UiContext } from './context';
import { focusPermission, nextPermissionAgent, permissionAgents } from './permission';

export function pendingRequestAgents(agents: readonly AgentInfo[], now: number, hidden: readonly string[]): AgentInfo[] {
  return permissionAgents(agents.filter(agent => !hidden.includes(agent.account) && (agent.permission?.expiresAt ?? 0) > now));
}

export function officeRequestQueue(ctx: UiContext): AgentInfo[] {
  const { store } = ctx;
  if (ctx.root.hidden || store.replaying || (!store.mock && (store.connection !== 'open' || !access().permissions))) return [];
  return pendingRequestAgents(store.liveSnapshot?.agents ?? [], ctx.now(), ctx.prefs.hiddenAccounts);
}

export function focusNextRequest(ctx: UiContext): void {
  const selected = ctx.selection();
  const next = nextPermissionAgent(officeRequestQueue(ctx), selected?.type === 'agent' ? selected.id : undefined);
  if (next) focusPermission(ctx, next.id);
  else ctx.announce(tr('Nothing needs a decision from you right now.'));
}
