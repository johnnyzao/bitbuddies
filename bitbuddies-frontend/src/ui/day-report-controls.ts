import { TIMED_STATUSES, type DayStatsResponse, type StatsDaysResponse, type StatsSource, type TimedStatus } from '../../../shared/daystats';
import { tr } from '../../../shared/i18n';
import { attachSegmentedMotion } from './component-motion';
import { STATUS_TEXT } from './daystats-model';
import { h, setAttr, setHidden } from './dom';

type TableKind = 'hours' | 'rooms';

export function reportDays(report: DayStatsResponse, calendar?: StatsDaysResponse | null): readonly string[] {
  const { stats, source, today } = report;
  const list = (source === 'demo' ? calendar?.demoDays : calendar?.days) ?? [today];
  return list.includes(stats.day) ? list : [stats.day, ...list];
}

export function mountDaySource(change: (source: StatsSource) => void) {
  const choices = [
    { source: 'demo', title: tr('Demo') },
    { source: 'real', title: tr('Real data') },
  ] as const;
  const options = choices.map(({ source, title }) => {
    const option = h('button', { type: 'button', role: 'radio', class: 'ui-seg__opt', text: title });
    option.onclick = () => change(source);
    return { source, option };
  });
  const el = h('div', { role: 'radiogroup', class: 'ui-seg ui-day__source', hidden: true, attrs: { 'aria-label': tr('Data shown') } },
    ...options.map(({ option }) => option));
  const badge = h('span', { class: 'ui-day__badge', text: tr('demo'), title: tr("These sample figures come from the simulated office."), hidden: true });
  const syncMotion = attachSegmentedMotion(el);
  return { el, badge, show({ source, demoAvailable }: DayStatsResponse) {
    setHidden(el, !demoAvailable);
    setHidden(badge, source !== 'demo');
    for (const { source: kind, option } of options) setAttr(option, 'aria-checked', String(source === kind));
    syncMotion();
  } };
}

function optButton(css: string, key: string, on: boolean, activate: () => void, ...children: Node[]) {
  return h('button', {
    type: 'button', class: css, attrs: { 'aria-pressed': String(on), 'data-focus-key': key },
    on: { click: activate },
  }, ...children);
}

export function dayStatusLegend(active: ReadonlySet<TimedStatus>, flip: (status: TimedStatus) => void): HTMLElement {
  const controls = TIMED_STATUSES.map(state => {
    const label = STATUS_TEXT[state];
    const on = active.has(state);
    const marker = h('span', { class: 'ui-day__swatch is-' + state, attrs: { 'aria-hidden': 'true' } });
    const name = h('span', { text: label });
    const button = optButton(on ? 'ui-day__key' : 'ui-day__key is-off', 'key:' + state, on, () => flip(state), marker, name);
    button.title = on ? tr('Hide “{0}” from the charts', [label]) : tr('Show “{0}” in the charts', [label]);
    return button;
  });
  return h('div', { role: 'group', class: 'ui-day__legend', attrs: { 'aria-label': tr("Choose which states the charts show") } },
    ...controls);
}

export function dayReportCard(
  name: string, title: string, sub: string,
  mode?: { kind: TableKind; table: boolean; flip: () => void },
) {
  const heading = h('h3', { text: title, attrs: { id: 'ui-day-' + name } });
  const description = h('p', { class: 'ui-day__card-sub', text: sub });
  const head = h('div', { class: 'ui-day__card-head' }, h('div', {}, heading, description));
  if (mode) {
    const label = mode.table ? tr('View chart') : tr('View table');
    const button = optButton('ui-link-btn ui-day__table-btn', 'table:' + mode.kind, mode.table, mode.flip);
    button.append(label);
    head.append(button);
  }
  const body = h('div', { class: 'ui-day__card-body' });
  const el = h('section', { class: 'ui-day__card ui-day__card--' + name, attrs: { 'aria-labelledby': heading.id } }, head, body);
  return { el, body, showTable: mode?.table ?? false };
}
