import { expect, it, vi } from 'vitest';
import type { AccountInfo } from '../../../shared/types';
import { readDayAccounts } from './day-account-readings';

it('keeps Antigravity distinct from Claude in the wait list', () => {
  const report = readDayAccounts([], id => id === 'work' ? { provider: 'antigravity' } : undefined);
  expect(report.provider('work')).toBe('antigravity');
  expect(report.provider('.antigravity')).toBe('antigravity');
  expect(report.provider('.claude')).toBe('claude');
  expect(report.isCodex('work')).toBe(false);
});

const row = (id: string, tokensIn = 0, tokensOut = 0) => ({ id, counts: { tokensIn, tokensOut } });

it('keeps waiting-only Codex accounts out of the cost qualification', () => {
  const live = new Map<string, Pick<AccountInfo, 'provider'>>([
    ['.codex-claude', { provider: 'claude' }], ['custom-empty', { provider: 'codex' }],
  ]);
  const history = readDayAccounts([row('.codex-claude', 220), row('custom-empty')], id => live.get(id));
  expect(history.tokenOnlyUsage).toBe(false);
  expect(history.isCodex('.codex-claude')).toBe(false);
  expect(history.isCodex('custom-empty')).toBe(true);
});

it('includes archived Codex activity and shares one provider reading across all sections', () => {
  const lookup = vi.fn(() => undefined);
  const day = readDayAccounts([row('archive:.codex', 0, 7)], lookup);
  expect(day.tokenOnlyUsage).toBe(true);
  expect(day.isCodex('archive:.codex')).toBe(true);
  expect(day.isCodex('archive:.codex')).toBe(true);
  expect(lookup).toHaveBeenCalledExactlyOnceWith('archive:.codex');
});
