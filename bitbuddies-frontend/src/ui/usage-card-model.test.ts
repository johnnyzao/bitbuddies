import { describe, expect, it } from 'vitest';
import type { AccountInfo } from '../../../shared/types';
import { readUsageCard } from './usage-card-model';

const now = Date.parse('2026-12-01T13:30:00Z');
const hour = 3_600_000;
const account: AccountInfo = {
  id: 'fixture', short: 'T', name: 'Team account', color: '#ffc0cb',
  configDir: '/fixture', sessions: 2, usageStatus: 'ok',
};

describe('account quota card reading', () => {
  it('distinguishes real zero, unknown, and an unavailable account', () => {
    const zero = readUsageCard({ ...account, usage: {
      source: 'cache', fetchedAt: now, fiveHour: { utilization: 0 },
    } }, now);
    expect(zero.title).toBe('Team account (Claude Code): plan usage · 0%');
    expect(zero.facts).toContainEqual(['5 h session', '0% used']);
    expect(zero.facts).toContainEqual(['Week', '—']);
    expect(zero.showSetup).toBe(true);

    const renewed = readUsageCard({ ...account, usage: {
      source: 'statusline', fetchedAt: now - 2 * hour, fiveHour: { utilization: 70, resetsAt: now },
    } }, now);
    expect(renewed.title).toBe(renewed.label);
    expect(renewed.five).toMatchObject({ view: { pct: null, renewed: true }, resetLabel: '' });
    expect(renewed.note).toMatch(/period ended after the last update/);
    expect(renewed.showSetup).toBe(false);

    const noQuota = readUsageCard({ ...account, provider: 'codex', usage: { source: 'codex', fetchedAt: now, noQuota: true } }, now);
    expect(noQuota).toMatchObject({ state: 'noquota', title: 'Team account (Codex): plan usage', showSetup: false });
    expect(noQuota.facts).toContainEqual(['Quota', 'no quota or credits right now']);
    expect(noQuota.facts).not.toContainEqual(['5 h session', '—']);
  });

  it('shows a reading receipt without inventing totals or setup actions', () => {
    const cache = readUsageCard({ ...account, usage: { source: 'cache', fetchedAt: now - 10 * hour } }, now);
    expect(cache.state).toBe('empty');
    expect(cache.note).toContain('Claude Code /usage cache');
    expect(cache.facts.some(([label]) => label === 'Source')).toBe(false);

    const codex = readUsageCard({ ...account, name: 'codex', plan: 'Team', provider: 'codex', usage: { source: 'codex', fetchedAt: now } }, now);
    expect(codex).toMatchObject({ state: 'empty', subtitle: 'OpenAI · Team plan', label: 'codex: plan usage', showSetup: false });
    expect(codex.facts).toContainEqual(['Name', 'codex']);
    expect(codex.facts).toContainEqual(['Source', 'Codex files']);

    const gemini = readUsageCard({ ...account, provider: 'antigravity' }, now);
    expect(gemini).toMatchObject({ subtitle: 'Gemini', showSetup: false });
    expect(gemini.facts).toContainEqual(['Quota', 'Gemini']);
  });

  it('uses the biggest current total, not a model-specific or expired window', () => {
    const usage = {
      source: 'statusline', via: 'mod', fetchedAt: now,
      fiveHour: { utilization: 67, resetsAt: now },
      sevenDay: { utilization: 31, resetsAt: now + hour },
      sevenDayOpus: { utilization: 98 }, sevenDaySonnet: { utilization: 99 },
    } as const;
    const claude = readUsageCard({ ...account, usage, usageStatus: 'stale' }, now);
    expect(claude).toMatchObject({ state: 'stale', title: 'Team account (Claude Code): plan usage · 31%', showSetup: true });
    expect(claude.week.resetLabel).toMatch(/^Resets /);
    expect(claude.facts).toContainEqual(['Opus (week)', '98% used']);
    expect(claude.facts).toContainEqual(['Sonnet (week)', '99% used']);
    expect(claude.facts).toContainEqual(['Source', 'live (BitBuddies mod)']);
    expect(claude.note).toMatch(/past reading/);

    const codex = readUsageCard({ ...account, provider: 'codex', usage: { ...usage, source: 'codex' } }, now);
    expect(codex.facts.some(([label]) => /Opus|Sonnet/.test(label))).toBe(false);
  });

  it('includes additional Antigravity quota groups alongside Gemini', () => {
    const antigravity = readUsageCard({
      ...account,
      name: 'Antigravity',
      plan: 'Google AI Pro',
      provider: 'antigravity',
      usage: {
        source: 'antigravity',
        via: 'tap',
        fetchedAt: now,
        fiveHour: { utilization: 22, resetsAt: now + hour },
        sevenDay: { utilization: 56, resetsAt: now + 48 * hour },
        groups: [{
          id: 'claude',
          label: 'Claude & GPT',
          fiveHour: { utilization: 0 },
          sevenDay: { utilization: 10, resetsAt: now + 72 * hour },
        }],
      },
    }, now);
    expect(antigravity.subtitle).toBe('Gemini, Claude & GPT · Google AI Pro plan');
    expect(antigravity.primaryGroupLabel).toBe('Gemini');
    expect(antigravity.groups).toHaveLength(1);
    expect(antigravity.groups[0]).toMatchObject({ id: 'claude', label: 'Claude & GPT' });
    expect(antigravity.facts).toContainEqual(['Quota', 'Gemini, Claude & GPT']);
    expect(antigravity.facts).toContainEqual(['Claude & GPT (5 h)', '0% used']);
    expect(antigravity.facts).toContainEqual(['Claude & GPT (week)', expect.stringMatching(/^10% used · resets /)]);
    expect(antigravity.facts).toContainEqual(['Source', 'live (Antigravity statusline)']);
  });
});
