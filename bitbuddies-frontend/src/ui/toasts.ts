// Quick warnings (toasts) in the lower right corner of the free area (above the feed to the left of the drawer).
import type { Notice, NoticeLevel } from '../../../shared/types';
import { createAvatar } from './avatar';
import { Bulletin, type BulletinEntry } from './bulletin';
import { admittedToBulletin, replyState } from './bulletin-reading';
import type { UiComponent, UiContext } from './context';
import { h, iconButton, setHidden, setText } from './dom';
import { ICONS } from './icons';
import { bitbuddiesIcon } from '../art/bitbuddies-icons';
import { DEADLINE_WINDOW, nextInQueue } from './attention';
import { focusPermission } from './permission';
import { tr } from '../../../shared/i18n';
import { noticeTarget } from './notice-target';
import { attachToastDeadline, slideOutToast, type ToastDeadline } from './toast-deadline';
import { focusNextRequest, officeRequestQueue } from './request-queue';

const LIFETIME: Record<NoticeLevel, number> = { info: 5_000, success: 6_000, warn: 9_000, alert: Infinity };
const STATE_ICONS = { info: 'em-execucao', success: 'concluido', alert: 'revisao' } as const;

interface Toast extends BulletinEntry {
  el: HTMLElement;
  count: HTMLElement;
  deadline: ToastDeadline;
  answer?: HTMLButtonElement;
  accent?: Animation;
}

export class Toasts implements UiComponent {
  readonly el: HTMLElement;
  private readonly bulletin = new Bulletin<Toast>();
  private readonly findAgent = (id: string) => this.ctx.agent(id);
  private readonly actions: HTMLElement;
  private guide?: HTMLElement;
  private readonly next: HTMLButtonElement;

  constructor(private ctx: UiContext) {
    this.el = h('div', { class: 'ui-toasts', attrs: { 'aria-live': 'polite', 'aria-relevant': 'additions', 'aria-label': tr("Office bulletin") } });
    const next = this.next = h('button', { type: 'button', class: 'ui-btn ui-bulletin-next', text: tr('Next request'),
      attrs: { 'aria-keyshortcuts': 'P Alt+J' }, title: tr('Next request') + ' · P / Alt+J', on: { click: () => focusNextRequest(ctx) } });
    this.actions = h('div', { class: 'ui-bulletin-actions', hidden: true }, next);
    this.el.append(this.actions);
    if (ctx.store.mock) {
      const start = h('button', { type: 'button', class: 'ui-toast__body', on: { click: () => {
        const id = ctx.store.simulateRequest('permission', ctx.prefs.hiddenAccounts);
        if (!id) { ctx.announce(tr('No demo agents are available for this request.')); return; }
        this.guide?.remove();
        this.guide = undefined;
        focusPermission(ctx, id);
      } } }, h('span', { class: 'ui-toast__text', text: tr('Try a decision in 30 seconds · Open a simulated request') }));
      const dismiss = iconButton(ICONS.close, tr('Dismiss notice'), () => {
        this.guide?.remove();
        this.guide = undefined;
      }, 'ui-icon-btn--sm ui-toast__close');
      this.guide = h('div', { class: 'ui-toast ui-demo-guide', hidden: true }, start, dismiss);
      this.el.append(this.guide);
    }
    ctx.store.on('notice', (n) => this.push(n));
  }

  push(n: Notice): void {
    if (!admittedToBulletin(n, this.ctx.prefs.hiddenAccounts, this.findAgent)) return;
    const active = this.bulletin.repeat(n);
    if (active) return this.repeat(active);
    for (const previous of this.bulletin.superseded(n)) this.dismiss(previous);
    const toast = this.create(n);
    const overflow = this.bulletin.add(toast);
    this.el.prepend(toast.el);
    toast.deadline.restart();
    if (overflow) this.dismiss(overflow);
  }

  render(): void {
    const queue = officeRequestQueue(this.ctx);
    const ready = new Set(queue.map(agent => agent.id));
    const selected = this.ctx.selection();
    const target = nextInQueue(queue, selected?.type === 'agent' ? selected.id : undefined);
    const request = target?.permission;
    if (target && request) {
      const reason = request.expiresAt - this.ctx.now() <= DEADLINE_WINDOW ? tr('Under a minute left')
        : request.queued ? tr('{0} more queued', [request.queued]) : tr('Next request');
      setText(this.next, reason + ' · ' + target.name);
    }
    setHidden(this.actions, !ready.size);
    if (this.guide) {
      const { store, prefs } = this.ctx;
      const available = store.snapshot?.agents.some(a => a.kind === 'main' && !prefs.hiddenAccounts.includes(a.account)
        && (a.status === 'working' || a.status === 'idle' || a.status === 'shell'));
      setHidden(this.guide, !available || store.replaying || ready.size > 0 || this.ctx.selection()?.type === 'agent');
    }
    for (const card of this.bulletin.entries()) {
      const state = replyState(card.notice, this.findAgent);
      if (state === 'retire') this.dismiss(card);
      else if (card.answer) setHidden(card.answer, state !== 'reply' || !ready.has(card.notice.agentId!));
    }
  }

  private repeat(card: Toast): void {
    setText(card.count, '×' + card.repeats);
    card.count.hidden = false;
    card.accent?.cancel();
    card.accent = card.count.animate?.({
      scale: ['.84', '1.14', '1'],
      opacity: ['.55', '1', '1'],
    }, { duration: 230, easing: 'ease-out' });
    card.deadline.restart();
  }

  private create(n: Notice): Toast {
    const agent = n.agentId ? this.ctx.agent(n.agentId) : undefined;
    const count = h('span', { class: 'ui-toast__count', hidden: true });
    const state = h('span', { class: 'ui-toast__state', attrs: { 'aria-hidden': 'true' } });
    state.innerHTML = n.level === 'warn' ? ICONS.warn : bitbuddiesIcon(STATE_ICONS[n.level]);
    const progress = h('span', { class: 'ui-toast__progress', hidden: n.level === 'alert', attrs: { 'aria-hidden': 'true' } });
    const body = h(
      'button',
      { class: 'ui-toast__body', type: 'button', title: n.agentId || n.roomId ? tr("Show in the office") : '' },
      agent ? createAvatar(agent, 'xs') : null,
      state,
      h('span', { class: 'ui-toast__text', text: n.text }),
      count,
    );
    body.addEventListener('click', () => {
      const target = noticeTarget(this.ctx, n, true);
      if (target) this.ctx.select(target, { focus: true });
    });
    const el = h('div', { class: `ui-toast ui-toast--${n.level}`, role: n.level === 'alert' ? 'alert' : 'status' }, body);
    const clock = attachToastDeadline(el, progress, LIFETIME[n.level], () => this.dismiss(toast));
    const toast: Toast = { notice: n, el, count, repeats: 1, deadline: clock };
    if (n.level === 'alert' && n.agentId) {
      const id = n.agentId;
      toast.answer = h('button', { class: 'ui-toast__answer', type: 'button', text: tr("Reply"), title: tr("Review this request and respond in the office."), hidden: !officeRequestQueue(this.ctx).some(a => a.id === id), on: { click: () => {
        if (officeRequestQueue(this.ctx).some(a => a.id === id)) focusPermission(this.ctx, id);
      } } });
      el.append(toast.answer);
    }
    el.append(iconButton(ICONS.close, tr("Dismiss notice"), () => this.dismiss(toast), 'ui-icon-btn--sm ui-toast__close'));
    el.append(progress);
    return toast;
  }

  private dismiss(toast: Toast): void {
    if (!this.bulletin.remove(toast)) return;
    toast.accent?.cancel();
    toast.deadline.dispose();
    slideOutToast(toast.el);
  }
}
