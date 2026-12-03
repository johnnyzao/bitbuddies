import type { FurnitureKind, RoomTheme } from '../../art/api';
import { DOOR_W, DOOR_X, ROOM_H, TILE } from '../constants';
import { AreaBuilder, SEATED_SORT_BIAS, SEAT_FOOT_DY } from './builder';
import { slotRect, slotSide } from './geometry';
import { roomFinishes } from './project-rooms/finishes';
import { configuredPlan, projectRoomConfiguration } from './project-rooms/room-configurations';
import { architecture, type Chair, type Piece, type Point, type Seat } from './project-rooms/rooms';
import type { AreaLayout, SpotKind } from './types';

export interface RoomInput {
  id: string;
  slot: number;
  seed: number;
}

// The existing furniture kinds keep their simulation roles. Project furniture carries
// its own footprint, anchors and pixel art for the approved room families.
const furnitureKind: Record<Piece['kind'], FurnitureKind> = {
  deskRow: 'desk', deskLeft: 'desk', deskRight: 'desk', workbench: 'desk',
  review: 'meeting_table', drafting: 'meeting_table', cabinet: 'filing_cabinet',
  bookcase: 'bookshelf', bench: 'bench', plant: 'plant_tall', planter: 'plant_small',
  lamp: 'floor_lamp', case: 'filing_cabinet', glass: 'glass_partition',
};

function deskFor(seat: Seat, desk: Piece): boolean {
  if (seat.facing === 'left') return seat.y === desk.y && seat.x === desk.x + desk.w;
  if (seat.facing === 'right') return seat.y === desk.y && seat.x === desk.x - 1;
  return seat.y === desk.y + desk.h && seat.x >= desk.x && seat.x < desk.x + desk.w;
}

function takeClosest(points: Point[], x: number, y: number): Point {
  let nearest = 0;
  let distance = Infinity;
  for (const [index, point] of points.entries()) {
    const score = Math.abs(point.x - x) + Math.abs(point.y - y);
    if (score >= distance) continue;
    nearest = index;
    distance = score;
  }
  return points.splice(nearest, 1)[0];
}

export function layoutProjectRoom(room: RoomInput, _theme?: RoomTheme): AreaLayout {
  const rect = slotRect(room.slot);
  const side = slotSide(room.slot);
  const north = side === 'north';
  const configuration = projectRoomConfiguration(room.seed);
  const { family, finish: finishIndex } = configuration;
  const finish = roomFinishes(family)[finishIndex];
  const plan = configuredPlan(configuration);
  const b = new AreaBuilder(room.id, 'room', rect);
  const area = b.area;
  const door = [{ lx: DOOR_X, w: DOOR_W }];
  const wall = { base: finish.theme.wall, trim: finish.theme.trim };
  area.side = side;
  area.projectRoom = { configuration, finish, rugs: plan.rugs };
  area.door = { x: rect.x + DOOR_X, y: rect.y + (north ? ROOM_H - 1 : 0), w: DOOR_W, h: north ? 1 : 2 };
  area.shade = { x: rect.x * TILE, y: rect.y * TILE, w: rect.w * TILE, h: (north ? rect.h - 1 : rect.h) * TILE };
  b.walk(1, 2, rect.w - 2, rect.h - 3);
  b.walk(DOOR_X, area.door.y - rect.y, DOOR_W, area.door.h);
  b.face(.5, rect.w - 1, wall, north ? [] : door);
  b.south(.5, rect.w - 1, rect.h - 1, wall, north ? door : []);

  const desks: { id: string; piece: Piece }[] = [];
  for (const piece of plan.pieces) {
    const kind = furnitureKind[piece.kind];
    const id = b.furn(kind, piece.x, piece.y, undefined, { order: .22 + piece.y * .047 });
    area.furniture.at(-1)!.projectFurniture = piece;
    if (kind === 'desk') desks.push({ id, piece });
  }
  function placeChair(seat: Seat, kind: Chair['kind'], rank?: number, deskId?: string): void {
    const id = b.furn(kind === 'chair' ? 'office_chair' : 'stool', seat.x, seat.y, undefined, { order: .58 });
    area.furniture.at(-1)!.projectFurniture = { ...seat, kind };
    b.spot(kind === 'chair' ? 'desk' : 'stool', seat.x, seat.y, seat.facing, {
      furnitureId: id, seated: true, deskId, rank,
      x: b.px(seat.x + .5), y: b.py(seat.y + 1) - SEAT_FOOT_DY,
      sortY: b.py(seat.y + 1) + SEATED_SORT_BIAS,
    });
  }
  for (const [rank, seat] of plan.seats.entries()) {
    placeChair(seat, 'chair', rank, desks.find(({ piece }) => deskFor(seat, piece))?.id);
  }

  const free: Point[] = [];
  for (let y = 2; y <= 10; y++) for (let x = 1; x <= 14; x++) {
    if (plan.seats.some(s => s.x === x && s.y === y)) continue;
    if (!plan.pieces.some(p => p.x <= x && x < p.x + p.w && p.y <= y && y < p.y + p.h)) free.push({ x, y });
  }
  const { board, windows } = architecture[family];
  const switchPoint = takeClosest(free, DOOR_X - 1, north ? 10 : 2);
  b.wall('light_switch', switchPoint.x + .5, 'on', north ? { ly: 12, on: 'south' } : {});
  b.spot('switch', switchPoint.x, switchPoint.y, north ? 'down' : 'up');
  b.wall('whiteboard', board / TILE);
  const nearBoard = takeClosest(free, Math.floor(board / TILE), 2);
  b.spot('whiteboard', nearBoard.x, nearBoard.y, 'up');

  for (const [left, width] of windows) {
    b.wall('window', (left + width / 2) / TILE);
    area.wallItems.at(-1)!.projectWindow = { family, width, finish };
  }
  const [wx, ww] = windows.at(-1)!;
  const nearWindow = takeClosest(free, Math.floor((wx + ww / 2) / TILE), 2);
  b.spot('window', nearWindow.x, nearWindow.y, 'up');

  const shelf = plan.pieces.find(p => p.kind === 'bookcase' || p.kind === 'cabinet' || p.kind === 'case');
  if (shelf) {
    const p = takeClosest(free, Math.floor(shelf.x + shelf.w / 2), shelf.y + shelf.h);
    b.spot('shelf', p.x, p.y, 'up');
  }

  const common = plan.pieces.find(p => p.kind === 'review' || p.kind === 'drafting' || p.kind === 'bench' || p.kind === 'planter');
  const hubX = common ? common.x + (common.w - 1) / 2 : 8;
  const hubY = common ? common.y : 7;
  for (const [dx, dy] of [[-2, 1], [2, 1], [-2, 2], [2, 2]]) {
    const p = takeClosest(free, hubX + dx, hubY + dy);
    placeChair({ ...p, facing: p.y >= hubY ? 'up' : 'down' }, 'stool');
  }
  const placeStanding = (kind: SpotKind, x: number, y: number) => {
    const p = takeClosest(free, x, y);
    b.spot(kind, p.x, p.y, 'up');
  };
  placeStanding('stand', 4, 6);
  placeStanding('stand', 12, 6);
  placeStanding('stand', 8, 8);
  return b.build();
}
