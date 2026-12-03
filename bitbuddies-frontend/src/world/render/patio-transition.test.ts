import { describe, expect, it } from 'vitest';
import { buildAnim, patioOpacity } from './anim';

describe('patio and entrance visibility', () => {
  it('shares the room floor timing through both transitions', () => {
    expect(patioOpacity()).toBe(1);
    expect(patioOpacity('ready', 1)).toBe(0);
    expect(patioOpacity('gone')).toBe(1);
    for (const phase of ['building', 'dismantling']) {
      for (const p of [0, 0.1, 0.2, 0.4, 0.7, 0.85, 1]) {
        expect(patioOpacity(phase, p) + buildAnim(phase, p).floor).toBeCloseTo(1);
      }
    }
    expect(patioOpacity('building', 0)).toBe(1);
    expect(patioOpacity('building', 1)).toBe(0);
    expect(patioOpacity('dismantling', 0)).toBe(0);
    expect(patioOpacity('dismantling', 1)).toBe(1);
  });
});
