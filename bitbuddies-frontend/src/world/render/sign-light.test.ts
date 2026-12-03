import { describe, expect, it, vi } from 'vitest';
import { ambientAt } from './daylight';
import { EntranceSignLights } from './sign-light';

describe('lighting of the Lighthouse sign', () => {
  it('progressively lights up at dusk and only schedules faults with the hot foci', () => {
    const random = vi.fn(() => 0);
    const lights = new EntranceSignLights(random);
    expect(lights.update(ambientAt(14).night, 1000, true)).toEqual([0, 0, 0]);

    const [left, center, right] = lights.update(ambientAt(17 + 35 / 60).night, 60_000, true);
    expect(left).toBeGreaterThan(center);
    expect(center).toBeGreaterThan(right);
    expect(right).toBeGreaterThan(0);
    expect(random).not.toHaveBeenCalled();
    expect(lights.update(ambientAt(21).night, 0, true)).toEqual([1, 1, 1]);
    expect(random).not.toHaveBeenCalled();
  });

  it('draw another interval after recovering and preserve the two approved cuts', () => {
    const random = vi.fn(() => 0.8).mockReturnValueOnce(0);
    const lights = new EntranceSignLights(random);
    expect(lights.update(1, 19_999, true)).toEqual([1, 1, 1]);
    expect(random).toHaveBeenCalledTimes(1);
    lights.update(1, 1, true);
    lights.update(1, 80, true);
    expect(lights.update(1, 70, true)).toEqual([1, 0.22, 1]);
    for (let i = 0; i < 3; i++) lights.update(1, 80, true);
    expect(lights.update(1, 10, true)).toEqual([1, 0.08, 0.44]);
    for (let i = 0; i < 9; i++) lights.update(1, 80, true);
    expect(lights.update(1, 39_999, true)).toEqual([1, 1, 1]);
    expect(random).toHaveBeenCalledTimes(2);
    lights.update(1, 1, true);
    lights.update(1, 80, true);
    expect(lights.update(1, 70, true)).toEqual([1, 0.22, 1]);
  });

  it('pauses the clock failure and keeps the light stable when the animation is disabled', () => {
    const random = vi.fn(() => 0);
    const lights = new EntranceSignLights(random);
    lights.update(1, 20_000, true);
    lights.update(1, 80, true);
    expect(lights.update(1, 70, true)).toEqual([1, 0.22, 1]);
    expect(lights.update(1, 0, true)).toEqual([1, 0.22, 1]);
    expect(lights.update(1, 1000, false)).toEqual([1, 1, 1]);
    expect(lights.update(1, 19_999, true)).toEqual([1, 1, 1]);
    expect(random).toHaveBeenCalledTimes(2);
  });
});
