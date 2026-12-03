import { describe, expect, it } from 'vitest';
import { OfficeParticles } from './office-particles';

function canvasRecorder() {
  const ops: Array<{ box: number[]; alpha: number }> = [];
  const ctx = {
    globalAlpha: 1,
    fillStyle: '',
    fillRect(...box: number[]) { ops.push({ box, alpha: this.globalAlpha }); },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

describe('local office particles', () => {
  it('keeps the fixed capacity and reuses released slots after the lifetime ends', () => {
    const pool = new OfficeParticles(3, () => .5);
    pool.confetti(10, 10, 40);
    pool.popcorn(10, 10);
    expect(pool.count).toBe(3);
    for (let frame = 0; frame < 25; frame++) pool.update(.1);
    expect(pool.count).toBe(0);
    pool.confettiFall(10, 10, 24);
    pool.sparkle(10, 10, 2);
    expect(pool.count).toBe(3);
    pool.clear();
    expect(pool.count).toBe(0);
  });

  it('draws a one-by-two rain pixel only while the drop is inside the viewport and alive', () => {
    const pool = new OfficeParticles(3, () => .5);
    const { ctx, ops } = canvasRecorder();
    pool.rain(8, 4, 6);
    pool.rain(-40, 4, 6);
    pool.update(.1);
    pool.draw(ctx, 0, 0, 30, 30, 100);
    expect(ops).toEqual([{ box: [8, 7, 1, 2], alpha: .9 }]);
    expect(ctx.globalAlpha).toBe(1);
    pool.update(.1);
    expect(pool.count).toBe(0);
  });

  it('moves popcorn upward first and retains a contrast pixel at the lower right', () => {
    const pool = new OfficeParticles(2, () => .5);
    const { ctx, ops } = canvasRecorder();
    pool.popcorn(25, 30);
    pool.update(.1);
    pool.draw(ctx, 0, 0, 100, 100, 100);
    expect(ops).toEqual([{ box: [25, 25, 2, 2], alpha: 1 }, { box: [26, 26, 1, 1], alpha: 1 }]);
  });
});
