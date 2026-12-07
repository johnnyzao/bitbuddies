import { tr } from '../../../shared/i18n';
import type { UiContext } from './context';
import { h, setHidden, setText } from './dom';
import { ICONS } from './icons';
import { OfficeWakeup } from './office-availability';

export class ChatOfficeConnection {
  private readonly explanation = h('span');
  private readonly wake: OfficeWakeup;
  readonly el: HTMLElement;

  constructor(private readonly ctx: UiContext) {
    const warning = h('span', { class: 'ui-chat__link-icon', attrs: { 'aria-hidden': 'true' } });
    warning.innerHTML = ICONS.warn;
    this.el = h('div', { class: 'ui-chat__offline-banner', hidden: true },
      warning, h('span', { role: 'status' }, h('strong', { text: tr('Disconnected from the office.') }), ' ', this.explanation),
      h('button', { type: 'button', class: 'ui-btn ui-btn--sm bb-press', text: tr('Try now'),
        on: { click: () => ctx.store.reconnectNow() } }));
    this.wake = new OfficeWakeup(() => ctx.invalidate());
    ctx.signal?.addEventListener('abort', () => this.wake.cancel(), { once: true });
  }

  render(active: boolean): boolean {
    const { connection, nextRetryAt, snapshot } = this.ctx.store;
    const lost = connection === 'closed' || (connection === 'connecting' && !!snapshot);
    setHidden(this.el, !active || !lost);
    if (!active || !lost) {
      this.wake.cancel();
      return false;
    }
    const retry = nextRetryAt === null ? tr('Trying to reconnect…') : tr('Retrying in {0} s.', [Math.max(1, Math.ceil((nextRetryAt - Date.now()) / 1000))]);
    setText(this.explanation, snapshot ? `${retry} ${tr('You can still read the conversation.')}` : retry);
    this.wake.schedule(1000);
    return true;
  }
}
