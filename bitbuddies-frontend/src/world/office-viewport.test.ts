import { describe, expect, it } from 'vitest';
import { TILE } from '../art/api';
import { Camera } from './camera';
import { OfficeFrameClock } from './office-frame-clock';
import { OfficeCanvasViewport, officeHit, officeMenuRoom, officeOverview, officeRoomAt, putCamera, roomPose, updateOfficeBounds, visibleSurface } from './office-viewport';
import type { HeadInfo } from './render/renderer';
import { VISITOR_ID } from './sim/visitor';

const head = (depth: number, visible = true): HeadInfo => ({
  x: TILE, y: TILE, feetY: TILE, bx: TILE, by: TILE, bw: TILE, bh: TILE, depth, visible,
});
const address = (id: string, extra = {}) => ({ id, present: true, ghost: false, layout: { rect: { x: 1, y: 1, w: 2, h: 2 } }, ...extra });

describe('office viewport', () => {
  it('keeps CSS coordinates independent of the drawing buffer and skips unchanged frames', () => {
    const canvas = { width: 0, height: 0, clientWidth: 0, clientHeight: 0 };
    const window = { innerWidth: 391, innerHeight: 845, devicePixelRatio: 4 };
    const camera = new Camera();
    let layouts = 0;
    const viewport = new OfficeCanvasViewport(canvas as HTMLCanvasElement, camera, () => layouts++, window);
    viewport.refresh();
    expect([camera.viewW, camera.viewH, camera.dpr]).toEqual([391, 845, 3]);
    expect([canvas.width, canvas.height]).toEqual([1173, 2535]);

    Object.assign(canvas, { clientWidth: 390, clientHeight: 820 });
    window.devicePixelRatio = 1.5;
    viewport.refresh(false);
    viewport.refresh(false);
    expect([layouts, camera.viewW, camera.viewH, camera.dpr]).toEqual([2, 390, 820, 1.5]);
    expect([canvas.width, canvas.height]).toEqual([585, 1230]);
  });

  it('uses the selected target for the room menu, looking up the floor only without a target', () => {
    let lookedUp = 0;
    const floor = () => { lookedUp++; return 'under-pointer'; };
    const officeOf = (id: string) => id === 'worker' ? 'assigned-office' : undefined;
    expect(officeMenuRoom({ type: 'room', id: 'hit' }, floor, officeOf)).toBe('hit');
    expect(officeMenuRoom({ type: 'agent', id: 'worker' }, floor, officeOf)).toBe('assigned-office');
    expect(officeMenuRoom({ type: 'agent', id: 'unknown' }, floor, officeOf)).toBeUndefined();
    expect(lookedUp).toBe(0);
    expect(officeMenuRoom(null, floor, officeOf)).toBe('under-pointer');
    expect(lookedUp).toBe(1);
  });

  it('picks the accessible label first and the frontmost eligible figure before the room', () => {
    const point = { x: TILE * 1.5, y: TILE * 1.5 };
    const figures = new Map([
      ['behind', head(2)], ['front', head(4)], ['hidden', head(6, false)], [VISITOR_ID, head(8)],
    ]);
    const rooms = [address('retired', { ghost: true }), address('real')];
    expect(officeHit(point, 2, 'label', figures, rooms)).toEqual({ type: 'agent', id: 'label' });
    expect(officeHit(point, 2, null, figures, rooms)).toEqual({ type: 'agent', id: 'front' });
    expect(officeHit(point, 2, null, [], rooms)).toEqual({ type: 'room', id: 'real' });
    expect(officeRoomAt(rooms, { x: TILE * 3, y: TILE * 2 })).toBeUndefined();
  });

  it('fits a room and projects visible boards into the same CSS-pixel viewport', () => {
    const camera = new Camera();
    camera.setView(1024, 800, 1.5);
    camera.insets = { top: 72, right: 180, bottom: 45, left: 12 };
    updateOfficeBounds(camera, 7);
    const pose = officeOverview(camera, 7);
    expect(pose.zoom).toBeGreaterThanOrEqual(camera.minZoom);
    const room = roomPose(camera, { x: 5, y: 4, w: 6, h: 7 });
    putCamera(camera, room, 1_000, 0);
    expect(camera.zoom).toBe(room.zoom);
    const board = { x: camera.x, y: camera.y, w: 24, h: 16 };
    const screen = visibleSurface(camera, board);
    expect(screen?.w).toBeCloseTo(board.w * camera.zoom);
    expect(screen?.h).toBeCloseTo(board.h * camera.zoom);
    expect(visibleSurface(camera, { ...board, x: -100_000 })).toBeNull();
  });
});

describe('office frame clock', () => {
  it('keeps camera and playback elapsed rates separate', () => {
    const clock = new OfficeFrameClock();
    clock.replayAt = 100;
    expect(clock.sample(500, 300, 0)).toEqual({ realDt: 1 / 60, dt: 0, now: 100 });
    expect(clock.sample(1_000, 800, 3)).toEqual({ realDt: 0.1, dt: 0.30000000000000004, now: 400.00000000000006 });
    expect(clock.sample(1_001, 900, undefined)).toEqual({ realDt: 0.001, dt: 0.001, now: 900 });
  });

  it('starts fresh after visibility changes and only asks to recover after a long pause', () => {
    const clock = new OfficeFrameClock();
    clock.sample(500, 300, undefined);
    clock.hidden(1_000);
    expect(clock.shown(6_000)).toBe(false);
    expect(clock.sample(1_000, 6_000, undefined).dt).toBe(1 / 60);
    clock.suspend(7_000);
    expect(clock.resume(12_001)).toBe(true);
    expect(clock.sample(8_000, 12_001, undefined).dt).toBe(1 / 60);
  });
});
