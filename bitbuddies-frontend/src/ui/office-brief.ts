import { tr } from '../../../shared/i18n';
import { access, ownerAccess } from '../net/access';
import type { UiContext } from './context';
import { h, iconButton, setHidden, setText } from './dom';
import { formatDuration } from './format';
import { ICONS } from './icons';
import { AWAY_AFTER, changesSince, interventions, observe, sessionKey, type Change, type Intervention } from './office-brief-model';
import { attentionRoute } from './attention';
import { focusPermission } from './permission';

function explanation(item: Intervention, now: number): string {
  const elapsed = Math.max(0, now - item.since);
  const duration = elapsed < 60_000 ? '< 1 min' : formatDuration(Math.floor(elapsed / 60_000) * 60_000);
  switch (item.reason) {
    case 'deadline': return tr('Under a minute left');
    case 'queued': return tr('{0} more queued', [item.agent.permission!.queued!]);
    case 'request': return tr('Card awaiting a decision · {0}', [duration]);
    case 'session': return tr('Check the session for a reply · {0}', [duration]);
    case 'shell': return tr('Waiting on a command · {0}', [duration]);
    case 'quiet': return tr('No new events for {0}. Progress unknown.', [duration]);
  }
}

function changeLabel(change: Change): string {
  switch (change) {
    case 'appeared': return tr('Session appeared');
    case 'request': return tr('New request');
    case 'waiting': return tr('Asked for a reply');
    case 'finished': return tr('Marked as done');
    case 'updated': return tr('Activity changed');
  }
}

export class OfficeBrief {
  readonly el = h('section', { class: 'ui-office-brief', hidden: true });
  readonly notice: HTMLElement;
  private readonly caption = h('span', { class: 'ui-toast__text' });
  private baseline?: { at: number; started: number; data: ReturnType<typeof observe> };
  private changes = new Map<string, Change>();
  private unread = false;
  private signature = '';

  constructor(private readonly ctx: UiContext, open: () => void, private readonly close: () => void) {
    const dismiss = () => { this.unread = false; setHidden(this.notice, true); };
    this.notice = h('div', { class: 'ui-toast', hidden: true },
      h('button', { type: 'button', class: 'ui-toast__body', on: { click: () => { dismiss(); open(); } } }, this.caption),
      iconButton(ICONS.close, tr('Dismiss notice'), dismiss, 'ui-icon-btn--sm ui-toast__close'));
    document.addEventListener('visibilitychange', () => this.visibility(document.hidden), { signal: ctx.signal });
    const off = ctx.store.on('connection', () => { if (!this.available()) this.clear(); });
    ctx.signal?.addEventListener('abort', off, { once: true });
  }

  private available() {
    const { store, visit, root } = this.ctx;
    return !visit && !root.hidden && !store.replaying && (store.mock || (ownerAccess() && store.connection === 'open'));
  }

  private clear() {
    this.baseline = undefined;
    this.changes.clear();
    this.unread = false;
    this.signature = '';
    this.el.replaceChildren();
    setHidden(this.notice, true);
    setHidden(this.el, true);
  }

  private visibility(hidden: boolean) {
    const { store, prefs } = this.ctx;
    const snapshot = store.liveSnapshot;
    if (!snapshot || !this.available()) return this.clear();
    const at = this.ctx.now();
    const started = snapshot.meta.startedAt;
    const before = this.baseline;
    this.baseline = undefined;
    if (hidden) {
      this.baseline = { at, started, data: observe(snapshot.agents, prefs.hiddenAccounts, at) };
    } else if (before && before.started === started && at - before.at >= AWAY_AFTER) {
      this.changes = changesSince(before.data, observe(snapshot.agents, prefs.hiddenAccounts, at));
      this.unread = this.changes.size > 0;
      this.ctx.invalidate();
    }
  }

  render(open: boolean, today: boolean) {
    const { store, prefs } = this.ctx;
    const snapshot = store.liveSnapshot;
    if (!snapshot || !this.available()) return this.clear();
    if (!open && !this.unread) { setHidden(this.notice, true); return; }
    const visible = snapshot.agents.filter(a => a.status !== 'offline' && !prefs.hiddenAccounts.includes(a.account));
    const changed = visible.filter(agent => this.changes.has(sessionKey(agent)));
    if (open && today) this.unread = false;
    setHidden(this.notice, !this.unread || !changed.length || document.hidden);
    if (this.unread) setText(this.caption, tr('While you were away · See changes ({0})', [changed.length]));
    if (!open || !today) { setHidden(this.el, true); return; }
    const now = this.ctx.now();
    const items = interventions(visible, now, [], store.mock || access().permissions);
    setHidden(this.el, !items.length && !changed.length);
    const rows = new Map(items.map(item => [sessionKey(item.agent), item]));
    const lines = [...items.map(item => item.agent), ...changed.filter(agent => !rows.has(sessionKey(agent)))].map(agent => {
      const key = sessionKey(agent), item = rows.get(key), change = this.changes.get(key);
      const project = store.room(agent.roomId)?.name;
      const label = [agent.name, project, item && explanation(item, now), change && tr('While away · {0}', [changeLabel(change)])].filter(Boolean).join(' · ');
      return { key, label };
    });
    const signature = JSON.stringify([lines, changed.length]);
    if (signature === this.signature) return;
    this.signature = signature;
    const previous = this.el.contains(document.activeElement) ? document.activeElement : null;
    const entries = lines.map(({ key, label }) => {
      const button = h('button', { class: 'ui-btn', type: 'button', text: label, on: { click: () => this.jump(key) } });
      button.dataset.key = key;
      return button;
    });
    const heading = changed.length ? tr('Office now · Changes while away ({0})', [changed.length]) : tr('Office now');
    this.el.replaceChildren(h('h3', { text: heading }), ...entries);
    if (previous instanceof HTMLElement) entries.find(button => button.dataset.key === previous.dataset.key)?.focus({ preventScroll: true });
  }

  private jump(key: string) {
    if (!this.available()) return;
    const { store, prefs } = this.ctx;
    const agent = store.liveSnapshot?.agents.find(a => sessionKey(a) === key);
    if (!agent || agent.status === 'offline' || prefs.hiddenAccounts.includes(agent.account)) return;
    this.close();
    if (attentionRoute(agent, this.ctx.now(), [], store.mock || access().permissions) === 'request') focusPermission(this.ctx, agent.id);
    else this.ctx.select({ type: 'agent', id: agent.id }, { focus: true });
  }
}
