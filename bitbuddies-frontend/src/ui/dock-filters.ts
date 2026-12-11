import { tr } from '../../../shared/i18n';
import type { AccountInfo } from '../../../shared/types';
import { h, KeyedList, setAttr, setHidden, setText, setTitle } from './dom';
import { createAccountMark, updateAccountMark } from './widgets';

type AccountSwitch = { account: AccountInfo; included: boolean };

export function mountDockFilters(change: (id: string) => void) {
  const el = h('div', { class: 'ui-acc-filters', role: 'group', attrs: { 'aria-label': tr("Filter by account") } });
  const parts = new WeakMap<HTMLButtonElement, { engine: HTMLElement; label: HTMLElement }>();
  const switches = new KeyedList<AccountSwitch, HTMLButtonElement>(el, {
    key: row => row.account.id,
    animate: false,
    create({ account }) {
      const engine = createAccountMark();
      engine.setAttribute('aria-hidden', 'true');
      const label = h('span', { class: 'ui-acc-filter__name' });
      const mark = h('span', { class: 'bb-toggle-mark', attrs: { 'aria-hidden': 'true' } });
      const button = h('button', { type: 'button', class: 'ui-acc-filter bb-press', on: { click: () => change(account.id) } },
        engine, mark, label);
      parts.set(button, { engine, label });
      return button;
    },
    update(button, { account, included }) {
      const view = parts.get(button)!;
      const name = account.name;
      const action = included ? tr("Filter {0} out of the list, feed and alerts. Characters remain visible on the floor plan.", [name])
        : tr("Show {0} in the list, feed and alerts", [name]);
      updateAccountMark(view.engine, account);
      setText(view.label, name);
      setAttr(button, 'aria-pressed', included ? 'true' : 'false');
      setTitle(button, action);
      button.classList.toggle('is-off', !included);
    },
  });
  return {
    el,
    show(accounts: readonly AccountInfo[], muted: readonly string[]): void {
      const excluded = new Set(muted);
      switches.sync(accounts.map(account => ({ account, included: !excluded.has(account.id) })));
      setHidden(el, !accounts.length);
    },
  };
}
