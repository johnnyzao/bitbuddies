import { tr } from '../../../shared/i18n';
import type { AgentInfo, DeliveryAttachment, DeliveryAttachmentKind, DeliveryInfo } from '../../../shared/types';
import { access, onAccessChange } from '../net/access';
import { createAvatar } from './avatar';
import type { UiComponent, UiContext } from './context';
import { DeliveryFeed, deliverySeenStorage, fileUrl, projectName, unseenCount, workLine } from './delivery-feed';
import { DeliveryViewer } from './delivery-viewer';
import { h, iconButton } from './dom';
import { relativeTime } from './format';
import { ICONS } from './icons';
import { renderMarkdown } from './markdown';
import { PopupShell } from './popup-shell';
import type { TerminalControl } from './terminal';

export { arrivals, DELIVERIES_URL, fileUrl, parseDeliveries, projectName, unseenCount, workLine } from './delivery-feed';

const pollingPeriod = 30_000;
const notificationLife = 9_000;
const mayRead = () => access().terminal;
const span = (cls: string, text?: string, ...content: Array<Node | undefined>) => h('span', { class: cls, text }, ...content);

function button(cls: string, run: () => void, text?: string, label?: string): HTMLButtonElement {
  return h('button', { type: 'button', class: cls, text, attrs: { 'aria-label': label }, on: { click: run } });
}

function mediaLabel(kind: DeliveryAttachmentKind): string {
  const captions: Record<DeliveryAttachmentKind, () => string> = {
    image: () => tr('IMG'), video: () => tr('VIDEO'), page: () => tr('PAGE'),
    text: () => tr('TEXT'), file: () => tr('FILE'), pdf: () => 'PDF',
  };
  return captions[kind]();
}

function thumbnail(item: DeliveryAttachment, large: boolean): HTMLElement {
  const style = large ? 'ui-deliv-thumb ui-deliv-thumb--big' : 'ui-deliv-thumb';
  if (item.kind === 'image') {
    return h('img', { class: style, attrs: {
      src: fileUrl(item), alt: item.caption ?? item.name, loading: 'lazy', decoding: 'async',
    } });
  }
  const doc = h('span', { class: style + ' ui-deliv-thumb--doc ui-deliv-thumb--' + item.kind, title: item.name });
  doc.append(h('b', { text: mediaLabel(item.kind) }));
  if (large) doc.append(h('span', { text: item.name }));
  return doc;
}

export class Deliveries implements UiComponent {
  readonly el: HTMLElement;
  readonly button: HTMLButtonElement;
  private readonly badge = h('span', { class: 'ui-deliv-badge', hidden: true, attrs: { 'aria-hidden': 'true' } });
  private readonly list = h('ul', { class: 'ui-deliv-list', attrs: { 'aria-label': tr('Deliveries') } });
  private readonly empty = h('p', { class: 'ui-deliv-empty' });
  private readonly tray: HTMLElement;
  private readonly article = h('div', { class: 'ui-deliv-modal__body' });
  private readonly detail = h('dialog', { class: 'ui-deliv-modal', attrs: { 'aria-label': tr('Delivery') } }, this.article);
  private readonly detailShell = new PopupShell(this.detail, () => this.detailShell.close());
  private readonly viewer = new DeliveryViewer(mayRead);
  private readonly notification = button('ui-deliv-toast', () => this.followNotification());
  private readonly feed = new DeliveryFeed({
    ...deliverySeenStorage, mayRead, whenSettled: rows => this.refreshDisplay(rows),
  });
  private pendingNotification?: DeliveryInfo;
  private dismissal?: ReturnType<typeof setTimeout>;
  private interval?: ReturnType<typeof setInterval>;
  private session?: Pick<AgentInfo, 'account' | 'provider' | 'sessionId'>;

  constructor(private readonly ctx: UiContext, private readonly terminal: TerminalControl) {
    this.button = iconButton(ICONS.delivery, tr("Completed work and its files"), () => {
      if (this.panelOpen) this.hideTray();
      else this.openPanel();
    }, 'ui-btn-deliv');
    this.button.hidden = true;
    this.button.setAttribute('aria-haspopup', 'dialog');
    this.button.setAttribute('aria-controls', 'ui-deliveries');
    this.button.setAttribute('aria-expanded', 'false');
    this.button.append(this.badge);

    const closeTray = iconButton(ICONS.close, tr('Close'), () => this.hideTray(), 'ui-icon-btn--sm');
    const header = h('div', { class: 'ui-popover__head' }, h('h2', { text: tr('Deliveries') }), closeTray);
    const lead = h('p', { class: 'ui-deliv-lead', text: tr("Open a delivery to read the original request, the agent's response and any files it attached.") });
    this.tray = h('div', { class: 'ui-popover ui-deliv', role: 'dialog', tabIndex: -1,
      attrs: { 'aria-label': tr('Deliveries'), id: 'ui-deliveries', popover: 'auto' },
    }, header, lead, this.empty, this.list);
    this.tray.addEventListener('toggle', () => this.syncToggle());

    this.notification.hidden = true;
    this.el = h('div', { class: 'ui-deliv-root' }, this.tray, this.detail, this.viewer.el, this.notification);
    document.addEventListener('visibilitychange', () => this.poll());
    onAccessChange(() => this.render());
  }

  get panelOpen(): boolean {
    return typeof this.tray.showPopover === 'function' ? this.tray.matches(':popover-open') : this.tray.classList.contains('is-open');
  }

  render(): void {
    const { remote, terminal } = access();
    const store = this.ctx.store;
    const show = remote && terminal && !!store.snapshot?.meta.terminal && !store.mock && !store.replaying;
    if (show === this.button.hidden) this.button.hidden = !show;
    if (show && this.interval === undefined) {
      this.interval = setInterval(() => this.poll(), pollingPeriod);
      void this.feed.refresh();
    } else if (!show && this.interval !== undefined) {
      clearInterval(this.interval);
      this.interval = undefined;
    }
    if (!terminal) {
      this.closeSurfaces();
      this.feed.revoke();
      this.dismissNotification();
      this.article.replaceChildren();
      this.list.replaceChildren();
    }
  }

  async openById(id: string): Promise<boolean> {
    let delivery = this.feed.find(id);
    if (!delivery) {
      await this.feed.refresh();
      delivery = this.feed.find(id);
    }
    if (delivery) this.openDelivery(delivery);
    else this.openPanel();
    return delivery !== undefined;
  }

  openPanel(): void {
    this.showPanel();
  }

  openForSession(session: Pick<AgentInfo, 'account' | 'provider' | 'sessionId'>): void {
    this.showPanel(session);
  }

  private showPanel(session?: Pick<AgentInfo, 'account' | 'provider' | 'sessionId'>): void {
    if (!mayRead() || this.panelOpen) return;
    this.session = session;
    this.writeList(this.feed.seenAt);
    const box = this.button.getBoundingClientRect();
    this.tray.style.top = box.height ? Math.round(box.bottom + 8) + 'px' : '12px';
    this.tray.style.right = box.width ? Math.max(8, Math.round(innerWidth - box.right - 4)) + 'px' : '12px';
    if (typeof this.tray.showPopover === 'function') this.tray.showPopover();
    else this.tray.classList.add('is-open');
    this.feed.markSeen();
    this.syncToggle();
    void this.feed.refresh();
  }

  openDelivery(row: DeliveryInfo): void {
    if (!mayRead()) return;
    this.viewer.close();
    const headerText = h('div', { class: 'ui-deliv-modal__who' }, h('strong', { text: row.agentName ?? tr('Agent') }),
      h('span', { text: this.metadata(row) }));
    const header = h('header', { class: 'ui-deliv-modal__head' }, this.portrait(row, 'md'), headerText,
      iconButton(ICONS.close, tr('Close'), () => this.detailShell.close(), 'ui-icon-btn--sm'));
    this.article.replaceChildren(header, h('h2', { class: 'ui-deliv-modal__headline', text: row.headline }));
    if (row.summary) this.article.append(this.section('summary', tr('In short'), row.summary));
    if (row.attachments.length > 0) this.article.append(this.attachments(row.attachments));
    this.article.append(this.section('request', tr('Request'), row.request || tr('(no text)')));
    const response = h('div', { class: 'ui-deliv-md' }, renderMarkdown(row.text));
    this.article.append(h('details', { class: 'ui-deliv-modal__full' },
      h('summary', { text: tr('Full response') }), response));

    const id = row.agentId;
    const agent = id ? this.ctx.agent(id) : undefined;
    if (id && agent && agent.status !== 'offline') {
      this.article.append(h('div', { class: 'ui-deliv-modal__actions' },
        button('ui-btn', () => this.engage(id, true), tr('Open terminal')),
        button('ui-btn ui-perm__btn--allow', () => this.engage(id, false), tr('Reply'))));
    }
    this.detailShell.show();
    this.article.scrollTop = 0;
  }

  private poll(): void {
    if (this.interval !== undefined && !document.hidden) void this.feed.refresh();
  }

  private refreshDisplay(arrived: readonly DeliveryInfo[]): void {
    if (this.panelOpen) this.writeList(this.feed.seenAt);
    this.updateBadge();
    if (arrived.length > 0) this.notify(arrived[0], arrived.length);
  }

  private updateBadge(): void {
    const count = this.panelOpen ? 0 : unseenCount(this.feed.entries, this.feed.seenAt);
    this.badge.hidden = count === 0;
    this.badge.textContent = count > 9 ? '9+' : String(count);
    const label = count === 0 ? tr("Completed work and its files")
      : count === 1 ? tr('Deliveries: 1 new') : tr('Deliveries: {0} new', [count]);
    this.button.setAttribute('aria-label', label);
  }

  private syncToggle(): void {
    const open = this.panelOpen;
    this.button.setAttribute('aria-expanded', String(open));
    this.button.classList.toggle('is-on', open);
    this.updateBadge();
  }

  private hideTray(): void {
    if (!this.panelOpen) return;
    if (typeof this.tray.hidePopover === 'function') this.tray.hidePopover();
    else this.tray.classList.remove('is-open');
    this.syncToggle();
  }

  private closeSurfaces(): void {
    this.viewer.close();
    this.detailShell.close(true);
    this.hideTray();
  }

  private writeList(highlightAfter: number): void {
    const session = this.session;
    const rows = session ? this.feed.entries.filter(row => row.account === session.account
      && row.sessionId === session.sessionId && (row.provider ?? 'claude') === (session.provider ?? 'claude')) : this.feed.entries;
    this.empty.hidden = rows.length !== 0;
    const error = this.feed.error;
    this.empty.textContent = error ? tr("Couldn't load: {0}", [error])
      : this.feed.hasLoaded ? session ? tr('No deliveries for this session.') : tr('No deliveries in the last 7 days.') : tr('Loading deliveries…');
    const now = Date.now();
    const items = rows.map(delivery => h('li', {}, this.makeCard(delivery, now, delivery.finishedAt > highlightAfter)));
    this.list.replaceChildren(...items);
  }

  private portrait(row: DeliveryInfo, size: 'sm' | 'md'): HTMLElement {
    const agent = row.agentId && this.ctx.agent(row.agentId);
    if (agent) return createAvatar(agent, size);
    const name = row.agentName ?? projectName(row.project);
    const letter = name.trim().slice(0, 1).toUpperCase() || '?';
    return h('span', { class: 'ui-deliv-initial ui-deliv-initial--' + size, text: letter, attrs: { 'aria-hidden': 'true' } });
  }

  private makeCard(row: DeliveryInfo, now: number, fresh: boolean): HTMLButtonElement {
    const card = button(fresh ? 'ui-deliv-card is-new' : 'ui-deliv-card', () => this.openDelivery(row));
    const who = span('ui-deliv-card__who', undefined, this.portrait(row, 'sm'), span('ui-deliv-card__name', row.agentName ?? tr('Agent')));
    if (row.project) who.append(span('ui-deliv-card__project', projectName(row.project)));
    who.append(span('ui-deliv-card__when', relativeTime(row.finishedAt, now)));
    if (fresh) who.append(span('ui-deliv-card__new', tr('new')));
    card.append(who, span('ui-deliv-card__headline', row.headline));
    if (row.summary) card.append(span('ui-deliv-card__summary', row.summary));
    if (row.attachments.length > 0) {
      const strip = span('ui-deliv-card__thumbs', undefined, ...row.attachments.slice(0, 4).map(item => thumbnail(item, false)));
      if (row.attachments.length > 4) strip.append(span('ui-deliv-thumb ui-deliv-thumb--more', '+' + (row.attachments.length - 4)));
      card.append(strip);
    }
    card.append(span('ui-deliv-card__meta', workLine(row)));
    return card;
  }

  private metadata(row: DeliveryInfo): string {
    return [projectName(row.project), relativeTime(row.finishedAt, Date.now()), workLine(row)].filter(Boolean).join(' · ');
  }

  private section(kind: 'summary' | 'request', label: string, text: string): HTMLElement {
    return h('div', { class: 'ui-deliv-modal__' + kind }, span('ui-deliv-modal__label', label), h('p', { text }));
  }

  private attachments(items: readonly DeliveryAttachment[]): HTMLElement {
    const elements = items.map((item, index) => {
      const control = button('ui-deliv-att', () => this.viewer.show(items, index), undefined, tr('View {0}', [item.name]));
      control.append(thumbnail(item, true), span('ui-deliv-att__caption', item.caption ?? item.name));
      return control;
    });
    return h('div', { class: 'ui-deliv-modal__atts' }, ...elements);
  }

  private engage(id: string, terminal: boolean): void {
    this.closeSurfaces();
    if (terminal) {
      this.ctx.select({ type: 'agent', id });
      (this.ctx.terminals ?? this.terminal).open(id);
    } else this.ctx.select({ type: 'agent', id }, { focus: true });
  }

  private notify(row: DeliveryInfo, count: number): void {
    this.pendingNotification = row;
    const icon = h('span', { class: 'ui-deliv-toast__icon', attrs: { 'aria-hidden': 'true' } });
    icon.innerHTML = ICONS.delivery;
    const title = row.agentName ? tr('{0} delivered', [row.agentName]) : tr('An agent delivered');
    const headline = count === 1 ? row.headline : row.headline + ' (+' + (count - 1) + ')';
    this.notification.replaceChildren(icon, span('ui-deliv-toast__text', undefined, h('b', { text: title }), h('span', { text: headline })));
    this.notification.hidden = false;
    this.notification.classList.remove('is-in');
    void this.notification.offsetWidth;
    this.notification.classList.add('is-in');
    clearTimeout(this.dismissal);
    this.dismissal = setTimeout(() => this.dismissNotification(), notificationLife);
  }

  private dismissNotification(): void {
    clearTimeout(this.dismissal);
    this.pendingNotification = undefined;
    this.notification.hidden = true;
  }

  private followNotification(): void {
    const delivery = this.pendingNotification;
    this.dismissNotification();
    if (delivery) this.openDelivery(delivery);
  }
}
