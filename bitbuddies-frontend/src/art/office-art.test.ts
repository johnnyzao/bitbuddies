import { describe, expect, it } from 'vitest';
import type { FloorKind, FurnitureKind, ScreenMode } from './api';
import { FURNITURE } from './office-fixture-catalog';
import { officeArt } from './office-art';
import { officeFurnitureFit } from './office-furniture';
import { officeWallSpans } from './office-surfaces';

describe('office art contract', () => {
  it('keeps the football clock and goal direction aligned with the crowd simulation', () => {
    let input = 123456;
    for (let i = 0; i < 10_000; i++) {
      input = Math.imul(input, 1_664_525) + 1_013_904_223 | 0;
      const time = i * 1726.13 - 3_087_551;
      const play = officeArt.footballLance!(time, input);
      const next = officeArt.footballLance!(time + play.period, input);
      expect(play.period).toBe(7000);
      expect(play.goalAt).toBe(0.8);
      expect(play.progress).toBeGreaterThanOrEqual(0);
      expect(play.progress).toBeLessThan(1);
      expect(next.lance).toBe(play.lance + 1);
      expect(next.progress).toBeCloseTo(play.progress, 10);
    }
  });

  it('normalizes all catalog states and keeps fit boxes and floor anchors finite', () => {
    for (const kind of Object.keys(FURNITURE) as FurnitureKind[]) {
      const definition = FURNITURE[kind];
      for (const variant of definition.variants ?? [undefined]) {
        expect(officeFurnitureFit(kind, variant, -1, NaN).phase).toBe(0);
        const fit = officeFurnitureFit(kind, variant, 100, -619);
        expect(fit.variant).toBe(variant);
        const stateCount = (variant && definition.variantStates?.[variant]) || definition.states || 1;
        expect(fit.phase).toBe(stateCount - 1);
        expect(fit.detail).toBeGreaterThanOrEqual(0);
        const [width, height, bottom] = fit.footprint;
        expect(width).toBeGreaterThan(0);
        expect(height - bottom).toBeGreaterThan(0);
      }
    }
  });

  it('clips and unions openings without covering any footpath', () => {
    expect(officeWallSpans(2, 32, [
      { x: 29, w: 12 }, { x: 13, w: 6 }, { x: 17, w: 8 }, { x: -8, w: 15 },
      { x: 12, w: -3 }, { x: 99, w: 3 },
    ])).toEqual([[7, 13], [25, 29]]);
    expect(officeWallSpans(0, 0, [])).toEqual([]);
    expect(officeWallSpans(4, 6, [{ x: 0, w: 40 }])).toEqual([]);
  });

  it('never draws animated displays outside the active face, even when it is a single pixel', () => {
    const kinds: ScreenMode[] = [
      'off', 'standby', 'idle', 'code', 'terminal', 'browser', 'search', 'chat', 'docs',
      'tasks', 'alert', 'progress', 'show', 'game',
    ];
    let count = 0;
    const ctx = {
      fillRect(x: number, y: number, w: number, h: number) {
        expect(x >= 11 && y >= 7 && x + w <= 11 + rect.w && y + h <= 7 + rect.h && w > 0 && h > 0).toBe(true);
        count++;
      },
    } as CanvasRenderingContext2D;
    const rect = { x: 11, y: 7, w: 1, h: 1 };
    for (const [w, h] of [[1, 1], [6, 3], [13, 9], [31, 16], [0, 8]] as const) {
      Object.assign(rect, { w, h });
      for (const mode of kinds) for (const seed of [0, 1, 2]) {
        officeArt.drawScreen(ctx, rect, mode, 6191, seed);
      }
      officeArt.drawBoard(ctx, rect, [{ status: 'pending' }, { status: 'in_progress' }, { status: 'completed' }], 0);
      officeArt.drawWindowView(ctx, rect, 14, 640, 1);
      officeArt.drawClock(ctx, rect, new Date(2026, 11, 2, 14));
    }
    expect(count).toBeGreaterThan(500);
  });

  it('keeps floor drawing clipped and independent of the order of rooms', () => {
    const inks: string[] = [];
    const target = {
      fillStyle: '', save() {}, restore() {}, beginPath() {}, rect() {}, clip() {},
      fillRect(...p: number[]) { inks.push([this.fillStyle, ...p].join(',')); },
    };
    const ctx = target as unknown as CanvasRenderingContext2D;
    const kinds: FloorKind[] = ['tile_white', 'wood', 'carpet'];
    for (const kind of kinds) {
      officeArt.drawFloor(ctx, kind, -31, -15, 96, 64, { seed: -98 });
      const before = inks.splice(0);
      officeArt.drawFloor(ctx, kind, 0, 0, 128, 48, { seed: 1 });
      inks.length = 0;
      officeArt.drawFloor(ctx, kind, -31, -15, 96, 64, { seed: -98 });
      expect(inks.splice(0)).toEqual(before);
      expect(before.length).toBeGreaterThan(1);
    }
  });
});
