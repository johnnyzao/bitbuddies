import { tr } from '../../../shared/i18n';
import type { AccountInfo, AccountUsage, Provider } from '../../../shared/types';
import { FIVE_HOURS_MS, formatCountdown, formatResetAt, relativeTime, usageWindowView, WEEK_MS } from './format';
import type { UsageWindowView } from './format';
import { PROVIDER_NAME, providerOf } from './provider';

type QuotaAccount = Pick<AccountInfo, 'provider' | 'usageStatus' | 'usage'>;
type Fact = [label: string, value: string];
export type CardState = 'ok' | 'stale' | 'empty' | 'noquota';

const quotaIssuer: Record<Provider, string> = { claude: 'Anthropic', codex: 'OpenAI', antigravity: 'Gemini' };
export const SOURCE_LABEL: Record<AccountUsage['source'], string> = {
  cache: tr("Claude Code /usage cache"),
  statusline: tr("live (Claude Code statusline)"),
  codex: tr("Codex files"),
};

export function sourceLabel(reading: AccountUsage): string {
  return reading.source === 'statusline' && reading.via === 'mod'
    ? tr("live (BitBuddies mod)")
    : SOURCE_LABEL[reading.source] ?? reading.source;
}

function classify(reading: AccountUsage | undefined, hasTotals: boolean, status: QuotaAccount['usageStatus']): CardState {
  if (reading?.noQuota) return 'noquota';
  return hasTotals ? (status === 'ok' ? 'ok' : 'stale') : 'empty';
}

export function cardState(account: QuotaAccount): CardState {
  return classify(account.usage, Boolean(account.usage?.fiveHour ?? account.usage?.sevenDay), account.usageStatus);
}

export function showsUsageAge(account: QuotaAccount): boolean {
  const state = cardState(account);
  return state === 'stale' || (state !== 'empty' && account.provider === 'codex');
}

export function usageSubtitle(account: Pick<AccountInfo, 'email' | 'plan' | 'configDir' | 'provider'>): string {
  const fallback = account.provider === 'codex' ? 'Codex' : account.provider === 'antigravity' ? 'Google AI' : null;
  return account.email || (fallback ? (account.plan ? tr("{0} plan", [account.plan]) : fallback) : account.configDir);
}

export function usageMessage(account: QuotaAccount): Fact {
  if (account.usage?.noQuota) {
    const unavailable = tr("no quota");
    return [unavailable, unavailable];
  }
  return [account.provider === 'codex' ? tr("no data yet") : tr("no usage data"), tr("no data")];
}

function codexNote(state: CardState, age: string): string {
  switch (state) {
    case 'empty': return tr("When Codex next reports usage, it appears here without extra setup.");
    case 'noquota': return tr("Codex did not report usage windows at {0} because this account had no quota or credits available. Blank bars aren't zero usage. Check again after the next session.", [age]);
    default: return tr("Last Codex reading: {0}. The account card updates when a running session reports new usage.", [age]);
  }
}

export function codexUsageNote(account: QuotaAccount, now: number): string {
  return account.provider === 'codex'
    ? codexNote(cardState(account), account.usage ? relativeTime(account.usage.fetchedAt, now) : '')
    : '';
}

const laneDuration = { fiveHour: FIVE_HOURS_MS, sevenDay: WEEK_MS, sevenDayOpus: WEEK_MS, sevenDaySonnet: WEEK_MS };
type Lane = keyof typeof laneDuration;

function readLane(reading: AccountUsage | undefined, lane: Lane, now: number) {
  const input = reading?.[lane];
  const view = reading && input ? usageWindowView(input, reading.fetchedAt, now, laneDuration[lane]) : null;
  const reset = input?.resetsAt;
  const resetLabel = view?.pct != null && typeof reset === 'number' && Number.isFinite(reset)
    ? tr('Resets {0} ({1})', [formatResetAt(reset, now), formatCountdown(reset, now)])
    : '';
  return { view, resetLabel };
}

function identityFacts(account: AccountInfo, provider: Provider, name: string): Fact[] {
  const fields: Fact[] = [
    [tr('Tool'), provider === 'codex' ? name : ''],
    [tr('Quota'), provider === 'antigravity' ? quotaIssuer[provider] : ''],
    ['Email', account.email ?? ''],
    [tr('Organization'), account.organization ?? ''],
    [tr('Plan'), account.plan ?? ''],
    [tr('Folder'), account.configDir],
  ];
  const identity: Fact[] = account.name === name ? [] : [[tr('Name'), account.name]];
  return [...identity, ...fields.filter(([, value]) => Boolean(value)), [tr('Open sessions'), String(account.sessions)]];
}

function usageFacts(reading: AccountUsage | undefined, state: CardState, provider: Provider, totals: Fact[], age: string, now: number): Fact[] {
  if (!reading) return [];
  const specials: Fact[] = [];
  if (totals.length && provider !== 'codex') {
    const breakdown = [['sevenDayOpus', tr('Opus (week)')], ['sevenDaySonnet', tr('Sonnet (week)')]] as const;
    for (const [lane, label] of breakdown) {
      const { view } = readLane(reading, lane, now);
      if (view) specials.push([label, view.summary]);
    }
  }
  const availability: Fact[] = state === 'noquota' ? [[tr('Quota'), tr('no quota or credits right now')]] : [];
  const receipt: Fact[] = state !== 'empty' || provider === 'codex' ? [[tr('Source'), sourceLabel(reading)], [tr('Updated'), age]] : [];
  return [...totals, ...specials, ...availability, ...receipt];
}

function quotaNote(state: CardState, reading: AccountUsage | undefined, age: string, reset: boolean): string {
  if (!reading) return tr("No usage numbers for this account yet.");
  switch (state) {
    case 'empty': return tr("No five-hour or weekly figures were recorded at {0} ({1}).", [sourceLabel(reading), age]);
    case 'stale': return tr("This is a past reading. Usage may have changed since then.");
    default:
      if (reading.source === 'cache') return tr("This account card uses the snapshot written by /usage. Run /usage again to refresh it.");
      return reset ? tr("At least one usage period ended after the last update.") : '';
  }
}

function peakReading(...lanes: (UsageWindowView | null)[]): number | null {
  let peak: number | null = null;
  for (const lane of lanes) {
    if (lane?.pct != null) peak = peak === null ? lane.pct : Math.max(peak, lane.pct);
  }
  return peak;
}

/** Project one snapshot and clock tick before writing either part of the card. */
export function readUsageCard(account: AccountInfo, now: number) {
  const provider = providerOf(account);
  const name = PROVIDER_NAME[provider];
  const issuer = quotaIssuer[provider];
  const subtitle = account.plan ? [issuer, tr('{0} plan', [account.plan])].join(' · ') : issuer;
  const reading = account.usage;
  const hasTotals = Boolean(reading?.fiveHour ?? reading?.sevenDay);
  const state = classify(reading, hasTotals, account.usageStatus);
  const age = reading ? relativeTime(reading.fetchedAt, now) : '';
  const five = readLane(reading, 'fiveHour', now);
  const week = readLane(reading, 'sevenDay', now);
  const totals: Fact[] = hasTotals ? [[tr('5 h session'), five.view?.summary ?? '—'], [tr('Week'), week.view?.summary ?? '—']] : [];
  const peak = peakReading(five.view, week.view);
  const qualifier = account.name.toLowerCase() === name.toLowerCase() ? '' : ` (${name})`;
  const label = tr("{0}{1}: plan usage", [account.name, qualifier]);
  const title = peak === null ? label : `${label} · ${Math.round(peak)}%`;
  const reset = Boolean(five.view?.renewed || week.view?.renewed);
  return {
    provider, name, subtitle, state, five, week, label, title,
    facts: [...identityFacts(account, provider, name), ...usageFacts(reading, state, provider, totals, age, now)],
    note: provider === 'codex' ? codexNote(state, age) : quotaNote(state, reading, age, reset),
    showSetup: provider === 'claude' && !(state === 'ok' && reading?.source === 'statusline'),
  };
}
