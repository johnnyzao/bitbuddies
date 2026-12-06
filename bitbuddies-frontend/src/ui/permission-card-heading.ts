import { ICONS } from './icons';
import { h, setAttr, setTitle } from './dom';
import type { permissionCardView } from './permission-card-view';

export function mountPermissionHeading() {
  const title = document.createTextNode('');
  const description = document.createTextNode('');
  const expiry = document.createTextNode('');
  const symbol = h('span', { class: 'ui-perm__icon', attrs: { 'aria-hidden': 'true' } });
  const clock = h('span', { class: 'ui-perm__clock', hidden: true, attrs: { 'aria-hidden': 'true' } });
  clock.innerHTML = ICONS.hourglass;
  const timer = h('span', { class: 'ui-perm__timer' }, clock, expiry);
  const lines = h('div', { class: 'ui-perm__head-text' },
    h('strong', { class: 'ui-perm__title' }, title), h('p', { class: 'ui-perm__what' }, description));
  const element = h('div', { class: 'ui-perm__head' }, symbol, lines, timer);
  return {
    element,
    update(card: HTMLElement, view: ReturnType<typeof permissionCardView>) {
      card.classList.toggle('is-codex', view.codex);
      if (card.dataset.kind !== view.mode) {
        card.dataset.kind = view.mode;
        symbol.innerHTML = view.question ? ICONS.help : ICONS.lock;
        setAttr(card, 'aria-label', view.label);
      }
      const compact = view.timerCompact !== undefined;
      clock.hidden = !compact;
      timer.toggleAttribute('data-compact', compact);
      setAttr(timer, 'role', compact ? 'timer' : undefined);
      setAttr(timer, 'aria-label', compact ? view.timer : undefined);
      for (const [node, value] of [[title, view.title], [description, view.description], [expiry, view.timerCompact ?? view.timer]] as const) {
        if (node.data !== value) node.data = value;
      }
      setTitle(timer, view.timerTitle);
    },
  };
}
