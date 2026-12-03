import type { AccountDayStats, DayStatsResponse } from '../../../shared/daystats';
import { tr } from '../../../shared/i18n';
import type { UiContext } from './context';
import { chartPercent, diaryWheel } from './day-diary-charts';
import { shares } from './day-diary-model';
import { h } from './dom';
import { formatInt, formatUSD, relativeTime } from './format';
import { readUsageCard } from './usage-card-model';
import { UsageCircuit } from './usage-circuit';

export function diaryAccounts(
  report: DayStatsResponse, ctx: Pick<UiContext, 'store' | 'now'>,
  selected: string, select: (id: string) => void,
) {
  const { stats, today, source } = report;
  const rows = stats.accounts;
  const color = (row: AccountDayStats) => CSS.supports('color', row.color) ? row.color : '#8b98b3';
  const legend = (row: AccountDayStats) => h('i', { class: 'ui-diary__account-swatch', attrs: { 'aria-hidden': 'true' }, style: `background:${color(row)}` });
  const count = (metric: (row: AccountDayStats) => number, label: string) => {
    const max = Math.max(1, ...rows.map(metric));
    return h('section', { class: 'ui-diary__measure' }, h('h5', { text: label }), ...rows.map(row =>
      h('div', { class: 'ui-diary__account-row' }, h('span', {}, legend(row), row.name),
        h('span', { class: 'ui-diary__track', attrs: { 'aria-hidden': 'true' } },
          h('i', { class: 'ui-diary__session-fill', style: `width:${metric(row) / max * 100}%;background:${color(row)}` })),
        h('b', { text: formatInt(metric(row)) }))));
  };
  const slices = rows.map(row => ({ label: row.name, value: row.counts.tokensIn + row.counts.tokensOut, color: color(row) }));
  const fractions = shares(slices.map(slice => slice.value));
  const active = rows.findIndex(row => row.id === selected);
  const selectedTokens = active < 0 ? slices.reduce((sum, slice) => sum + slice.value, 0) : slices[active].value;
  const cost = (row: AccountDayStats) => row.counts.costUSD > 0 ? formatUSD(row.counts.costUSD) : tr('Not recorded');
  const chart = diaryWheel(slices, active, false, i => select(rows[i].id));
  const tokens = h('section', { class: 'ui-diary__token-chart' }, h('h4', { text: tr('Tokens by account') }),
    h('div', { class: 'ui-diary__token-body' }, chart, h('div', {},
      h('p', { class: 'ui-diary__muted', text: active < 0 ? tr('Total tokens') : rows[active].name }),
      h('strong', { text: formatInt(selectedTokens) }),
      active >= 0 ? h('p', { class: 'ui-diary__muted', text: tr('Cost: {0}', [cost(rows[active])]) }) : null)),
    h('div', { class: 'ui-diary__token-keys' }, ...rows.map((row, i) => h('button', {
      type: 'button', class: 'ui-btn ui-diary__key', attrs: { 'data-focus-key': 'account:' + row.id, 'aria-pressed': String(i === active),
        'aria-label': `${row.name} · ${formatInt(slices[i].value)} ${tr('Tokens')} · ${chartPercent(fractions[i])}` },
      on: { click: () => select(row.id) },
    }, legend(row), h('span', { text: row.name }), h('b', { text: chartPercent(fractions[i]) })))));
  const table = h('table', { class: 'ui-day__table' });
  table.createCaption().textContent = tr('Totals by account');
  const heading = table.createTHead().insertRow();
  [tr('Account'), tr('Sessions'), tr('Requests'), tr('Tokens'), tr('Cost')].forEach((text, i) =>
    heading.append(h('th', { class: i ? 'is-num' : '', attrs: { scope: 'col' }, text })));
  const body = table.createTBody();
  for (const row of rows) {
    const line = body.insertRow();
    line.append(h('th', { attrs: { scope: 'row' }, text: row.name }),
      ...[formatInt(row.sessions), formatInt(row.counts.prompts), formatInt(row.counts.tokensIn + row.counts.tokensOut), cost(row)]
        .map(text => h('td', { class: 'is-num', text })));
  }

  const sameSource = (source === 'demo') === Boolean(ctx.store.mock || ctx.store.snapshot?.meta.demo);
  const current = stats.day === today && sameSource;
  const accounts = current ? [...(ctx.store.snapshot?.accounts ?? [])] : [];
  const circuits: UsageCircuit[] = [];
  const quotas = accounts.map(account => {
    const now = ctx.now();
    const available = account.usageStatus !== 'disabled' && !account.usage?.noQuota;
    const reading = readUsageCard(account, now);
    const circuit = new UsageCircuit();
    circuit.update(available ? reading.five.view : null, available ? reading.week.view : null,
      available ? reading.five.resetLabel : '', available ? reading.week.resetLabel : '');
    if (available && (reading.five.view?.pct != null || reading.week.view?.pct != null)) circuits.push(circuit);
    const observation = account.usage ? tr('Last reading {0}', [relativeTime(account.usage.fetchedAt, now)]) : '';
    return h('article', { class: 'ui-diary__quota' }, h('div', { class: 'ui-diary__chart-head' },
      h('h5', { text: account.name }), h('span', { text: observation })), circuit.el,
      reading.state === 'stale' || account.usage?.noQuota ? h('p', { class: 'ui-diary__muted', text: reading.note }) : null);
  });
  const section = h('section', { class: 'ui-diary__subscriptions', attrs: { 'aria-labelledby': 'ui-day-consumption' } },
    h('div', { class: 'ui-diary__chart-head' }, h('h3', { text: tr('Sessions and usage'), attrs: { id: 'ui-day-consumption' } }),
      h('span', { text: `${tr('{0} sessions', [formatInt(stats.totals.sessions)])} · ${tr('{0} requests', [formatInt(stats.totals.counts.prompts)])}` })),
    rows.length ? h('div', { class: 'ui-diary__split ui-diary__account-plots' }, h('section', {},
      h('h4', { text: tr('Activity by account') }), count(row => row.sessions, tr('Sessions')), count(row => row.counts.prompts, tr('Requests'))), tokens) :
      h('p', { class: 'ui-diary__muted', text: tr('No accounts with time on this day.') }),
    h('div', { class: 'ui-diary__quota-block' }, h('h4', { text: tr('Subscription quotas') }),
      quotas.length ? h('div', { class: 'ui-diary__quota-grid' }, ...quotas) :
        h('p', { class: 'ui-diary__muted', text: tr('No quota readings for this day.') })),
    rows.length ? h('div', { class: 'ui-day__table-wrap' }, table) : null);
  return { section, circuits };
}

