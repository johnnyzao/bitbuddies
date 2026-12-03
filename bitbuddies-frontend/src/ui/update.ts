import { tr } from '../../../shared/i18n';
import type { OfficeStore } from '../net/store';
import { h, setText } from './dom';
import { ReloadWindow } from './reload-window';

export class UpdateBanner {
  readonly el: HTMLElement;

  constructor(store: Pick<OfficeStore, 'on'>, reload = () => location.reload()) {
    const countdown = new ReloadWindow();
    const message = h('span', { class: 'ui-banner__text', role: 'status' });
    const dot = h('span', { class: 'ui-banner__dot', attrs: { 'aria-hidden': 'true' } });
    const action = (caption: string, press: () => void) =>
      h('button', { type: 'button', class: 'ui-btn ui-btn--sm', text: caption, on: { click: press } });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cancelTick = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    };
    const reloadOnce = () => {
      cancelTick();
      if (countdown.claim()) reload();
    };
    const later = action(tr("Later"), () => {
      const hadFocus = document.activeElement === later;
      countdown.defer();
      paint();
      if (hadFocus) refresh.focus({ preventScroll: true });
    });
    const refresh = action(tr("Reload now"), reloadOnce);
    this.el = h('div', { class: 'ui-banner ui-banner--update', hidden: true }, dot, message, refresh, later);

    const paint = () => {
      cancelTick();
      const state = countdown.read(performance.now());
      if (state.kind === 'quiet' || state.kind === 'sent') return;
      this.el.hidden = false;
      if (state.kind === 'due') reloadOnce();
      if (state.kind === 'waiting') {
        setText(message, tr("BitBuddies has been updated. Reloading in {0} s…", [state.seconds]));
        timer = setTimeout(paint, state.untilNext);
      }
      if (state.kind === 'manual') {
        setText(message, tr("BitBuddies has been updated. Reload the page whenever you like."));
        later.disabled = true;
      }
    };
    store.on('update', () => {
      countdown.offer(performance.now());
      paint();
    });
  }
}
