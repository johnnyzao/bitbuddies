import { tr } from '../i18n';
import accountPalette from '../bitbuddies-account-palette.json';
import type { AccountInfo } from '../types';

export type DemoAccount = Omit<AccountInfo, 'sessions' | 'usage' | 'usageStatus'>;

// Fictional profiles named for materials in the adapted BitBuddies office.
// Account IDs and compact badges still address the same provider lanes.
const profiles = [
  { id: '.claude', label: 'Lioz', solo: 'C', mixed: 'X', ink: accountPalette.lioz, provider: 'claude', plan: 'Max' },
  { id: '.claude-conta2', label: 'Pinho', solo: 'D', mixed: 'Y', ink: accountPalette.pine, provider: 'claude', plan: 'Max' },
  { id: '.codex', label: 'Ardósia', solo: 'X', mixed: 'Z', ink: accountPalette.slate, provider: 'codex', plan: 'Team' },
] as const;

export function demoProfiles(prefix: string): { claude: DemoAccount[]; codex: DemoAccount } {
  const account = (profile: typeof profiles[number]): DemoAccount => {
    const { id, label, solo, mixed, ink: color, provider, plan } = profile;
    return {
      id: prefix + id, short: prefix ? mixed : solo,
      name: prefix ? `BitBuddies · ${label}` : label,
      color, plan, configDir: prefix ? tr("(demo)") : '~/' + id,
      ...(provider === 'codex' && { provider }),
    };
  };
  return { claude: [account(profiles[0]), account(profiles[1])], codex: account(profiles[2]) };
}
