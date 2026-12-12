// Status layers: loading splash, empty office and lost connection notice.
import type { OfficeViewContext, UiComponent, UiContext } from './context';
import { h, setAttr, setHidden, setText } from './dom';
import { access, ownerAccess } from '../net/access';
import { emptyOffice, OfficeAvailability, OfficeWakeup } from './office-availability';
import { emptyOverlayReading, offlineCopy, splashReading } from './office-overlay-content';
import { tr } from '../../../shared/i18n';
import { officeFurnitureSprites } from '../art/office-furniture';
import { emptyOfficeFallback } from './empty-office-art';
import './empty-office.css';
import './splash.css';

const SPLASH_EXIT_FALLBACK_MS = 320;

function endSplash(surface: HTMLElement): void {
  surface.classList.add('is-connected');
  const done = () => {
    clearTimeout(deadline);
    surface.removeEventListener('animationend', onAnimation);
    surface.remove();
  };
  const onAnimation = (event: AnimationEvent) => {
    if (event.target === surface && event.animationName === 'bb-splash-exit') done();
  };
  const deadline = setTimeout(done, SPLASH_EXIT_FALLBACK_MS);
  surface.addEventListener('animationend', onAnimation);
}

export class Splash implements UiComponent {
  readonly el: HTMLElement;
  private readonly draw: () => void;

  constructor(ctx: UiContext) {
    const readingStart = performance.now();
    const wake = new OfficeWakeup(() => ctx.invalidate());
    const caption = h('p', { class: 'ui-splash__text', text: tr("Connecting to the office…") });
    this.el = h(
      'div',
      { class: 'ui-splash', role: 'status', attrs: { 'aria-live': 'polite' } },
      h('div', { class: 'ui-splash__inner' },
        h('div', { class: 'ui-splash__stage', attrs: { 'aria-hidden': 'true' } }, h('span', { class: 'ui-splash__bits' })),
        h('div', { class: 'ui-splash__name', role: 'img', attrs: { 'aria-label': 'BitBuddies' } },
          h('span', { class: 'ui-splash__bit', text: 'Bit', attrs: { 'aria-hidden': 'true' } }),
          h('span', { class: 'ui-splash__buddies', text: 'Buddies', attrs: { 'aria-hidden': 'true' } })),
        h('span', { class: 'ui-splash__slogan', text: tr("From bits to buddies.") }),
        caption,
        h('span', { class: 'ui-splash__signals', attrs: { 'aria-hidden': 'true' } },
          h('i'), h('i'), h('i'))),
    );
    let active = true;
    this.draw = () => {
      if (!active) return;
      const state = splashReading(ctx.store, performance.now() - readingStart);
      setText(caption, state.text);
      if (state.finished) {
        active = false;
        wake.cancel();
        endSplash(this.el);
      } else {
        this.el.classList.toggle('has-warning', state.warning);
        wake.schedule(1_000);
      }
    };
  }

  render(): void {
    this.draw();
  }
}

/** Connected and without any session: the "empty office" card appears (and the panels do not repeat the warning). */
export function officeIsEmpty(ctx: OfficeViewContext): boolean {
  return emptyOffice(ctx.store);
}

export class EmptyState implements UiComponent {
  readonly el: HTMLElement;
  private hint: HTMLElement;
  private demoLink: HTMLAnchorElement;
  private firstChat = h('a', { class: 'ui-btn ui-btn--primary ui-empty__demo', text: tr('New chat'),
    attrs: { href: '/?view=chat&new=1', target: '_blank', rel: 'noopener' } });
  private capability = h('p', { class: 'ui-empty__text' });

  constructor(private ctx: UiContext, private demoHref: () => string) {
    const art = h('div', { class: 'ui-empty__art', attrs: { 'aria-hidden': 'true' } });
    const img = h('img', { attrs: { src: import.meta.env.BASE_URL + 'assets/illustrations/empty-office.png', alt: '', draggable: 'false' } });
    img.addEventListener('error', () => emptyOfficeFallback(art, officeFurnitureSprites), { once: true });
    art.append(img);
    this.hint = h('p', { class: 'ui-empty__text' });
    this.demoLink = h('a', { class: 'ui-btn ui-empty__demo', text: ctx.store.mock ? tr('Restart demo') : tr("View demo") });
    this.el = h(
      'section',
      { class: 'ui-empty', hidden: true, attrs: { 'aria-labelledby': 'ui-empty-title' } },
      art,
      h('h2', { class: 'ui-empty__title', text: tr("The office is empty"), attrs: { id: 'ui-empty-title' } }),
      this.hint,
      this.capability,
      this.firstChat,
      this.demoLink,
    );
  }

  render(): void {
    const content = emptyOverlayReading(this.ctx.store);
    if (content) {
      setText(this.hint, content.hint);
      const { mock, snapshot } = this.ctx.store;
      const policy = mock ? undefined : access();
      setHidden(this.firstChat, !policy?.terminal || !ownerAccess(policy) || !snapshot?.meta.terminal);
      setHidden(this.capability, mock);
      if (policy) setText(this.capability, policy.permissions && snapshot?.meta.terminal
        ? tr('Seeing a session does not enable replies. Connect the engine integration to answer supported requests.')
        : tr('You can observe sessions here. Replies are unavailable on this connection.'));
      setAttr(this.demoLink, 'href', content.linkToDemo ? this.demoHref() : '?mock=1');
    }
    setHidden(this.el, content === null);
  }
}

export class ConnectionBanner implements UiComponent {
  readonly el: HTMLElement;
  private readonly refresh: () => void;

  constructor(ctx: UiContext) {
    const dot = h('span', { class: 'ui-banner__dot', attrs: { 'aria-hidden': 'true' } });
    const explanation = h('span');
    const retryClock = h('span', { class: 'ui-banner__retry' });
    const message = h('span', { class: 'ui-banner__text' }, explanation, retryClock);
    const reconnect = h('button', { class: 'ui-btn ui-btn--sm', type: 'button', text: tr("Try now") });
    reconnect.addEventListener('click', () => ctx.store.reconnectNow());
    const banner = h('div', { class: 'ui-banner', role: 'alert', hidden: true }, dot, message, reconnect);
    this.el = banner;
    const availability = new OfficeAvailability();
    const wake = new OfficeWakeup(() => ctx.invalidate());
    this.refresh = () => {
      const { connection, snapshot, nextRetryAt } = ctx.store;
      const status = availability.notice(connection, Boolean(snapshot), nextRetryAt, Date.now());
      if (status.kind === 'quiet') {
        wake.cancel();
        setHidden(banner, true);
        return;
      }
      wake.schedule(status.wakeIn);
      if (status.kind === 'warning') {
        const copy = offlineCopy(status);
        setText(explanation, copy.explanation);
        setText(retryClock, copy.action);
        setHidden(banner, false);
      }
    };
  }

  render(): void {
    this.refresh();
  }
}
