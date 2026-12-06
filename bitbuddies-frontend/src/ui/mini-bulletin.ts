import { tr } from '../../../shared/i18n';
import { access, onAccessChange } from '../net/access';
import type { UiComponent, UiContext } from './context';
import { h, iconButton, setAttr, setHidden, setText } from './dom';
import { formatInt } from './format';
import { ICONS } from './icons';
import { focusPermission, isQuestionRequest } from './permission';
import { officeRequestQueue } from './request-queue';
import './mini-bulletin.css';

const action = (label: string, run: () => void) => h('button', { type: 'button', class: 'ui-btn', text: label, on: { click: run } });
const pictureInPicture = () => (window as Window & { documentPictureInPicture?: {
  requestWindow(options: { width: number; height: number }): Promise<Window>;
} }).documentPictureInPicture;

export class MiniBulletin implements UiComponent {
  readonly button = iconButton(ICONS.hand, tr('Mini bulletin'), () => this.toggle());
  private readonly chip = action(tr('Mini bulletin'), () => this.collapse(false));
  private readonly count = h('span', { class: 'ui-mini-bulletin__count' });
  private readonly description = h('p', { class: 'ui-mini-bulletin__request' });
  private readonly subject = h('p', { class: 'ui-mini-bulletin__subject', hidden: true });
  private readonly open = action(tr('Open request'), () => this.openRequest());
  private readonly detach = action(tr('Detach'), () => void this.float());
  private readonly shrink = action(tr('Collapse'), () => this.collapse(true));
  private readonly hide = iconButton(ICONS.close, tr('Hide mini bulletin'), () => this.toggle(false));
  private readonly body = h('div', { class: 'ui-mini-bulletin__body' }, h('header', {}, h('strong', { text: tr('Mini bulletin') }), this.count, this.shrink, this.hide),
    this.description, this.subject, h('div', { class: 'ui-mini-bulletin__actions' }, this.open, this.detach));
  readonly el = h('aside', { class: 'ui-mini-bulletin', hidden: true, attrs: { id: 'mini-bulletin', 'aria-label': tr('Mini bulletin') } }, this.chip, this.body);
  private enabled = false;
  private collapsed = false;
  private detached?: Window;
  private opening = false;
  private request = '';
  private deadline?: ReturnType<typeof setTimeout>;
  private expiry?: number;

  constructor(private readonly ctx: UiContext) {
    setAttr(this.button,'aria-controls', this.el.id);
    setAttr(this.chip,'aria-expanded','false');
    setAttr(this.shrink,'aria-expanded','true');
    const observer = new MutationObserver(() => this.render());
    observer.observe(ctx.root, { attributes: true, attributeFilter: ['hidden'] });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-palette', 'data-night'] });
    const review = document.querySelector('#review-room');
    if (review) observer.observe(review, { attributes: true, attributeFilter: ['open'] });
    new ResizeObserver(() => {
      const height = this.el.parentElement === ctx.root && !this.el.hidden ? Math.ceil(this.el.getBoundingClientRect().height) : 0;
      const size = `${height}px`;
      if (ctx.root.style.getPropertyValue('--mini-bulletin-height') !== size) ctx.root.style.setProperty('--mini-bulletin-height', size);
    }).observe(this.el);
    // Keep an explicitly detached window current when the office tab is in the background.
    ctx.store.on('snapshot', () => this.render());
    onAccessChange(() => this.render());
  }

  private available(): boolean {
    return !this.ctx.root.hidden && !this.ctx.store.replaying && (this.ctx.store.mock || access().permissions);
  }

  get pinned(): boolean { return this.enabled && this.available(); }

  toggle(on = !this.enabled): void {
    if (on && !this.available()) return;
    this.enabled = on;
    this.collapsed = false;
    if (!on) this.detached?.close();
    this.render();
    this.ctx.invalidate();
    if (on) this.shrink.focus({ preventScroll: true });
    else if (this.button.isConnected && !this.button.hidden) this.button.focus({ preventScroll: true });
  }

  private collapse(next: boolean): void {
    this.collapsed = next;
    this.render();
    (next ? this.chip : this.shrink).focus({ preventScroll: true });
  }

  private openRequest(): void {
    const target = officeRequestQueue(this.ctx)[0];
    if (!target || target.permission?.id !== this.request) {
      this.render();
      this.ctx.announce(tr('This request is no longer open.'));
      return;
    }
    const review = document.querySelector<HTMLDialogElement>('#review-room[open]');
    // A modal review screen owns focus. Close through its normal path before selecting the request.
    if (review) {
      const requestId = this.request;
      review.addEventListener('close', () => {
        if (officeRequestQueue(this.ctx).some(a => a.id === target.id && a.permission?.id === requestId)) focusPermission(this.ctx, target.id);
        else this.ctx.announce(tr('This request is no longer open.'));
      }, { once: true });
      review.dispatchEvent(new Event('cancel', { cancelable: true }));
    } else focusPermission(this.ctx, target.id);
    if (this.detached) window.focus();
  }

  render(): void {
    const available = this.available();
    const visible = available && this.enabled;
    setHidden(this.button, !available);
    setAttr(this.button, 'aria-pressed', String(visible));
    setHidden(this.el, !visible);
    if (!visible) { this.detached?.close(); this.schedule(); return; }
    const queue = officeRequestQueue(this.ctx);
    const target = queue[0];
    const request = target?.permission;
    this.request = request?.id ?? '';
    setText(this.count, formatInt(queue.length));
    setText(this.chip, `${tr('Mini bulletin')} · ${formatInt(queue.length)}`);
    setText(this.description, target && request ? [this.ctx.store.room(target.roomId)?.name, target.name,
      isQuestionRequest(request) ? tr('Question for you') : tr('Permission request')].filter(Boolean).join(' · ') : tr(this.ctx.store.mock || this.ctx.store.connection === 'open' ? 'No pending decisions.' : 'Reconnect to see which decisions are still open.'));
    const subject = (request && (request.questions?.[0]?.question ?? request.title ?? request.text)) || '';
    setText(this.subject, subject.length > 150 ? subject.slice(0, 149) + '…' : subject);
    setHidden(this.subject, !subject);
    this.open.disabled = !request;
    setHidden(this.chip, !this.collapsed);
    setHidden(this.body, this.collapsed);
    setHidden(this.detach, !!this.detached || !pictureInPicture());
    setHidden(this.shrink, !!this.detached);
    setHidden(this.hide, !!this.detached);
    const targetParent = this.detached?.document.body ?? document.querySelector('#review-room[open]') ?? this.ctx.root;
    if (this.el.parentElement !== targetParent) targetParent.append(this.el);
    if (this.detached) this.syncTheme(this.detached.document);
    this.schedule(request?.expiresAt);
  }

  private schedule(expiry?: number): void {
    if (expiry === this.expiry) return;
    clearTimeout(this.deadline);
    this.expiry = expiry;
    if (expiry) this.deadline = setTimeout(() => { this.expiry = undefined; this.render(); }, Math.max(50, Math.min(60_000, expiry - this.ctx.now() + 10)));
  }

  private syncTheme(doc: Document): void {
    for (const attr of document.documentElement.attributes) if (attr.name.startsWith('data-') || attr.name === 'lang') {
      setAttr(doc.documentElement, attr.name, attr.value);
    }
  }

  private async float(): Promise<void> {
    if (this.detached || this.opening || !this.enabled) return;
    const api = pictureInPicture();
    if (!api) return;
    this.opening = true;
    try {
      const win = await api.requestWindow({ width: 335, height: 195 });
      if (!this.enabled || !this.available()) { win.close(); return; }
      this.detached = win;
      win.document.title = tr('Mini bulletin');
      win.document.body.className = 'ui-mini-bulletin-window';
      for (const node of document.querySelectorAll<HTMLStyleElement | HTMLLinkElement>('style, link[rel="stylesheet"]')) {
        const clone = node.cloneNode(true) as HTMLStyleElement | HTMLLinkElement;
        if (node instanceof HTMLLinkElement && clone instanceof HTMLLinkElement) clone.href = node.href;
        win.document.head.append(clone);
      }
      win.addEventListener('pagehide', () => {
        this.detached = undefined;
        this.ctx.root.append(this.el);
        this.render();
      }, { once: true });
      this.render();
    } catch { this.ctx.announce(tr('The floating window could not open. The mini bulletin is still available in the office.')); }
    finally { this.opening = false; }
  }
}
