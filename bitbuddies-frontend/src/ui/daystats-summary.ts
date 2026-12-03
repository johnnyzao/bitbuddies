import type { AccountDayStats } from '../../../shared/daystats';
import { tr } from '../../../shared/i18n';
import type { AccountCard, Highlights, waitRows } from './daystats-model';
import { h, setStyleVar } from './dom';

const muted = 'ui-day__muted';
const footnote = 'ui-day__kpi-sub';
const basicAccountColor = '#8b98b3';

export function metricSequence(metrics: Highlights) {
  return [
    { key:'working', caption:tr("Working"), amount:metrics.working, note:tr("sum of all agents' time"), marker:'working' },
    { key:'sessions', caption:tr("Sessions"), amount:metrics.sessions, note:metrics.subagents },
    { key:'requests', caption:tr("Requests"), amount:metrics.prompts, note:metrics.activity },
    { key:'tokens', caption:tr("Tokens"), amount:metrics.tokens, note:metrics.tokensDetail },
    { key:'cost', caption:tr("Cost"), amount:metrics.cost, note:metrics.costHint, tooltip:metrics.costHint },
  ];
}

function category(text: string, marker?: string) {
  const label = h('p', { class:'ui-day__kpi-label' });
  if (marker) label.append(h('span', { class:'ui-day__swatch is-'+marker, attrs:{ 'aria-hidden':'true' } }));
  label.append(h('span', { text }));
  return label;
}

export function dayHighlights(metrics: Highlights): HTMLElement {
  const section = h('section', { class:'ui-day__kpis', attrs:{ 'aria-label':tr("Day highlights") } });
  const headline = h('div', { class:'ui-day__hero' }, category(tr("Waiting on you"),'waiting'));
  headline.append(h('p', { class:'ui-day__hero-value', text:metrics.waiting }), h('p', { class:footnote, text:metrics.waits }));
  if (metrics.longest) {
    const time = h('p', { class:footnote });
    time.append(tr("Longest wait: "), h('strong', { text:metrics.longest }));
    headline.append(time);
  }
  if (metrics.wall) headline.append(h('p', { class:footnote, text:metrics.wall }));
  section.append(headline);
  for (const metric of metricSequence(metrics)) {
    const tile = h('div', { class:'ui-day__kpi', title:metric.tooltip, attrs:{ 'data-day-metric':metric.key } });
    tile.append(category(metric.caption,metric.marker), h('p', { class:'ui-day__kpi-value', text:metric.amount }),
      h('p', { class:footnote, text:metric.note }));
    section.append(tile);
  }
  return section;
}

type Waits = ReturnType<typeof waitRows>;
type ProviderFilter = (id: string) => boolean;

function accountChip(text: string, color: string, codex: boolean, prominent = false): HTMLElement {
  const chip = h('span', { class:prominent ? 'ui-acc-chip ui-acc-chip--md' : 'ui-acc-chip', text });
  if (codex) chip.dataset.provider = 'codex';
  if (prominent) chip.setAttribute('aria-hidden','true');
  setStyleVar(chip,'--acc',color);
  return chip;
}

/** Wait order and identity come from the report. The coloured meter is decorative. */
export function dayWaitList(rows: Waits, accounts: readonly AccountDayStats[], codex: ProviderFilter): HTMLElement {
  if (!rows.length) return h('p', { class:muted, text:tr("Nobody waited on you this day.") });
  const source = new Map(accounts.map(account => [account.id,account]));
  const ordered = h('ol', { class:'ui-day__waits' });
  for (const row of rows) {
    const item = h('li', { class:'ui-day__wait', attrs:{ 'aria-label':row.label } });
    if (row.ongoing) item.classList.add('is-ongoing');
    const rank = h('span', { class:'ui-day__rank', text:String(row.rank), attrs:{ 'aria-hidden':'true' } });
    const bar = h('span', { class:'ui-day__seg is-waiting' });
    bar.style.width = row.pct + '%';
    const time = h('span', { class:'ui-day__wait-top' }, h('strong', { class:'ui-day__wait-dur', text:row.duration }),
      h('span', { class:'ui-day__wait-bar' },bar));
    if (row.ongoing) time.append(h('span', { class:'ui-day__now', text:tr("waiting now") }));
    const account = source.get(row.account);
    const chip = accountChip(account?.short ?? '?', account?.color ?? basicAccountColor, codex(row.account));
    chip.title = account?.name ?? row.account;
    const context = [tr("in {0}", [row.roomName]),row.when,row.reason].filter(Boolean).join(' · ');
    const who = h('span', { class:'ui-day__wait-who' }, chip,
      h('span', { class:'ui-day__wait-name', text:row.agentName }), h('span', { class:muted, text:context }));
    item.append(rank, h('span', { class:'ui-day__wait-main', attrs:{ 'aria-hidden':'true' } },time,who));
    ordered.append(item);
  }
  return ordered;
}

function accountMeasures(account: AccountCard): HTMLElement {
  const values = h('dl', { class:'ui-day__account-stats' });
  const fields: [string, string, string?][] = [
    [tr("Working"),account.working], [tr("Waiting on you"),account.waiting], [tr("Tokens"),account.tokens],
    [tr("Cost"),account.cost ?? tr("tokens only"),account.cost === null ? tr("Codex doesn't record cost, only tokens") : undefined],
  ];
  for (const [label, value, title] of fields) values.append(h('dt', { text:label }),h('dd', { text:value,title }));
  return values;
}

export function dayAccountList(accounts: readonly AccountCard[]): HTMLElement {
  if (!accounts.length) return h('p', { class:muted,text:tr("No accounts with time on this day.") });
  const list = h('div', { class:'ui-day__accounts' });
  for (const account of accounts) {
    const result = h('article', { class:'ui-day__account', attrs:{ 'aria-label':account.name } });
    setStyleVar(result,'--acc',account.color);
    const cardHeading = h('div', { class:'ui-day__account-head' }, accountChip(account.short,account.color,account.codex,true),
      h('strong', { class:'ui-day__account-name', text:account.name }),h('span', { class:muted, text:account.sessions }));
    const fill = h('span', { class:'ui-day__meter-fill' });
    fill.style.width = account.share + '%';
    const meter = h('span', { class:'ui-day__meter', role:'img', attrs:{ 'aria-label':account.shareText } },fill);
    result.append(cardHeading,meter,h('p', { class:footnote,text:account.shareText }),accountMeasures(account));
    list.append(result);
  }
  return list;
}
