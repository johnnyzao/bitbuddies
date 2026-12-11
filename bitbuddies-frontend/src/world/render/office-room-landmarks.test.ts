import { describe, expect, it, vi } from 'vitest';
import { COL_W } from '../constants';
import { RECEPTION_ID } from '../layout/core';
import type { RoomPhase } from '../sim/room-state';
import { OfficeRoomLandmarks, roomBadgePosition } from './office-room-landmarks';

const view = { now: 1000, width: 800, height: 600, scale: 1, zoom: 1, originX: 4, originY: 3 };
const rect = { x: 2, y: 3, w: 12, h: 8 };
const project = (id: string, phase: RoomPhase = 'ready', progress = 1, ghost = false) => ({
  id, layout: { rect }, room: {
    id, phase, progress: () => progress, present: phase !== 'gone', ghost,
    info: { name: id }, theme: { accent: '#457980' }, accounts: ['ai'], lightOn: true,
  },
});

function fixture() {
  const caption = { sign: vi.fn(), room: vi.fn(), core: vi.fn() };
  const reserve = vi.fn();
  return { caption, reserve, layer: new OfficeRoomLandmarks(caption, reserve) };
}

describe('office room landmarks', () => {
  it('places a repository control beside its own plate and inside the uncovered viewport', () => {
    const plate = { x: 640, y: 120, w: 90, h: 22 };
    expect(roomBadgePosition('studio', plate, view)).toEqual({ id: 'studio', x: 734, y: 118, w: 43, h: 26 });
    expect(roomBadgePosition('studio', plate, { ...view, insetRight: 45 })?.x).toBe(593);
    expect(roomBadgePosition('studio', { ...plate, y: 522 }, { ...view, insetBottom: 55 })).toBeUndefined();
  });

  it('counts participants once for multiple visible rooms and excludes those leaving', () => {
    const { layer, caption } = fixture();
    const areas = [project('First'), project('Second'), project('Previous address', 'ready', 1, true)];
    const occupants = vi.fn(() => [
      { roomId: 'First', leaving: false }, { roomId: 'First', leaving: true }, { roomId: 'Second', leaving: false },
      { roomId: 'Second', leaving: false }, { roomId: 'Previous address', leaving: false },
    ]);
    layer.render({ areas, occupants, signRect: () => null, signIsDark: () => false }, view);
    expect(occupants).toHaveBeenCalledOnce();
    expect(caption.room.mock.calls.map(call => [call[0], call[5], call[8]])).toEqual([
      ['First', 1, false],
      ['Second', 2, false],
    ]);
    layer.render({ areas, occupants: () => [], signRect: () => null, signIsDark: () => false }, view);
    expect(caption.room.mock.calls.slice(2).map(call => call[5])).toEqual([0, 0]);
  });

  it('keeps project top pills at high zoom without rendering wall signs or door badges', () => {
    const { layer, caption, reserve } = fixture();
    const sign = { x: 15, y: 25, w: 16, h: 7 };
    const areas = [project('Ready'), project('Construction', 'building', .9)];
    const scene = { areas, occupants: vi.fn(() => []), signRect: () => sign, signIsDark: () => true };
    layer.render(scene, { ...view, zoom: 2, scale: 2 });
    expect(caption.sign).not.toHaveBeenCalled();
    expect(reserve).not.toHaveBeenCalled();
    expect(caption.room.mock.calls.map(call => call[0])).toEqual(['Ready', 'Construction']);
    expect(scene.occupants).toHaveBeenCalledOnce();
  });

  it('pins the top pill when a zoomed room scrolls above the viewport and culls fully off-screen rooms', () => {
    const { layer, caption } = fixture();
    const areas = [project('Projects')];
    const scene = { areas, occupants: () => [], signRect: () => null, signIsDark: () => false };

    // Top of room scrolled above viewport while body is visible (with top HUD inset = 72)
    layer.render(scene, { ...view, zoom: 2, scale: 2, originY: -180, insetTop: 72 });
    expect(caption.room).toHaveBeenCalledOnce();
    expect(caption.room.mock.calls[0][2]).toBe(98);
    expect(caption.room.mock.calls[0][8]).toBe(true);

    // Room scrolled further up so bottom wall constrains the pill from floating past the room
    caption.room.mockClear();
    layer.render(scene, { ...view, zoom: 2, scale: 2, originY: -260, insetTop: 72 });
    expect(caption.room).toHaveBeenCalledOnce();
    expect(caption.room.mock.calls[0][2]).toBe(48);
    expect(caption.room.mock.calls[0][8]).toBe(true);

    // Entire room scrolled above the viewport: culled
    caption.room.mockClear();
    layer.render(scene, { ...view, zoom: 2, scale: 2, originY: -400, insetTop: 72 });
    expect(caption.room).not.toHaveBeenCalled();
  });

  it('uses the reception anchor only in the public overview and preserves reception wall signs', () => {
    const { layer, caption, reserve } = fixture();
    const sign = { x: 15, y: 25, w: 48, h: 7 };
    const scene = {
      areas: [{ id: RECEPTION_ID, layout: { rect }, sign: { cx: 300 } }],
      signRect: () => null, signIsDark: () => false, occupants: vi.fn(() => []),
    };
    layer.render(scene, view);
    expect(caption.core.mock.calls).toEqual([['Reception', 304, 57, COL_W * 16 - 8]]);
    layer.render(scene, { ...view, zoom: 1.4 });
    expect(caption.core).toHaveBeenCalledOnce();
    expect(scene.occupants).not.toHaveBeenCalled();

    layer.render({ ...scene, signRect: () => sign }, { ...view, zoom: 2, scale: 2 });
    expect(caption.sign.mock.calls).toEqual([['BitBuddies', 34, 53, 96, 14, false, []]]);
    expect(reserve).toHaveBeenCalledWith(34, 53, 96, 14);
  });
});
