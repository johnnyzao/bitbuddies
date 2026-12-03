import { tr } from '../../../shared/i18n';
import { h, iconButton, setAttr, setHidden, setText, setTitle } from './dom';
import { ICONS } from './icons';

type Actions = { toggle(): void; follow(): void; replay(): void };
type HeaderReading = {
  heldCount: number;
  replayAvailable: boolean;
  mutedAccounts: readonly string[];
  latest: string;
};

/** Present the tail and filter state without mixing them into the event ledger. */
export function attachFeedHeader(eventsId: string, actions: Actions) {
  const badge = h('span', { class: 'ui-feed__filter', hidden: true, text: 'filtrado' });
  const latest = h('span', { class: 'ui-feed__ticker', attrs: { 'aria-hidden': 'true' } });
  const heading = h('button', { type: 'button', class: 'ui-feed__title' },
    h('h2', { text: tr("Bit Tape") }), badge, latest);
  const disclosure = h('button', { type: 'button', class: 'ui-icon-btn ui-icon-btn--sm' });
  for (const control of [heading, disclosure]) {
    control.setAttribute('aria-controls', eventsId);
    control.addEventListener('click', actions.toggle);
  }
  const tail = h('button', { type: 'button', class: 'ui-feed__new', hidden: true });
  tail.addEventListener('click', actions.follow);
  const replay = iconButton(ICONS.clock, tr("Session replay"), actions.replay, 'ui-icon-btn--sm ui-feed__replay');
  replay.setAttribute('aria-haspopup', 'dialog');
  replay.hidden = true;

  return {
    el: h('div', { class: 'ui-feed__head' }, heading, tail, replay, disclosure),
    expanded(open: boolean, scroll: HTMLElement): void {
      const focused = document.activeElement;
      if (!open && focused && scroll.contains(focused)) heading.focus({ preventScroll: true });
      scroll.inert = !open;
      const state = String(open);
      setAttr(heading, 'aria-expanded', state);
      if (disclosure.getAttribute('aria-expanded') === state) return;
      const face = open
        ? { name: tr("Collapse Bit Tape ( ] )"), icon: ICONS.chevronUp }
        : { name: tr("Open Bit Tape ( ] )"), icon: ICONS.chevronDown };
      disclosure.innerHTML = face.icon;
      disclosure.title = face.name;
      disclosure.setAttribute('aria-label', face.name);
      disclosure.setAttribute('aria-expanded', state);
    },
    update({ heldCount, replayAvailable, mutedAccounts, latest: ticker }: HeaderReading): void {
      setHidden(tail, heldCount === 0);
      if (heldCount > 0) setText(tail, heldCount === 1 ? tr("1 new") : tr("{0} new", [Math.min(heldCount, 99)]));
      setHidden(replay, !replayAvailable);
      setHidden(badge, mutedAccounts.length === 0);
      if (mutedAccounts.length) setTitle(badge, tr("Hiding {0} (sidebar filter)", [mutedAccounts.join(', ')]));
      setText(latest, ticker);
    },
  };
}
