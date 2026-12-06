import { describe, expect, it } from 'vitest';
import { OfficeStore } from '../net/store';
import { formatExpiry, outcomeMessage } from './usage-banked-resets';

describe('banked resets helpers', () => {
  it('formats expiry labels for missing, past, and future timestamps', () => {
    const now = 1_796_555_000_000;
    expect(formatExpiry(undefined, now)).toBe('Does not expire');
    expect(formatExpiry(0, now)).toBe('Does not expire');
    expect(formatExpiry(now - 1000, now)).toBe('Expired');
    expect(formatExpiry(now + 48 * 60 * 60_000, now)).toContain('Expires ');
  });

  it('maps Codex consume outcomes to user-facing feedback', () => {
    expect(outcomeMessage('reset', 2)).toEqual({
      kind: 'ok',
      text: 'Banked reset applied. 2 resets left.',
    });
    expect(outcomeMessage('reset', 1)).toEqual({
      kind: 'ok',
      text: 'Banked reset applied. 1 reset left.',
    });
    expect(outcomeMessage('reset', 0)).toEqual({
      kind: 'ok',
      text: 'Banked reset applied. No resets left.',
    });
    expect(outcomeMessage('nothingToReset', 1).kind).toBe('err');
    expect(outcomeMessage('alreadyRedeemed', 1).kind).toBe('err');
    expect(outcomeMessage('noCredit', 0).kind).toBe('err');
  });

  it('lists and consumes individual Codex banked resets in mock mode', async () => {
    const store = new OfficeStore({ mock: true });
    const initial = await store.codexBankedResets();
    expect(initial.error).toBeUndefined();
    expect(initial.data?.availableCount).toBe(2);
    expect(initial.data?.credits).toHaveLength(2);

    const secondId = initial.data!.credits[1].id;
    const consumed = await store.useCodexBankedReset(secondId);
    expect(consumed.error).toBeUndefined();
    expect(consumed.data?.outcome).toBe('reset');
    expect(consumed.data?.snapshot?.availableCount).toBe(1);
    expect(consumed.data?.snapshot?.credits.map(credit => credit.id)).toEqual([initial.data!.credits[0].id]);
    expect(consumed.data?.snapshot?.fiveHour?.utilization).toBe(0);

    const after = await store.codexBankedResets();
    expect(after.data?.availableCount).toBe(1);
  });
});
