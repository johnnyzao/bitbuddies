import { describe, expect, it } from 'vitest';
import type { AccountInfo } from '../../../shared/types';
import { cardState, codexUsageNote, placeQuotaPopover, showsUsageAge, sourceLabel, usageMessage, usageSubtitle } from './usage';

const MIN = 60_000;
type UsageInput = Pick<AccountInfo, 'provider' | 'usageStatus' | 'configDir' | 'plan' | 'email' | 'usage'>;
const defaultAccount: UsageInput = { provider: 'codex', plan: 'Team', configDir: '/fixture/codex', usageStatus: 'ok' };
const codex = (overrides: Partial<UsageInput> = {}) => ({ ...defaultAccount, ...overrides });
const win = { utilization: 63, resetsAt: 85 * MIN };

describe('sourceLabel', () => {
  it('It says who recorded the live use', () => {
    expect(sourceLabel({ source: 'statusline', via: 'mod', fetchedAt: 0 })).toBe('live (BitBuddies mod)');
    expect(sourceLabel({ source: 'statusline', via: 'tap', fetchedAt: 0 })).toBe('live (Claude Code statusline)');
    expect(sourceLabel({ source: 'statusline', fetchedAt: 0 })).toBe('live (Claude Code statusline)');
    expect(sourceLabel({ source: 'cache', fetchedAt: 0 })).toBe('Claude Code /usage cache');
    expect(sourceLabel({ source: 'codex', fetchedAt: 0 })).toBe('Codex files');
    expect(sourceLabel({ source: 'antigravity', via: 'tap', fetchedAt: 0 })).toBe('live (Antigravity statusline)');
  });
});

describe('placeQuotaPopover', () => {
  it('centers under the clicked subscription icon and clamps inside the viewport', () => {
    expect(placeQuotaPopover({ left: 400, width: 48, bottom: 56 }, 1280)).toEqual({ top: 64, left: 234, originX: 190 });
    expect(placeQuotaPopover({ left: 108, width: 48, bottom: 56 }, 1280)).toEqual({ top: 64, left: 12, originX: 120 });
    expect(placeQuotaPopover({ left: 1180, width: 48, bottom: 56 }, 1280)).toEqual({ top: 64, left: 888, originX: 316 });
    expect(placeQuotaPopover({ left: 80, width: 48, bottom: 56 }, 360)).toEqual({ top: 64, left: 12, originX: 92 });
  });
});

describe('use card of a Codex account', () => {
  it('"no quota" is a state of its own (never 0% or "on date")', () => {
    const noQuota = codex({ usage: { source: 'codex', noQuota: true, fetchedAt: 0 } });
    expect(cardState(noQuota)).toBe('noquota');
    expect(usageMessage(noQuota)).toEqual(['no quota', 'no quota']);
    expect(codexUsageNote(noQuota, 3 * MIN)).toMatch(/3 min ago.*no quota or credits.*aren't zero usage/);
    expect(cardState(codex({ usage: { source: 'codex', fiveHour: win, fetchedAt: 0 } }))).toBe('ok');
    expect(cardState(codex({ usage: { source: 'codex', fiveHour: win, fetchedAt: 0 }, usageStatus: 'stale' }))).toBe('stale');
    expect(cardState(codex())).toBe('empty');
  });

  it('the age is always on display in Codex (only renewed with running session); in Claude Code, only when it is old', () => {
    const reading = { fiveHour: win, fetchedAt: 0 };
    const fresh = { ...reading, source: 'codex' as const };
    const readings = {
      measured: codex({ usage: fresh }),
      noQuota: codex({ usage: { source: 'codex', noQuota: true, fetchedAt: 0 } }),
      missing: codex(),
      liveClaude: { usage: { ...reading, source: 'statusline' }, usageStatus: 'ok' },
      staleClaude: { usage: { ...reading, source: 'cache' }, usageStatus: 'stale' },
    } as const;
    const withAge = Object.entries(readings).filter(([, account]) => showsUsageAge(account)).map(([key]) => key);
    expect(withAge).toEqual(['measured', 'noQuota', 'staleClaude']);
    expect(codexUsageNote(codex({ usage: fresh }), 12 * MIN)).toMatch(/12 min ago.*running session reports new usage/);
  });

  it('without numbers: there is nothing to install; under the name, the plan (without email)', () => {
    expect(usageMessage(codex())).toEqual(['no data yet', 'no data']);
    expect(codexUsageNote(codex(), 0)).toMatch(/Codex next reports usage.*without extra setup/);
    expect(usageSubtitle(codex())).toBe('Team plan');
    expect(usageSubtitle(codex({ plan: undefined }))).toBe('Codex');
    // Claude Code: as before.
    expect(usageMessage({ usageStatus: 'disabled' })).toEqual(['no usage data', 'no data']);
    expect(usageSubtitle({ email: 'a@b.c', configDir: '~/.claude' })).toBe('a@b.c');
    expect(usageSubtitle({ configDir: '~/.claude' })).toBe('~/.claude');
    expect(codexUsageNote({ usageStatus: 'ok' }, 0)).toBe('');
  });
});
