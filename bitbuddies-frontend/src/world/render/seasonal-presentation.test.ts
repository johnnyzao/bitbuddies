import { expect, it, vi } from 'vitest';
import type { AreaKind, WallSegment } from '../layout/types';
import { decorateSeasonalRug, decorateSeasonalWall, drawSeasonalWindow } from './seasonal';
import { litSeasonalRooms } from './office-finish-pass';
import type { RoomPhase } from '../sim/room-state';

function canvas() {
  const fillRect = vi.fn<(x: number, y: number, w: number, h: number) => void>();
  const context = { save: vi.fn(), restore: vi.fn(), fillRect, globalAlpha: 1 };
  return { ...context, context: context as unknown as CanvasRenderingContext2D };
}

it('prints distinct themed rug edges without leaving the rug or inking the default theme', () => {
  const { fillRect, context } = canvas();
  const rug = { x: 10.1, y: 3.8, w: 71.8, h: 12.5 };
  decorateSeasonalRug(context, 'none', rug);
  expect(fillRect).not.toHaveBeenCalled();
  decorateSeasonalRug(context, 'christmas', rug);
  const winter = fillRect.mock.calls.slice();
  fillRect.mockClear();
  decorateSeasonalRug(context, 'halloween', rug);
  expect(fillRect.mock.calls).not.toEqual(winter);
  for (const [x, y, w, h] of [...winter, ...fillRect.mock.calls]) {
    expect(x).toBeGreaterThanOrEqual(rug.x);
    expect(y).toBeGreaterThanOrEqual(rug.y);
    expect(x + w).toBeLessThanOrEqual(rug.x + rug.w);
    expect(y + h).toBeLessThanOrEqual(rug.y + rug.h);
  }
  expect(winter.length).toBeGreaterThan(1);
});

it('keeps the door and ornament mount empty and changes winter snow only within the pane', () => {
  const { fillRect, context, save, restore } = canvas();
  const wall: WallSegment = { kind: 'face', x: 0, y: 8, w: 208, style: { base: '#fff', trim: '#000', pattern: 'plain' },
    doorways: [{ x: 28, w: 25 }] };
  decorateSeasonalWall(context, 'halloween', wall, { kind: 'bat', x: 120, y: 11 });
  expect(fillRect.mock.calls.length).toBeGreaterThan(0);
  for (const [x, , w] of fillRect.mock.calls) {
    expect(x + w <= 28 || x >= 53).toBe(true);
    expect(x + w <= 99 || x >= 141).toBe(true);
  }

  const pane = { x: 9, y: 16, w: 28, h: 12 };
  const snow = (time: number, seed = 49) => {
    fillRect.mockClear();
    drawSeasonalWindow(context, 'christmas', pane, time, seed);
    return fillRect.mock.calls.slice();
  };
  const initial = snow(1_000);
  expect(snow(1_000)).toEqual(initial);
  expect(snow(1_710)).not.toEqual(initial);
  expect(snow(1_000, 61)).not.toEqual(initial);
  for (const [x, y, w, h] of initial) {
    expect(x).toBeGreaterThan(pane.x);
    expect(y).toBeGreaterThan(pane.y);
    expect(x + w).toBeLessThan(pane.x + pane.w);
    expect(y + h).toBeLessThan(pane.y + pane.h);
  }
  expect(save).toHaveBeenCalledTimes(restore.mock.calls.length);
});

it('admits only common or ready and lit rooms in a seasonal light pass', () => {
  const lit = vi.fn(() => .55);
  type Surface = { view: { layout: { kind: AreaKind }; room?: { phase: RoomPhase; light: () => number } } };
  const row = (phase: RoomPhase, light: () => number): Surface => ({ view: { layout: { kind: 'room' }, room: { phase, light } } });
  const active = row('ready', lit);
  const common: Surface = { view: { layout: { kind: 'reception' } } };
  const meeting: Surface = { view: { layout: { kind: 'meeting' } } };
  const cameras = [row('building', () => 1), common, row('ready', () => 0), active, meeting, row('dismantling', () => 1)];
  expect([...litSeasonalRooms('none', cameras, 312)]).toEqual([]);
  expect([...litSeasonalRooms('halloween', cameras, 312)]).toEqual([
    { area: common.view, light: 1 }, { area: active.view, light: .55 },
  ]);
  expect(lit).toHaveBeenCalledWith(312);
});
