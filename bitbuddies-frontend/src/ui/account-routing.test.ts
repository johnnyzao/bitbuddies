import { describe, expect, it } from 'vitest';
import type { AgentInfo, Provider } from '../../../shared/types';
import {
  accountChipLabel, accountProvider, codexApprovalLabel, emptyOfficeHint, fallbackShort,
  hasCodexPermission, isCodex, looksLikeCodexId, providerOf, showsProviderTag,
} from './provider';

describe('visible tool identity', () => {
  it.each([
    ['sandbox:.codex~7', 'codex', 'X'], ['.codex-research', 'codex', 'R'],
    ['.claude-lab', 'claude', 'L'], ['.claude~4', 'claude', '?'],
    ['.antigravity', 'antigravity', 'G'], ['proto-codex', 'claude', 'P'], ['', 'claude', '?'],
  ] as const)('resolves an absent profile from %s', (profile, tool, letters) => {
    expect(accountProvider(undefined, profile)).toBe(tool);
    expect(looksLikeCodexId(profile)).toBe(tool === 'codex');
    expect(fallbackShort(profile)).toBe(letters);
  });

  it('honors snapshot identity before historical hints or folder names', () => {
    expect(accountProvider({}, '.codex-research', 'codex')).toBe('claude');
    expect(accountProvider({ provider: 'antigravity' }, '.codex', 'codex')).toBe('antigravity');
    expect(accountProvider(undefined, '.claude-lab', 'codex')).toBe('codex');
    expect(looksLikeCodexId('D:\\fixture\\.codex-research')).toBe(true);
    expect(providerOf(null)).toBe('claude');
    expect([null, {}, { provider: 'codex' as const }].map(isCodex)).toEqual([false, false, true]);
  });

  it('keeps tooltip and tool badge labels useful when account names repeat the tool', () => {
    const teams = [
      { name: 'Research', plan: 'Pro', provider: 'codex' },
      { name: 'codex GUEST', plan: 'Plus', provider: 'codex' },
      { name: 'Workshop', email: 'dev@example.invalid', provider: 'claude' },
    ] as const;
    expect(teams.map(account => accountChipLabel(account, '', account.provider))).toEqual([
      'Research · Codex · Pro plan', 'codex GUEST · Plus plan', 'Workshop (dev@example.invalid)',
    ]);
    expect(teams.map(account => showsProviderTag(account.provider, account.name))).toEqual([true, false, false]);
    expect(accountChipLabel(undefined, '.codex-research', 'codex')).toBe('.codex-research · Codex');
    expect(accountChipLabel(undefined, '', 'claude')).toBe('Unknown account');
  });

  it('only advertises shortcuts from Claude even in a mixed office', () => {
    const claude = [{ short: 'P' }, { short: 'Q', provider: 'claude' as const }];
    const codex = [{ short: 'Z', provider: 'codex' as const }];
    expect(emptyOfficeHint([])).not.toMatch(/shortcut|Codex/);
    expect(emptyOfficeHint(claude)).toContain('shortcuts p or q');
    expect(emptyOfficeHint([...codex, ...claude])).toContain('(shortcuts p or q) or Codex');
    expect(emptyOfficeHint(codex)).not.toContain('shortcut');
    expect(emptyOfficeHint([...claude, { short: 'G', provider: 'antigravity' }])).toContain('Open Antigravity');
  });

  it('restricts countdowns to active Codex requests and labels current approval rules', () => {
    const request = (status: AgentInfo['status'], provider?: Provider) => ({
      status, permission: { id: 'check-1', title: 'Review', provider, expiresAt: 50_000 },
    }) as AgentInfo;
    const closed = [request('offline', 'codex'), request('done', 'codex'), request('waiting', 'claude')];
    expect(hasCodexPermission(null)).toBe(false);
    expect(hasCodexPermission({ agents: closed })).toBe(false);
    expect(hasCodexPermission({ agents: [...closed, request('waiting', 'codex')] })).toBe(true);
    const modes = ['untrusted', 'on-request', 'on-failure', 'never', 'workspace-policy', undefined];
    expect(modes.map(codexApprovalLabel)).toEqual([
      'Asks before almost everything', 'Asks when needed', 'Asks when a command fails',
      'Never asks', 'workspace-policy', '—',
    ]);
  });
});
