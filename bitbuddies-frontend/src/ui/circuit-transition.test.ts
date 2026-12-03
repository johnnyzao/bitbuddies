import { describe, expect, it, vi } from 'vitest';
import { CIRCUIT_PULSE_MS, paintCircuitPulse } from './circuit-transition';

function raster() {
  const api = {
    fillStyle: '', fillRect: vi.fn(), clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(),
    translate: vi.fn(), scale: vi.fn(),
  };
  return { api, ctx: api as unknown as CanvasRenderingContext2D };
}

describe('Circuit Pulse 01', () => {
  it('uses the approved duration and covers both sides of the scene swap', () => {
    expect(CIRCUIT_PULSE_MS).toBe(620);
    for (const [progress, reveal, covered] of [
      [0, false, false], [1, false, true], [0, true, true], [1, true, false],
    ] as const) {
      const { api, ctx } = raster();
      paintCircuitPulse(ctx, progress, 'in', reveal);
      expect(api.clearRect).toHaveBeenCalledWith(0, 0, 320, 180);
      expect(api.fillRect.mock.calls).toEqual(covered ? [[0, 0, 320, 180]] : []);
      if (covered) expect(api.fillStyle).toBe('#151c1f');
    }
  });

  it('mirrors the same staggered four-pixel blocks on the way out', () => {
    const inward = raster(), outward = raster();
    paintCircuitPulse(inward.ctx, .5, 'in', false);
    paintCircuitPulse(outward.ctx, .5, 'out', false);
    expect(inward.api.scale).not.toHaveBeenCalled();
    expect(outward.api.translate).toHaveBeenCalledWith(320, 0);
    expect(outward.api.scale).toHaveBeenCalledWith(-1, 1);
    expect(outward.api.fillRect.mock.calls).toEqual(inward.api.fillRect.mock.calls);
    const bands = inward.api.fillRect.mock.calls.filter(([x, , , h]) => x === 0 && h === 12);
    expect(bands).toHaveLength(15);
    expect(bands.every(([, , w]) => w % 4 === 0)).toBe(true);
    expect(new Set(bands.map(([, , w]) => w)).size).toBeGreaterThan(8);
  });
});
