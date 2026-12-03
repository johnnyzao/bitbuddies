import { tr } from '../../../shared/i18n';
import type { PermissionSuggestionInfo } from '../../../shared/types';
import { h, KeyedList, setHidden } from './dom';
import { destinationLabel } from './permission-card-view';

type Rule = PermissionSuggestionInfo;

export function mountPermissionRules(pick: (index: number) => void) {
  const rows = h('div', { class: 'ui-perm__rules' });
  const text = new WeakMap<HTMLButtonElement, Text>();
  const list = new KeyedList<Rule, HTMLButtonElement>(rows, {
    animate: false,
    key: rule => rule.index.toString(),
    create(rule) {
      const description = document.createTextNode('');
      const button = h('button', { type: 'button', class: 'ui-btn ui-perm__rule' }, description);
      button.onclick = () => pick(rule.index);
      text.set(button, description);
      return button;
    },
    update(button, rule) {
      const destination = destinationLabel(rule.destination);
      const condition = rule.rules.join(', ');
      const announcement = condition + ' · ' + destination;
      const description = text.get(button)!;
      if (description.data !== announcement) description.data = announcement;
      button.title = tr("Approve and save this rule: {0} ({1})", [condition, destination]);
    },
  });
  const element = h('div', { class: 'ui-perm__always', hidden: true },
    h('span', { class: 'ui-perm__always-label', text: tr("Approve and don't ask again:") }), rows);
  return {
    element,
    update(suggestions: readonly Rule[], visible: boolean, busy: boolean) {
      list.sync(suggestions);
      for (const row of rows.querySelectorAll('button')) row.disabled = busy;
      setHidden(element, !visible);
    },
  };
}
