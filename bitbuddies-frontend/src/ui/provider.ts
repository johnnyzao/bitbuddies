// Resolve tool identity and its display labels without depending on the DOM.
// Legacy snapshots omit the provider for Claude Code. Archived account IDs
// are consulted only when the office no longer has the corresponding account.
import type { AccountInfo, OfficeSnapshot, Provider } from '../../../shared/types';
import { shortcutHint } from './model';
import { tr } from '../../../shared/i18n';
import { abbreviatedProfile, isArchivedCodexProfile } from './account-id-reading';

/** Name of each tool as shown in the texts. */
export const PROVIDER_NAME: Record<Provider, string> = { claude: 'Claude Code', codex: 'Codex', antigravity: 'Antigravity' };

/** Tool of an agent, account, session or request (absent = Claude Code). */
export function providerOf(x: { provider?: Provider } | null | undefined): Provider {
  return x?.provider ?? 'claude';
}

export function isCodex(x: { provider?: Provider } | null | undefined): boolean {
  return x?.provider === 'codex';
}

/**
 * The account id looks like Codex folder (".codex", ".codex-work", ".codex~ 2 ", "demo:.codex")? Only for when
 * the account is no longer in snapshot (e.g.: history, "My day"): with the account by hand, it is worth her
 * `provider`.
 */
export const looksLikeCodexId = isArchivedCodexProfile;

/** Account tool: the snapshot; without it, the tip of who called or the way of id. */
export function accountProvider(account: Pick<AccountInfo, 'provider'> | undefined, fallbackId = '', hint?: Provider): Provider {
  if (account) return providerOf(account);
  if (!hint && fallbackId === '.antigravity') return 'antigravity';
  return hint ?? (looksLikeCodexId(fallbackId) ? 'codex' : 'claude');
}

/**
 * Letter from the chip of an account that is not in the snapshot: the first letter after the prefix of the
 * folder (".claude-count2" -> "C", ".codex-work" -> "T"). The default folder of the Codex (".codex") becomes
 * "X"; Claude Code, "?" (as before). Never returns "." or empty.
 */
export function fallbackShort(id: string, provider: Provider = accountProvider(undefined, id)): string {
  if (provider === 'antigravity') return 'G';
  return abbreviatedProfile(id) ?? (provider === 'codex' ? 'X' : '?');
}

/** The "Codex" label next to the account name (does not repeat when the name already says "Codex"). */
export function showsProviderTag(provider: Provider, accountName = ''): boolean {
  return provider === 'codex' && !/codex/i.test(accountName);
}

/** Account chip label (dica and screen readers): "Account C (dev@x.com)", "Codex · Plan Team". */
export function accountChipLabel(account: Pick<AccountInfo, 'name' | 'email' | 'plan' | 'provider'> | undefined, fallbackId: string, provider: Provider): string {
  if (!account) return fallbackId ? `${fallbackId}${provider === 'codex' ? ' · Codex' : ''}` : tr("Unknown account");
  if (provider !== 'codex') return `${account.name}${account.email ? ` (${account.email})` : ''}`;
  const tag = showsProviderTag(provider, account.name) ? ' · Codex' : '';
  return `${account.name}${tag}${account.plan ? tr(" · {0} plan", [account.plan]) : ''}`;
}

/**
 * Empty office text. Shortcuts ("cuts c or d") are only from Claude Code accounts, which come from shell aliases
 * (the letter of a Codex account is not a shortcut); Codex only enters when there is an account of it.
 */
export function emptyOfficeHint(accounts: readonly Pick<AccountInfo, 'short' | 'provider'>[]): string {
  if (accounts.some((a) => a.provider === 'antigravity')) return tr("Open Antigravity in a project to see your agent in the office.");
  const keys = shortcutHint(accounts.filter((a) => providerOf(a) === 'claude'));
  if (!accounts.some(isCodex)) return tr("Open a project folder in Claude Code{0} to bring its session into the office.", [keys ? ` (${keys})` : '']);
  return tr("The office follows sessions in your project folders. Start Claude Code{0} or Codex to bring an agent in.", [keys ? ` (${keys})` : '']);
}

/** Some request for Codex permission waiting: the deadline is short and the card counts the seconds (1 clock s). */
export function hasCodexPermission(snap: Pick<OfficeSnapshot, 'agents'> | null): boolean {
  return !!snap?.agents.some((a) => a.permission && isCodex(a.permission) && a.status !== 'offline' && a.status !== 'done');
}

/** How to see the Codex live and approve by the office (a codex agent's drawer and help). */
export const CODEX_LIVE_HINT = tr("To see Codex live and approve from the office, run `npm run codex:install` in the BitBuddies project folder. Then open `/hooks` in Codex and approve the hooks.");

/** Codex ( `approval_policy` ) approval policies, when the server sends them instead of permission mode. */
const CODEX_APPROVALS: Record<string, string> = {
  untrusted: tr("Asks before almost everything"),
  'on-request': tr("Asks when needed"),
  'on-failure': tr("Asks when a command fails"),
  never: tr("Never asks"),
};

/** Approval of a Codex agent in Portuguese (unknown value passes as it came). */
export function codexApprovalLabel(policy: string | undefined): string {
  if (!policy) return '—';
  return CODEX_APPROVALS[policy] ?? policy;
}
