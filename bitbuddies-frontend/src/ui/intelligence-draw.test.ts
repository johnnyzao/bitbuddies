import { describe, expect, it } from 'vitest';
import { stopTimes } from './intelligence-draw';

describe('Intelligence draw timing', () => {
  it('reveals the middle seat last, after both pairs', () => {
    expect(stopTimes([false, false, false, false, false])).toEqual([780, 1320, 2480, 1590, 1050]);
  });

  it('leaves locked seats still and moves the final beat to a free seat', () => {
    expect(stopTimes([true, false, true, false, false])).toEqual([0, 1050, 0, 2480, 780]);
    expect(stopTimes([false, true, true])).toEqual([780, 0, 0]);
    expect(stopTimes([true, true])).toEqual([0, 0]);
  });
});
