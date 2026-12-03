import type { Dir, FloorKind, FurnitureKind, WallStyle } from '../../art/api';
import { AreaBuilder, type SpotOpts } from './builder';
import type { AreaLayout, SpotKind, TileRect } from './types';

type Point = readonly [number, number];
type Bounds = readonly [number, number, number, number];
type Feet = { x: number; y: number; yNudge?: number; xNudge?: number; sort?: { tile: number; nudge: number } };
type Mount = readonly ['mount', FurnitureKind, number, number, string?, number?];
type Fixture = readonly ['fixture', FurnitureKind, Point, number, string?, { id?: string; dx?: number }?];
type Seat = readonly ['seat', SpotKind, FurnitureKind, Point, Dir, string?, { order?: number; shared?: string }?];
type Approach = readonly ['approach', SpotKind, Point, Dir, SpotOpts?, { fixture?: string; feet?: Feet }?];
export type CommonFixture = Mount | Fixture | Seat | Approach;

export interface CommonPlan {
  id: string;
  kind: AreaLayout['kind'];
  bounds: TileRect;
  finish: WallStyle;
  floor: readonly [FloorKind, number];
  rugs?: readonly (readonly [Bounds, string, number])[];
  front: readonly { x: number; width: number; finish?: WallStyle; gaps?: readonly (readonly [number, number])[] }[];
  behind?: boolean;
  door?: Bounds;
  access: readonly Bounds[];
  blocked?: readonly Bounds[];
  fixtures: readonly CommonFixture[];
}

/** Projects the plans of the shared floor without looking up artists' sprite metadata. */
export function placeCommon(plan: CommonPlan): AreaLayout {
  const { bounds, finish } = plan;
  const area = new AreaBuilder(plan.id, plan.kind, bounds);
  const [floor, seed] = plan.floor;
  area.floor(floor, 0, 0, bounds.w, bounds.h, seed);
  for (const [box, color, texture] of plan.rugs ?? []) area.rug(...box, color, texture);
  for (const { x, width, finish: surface = finish, gaps = [] } of plan.front) {
    area.face(x, width, surface, gaps.map(([lx, w]) => ({ lx, w })));
  }
  if (plan.behind) area.south(.5, bounds.w - 1, bounds.h - 1, { ...finish, exterior: true });
  for (const x of [0, bounds.w - .5]) area.cap(x, 0, .5, bounds.h, finish);

  const fixtureIds = new Map<string, string>();
  const getFixture = (alias: string): string => {
    const found = fixtureIds.get(alias);
    if (found === undefined) throw new Error(`Unknown fixture alias ${alias} in ${plan.id}`);
    return found;
  };
  for (const row of plan.fixtures) {
    switch (row[0]) {
      case 'mount': {
        const [, kind, center, order, variant, base] = row;
        area.wall(kind, center, variant, { order, ly: base });
        break;
      }
      case 'fixture': {
        const [, kind, point, order, variant, alias] = row;
        const id = area.furn(kind, ...point, variant, { order, dx: alias?.dx });
        if (alias?.id) fixtureIds.set(alias.id, id);
        break;
      }
      case 'seat': {
        const [, kind, fixture, point, facing, variant, spec] = row;
        area.seat(kind, fixture, ...point, facing, variant, {
          order: spec?.order,
          ...(spec?.shared ? { furnitureId: getFixture(spec.shared), noFurniture: true } : {}),
        });
        break;
      }
      case 'approach': {
        const [, kind, point, facing, position, connection] = row;
        const opts = { ...position };
        if (connection?.fixture) opts.furnitureId = getFixture(connection.fixture);
        if (connection?.feet) {
          const { x, y, xNudge = 0, yNudge = 0, sort } = connection.feet;
          opts.x = area.px(x) + xNudge;
          opts.y = area.py(y) + yNudge;
          if (sort) opts.sortY = area.py(sort.tile) + sort.nudge;
        }
        area.spot(kind, ...point, facing, opts);
      }
    }
  }
  for (const box of plan.access) area.walk(...box);
  if (plan.door) {
    const [x, y, w, h] = plan.door;
    area.area.door = { x: bounds.x + x, y: bounds.y + y, w, h };
  }
  for (const box of plan.blocked ?? []) area.block(...box);
  return area.build();
}
