import { describe, expect, it } from 'vitest';
import type { RoomFx } from '../sim/github';
import type { RoomState } from '../sim/room-state';
import { roomEffectFrame } from './office-room-effects';

const effect = (roomId: string, kind: RoomFx['kind']): RoomFx => ({
  roomId, kind, key: 10, start: 10, end: 100, text: kind, cheered: new Set(),
});
const view = { x0: 0, y0: 0, x1: 200, y1: 200 };
const locate = (x: number, phase: RoomState['phase'] = 'ready') => ({
  layout: { rect: { x, y: 1, w: 10, h: 8 } } as RoomState['layout'], phase, present: true,
});

describe('office room effect projection', () => {
  it('clips floor effects to the viewport but keeps a warning for a visible agent elsewhere', () => {
    const alarm = { ...effect('far', 'alarm'), agentId: 'runner' };
    const party = effect('near', 'party');
    const running = effect('adjacent', 'ci_running');
    const rooms = new Map([['near', locate(1)], ['far', locate(50)], ['adjacent', locate(2)]]);
    const frame = roomEffectFrame([alarm, party, running], rooms, 60, view);
    expect(frame.alarms).toEqual([{ effect: alarm, age: 50, rects: undefined }]);
    expect(frame.parties[0].rects?.floor).toEqual({ x: 24, y: 48, w: 144, h: 80 });
    expect(frame.running[0].effect).toBe(running);
  });

  it('omits expired cues and does not light a room being dismantled', () => {
    const alarm = effect('near', 'alarm');
    const rooms = new Map([['near', locate(1, 'dismantling')]]);
    expect(roomEffectFrame([alarm], rooms, 99, view).alarms[0].rects).toBeUndefined();
    expect(roomEffectFrame([alarm], rooms, 100, view)).toEqual({ alarms: [], parties: [], running: [] });
  });
});
