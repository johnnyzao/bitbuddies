import { tr } from '../../../shared/i18n';
import type { ConnectionState } from '../net/store';
import { h, setHidden, setStyleVar, setText, setTitle, setVariant } from './dom';

const linkTones = {
  open: 'var(--st-working)',
  mock: '#b69cff',
  connecting: 'var(--st-waiting)',
  closed: 'var(--lv-crit)',
} satisfies Record<ConnectionState, string>;

export class OfficeLinkIndicator {
  private readonly text = h('span', { class: 'ui-pill__text' });
  readonly el = h('span', { class: 'ui-pill', role: 'status', attrs: { 'aria-live': 'polite' } },
    h('span', { class: 'ui-pill__dot' }), this.text);
  readonly demo = h('span', {
    class: 'ui-demo-badge', hidden: true, text: tr('Demo'),
    title: tr("Demo agents are present. Hide them from Settings."),
  });
  private receivedLive = false;

  update(state: ConnectionState, seeded: boolean, visitName?: string): void {
    const reading = {
      open: () => [tr('Connected'), tr("The office event stream is connected.")],
      mock: () => [tr('Simulation'), tr('Simulated data in the browser (?mock=1)')],
      connecting: () => [this.receivedLive ? tr('Reconnecting…') : tr('Connecting…'), tr('No connection to the BitBuddies server')],
      closed: () => [tr('Disconnected'), tr('No connection to the BitBuddies server')],
    };
    const [label, description] = reading[state]();
    this.receivedLive ||= state === 'open';
    setText(this.text, visitName === undefined ? label : tr("Visiting {0}", [visitName]));
    setTitle(this.el, visitName === undefined ? description : state === 'open'
      ? tr("Live activity") : tr("Last office state · no live activity"));
    setStyleVar(this.el, '--pill', linkTones[state]);
    setVariant(this.el, 'is-', state);
    setHidden(this.demo, state !== 'open' || !seeded);
  }
}
