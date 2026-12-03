import { TILE, type Rect } from '../../art/api';
import type { RoomFx } from '../sim/github';

type Room = { present: boolean; layout: { rect: Rect } };
type Project = (tile: number) => number;

/** Project active notices in roster order, with the original screen bleed on each axis. */
export function* officeRibbonSites(
  effects: Iterable<RoomFx>, rooms: ReadonlyMap<string, Room>, now: number,
  view: { width: number; height: number; zoom: number }, sx: Project, sy: Project,
) {
  const bounds = { minX: -200, maxX: view.width + 200, minY: -40, maxY: view.height + 40 };
  for (const effect of effects) {
    if (effect.end <= now) continue;
    const room = rooms.get(effect.roomId);
    if (!room?.present) continue;
    const { x, y, w } = room.layout.rect;
    const center = sx((x + w / 2) * TILE);
    const top = sy((y + 2) * TILE) + 4;
    if (center >= bounds.minX && center <= bounds.maxX && top >= bounds.minY && top <= bounds.maxY) {
      yield { effect, center, top, maxWidth: w * TILE * view.zoom - 12 };
    }
  }
}

export function paintOfficeRoomFocus(ctx: CanvasRenderingContext2D, room: { layout: { rect: Rect }; theme: { accent: string } },
  time: number, sx: Project, sy: Project): void {
  const { x, y, w, h } = room.layout.rect;
  const left = sx(x * TILE), top = sy(y * TILE);
  const right = sx((x + w) * TILE), bottom = sy((y + h) * TILE);
  const ring = new Path2D();
  ring.roundRect(left - 2, top - 2, right - left + 4, bottom - top + 4, 6);
  ctx.save();
  ctx.strokeStyle = room.theme.accent;
  ctx.lineWidth = 2.5;
  ctx.globalAlpha = .85 + .15 * Math.sin(time / 300);
  ctx.stroke(ring);
  ctx.restore();
}
