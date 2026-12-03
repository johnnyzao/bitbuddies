import { describe, expect, it } from 'vitest';
import { coinLossFrame, paintOfficeCoinLosses } from './office-coin-loss';

describe('office coin loss marker', () => {
  it('rises continuously through the attack, hold, and fade', () => {
    const at = 100, until = 1100;
    const samples = [
      [0, 0, 0],
      [60, .5, 1.44],
      [120, 1, 2.88],
      [350, 1, 8.4],
      [600, 1, 14.4],
      [800, .5, 19.2],
      [1000, 0, 24],
      [1500, 0, 24],
    ];
    for (const [age, alpha, rise] of samples) {
      const frame = coinLossFrame(at, until, at + age);
      expect(frame.alpha).toBeCloseTo(alpha, 12);
      expect(frame.rise).toBeCloseTo(rise, 12);
    }
  });

  it('skips hidden, future, and positive entries without measuring their text', () => {
    const calls: unknown[][] = [];
    const ctx = {
      save() {}, restore() {},
      measureText: (text: string) => { calls.push(['measure', text]); return { width: 18 }; },
      strokeText: (...args: unknown[]) => calls.push(['stroke', ...args]),
      fillText: (...args: unknown[]) => calls.push(['fill', ...args]),
    } as unknown as CanvasRenderingContext2D;
    const entry = { charId: 'live', delta: -2, text: '-2', color: '#ff8a8a', at: 100, until: 1100 };
    const heads = new Map([
      ['live', { x: 100, y: 80, visible: true }],
      ['hidden', { x: 80, y: 90, visible: false }],
    ]);
    const view = { zoom: 2, x: (x: number) => x, y: (y: number) => y };
    const entries = [{ ...entry, charId: 'hidden' }, { ...entry, at: 301 }, { ...entry, delta: 2 }, entry];
    paintOfficeCoinLosses(ctx, entries, heads, { ...view, zoom: .59 }, 300, '12px sans-serif');
    expect(calls).toEqual([]);
    class UnloadedImage { complete = false; }
    const actualImage = globalThis.Image;
    try {
      globalThis.Image = UnloadedImage as unknown as typeof Image;
      paintOfficeCoinLosses(ctx, entries, heads, view, 300, '12px sans-serif');
      expect(calls).toEqual([['measure', '-2'], ['stroke', '-2', 132, 83], ['fill', '-2', 132, 83]]);
    } finally {
      if (actualImage) globalThis.Image = actualImage;
      else Reflect.deleteProperty(globalThis, 'Image');
    }
  });
});
