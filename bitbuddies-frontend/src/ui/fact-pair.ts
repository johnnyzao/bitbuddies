import { h } from './dom';

/** A definition-list row owns its term and value, including any mounted controls. */
export function factPair(label = '', value?: Node) {
  const term = h('dt', { text: label });
  const detail = h('dd', {}, value);
  const row = h('div', { class: 'ui-facts__pair' }, term, detail);
  return { row, term, detail };
}
