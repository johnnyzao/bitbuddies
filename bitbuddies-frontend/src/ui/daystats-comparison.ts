import { TIMED_STATUSES, type DayStats, type StatusMs } from '../../../shared/daystats';
import { tr } from '../../../shared/i18n';
import { type ChartTip, wireChartNavigation } from './daystats-chart-controls';
import {
  axisLabel, formatAgentTime, hourColumns, roomRows, STATUS_TEXT, statusTable,
  visibleTotal, type Segment, type Visible,
} from './daystats-model';
import { h } from './dom';

export function timeBreakdown(ms: StatusMs, visible: Visible, notStarted = false) {
  if (notStarted) return [];
  const rows: { status?: typeof TIMED_STATUSES[number]; label: string; value: string }[] = [];
  for (const status of TIMED_STATUSES) {
    if (visible.has(status) && ms[status] > 0) rows.push({ status, label: STATUS_TEXT[status], value: formatAgentTime(ms[status]) });
  }
  rows.push({ label: tr("Total"), value: formatAgentTime(visibleTotal(ms, visible)) });
  return rows;
}

function markedSpan(className: string, value: string) {
  return h('span', { class: className, text: value });
}

function addSegments(track: HTMLElement, segments: readonly Segment[], axis: 'width' | 'height') {
  for (const { status, pct } of segments) {
    const fill = h('span', { class: `ui-day__seg is-${status}` });
    fill.dataset.status = status;
    fill.style[axis] = `${pct}%`;
    track.append(fill);
  }
  return track;
}

function reportTable<T extends { ms: StatusMs }>(
  values: readonly T[], name: (item: T) => string, visible: Visible, dimension: string, caption: string,
): HTMLElement {
  const { head, rows } = statusTable(values, name, visible);
  const table = h('table', { class: 'ui-day__table' });
  const label = table.createCaption();
  label.className = 'ui-sr';
  label.textContent = caption;
  const headers = table.createTHead().insertRow();
  headers.append(h('th', { attrs: { scope: 'col' }, text: dimension }));
  for (const cell of head) headers.append(h('th', { class: 'is-num', attrs: { scope: 'col' }, text: cell }));
  const body = table.createTBody();
  for (const [title, ...numbers] of rows) {
    const row = body.insertRow();
    row.append(h('th', { attrs: { scope: 'row' }, text: title }));
    for (const number of numbers) row.append(h('td', { class: 'is-num', text: number }));
  }
  return h('div', { class: 'ui-day__table-wrap' }, table);
}

type Options = { visible: Visible; table: boolean; tip: Pick<ChartTip, 'attach'> };
type HourOptions = Options & { selection?: { hour?: number; select: (hour: number) => void } };

export function hourComparison(
  hours: DayStats['hours'], now: number, narrow: boolean, { visible, table, tip, selection }: HourOptions,
): HTMLElement[] {
  const { axis, columns } = hourColumns(hours, visible, now, narrow ? 6 : 3);
  if (table) return [reportTable(columns, column => column.range, visible, tr("Hour"), tr("Agent time by hour"))];
  const ruler = h('div', { class: 'ui-day__grid', attrs: { 'aria-hidden': 'true' } });
  for (const tick of axis.ticks) {
    const line = h('span', { class: 'ui-day__gridline' }, markedSpan('ui-day__tick', axisLabel(tick)));
    line.style.bottom = `${tick * 100 / axis.max}%`;
    ruler.append(line);
  }
  const readings = h('div', { class: 'ui-day__cols', role: selection ? 'group' : 'list', attrs: { 'aria-label': tr("Agent time by hour (arrows to navigate)") } });
  const footer = h('div', { class: 'ui-day__xaxis', attrs: { 'aria-hidden': 'true' } });
  const tabStop = columns.find(point => point.t === selection?.hour) ?? columns.find(point => point.now) ?? columns[0];
  for (const point of columns) {
    const bars = addSegments(h('span', { class: 'ui-day__stack' }), point.segments, 'height');
    const cell = h(selection ? 'button' : 'div', { class: 'ui-day__col', role: selection ? undefined : 'listitem',
      type: selection ? 'button' : undefined, tabIndex: point === tabStop ? 0 : -1,
      attrs: { 'aria-label': point.label + (point.now ? tr(" (now)") : ''), 'data-focus-key': `hour:${point.t}`,
        'aria-pressed': selection ? String(selection.hour === point.t) : undefined } }, bars);
    if (selection) cell.addEventListener('click', () => selection.select(point.t));
    const tick = markedSpan('ui-day__xlabel', point.tick || (point.now && !narrow) ? point.hour + 'h' : '');
    if (point.now) { cell.classList.add('is-now'); tick.classList.add('is-now'); }
    tip.attach(cell, () => point.range + (point.now ? tr(" · now") : point.future ? tr(" · not yet") : ''),
      () => timeBreakdown(point.ms, visible, point.future), () => bars.lastElementChild ?? bars);
    readings.append(cell);
    footer.append(tick);
  }
  wireChartNavigation(readings);
  return [h('div', { class: 'ui-day__plot' }, ruler, readings), footer];
}

export function projectComparison(rooms: DayStats['rooms'], { visible, table, tip }: Options): HTMLElement {
  const projects = roomRows(rooms, visible);
  if (!projects.length) return h('p', { class: 'ui-day__muted', text: tr("No projects with time on this day.") });
  if (table) return reportTable(projects, project => project.name, visible, tr("Project"), tr("Agent time by project"));
  const list = h('ul', { class: 'ui-day__bars' });
  for (const project of projects) {
    const name = markedSpan('ui-day__bar-name', project.name);
    name.title = project.id;
    const summary = h('span', { class: 'ui-day__bar-value' });
    if (visible.has('waiting')) summary.append(h('strong', { text: project.waiting }));
    summary.append(markedSpan('ui-day__muted', project.totalText));
    const heading = h('span', { class: 'ui-day__bar-head' }, name, summary);
    const bar = h('li', { class: 'ui-day__bar', tabIndex: 0,
      attrs: { 'aria-label': project.label, 'data-focus-key': `room:${project.id}` } },
      heading, addSegments(h('span', { class: 'ui-day__track' }), project.segments, 'width'));
    tip.attach(bar, () => project.name, () => timeBreakdown(project.ms, visible));
    list.append(bar);
  }
  return list;
}
