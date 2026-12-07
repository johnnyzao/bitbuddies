import { TILE } from '../../art/api';
import type { RoomFx } from '../sim/github';
import type { RoomState } from '../sim/room-state';

type View = { x0: number; y0: number; x1: number; y1: number };
type Rectangle = { x: number; y: number; w: number; h: number };
export type RoomEffectBounds = { room: Rectangle; floor: Rectangle };
type Part = { effect: RoomFx; age: number; rects?: RoomEffectBounds };
export type RoomEffectFrame = { alarms: Part[]; parties: Part[]; running: Part[] };
type Location = Pick<RoomState, 'layout' | 'present' | 'phase'>;

function visibleBounds(location: Location | undefined, view: View): RoomEffectBounds | undefined {
  if (!location?.present || location.phase === 'dismantling') return;
  const { x, y, w, h } = location.layout.rect;
  const room = { x: TILE * x, y: TILE * y, w: TILE * w, h: TILE * h };
  if (room.x > view.x1 || room.y - 8 > view.y1 || room.x + room.w < view.x0 || room.y + room.h < view.y0) return;
  return {
    room,
    floor: { x: room.x + TILE / 2, y: room.y + 2 * TILE, w: room.w - TILE, h: room.h - 3 * TILE },
  };
}

/** Project once before painting. Offscreen alarms can still flag an agent elsewhere in the office. */
export function roomEffectFrame(
  effects: Iterable<RoomFx>, locations: ReadonlyMap<string, Location>, time: number, view: View,
): RoomEffectFrame {
  const frame: RoomEffectFrame = { alarms: [], parties: [], running: [] };
  const lanes = { alarm: frame.alarms, party: frame.parties, ci_running: frame.running };
  for (const effect of effects) {
    if (time >= effect.end) continue;
    lanes[effect.kind].push({ effect, age: time - effect.start, rects: visibleBounds(locations.get(effect.roomId), view) });
  }
  return frame;
}

/** Fade against both ends so a short cue cannot outlive its snapshot. */
export function fxFade(fx: Pick<RoomFx, 'start' | 'end'>, now: number): number {
  const rise = (now - fx.start) / 300;
  const remaining = (fx.end - now) / 600;
  return Math.max(0, Math.min(1, rise, remaining));
}
