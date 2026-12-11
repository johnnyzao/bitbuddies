import type { AccountDayStats } from '../../../shared/daystats';
import type { AccountInfo, Provider } from '../../../shared/types';
import { accountProvider } from './provider';

type AccountActivity = { id: string; counts: Pick<AccountDayStats['counts'], 'tokensIn' | 'tokensOut'> };

export function readDayAccounts(rows: readonly AccountActivity[], read: (id: string) => Pick<AccountInfo, 'provider'> | undefined) {
  const known = new Map<string, Provider>();
  const provider = (id: string) => {
    const cached = known.get(id);
    if (cached !== undefined) return cached;
    const match = accountProvider(read(id), id);
    known.set(id, match);
    return match;
  };
  const isCodex = (id: string) => provider(id) === 'codex';
  let tokenOnlyUsage = false;
  for (const { id, counts } of rows) {
    if (counts.tokensIn + counts.tokensOut > 0 && isCodex(id)) tokenOnlyUsage = true;
  }
  return { provider, isCodex, tokenOnlyUsage };
}
