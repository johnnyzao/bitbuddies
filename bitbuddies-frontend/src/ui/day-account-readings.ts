import type { AccountDayStats } from '../../../shared/daystats';
import type { AccountInfo } from '../../../shared/types';
import { accountProvider } from './provider';

type AccountActivity = { id: string; counts: Pick<AccountDayStats['counts'], 'tokensIn' | 'tokensOut'> };

export function readDayAccounts(rows: readonly AccountActivity[], read: (id: string) => Pick<AccountInfo, 'provider'> | undefined) {
  const known = new Map<string, boolean>();
  const isCodex = (id: string) => {
    const cached = known.get(id);
    if (cached !== undefined) return cached;
    const match = accountProvider(read(id), id) === 'codex';
    known.set(id, match);
    return match;
  };
  let tokenOnlyUsage = false;
  for (const { id, counts } of rows) {
    if (counts.tokensIn + counts.tokensOut > 0 && isCodex(id)) tokenOnlyUsage = true;
  }
  return { isCodex, tokenOnlyUsage };
}
