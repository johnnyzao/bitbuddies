import { tr } from '../../../../shared/i18n';
import { TILE, type Rect } from '../../art/api';
import { COL_W } from '../constants';
import { RECEPTION_ID } from '../layout/core';
import { INTELLIGENCE_ID } from '../layout/intelligence';
import { PLANNING_ID, REVIEW_ID } from '../layout/meeting';
import type { RoomState } from '../sim/room-state';
import { buildAnim } from './anim';
import type { OfficeRoomCaptions } from './office-room-captions';

type Project = Pick<RoomState, 'id' | 'present' | 'ghost' | 'phase' | 'progress' | 'accounts' | 'lightOn'> & {
  info: Pick<RoomState['info'], 'name'>;
  theme: Pick<RoomState['theme'], 'accent'>;
};
type Landmark = { id: string; layout: { rect: Rect }; room?: Project; sign?: { cx: number } };
type Occupant = { roomId: string; leaving: boolean };
type Scene<A extends Landmark> = {
  areas: Iterable<A>;
  signRect(area: A): Rect | null;
  signIsDark(area: A): boolean;
  occupants(): Iterable<Occupant>;
};
type View = {
  now: number;
  width: number;
  height: number;
  scale: number;
  zoom: number;
  originX: number;
  originY: number;
  insetTop?: number;
  insetLeft?: number;
  insetRight?: number;
  insetBottom?: number;
};
type Reserve = (x: number, y: number, width: number, height: number) => void;
export type RoomBadgePosition = Rect & { id: string };
type RoomBadges = { visible: ReadonlySet<string>; place(position: RoomBadgePosition): void };

export function roomBadgePosition(id: string, plate: Rect, view: View): RoomBadgePosition | undefined {
  const w = 43, h = 26, gap = 4;
  const left = (view.insetLeft ?? 0) + 4, right = view.width - (view.insetRight ?? 0) - 4;
  const y = Math.max(plate.y - 2, (view.insetTop ?? 0) + 2);
  if (y + h > view.height - (view.insetBottom ?? 0) || plate.x + plate.w <= left || plate.x >= right) return;
  for (const x of [plate.x + plate.w + gap, plate.x - w - gap]) {
    if (x >= left && x + w <= right) return { id, x, y, w, h };
  }
}

const publicNames = new Map([
  [RECEPTION_ID, tr("Reception")],
  ['core:banheiros', tr("Restrooms")],
  ['core:copa', tr("Kitchen")],
  ['core:lounge', tr("Lounge")],
  [PLANNING_ID, tr("Planning room")],
  [REVIEW_ID, tr("Review room")],
  [INTELLIGENCE_ID, tr("Intelligence room")],
]);
const noAccounts: readonly string[] = [];
const STICKY_PILL_HEIGHT = 22;
const STICKY_PILL_GAP = 4;
const STICKY_TOP_MARGIN = 8;

/** Place the fixed room captions before floating actor marks reserve screen space. */
export class OfficeRoomLandmarks {
  private readonly headcount = new Map<string, number>();

  constructor(
    private readonly caption: Pick<OfficeRoomCaptions, 'sign' | 'core'> & {
      room(...args: Parameters<OfficeRoomCaptions['room']>): Rect | void;
    },
    private readonly reserve: Reserve,
  ) {}

  render<A extends Landmark>(scene: Scene<A>, view: View, badges?: RoomBadges): void {
    const { now, width, height, scale, zoom, originX, originY, insetTop = 0 } = view;
    const maximum = COL_W * TILE * zoom - 8;
    const stickyMinBottom = Math.max(STICKY_TOP_MARGIN, insetTop) + STICKY_PILL_HEIGHT + STICKY_PILL_GAP;
    let counted = false;
    this.headcount.clear();
    for (const area of scene.areas) {
      const { id, room, layout } = area;
      const sign = scene.signRect(area);
      const readable = sign !== null && sign.h * zoom >= 14;
      const tracks = room ? buildAnim(room.phase, room.progress(now)) : undefined;
      if (readable && (tracks?.sign ?? 1) >= 1) {
        const x = sign.x * scale + originX, y = sign.y * scale + originY;
        const w = sign.w * zoom, h = sign.h * zoom;
        if (x + w > 0 && x < width && y + h > 0 && y < height) {
          if (!room && id === RECEPTION_ID) {
            this.caption.sign('BitBuddies', x, y, w, h, scene.signIsDark(area), noAccounts);
            this.reserve(x, y, w, h);
          }
        }
      }

      if (room) {
        if (!room.present || room.ghost || (tracks?.walls ?? 1) < .6) continue;
        const { x, y, w, h } = layout.rect;
        const center = (x + w / 2) * TILE * scale + originX;
        const naturalBottom = (y * TILE + 6) * scale + originY;
        const roomFullBottom = (y + h) * TILE * scale + originY;
        if (center < -200 || center > width + 200 || roomFullBottom <= 0 || naturalBottom > height + 40) continue;
        const roomBottom = (y + h - 1) * TILE * scale + originY;
        const maxBottom = Math.max(naturalBottom, roomBottom - 12);
        const bottom = Math.min(maxBottom, Math.max(naturalBottom, stickyMinBottom));
        if (bottom < -40) continue;
        const sticky = bottom > naturalBottom + 1;
        if (!counted) {
          for (const occupant of scene.occupants()) {
            if (occupant.leaving) continue;
            const key = occupant.roomId;
            this.headcount.set(key, (this.headcount.get(key) ?? 0) + 1);
          }
          counted = true;
        }
        const plate = this.caption.room(room.info.name, center, bottom, maximum, room.accounts,
          this.headcount.get(room.id) ?? 0, room.theme.accent, room.lightOn, sticky);
        if (plate && badges) {
          const position = roomBadgePosition(room.id, plate, view);
          if (position) {
            if (badges.visible.has(room.id)) this.reserve(position.x, position.y, position.w, position.h);
            badges.place(position);
          }
        }
      } else {
        if (zoom >= 1.4 || !publicNames.has(id)) continue;
        const { x, y, w } = layout.rect;
        const tileCenter = (x + w / 2) * TILE;
        const anchor = id === RECEPTION_ID ? area.sign?.cx ?? tileCenter : tileCenter;
        const center = anchor * scale + originX;
        const bottom = (y * TILE + 6) * scale + originY;
        if (center < -200 || center > width + 200 || bottom < -40 || bottom > height + 40) continue;
        const label = publicNames.get(id);
        if (label) this.caption.core(label, center, bottom, maximum);
      }
    }
  }
}
