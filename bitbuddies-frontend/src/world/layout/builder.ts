import type { Dir, FloorKind, FurnitureKind, WallStyle } from '../../art/api';
import { FOOT_DX, FOOT_DY, TILE } from '../constants';
import type { AreaKind, AreaLayout, Doorway, SpotDef, SpotKind, TileRect, WallSegment } from './types';

export const SEAT_FOOT_DY = 3;
export const SEATED_SORT_BIAS = .25;

export interface SpotOpts {
  dx?: number;
  dy?: number;
  seated?: boolean;
  furnitureId?: string;
  sortY?: number;
  group?: string;
  deskId?: string;
  rank?: number;
  side?: 'S' | 'N';
  x?: number;
  y?: number;
}

type Opening = { lx: number; w: number };
type WallOptions = { ly?: number; on?: 'face' | 'south'; order?: number };
type FixtureOptions = { dx?: number; dy?: number; order?: number; seat?: string };
type SeatOptions = SpotOpts & { order?: number; noFurniture?: boolean };
type FixtureClass = 'w' | 'f' | 's';

/** Converts the space on a room plan to the shared tile, picture or navigation coordinates. */
class PlacementBasis {
  constructor(private readonly area: AreaLayout) {}

  get origin(): TileRect { return this.area.rect; }
  tileX(x: number): number { return this.origin.x + x; }
  tileY(y: number): number { return this.origin.y + y; }
  pixelX(x: number): number { return this.tileX(x) * TILE; }
  pixelY(y: number): number { return this.tileY(y) * TILE; }

  tiles(x: number, y: number, w: number, h: number): TileRect {
    return { x: this.tileX(x), y: this.tileY(y), w, h };
  }

  surface(x: number, y: number, w: number, h: number, snap = false): TileRect {
    const plan = this.tiles(x, y, w, h);
    const unit = snap ? (n: number) => Math.round(n * TILE) : (n: number) => n * TILE;
    return { x: unit(plan.x), y: unit(plan.y), w: unit(plan.w), h: unit(plan.h) };
  }

  openings(openings: readonly Opening[]): Doorway[] | undefined {
    if (!openings.length) return undefined;
    return openings.map(({ lx, w }) => ({ x: this.pixelX(lx), w: w * TILE }));
  }
}

/** Assembles a room recipe in its original insertion order, including stable fixture and spot IDs. */
export class AreaBuilder {
  readonly area: AreaLayout;
  private readonly basis: PlacementBasis;
  private revision = 0;

  constructor(id: string, kind: AreaKind, rect: TileRect) {
    this.area = { id, kind, rect, floors: [], rugs: [], walls: [], wallItems: [], furniture: [], spots: [], walkable: [] };
    this.basis = new PlacementBasis(this.area);
  }

  private key(category: FixtureClass, kind: string): string {
    return [this.area.id, '#', category, this.revision++, ':', kind].join('');
  }

  get x0(): number { return this.basis.origin.x; }
  get y0(): number { return this.basis.origin.y; }
  px(x: number): number { return this.basis.pixelX(x); }
  py(y: number): number { return this.basis.pixelY(y); }

  floor(kind: FloorKind, x: number, y: number, w: number, h: number, seed: number, tint?: string, tint2?: string): this {
    this.area.floors.push({ kind, ...this.basis.surface(x, y, w, h), seed, tint, tint2 });
    return this;
  }

  rug(x: number, y: number, w: number, h: number, color: string, seed: number): this {
    this.area.rugs.push({ ...this.basis.surface(x, y, w, h, true), color, seed });
    return this;
  }

  private boundary(kind: 'face' | 'south', x: number, y: number, w: number, style: WallStyle, doors: readonly Opening[]): this {
    const pixels = this.basis.surface(x, y, w, 0);
    this.area.walls.push({ kind, x: pixels.x, y: pixels.y, w: pixels.w, style, doorways: this.basis.openings(doors) });
    return this;
  }

  face(x: number, w: number, style: WallStyle, doors: readonly Opening[] = [], y = 0): this {
    return this.boundary('face', x, y, w, style, doors);
  }

  south(x: number, w: number, y: number, style: WallStyle, doors: readonly Opening[] = []): this {
    return this.boundary('south', x, y, w, style, doors);
  }

  cap(x: number, y: number, w: number, h: number, style: WallStyle): this {
    const wall: WallSegment = { kind: 'cap', ...this.basis.surface(x, y, w, h), style };
    this.area.walls.push(wall);
    return this;
  }

  wall(kind: FurnitureKind, x: number, variant?: string, { ly, on, order }: WallOptions = {}): string {
    const id = this.key('w', kind);
    this.area.wallItems.push({ id, kind, variant, cx: Math.round(this.px(x)), baseY: this.py(ly ?? 2), on: on ?? 'face', order: order ?? .5 });
    return id;
  }

  furn(kind: FurnitureKind, x: number, y: number, variant?: string, { dx, dy, order, seat }: FixtureOptions = {}): string {
    const id = this.key('f', kind);
    this.area.furniture.push({ id, kind, variant, tx: this.basis.tileX(x), ty: this.basis.tileY(y), dx, dy, order: order ?? .5, seat });
    return id;
  }

  spot(kind: SpotKind, x: number, y: number, dir: Dir, anchor: SpotOpts = {}): SpotDef {
    const tx = this.basis.tileX(x);
    const ty = this.basis.tileY(y);
    const { id } = this.area;
    const { x: footX, y: footY, dx, dy, seated, furnitureId, sortY, group, deskId, rank, side } = anchor;
    const placement = {
      id: this.key('s', kind), kind, areaId: id, tx, ty,
      x: footX ?? tx * TILE + FOOT_DX + (dx ?? 0), y: footY ?? ty * TILE + FOOT_DY + (dy ?? 0), dir,
      seated, furnitureId, sortY, group, deskId, rank, side,
    };
    this.area.spots.push(placement);
    return placement;
  }

  seat(kind: SpotKind, furniture: FurnitureKind, x: number, y: number, dir: Dir, variant?: string, opts: SeatOptions = {}): SpotDef {
    const { noFurniture, dx, dy, order } = opts;
    const seatFoot = this.py(y + 1);
    const fixture = noFurniture ? opts.furnitureId : this.furn(furniture, x, y, variant, { dx, order });
    return this.spot(kind, x, y, dir, {
      ...opts, furnitureId: fixture, seated: true,
      x: this.px(x) + TILE / 2 + (dx ?? 0), y: seatFoot - SEAT_FOOT_DY + (dy ?? 0), sortY: seatFoot + SEATED_SORT_BIAS,
    });
  }

  private zone(kind: 'walkable' | 'blocked', x: number, y: number, w: number, h: number): this {
    const destination = this.area[kind] ?? (this.area[kind] = []);
    destination.push(this.basis.tiles(x, y, w, h));
    return this;
  }

  walk(x: number, y: number, w: number, h: number): this { return this.zone('walkable', x, y, w, h); }
  block(x: number, y: number, w: number, h: number): this { return this.zone('blocked', x, y, w, h); }
  build(): AreaLayout { return this.area; }
}
