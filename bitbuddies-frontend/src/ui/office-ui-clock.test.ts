import { describe, expect, it } from 'vitest';
import { OfficeUiClock } from './office-ui-clock';

describe('office presentation clocks', () => {
  it('keeps elapsed labels on server time between real snapshots', () => {
    let system = 1_000;
    const clock = new OfficeUiClock(() => system);
    clock.observe(75, 'closed', false);
    expect(clock.now(null)).toBe(1_000);
    clock.observe(2_000, 'open', false);
    system += 25;
    expect(clock.now(undefined)).toBe(2_025);
  });

  it('does not use replay snapshots to change the live offset', () => {
    const clock = new OfficeUiClock(() => 1_000);
    clock.observe(2_000, 'open', false);
    clock.observe(50, 'open', true);
    expect(clock.now(0)).toBe(0);
    expect(clock.now(75)).toBe(75);
    expect(clock.now(null)).toBe(2_000);
  });
});
