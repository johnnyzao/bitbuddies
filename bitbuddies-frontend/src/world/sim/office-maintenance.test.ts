import { describe, expect, it } from 'vitest';
import { OfficeFixtureSignals } from './office-maintenance';

describe('office fixture signals', () => {
  it('keeps renewed signals and respects the office clock boundary', () => {
    const fixtures = new OfficeFixtureSignals();
    fixtures.pulse('coffee', 100);
    fixtures.pulse('coffee', 110);
    fixtures.pulse('water', 100);
    fixtures.retire(100);
    expect([...fixtures.active]).toEqual([['coffee', 110], ['water', 100]]);
    fixtures.retire(101);
    expect([...fixtures.active]).toEqual([['coffee', 110]]);
    fixtures.retire(111);
    expect(fixtures.active.size).toBe(0);
    fixtures.pulse('coffee', 150);
    fixtures.reset();
    fixtures.pulse('coffee', 30);
    expect(fixtures.active.get('coffee')).toBe(30);
  });
});
