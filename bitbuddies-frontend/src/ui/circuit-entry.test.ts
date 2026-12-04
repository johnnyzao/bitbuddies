import { describe, expect, it } from 'vitest';
import { circuitEntry, circuitFallback, separateCircuitEntry } from './circuit-entry';

describe('office Circuit entry', () => {
  it('uses the same-origin bridge and preserves return-to-street intent', () => {
    expect(circuitEntry(undefined, false)).toBe('/circuit/');
    expect(circuitEntry(undefined, true)).toBe('/circuit/?from=office');
  });

  it('supports a separate local bridge without sending users to an external site', () => {
    expect(circuitEntry('http://127.0.0.1:5911/circuit/', false)).toBe('http://127.0.0.1:5911/circuit/');
    expect(circuitEntry('http://127.0.0.1:5911/circuit/', true)).toBe('http://127.0.0.1:5911/circuit/?from=office');
    for (const invalid of ['https://outside.test/circuit/', '//127.0.0.1/circuit/', 'http://user@localhost/circuit/',
      'http://localhost/circuit/?next=other', 'javascript:alert(1)', 'http://localhost/other']) {
      expect(circuitEntry(invalid, false)).toBe('/circuit/');
    }
  });

  it('uses the configured Circuit service when the office is on a different port', () => {
    const office = 'http://127.0.0.1:5847';
    const separate = 'http://127.0.0.1:5911/circuit/';
    expect(separateCircuitEntry(separate, office)).toBe(separate);
    expect(separateCircuitEntry(separate, 'http://127.0.0.1:5911')).toBeUndefined();
    expect(separateCircuitEntry(undefined, office)).toBeUndefined();
    expect(separateCircuitEntry('https://outside.test/circuit/', office)).toBeUndefined();
  });

  it('only uses the separate pilot when this office has no local Circuit route', async () => {
    const office = 'http://127.0.0.1:5847';
    const pilot = 'http://127.0.0.1:5911/circuit/';
    const noSetup = async () => ({ status: 404 });
    for (const status of [200, 401, 429, 502]) {
      expect(await circuitFallback(pilot, office, async () => ({ status }), noSetup)).toBeUndefined();
    }
    for (const status of [403, 404]) {
      expect(await circuitFallback(pilot, office, async () => ({ status }), noSetup)).toBe(pilot);
    }
    expect(await circuitFallback(pilot, office, async () => { throw new Error('timeout'); }, noSetup)).toBeUndefined();
  });

  it('keeps an unconfigured Circuit on the local setup screen even with a pilot URL', async () => {
    const office = 'http://127.0.0.1:5847';
    const pilot = 'http://127.0.0.1:5911/circuit/';
    const noAccount = async () => ({ status: 404 });
    expect(await circuitFallback(pilot, office, noAccount, async () => ({ status: 200 }))).toBeUndefined();
    expect(await circuitFallback(pilot, office, noAccount, async () => { throw new Error('timeout'); })).toBeUndefined();
  });
});
