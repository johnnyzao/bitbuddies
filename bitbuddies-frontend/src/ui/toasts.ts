// Quick warnings (toasts) in the lower right corner of the free area (above the feed to the left of the drawer).
import type { Notice, NoticeLevel } from '../../../shared/types';
import { createAvatar } from './avatar';
import { Bulletin, type BulletinEntry } from './bulletin';
import { admittedToBulletin, replyState } from './bulletin-reading';
import type { UiComponent, UiContext } from './context';
import { h, iconButton, setAttr, setHidden, setText } from './dom';
import { ICONS } from './icons';
import { bitbuddiesIcon } from '../art/bitbuddies-icons';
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
  private readonly pin: HTMLButtonElement;

  constructor(private ctx: UiContext, private readonly mini: { pinned: boolean; toggle(): void }) {
    this.el = h('div', { class: 'ui-toasts', attrs: { 'aria-live': 'polite', 'aria-relevant': 'additions', 'aria-label': tr("Office bulletin") } });
    const next = h('button', { type: 'button', class: 'ui-btn ui-bulletin-next', text: tr('Next request'),
      attrs: { 'aria-keyshortcuts': 'P Alt+J' }, title: tr('Next request') + ' · P / Alt+J', on: { click: () => focusNextRequest(ctx) } });
    this.pin = h('button', { type: 'button', class: 'ui-btn', text: tr('Mini bulletin'), attrs: { 'aria-pressed': 'false', 'aria-controls': 'mini-bulletin' }, on: { click: () => mini.toggle() } });
    this.actions = h('div', { class: 'ui-bulletin-actions', hidden: true }, next, this.pin);
    this.el.append(this.actions);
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
    setHidden(this.actions, officeRequestQueue(this.ctx).length === 0);
    setAttr(this.pin, 'aria-pressed', String(this.mini.pinned));
    for (const card of this.bulletin.entries()) {
      const state = replyState(card.notice, this.findAgent);
      if (state === 'retire') this.dismiss(card);
      else if (card.answer) setHidden(card.answer, state !== 'reply');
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
      toast.answer = h('button', { class: 'ui-toast__answer', type: 'button', text: tr("Reply"), title: tr("Review this request and respond in the office."), hidden: !agent?.permission, on: { click: () => focusPermission(this.ctx, id) } });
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
