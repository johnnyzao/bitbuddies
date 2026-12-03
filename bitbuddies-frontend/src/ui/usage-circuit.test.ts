import { describe, expect, it } from 'vitest';
import { quotaCircuitEndpoint, quotaCircuitSample, USAGE_IMPACT_ART } from './usage-circuit';

describe('quota circuit', () => {
  it('pins partial and complete readings to the right part of the last filled segment', () => {
    expect(quotaCircuitEndpoint(42)).toEqual({ index: 4, fraction: 0.2 });
    expect(quotaCircuitEndpoint(71)).toEqual({ index: 7, fraction: 0.1 });
    expect(quotaCircuitEndpoint(10)).toEqual({ index: 0, fraction: 1 });
    expect(quotaCircuitEndpoint(100)).toEqual({ index: 9, fraction: 1 });
    expect(quotaCircuitEndpoint(0)).toBeNull();
  });

  it('reaches the exact reading before impact and never overshoots', () => {
    const delay = 122;
    expect(quotaCircuitSample(42, 0, delay).amount).toBe(0);
    expect(quotaCircuitSample(42, 676, delay)).toMatchObject({ impact: false });
    expect(quotaCircuitSample(42, 677, delay)).toMatchObject({ amount: 42, impact: true });
    expect(quotaCircuitSample(42, 1400, delay)).toMatchObject({ amount: 42, impact: false });
    for (const empty of [0, null]) expect(quotaCircuitSample(empty, 800, delay)).toMatchObject({ amount: 0, impact: false });
  });

  it('preserves the approved native glyph grid in both themes', () => {
    for (const rows of Object.values(USAGE_IMPACT_ART)) {
      expect(rows).toHaveLength(8);
      expect(rows.every(row => row.length === 17 && row[8] === '.')).toBe(true);
    }
    expect(USAGE_IMPACT_ART.dia.map(row => row.slice(0, 9))).toEqual(USAGE_IMPACT_ART.noite.map(row => row.slice(0, 9)));
  });
});
