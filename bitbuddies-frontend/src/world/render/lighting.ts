import { TILE, type ArtModule, type ScreenMode } from '../../art/api';
import { mulberry32 } from '../../../../shared/hash';
import { BUILDING_H, COL_W, CORRIDOR_H, CORRIDOR_Y } from '../constants';
import type { ExteriorLayout, SlotShell } from '../layout/exterior';
import type { RoomState } from '../sim/room-state';
import type { Sim } from '../sim/sim';
import { ambientAt, DaylightCycle, isNeutral, mixRgb, rgbCss, sunbeamAt, type Ambient, type DaylightMode } from './daylight';
import {
  exteriorBands, fieldBounds, OfficeLightSensors, readFloorLight, roomFloorCoverage, SHADE_CELL,
  type FloorLight, type View,
} from './office-light-field';
import { lightStamp, sunlightStamp } from './office-light-stamps';
import { glowSprite } from './props';
import { furnitureSprites, wallItemOrigin, wallSprites, type AreaVis, type FurnVis, type WallVis } from './scene';

export interface LightScene {
  readonly areas: ReadonlyMap<string, AreaVis>;
  readonly exterior: ExteriorLayout;
  readonly shells: readonly SlotShell[];
  readonly shellWindows: readonly WallVis[];
  readonly cars: readonly { x: number; y: number; dir: 1 | -1 }[];
  roomInSlot(slot: number): RoomState | undefined;
  deskScreen(furniture: FurnVis, area: AreaVis): ScreenMode;
}

type Painter = CanvasRenderingContext2D;
const glowPresets = {
  screen: ['#7fb8ff', 48],
  bulb: ['#ffcf7a', 64],
  headlight: ['#fff1c4', 64],
  tail: ['#ff4a3a', 16],
} as const;
type Glow = [preset: keyof typeof glowPresets, alpha: number, x: number, y: number, size?: [width: number, height: number]];
type Halo = [stamp: Parameters<typeof lightStamp>[0], strength: number, cx: number, cy: number, width: number, height: number];

const pointVisible = (view: View, x: number, y: number, bleed: number) =>
  x > view.x0 - bleed && x < view.x1 + bleed && y > view.y0 - bleed && y < view.y1 + bleed;
const areaVisible = (view: View, { x, y, w, h }: AreaVis['px'], bleed = 0) =>
  x <= view.x1 + bleed && x + w >= view.x0 - bleed && y <= view.y1 + bleed && y + h >= view.y0 - bleed;

function fill(p: Painter, rect: AreaVis['px']): void {
  p.fillRect(rect.x, rect.y, rect.w, rect.h);
}

function paintHalo(p: Painter, [preset, strength, cx, cy, width, height]: Halo): void {
  if (strength > 0.01) {
    p.globalAlpha = Math.min(1, strength);
    p.drawImage(lightStamp(preset), cx - width / 2, cy - height / 2, width, height);
  }
}

function paintGlow(p: Painter, [preset, opacity, x, y, size]: Glow): void {
  p.globalAlpha = opacity;
  const [ink, resolution] = glowPresets[preset];
  const image = glowSprite(ink, resolution);
  if (size) p.drawImage(image, Math.round(x), Math.round(y), ...size);
  else p.drawImage(image, Math.round(x), Math.round(y));
}

/** Static floor tint and moving light sources use different passes. */
export class Lighting {
  ambient: Ambient = ambientAt(12);
  private readonly time = new DaylightCycle();
  private readonly sensors = new OfficeLightSensors();
  private field?: { canvas: HTMLCanvasElement; painter: Painter; key: string };
  private garden?: { layout: ExteriorLayout; samples: readonly GardenLight[] };

  constructor(private readonly art: ArtModule, private readonly sim: Sim) {}

  update(mode: DaylightMode, override: number | null, date: Date): number {
    this.ambient = this.time.update(performance.now(), mode, override, date);
    return this.ambient.hour;
  }

  get night(): number {
    return this.ambient.night;
  }

  drawAmbient(p: Painter, scene: LightScene, view: View, now: number, dt: number): void {
    this.sensors.update(scene.areas.values(), this.sim.chars.values(), now, dt);
    if (isNeutral(this.ambient)) return;
    const limits = fieldBounds(scene.exterior.bounds);
    const field = this.shadeField(scene, limits, now);
    if (!field) return;

    p.save();
    p.globalCompositeOperation = 'multiply';
    const startX = Math.max(0, Math.floor((view.x0 - limits.x0) / SHADE_CELL) - 1);
    const startY = Math.max(0, Math.floor((view.y0 - limits.y0) / SHADE_CELL) - 1);
    const cellsX = Math.min(field.width, Math.ceil((view.x1 - limits.x0) / SHADE_CELL) + 1) - startX;
    const cellsY = Math.min(field.height, Math.ceil((view.y1 - limits.y0) / SHADE_CELL) + 1) - startY;
    if (cellsX > 0 && cellsY > 0) {
      p.drawImage(field, startX, startY, cellsX, cellsY,
        limits.x0 + startX * SHADE_CELL, limits.y0 + startY * SHADE_CELL, cellsX * SHADE_CELL, cellsY * SHADE_CELL);
    }
    p.fillStyle = rgbCss(this.ambient.outside);
    for (const stripe of exteriorBands(view, limits)) {
      p.fillRect(stripe.x0, stripe.y0, stripe.x1 - stripe.x0, stripe.y1 - stripe.y0);
    }
    p.restore();
  }

  private shadeField(scene: LightScene, limits: View, now: number): HTMLCanvasElement | undefined {
    const width = (limits.x1 - limits.x0) / SHADE_CELL;
    const height = (limits.y1 - limits.y0) / SHADE_CELL;
    let field = this.field;
    if (!field || field.canvas.width !== width || field.canvas.height !== height) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const painter = canvas.getContext('2d');
      if (!painter) return undefined;
      field = this.field = { canvas, painter, key: '' };
    }

    const ambient = this.ambient;
    const readings = Array.from(scene.areas.values(), area => readFloorLight(area, this.sensors, ambient, now));
    const empty = scene.shells.filter(shell => !scene.roomInSlot(shell.slot));
    const key = JSON.stringify([
      Math.round(this.night * 200), ambient.outside, ambient.inside, ambient.dim,
      limits.x0, limits.y0, this.sim.building.cols, empty.map(shell => shell.slot),
      readings.map(({ area, level, coverage }) => [area.id, Math.round(level * 24), Math.round(coverage * 20)]),
    ]);
    if (field.key !== key) {
      this.paintField(field.painter, limits, scene, readings, empty);
      field.key = key;
    }
    return field.canvas;
  }

  private paintField(p: Painter, limits: View, scene: LightScene, readings: readonly FloorLight[], empty: readonly SlotShell[]): void {
    const k = 1 / SHADE_CELL;
    p.save();
    p.setTransform(k, 0, 0, k, -limits.x0 * k, -limits.y0 * k);
    p.fillStyle = rgbCss(this.ambient.outside);
    p.fillRect(limits.x0, limits.y0, limits.x1 - limits.x0, limits.y1 - limits.y0);
    const corridor = rgbCss(mixRgb(this.ambient.inside, this.ambient.dim, 0.18));
    p.fillStyle = corridor;
    for (const { rect } of empty) {
      const depth = rect.y === 0 ? 2 : 1;
      const row = rect.y === 0 ? rect.h - 2 : rect.y;
      p.fillRect(rect.x * TILE, row * TILE, rect.w * TILE, depth * TILE);
    }

    const floors = readings.filter(reading => reading.coverage > 0.01);
    for (const { area, tint, coverage, vignette } of floors) {
      const { px, layout, room } = area;
      const shade = room ? layout.shade : undefined;
      if (shade && coverage >= 1) {
        p.fillStyle = corridor;
        fill(p, px);
      }
      p.fillStyle = rgbCss(tint);
      fill(p, shade && coverage >= 1 ? shade : px);
      if (vignette > 0.05) {
        const { x, y, w, h } = shade ?? px;
        p.save();
        p.globalCompositeOperation = 'multiply';
        p.globalAlpha = Math.min(1, vignette);
        p.drawImage(lightStamp('ceiling'), x, y, w, h);
        p.restore();
      }
    }

    if (this.night >= 0.12) {
      p.globalCompositeOperation = 'lighten';
      for (const halo of this.fixedHalos(scene, floors)) paintHalo(p, halo);
    }
    p.restore();
  }

  private *fixedHalos(scene: LightScene, floors: readonly FloorLight[]): Generator<Halo> {
    const ramp = Math.min(1, (this.night - 0.12) * 2);
    const headByKind = {
      floor_lamp: ['furniture', 1, -6, 92, 66],
      vending_machine: ['machine', 0.9, 4, 52, 34],
      arcade: ['arcade', 0.8, 4, 44, 30],
    } as const;

    for (const { area, lamps } of floors) {
      if (lamps <= 0.01) continue;
      for (const { kind, ax, ay } of area.furniture) {
        switch (kind) {
          case 'floor_lamp':
          case 'vending_machine':
          case 'arcade': {
            const [preset, weight, dy, width, height] = headByKind[kind];
            yield [preset, lamps * weight, ax, ay + dy, width, height];
          }
        }
      }
    }

    for (const { kind, x, y } of scene.exterior.props) {
      if (kind !== 'lamp') continue;
      yield ['street', ramp, x, y + 6, 120, 84];
      yield ['street', ramp * 0.7, x, y - 30, 30, 24];
    }

    for (const { area, spill } of floors) {
      if (spill < 0.3) continue;
      const { x, y, w, h } = area.layout.rect;
      if (y === 0) {
        for (const opening of area.wallItems) {
          if (opening.kind === 'window') yield ['street', 0.55 * ramp * spill, opening.cx, -12, 58, 30];
        }
      } else if (y + h >= BUILDING_H && area.layout.kind !== 'corridor') {
        for (const part of [0.25, 0.75]) {
          yield ['street', 0.35 * ramp * spill, (x + w * part) * TILE, BUILDING_H * TILE + 16, 96, 30];
        }
      }
    }

    const corridorMidpoint = (CORRIDOR_Y + CORRIDOR_H / 2) * TILE;
    const east = this.sim.building.cols * COL_W * TILE;
    yield ['street', 0.6 * ramp, -20, corridorMidpoint, 56, 92];
    yield ['street', 0.45 * ramp, east + 20, corridorMidpoint, 56, 92];
    for (const { areaId, cx, baseY } of scene.shellWindows) {
      if (!scene.roomInSlot(Number(areaId.slice(6)))) yield ['street', 0.5 * ramp, cx, baseY - 2 * TILE - 14, 52, 28];
    }
  }

  drawRoomShadows(p: Painter, scene: LightScene, now: number): void {
    p.save();
    for (const { layout, room } of scene.areas.values()) {
      if (!room || !layout.shade) continue;
      const base = room.phase === 'building' ? 0.5 : 0.74;
      const darkness = (1 - room.light(now)) * (base + this.night * 0.1) * roomFloorCoverage(room, now);
      if (darkness <= 0.01) continue;
      // Use color alpha so the shadow follows the caller's current compositing state.
      p.fillStyle = 'rgba(8,12,36,' + darkness + ')';
      fill(p, layout.shade);
    }
    p.restore();
  }

  drawGlows(p: Painter, scene: LightScene, view: View, now: number): void {
    p.save();
    p.globalCompositeOperation = 'lighter';
    for (const glow of this.interiorGlows(scene, view, now)) paintGlow(p, glow);
    this.paintSunlight(p, scene, view);
    if (this.night > 0.2) {
      for (const glow of this.streetGlows(scene, view)) paintGlow(p, glow);
      if (this.night > 0.6) this.paintGarden(p, scene.exterior, view, now);
    }
    p.restore();
  }

  private *interiorGlows(scene: LightScene, view: View, now: number): Generator<Glow> {
    const n = this.night;
    for (const area of scene.areas.values()) {
      if (!areaVisible(view, area.px, 40)) continue;
      const k = Math.max(n, area.room ? 1 - area.room.light(now) : 0);
      if (k < 0.2) continue;
      for (const f of area.furniture) {
        const { ax, ay, kind } = f;
        if (!pointVisible(view, ax, ay, 40)) continue;
        switch (kind) {
          case 'desk':
          case 'desk_back': {
            const mode = scene.deskScreen(f, area);
            if (mode !== 'off') yield ['screen', k * (mode === 'idle' ? 0.2 : 0.35), ax - 24, ay - 34];
            break;
          }
          case 'floor_lamp': {
            if (n <= 0.2 || (area.room && !area.room.lightOn)) break;
            const sprite = furnitureSprites(this.art, f)?.base;
            const lens = sprite?.rects?.glow;
            const x = sprite && lens ? ax + lens.x + lens.w / 2 - sprite.ax : ax;
            const y = sprite && lens ? ay + lens.y + lens.h / 2 - sprite.ay : ay - 33;
            yield ['bulb', n * 0.5, x - 16, y - 16, [32, 32]];
            break;
          }
          case 'vending_machine':
          case 'arcade':
            yield ['screen', k * 0.25, ax - 24, ay - 36];
        }
      }

      if (n <= 0.2) continue;
      for (const { kind, cx, baseY } of area.wallItems) {
        if (kind === 'tv' && pointVisible(view, cx, baseY, 60)) yield ['screen', n * 0.3, cx - 28, baseY - 30, [56, 56]];
      }
    }
  }

  private *streetGlows(scene: LightScene, view: View): Generator<Glow> {
    const n = this.night;
    for (const { kind, x, y } of scene.exterior.props) {
      if (kind === 'lamp' && pointVisible(view, x, y, 64)) yield ['bulb', n * 0.6, x - 14, y - 43, [28, 28]];
    }
    for (const { x, y, dir } of scene.cars) {
      if (!areaVisible(view, { x: x - 80, y: y - 30, w: 160, h: 60 })) continue;
      yield ['headlight', n * 0.55, x + (dir === 1 ? 25 : -71), y - 15, [46, 16]];
      yield ['tail', n * 0.8, x - dir * 25 - 4, y - 11, [8, 8]];
    }
  }

  private *sunlightSections(scene: LightScene): Generator<[AreaVis['px'], readonly WallVis[]]> {
    for (const { layout, px, room, wallItems } of scene.areas.values()) {
      if (layout.rect.y === 0 && (!room || room.phase === 'ready') && wallItems.some(item => item.kind === 'window')) {
        yield [{ ...px, y: px.y + 2 * TILE, h: px.h - 3 * TILE }, wallItems];
      }
    }
    for (const { slot, rect } of scene.shells) {
      if (rect.y !== 0 || scene.roomInSlot(slot)) continue;
      yield [{ x: rect.x * TILE, y: CORRIDOR_Y * TILE, w: rect.w * TILE, h: CORRIDOR_H * TILE },
        scene.shellWindows.filter(item => item.areaId === 'shell:' + slot)];
    }
  }

  private paintSunlight(p: Painter, scene: LightScene, view: View): void {
    const sun = sunbeamAt(this.ambient.hour);
    if (!sun) return;
    const band = sunlightStamp(mixRgb([255, 226, 160], [255, 150, 64], this.ambient.warm));
    for (const [section, openings] of this.sunlightSections(scene)) {
      if (!areaVisible(view, section)) continue;
      p.save();
      p.globalAlpha = sun.alpha;
      p.beginPath();
      p.rect(section.x, section.y, section.w, section.h);
      p.clip();

      for (const opening of openings) {
        if (opening.kind !== 'window') continue;
        const span = this.glassSpan(opening);
        if (!span) continue;
        p.save();
        const wallY = opening.baseY;
        const shearOrigin = span[0] - wallY * sun.skew;
        p.transform(1, 0, sun.skew, 1, shearOrigin, 0);
        p.drawImage(band, 0, wallY, span[1], sun.len);
        p.restore();
      }

      p.restore();
    }
  }

  private glassSpan(opening: WallVis): [left: number, width: number] | undefined {
    const projectWidth = opening.projectWindow?.width;
    if (projectWidth !== undefined) return [opening.cx + 2 - projectWidth / 2, projectWidth - 4];
    const sprite = wallSprites(this.art, 'window', opening.variant, 0, opening.seed)?.base;
    if (!sprite) return undefined;
    const origin = wallItemOrigin(opening, sprite).x;
    const glass = sprite.rects?.glass;
    return glass ? [origin + glass.x, glass.w] : [origin + 3, sprite.canvas.width - 6];
  }

  private paintGarden(p: Painter, layout: ExteriorLayout, view: View, now: number): void {
    if (this.garden?.layout !== layout) this.garden = { layout, samples: sampleGarden(layout) };
    const seconds = now / 1000;
    for (const { cx, cy, phase, speedX, speedY, period } of this.garden.samples) {
      const x = cx + 7 * Math.sin(speedX * seconds + phase);
      const y = cy + 4 * Math.cos(speedY * seconds + 1.7 * phase);
      if (!areaVisible(view, { x, y, w: 0, h: 0 }, 8)) continue;
      const pulse = (Math.sin(period * seconds + 3 * phase) - 0.2) / 0.8;
      if (pulse <= 0) continue;
      const opacity = pulse ** 2 * ((this.night - 0.6) / 0.4);
      p.globalAlpha = opacity * 0.9;
      p.drawImage(glowSprite('#d8ff7a', 12), Math.round(x - 6), Math.round(y - 6));
      p.globalAlpha = opacity;
      p.fillStyle = '#f4ffc8';
      p.fillRect(Math.round(x), Math.round(y), 1, 1);
    }
  }
}

interface GardenLight {
  cx: number;
  cy: number;
  phase: number;
  speedX: number;
  speedY: number;
  period: number;
}

function sampleGarden(layout: ExteriorLayout): GardenLight[] {
  const anchors = layout.props.filter(({ kind }) => kind === 'bush' || kind === 'flowers' || kind === 'tree');
  if (anchors.length === 0) return [];
  const random = mulberry32(layout.bounds.w + 0xf1e5);
  return Array.from({ length: 26 }, () => {
    const anchor = anchors[Math.floor(anchors.length * random())];
    const [dx, dy, phase, speedX, speedY, period] = Array.from({ length: 6 }, random);
    return {
      cx: anchor.x + (dx - 0.5) * 28,
      cy: anchor.y - 6 - dy * 14,
      phase: phase * Math.PI * 2,
      speedX: 0.25 + 0.35 * speedX,
      speedY: 0.3 + 0.4 * speedY,
      period: 0.6 + 0.9 * period,
    };
  });
}
