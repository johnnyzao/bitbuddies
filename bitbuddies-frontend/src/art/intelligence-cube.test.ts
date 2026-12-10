import { describe, expect, it } from 'vitest';
import { drawIntelligenceCube, INTELLIGENCE_CUBE_BOUNDS, INTELLIGENCE_CUBE_PHASES, intelligenceCubeState, intelligenceCubeStrength } from './intelligence-cube';

function sampleCube(phase: number) {
  const marks: { ink: string; x: number; y: number; w: number; h: number }[] = [];
  drawIntelligenceCube({
    fillStyle: '',
    fillRect(x, y, w, h) { marks.push({ ink: this.fillStyle as string, x, y, w, h }); },
  }, 0, 0, phase);
  return marks;
}

describe('Intelligence Cube', () => {
  it('keeps the approved panes and nucleus on the native grid and above the same contact edge', () => {
    const b = INTELLIGENCE_CUBE_BOUNDS;
    for (let phase = 0; phase < INTELLIGENCE_CUBE_PHASES * 2; phase++) {
      const ink = sampleCube(phase);
      expect(ink.length).toBeGreaterThan(100);
      for (const { x, y, w, h } of ink) {
        expect([x, y, w, h].every(Number.isInteger)).toBe(true);
        expect(w > 0 && h > 0 && x >= b.x && y >= b.y && x + w <= b.x + b.w && y + h <= 0).toBe(true);
      }
      expect(ink.some(mark => mark.y + mark.h === 0)).toBe(true);
    }
    const topOfBrain = (phase: number) => Math.min(...sampleCube(phase).filter(mark => mark.ink === '#a9e9e9').map(mark => mark.y));
    expect(topOfBrain(2)).toBe(topOfBrain(0) - 2);
    expect(sampleCube(3).some(mark => mark.ink === '#40616d83')).toBe(true);
  });

  it('rises on approach, retains its pose when open, and returns on close or interruption', () => {
    const opening = { from: 0, to: 1, start: 100, duration: 600 };
    expect([100, 400, 700, 1500].map(now => intelligenceCubeState(opening, now, false))).toEqual([0, 1, 2, 2]);
    const closing = { from: intelligenceCubeStrength(opening, 400), to: 0, start: 400, duration: 400 };
    expect([400, 800].map(now => intelligenceCubeState(closing, now, true))).toEqual([4, 3]);
    expect(intelligenceCubeState({ ...closing, duration: 0 }, 400, false)).toBe(0);
  });
});
