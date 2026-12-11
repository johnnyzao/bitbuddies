// Design of the world by frame: outer layer -> floors -> wall paredes/itens -> entities
// sorted by depth -> lighting and darkness -> icons. Pass in screen space (text
// clear) is in overlay.ts .
import { officeFixtureOrigin, withOfficeFixture } from './office-fixture-space';
import { paintOfficeDotPass } from './office-dot-pass';
import { TILE, type ArtModule, type CharacterFrameRequest, type IconName, type Rect, type ScreenMode, type Sprite } from '../../art/api';
import { isBitBuddiesProcessIcon } from '../../art/bitbuddies-processes';
import { intelligenceCubeState, intelligenceCubeStrength, type CubeTransition } from '../../art/intelligence-cube';
import { IntelligenceTableArt } from '../../art/intelligence-table';
import type { SeasonalTheme, WorldOptions } from '../api';
import type { WorldAssets } from '../assets';
import type { Camera } from '../camera';
import { COL_W } from '../constants';
import { extendExterior, layoutExterior, type ExteriorLayout, type ExteriorView, type SlotShell } from '../layout/exterior';
import { ENTRANCE_SIGN, RECEPTION_DOOR_CENTERS, RECEPTION_LANDING, RECEPTION_PATH, rectPx } from '../layout/geometry';
import { REVIEW_ID } from '../layout/meeting';
import { PATIO_HEIGHT, PATIO_WIDTH } from '../layout/patios';
import type { ExteriorProp } from '../layout/types';
import { screenModeFor } from '../sim/behavior';
import { fixtureFrame, monitorMode } from './office-fixture-display';
import { facing, type Character } from '../sim/character';
import type { OfficePet } from '../sim/office-pets';
import type { RoomState } from '../sim/room-state';
import { cobwebScale, hourglassIcon, SHELL_COBWEB_MS, STORM_LIFT } from '../sim/shell';
import type { Sim } from '../sim/sim';
import { buildAnim, floorRun, NO_ANIM, patioOpacity, type BuildAnim } from './anim';
import { daylightModeOf, parseHourParam } from './daylight';
import { updateOfficeWallClock } from './office-light-timeline';
import { paintFarolGrass, paintFarolPromenade } from '../../../../identity/assets/workspace/concept/exterior/jardim.js';
import { paintFarolPaving, paintFarolRoad } from '../../../../identity/assets/workspace/concept/exterior/rua.js';
import { CAR_HEIGHT, CAR_WIDTH, carWheelPhase, loadCarProfiles, paintCar } from '../../../../identity/assets/workspace/concept/exterior/carros/frota.js';
import { RoomFxRenderer } from './github-fx';
import { Lighting } from './lighting';
import { drawPatio } from './patio-sheets';
import { EntranceSignLights, SIGN_LIGHT_ONSET } from './sign-light';
import { OfficeParticles } from './office-particles';
import { OfficeTraffic, publishOfficeEffects } from './office-frame-events';
import { emitOfficePopcorn, paintOfficeRallies, paintOfficeSteam } from './office-ambient-effects';
import { OfficeDepthQueue } from './office-depth-queue';
import { paintOfficePet, prepareOfficePetArt } from './office-pet-paint';
import { OfficeSlotRooms } from './office-scene-index';
import { markerRect, markerSide, OfficeHeadRows, type Side } from './office-inactivity';
import { OfficeWallLayer } from './office-wall-layer';
import { OfficeMirrorIndex, projectOfficeMirror } from './office-mirror';
import { ReviewTv } from './review-tv';
import { drawEntranceSignLights, propSprite, shadowSprite } from './props';
import { drawSeasonalLights, seasonalCostume } from './seasonal';
import { drawSeasonalDecoration, seasonalFrame, type SeasonalFrame } from '../../art/seasonal-decoration';
import { buildAreaVis, furnitureSprites, opaqueBounds, toWallVis, WALL_MARGIN, wallItemOrigin, wallSprites, type AreaVis, type FurnVis, type WallVis } from './scene';
import { OfficeFrameView, OfficeSignContrast } from './office-frame-view';
import { buildOfficeBackdrop, visibleOfficeWindows } from './office-backdrop';
import { isOfficeQuestion } from './office-bubble-policy';
import { officeBoardFrame, officePlaqueTextRect, paintOfficePlaque } from './office-wall-mounts';
import { OfficeHeadStamps, sampleOfficePose } from './office-actor-stamps';
import { officeActorFrame, officeFixturesInView } from './office-frame-admissions';
import { litSeasonalRooms } from './office-finish-pass';
import { MAILBOX_BOUNDS, MAILBOX_FOOT, releaseCarAt, releaseCourierAt, type OfficeReleaseMailFrame } from '../release-mail-motion';
import { paintReleaseCar, paintReleaseCourier, paintReleaseMailAlert, paintReleaseMailbox } from './office-release-mail';

type OfficeDraw =
  | { layer: 'furniture' | 'foreground'; fixture: FurnVis; area: AreaVis; scale: number }
  | { layer: 'person'; actor: Character }
  | { layer: 'pet'; pet: OfficePet }
  | { layer: 'street'; prop: ExteriorProp; alpha: number }
  | { layer: 'vehicle'; car: Car }
  | { layer: 'mail'; paint: () => void };

interface Car {
  x: number;
  startX: number;
  y: number;
  dir: 1 | -1;
  speed: number;
  variant: number;
}

/** Position of the head (world px) of each character drawn in this frame. */
export interface HeadInfo {
  x: number;
  y: number;
  feetY: number;
  visible: boolean;
  /** Sprite rectangle (world px) for hit-test. */
  bx: number;
  by: number;
  bw: number;
  bh: number;
  depth: number;
}

const STREET_CHUNK = 512;
const STREET_PADDING = 32;
const CAR_TIRE_Y = 19;

export class Renderer {
  /** The screen-space layer draws the requests and process timers it owns. */
  externalHeadSignals = false;
  readonly ctx: CanvasRenderingContext2D;
  readonly areas = new Map<string, AreaVis>();
  readonly heads = new Map<string, HeadInfo>();
  exterior: ExteriorLayout;
  private nearExterior: ExteriorLayout;
  private streetChunks = new Map<number, HTMLCanvasElement>();
  shells: SlotShell[] = [];
  shellWindows: WallVis[] = [];
  private facades: ReturnType<typeof buildOfficeBackdrop>['facades'] = [];
  private base: HTMLCanvasElement | null = null;
  private baseX = 0;
  private baseY = 0;
  private baseCols = -1;
  private layoutVersion = -1;
  private assetsVersion = 0;
  private builtAssetsVersion = 0;
  cars: Car[] = [];
  private readonly carImages = loadCarProfiles();
  private readonly officeTraffic: OfficeTraffic;
  private readonly depth = new OfficeDepthQueue<OfficeDraw>();
  private date = new Date();
  private readonly headStamps = new OfficeHeadStamps();
  readonly particles: OfficeParticles;
  private readonly reactions = new OfficeParticles(96);
  /** Party and alarm of the rooms (events of GitHub ). */
  private readonly roomFx = new RoomFxRenderer();
  /** dt of the current frame (s) for particles emitted during drawing. */
  private dt = 0;
  private elevatorVis: WallVis[] = [];
  private readonly projectRooms = new OfficeSlotRooms<RoomState>();
  /** Forced time (?hour= 21:30 in URL or debugging) or null for local time. */
  hourOverride: number | null = parseHourParam(typeof location === 'undefined' ? '' : location.search);
  /** Clock of the day (heaven, lighting, wall clock); the timelapse changes for the instant reproduced. */
  clock: () => number = () => Date.now();
  /** Cycle dia/noite: map of light and brightness. */
  readonly lighting: Lighting;
  private readonly entranceSignLights = new EntranceSignLights();
  assets: WorldAssets | null = null;
  /** Last nightly factor applied (used by overlay). */
  night = 0;
  reviewPending = false;
  private reviewPictures = new Map<string, HTMLImageElement>();
  private readonly reviewTv = new ReviewTv();
  private readonly officeWall: OfficeWallLayer;
  private readonly mirrorSubjects = new OfficeMirrorIndex<Character>();
  private readonly mirrorPortrait = (request: CharacterFrameRequest, at: number) => this.charSprite(request, at);
  private reviewPictureDelivery?: string;
  private theme: SeasonalTheme = 'none';

  constructor(
    readonly canvas: HTMLCanvasElement,
    private readonly art: ArtModule,
    private readonly sim: Sim,
    private readonly camera: Camera,
  ) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.particles = new OfficeParticles();
    this.officeTraffic = new OfficeTraffic(this.cars);
    this.nearExterior = layoutExterior(sim.building.cols);
    this.exterior = this.nearExterior;
    this.lighting = new Lighting(art, sim);
    this.officeWall = new OfficeWallLayer(this.ctx, art, {
      broadcast: () => sim.social.tvScreen(),
      reviewTv: () => sim.social.reviewTvScreen(),
      playback: (box, media, now) => this.reviewTv.draw(this.ctx, box, media.programme, now - media.startedAt),
      review: box => this.drawReviewSurface(box.x, box.y, box.w, box.h),
      mirror: (item, glass) => {
        const subject = this.mirrorSubjects.subject(item);
        if (subject) projectOfficeMirror(this.ctx, glass, subject, this.theme, this.mirrorPortrait);
      },
      clock: () => this.date,
      season: () => this.theme,
      dark: () => this.lighting.night,
      lift: item => sim.elevators[this.elevatorVis.indexOf(item)]?.state ?? 0,
    });
  }

  setAssets(a: WorldAssets | null): void {
    this.assets = a;
    this.assetsVersion++;
  }

  // ==References====External links==

  /** Keeps caches and visuals consistent with the current building. */
  sync(theme: SeasonalTheme = 'none'): void {
    const refresh = this.builtAssetsVersion !== this.assetsVersion || this.theme !== theme;
    this.theme = theme;
    const { building, layoutVersion, rooms } = this.sim;
    if (this.baseCols !== building.cols || refresh) this.buildBase();
    const fixed = layoutVersion !== this.layoutVersion || refresh
      ? new Set<string>()
      : undefined;
    if (fixed) {
      for (const layout of [...building.core, building.corridor]) {
        fixed.add(layout.id);
        const previous = this.areas.get(layout.id);
        if (previous?.layout === layout && !refresh) continue;
        const decoration = layout.kind === 'meeting' ? 'none' : theme;
        this.areas.set(layout.id, buildAreaVis(this.art, layout, undefined, this.assets, decoration));
      }
      this.layoutVersion = layoutVersion;
      this.elevatorVis = this.areas.get('core:recepcao')?.wallItems.filter(item => item.kind === 'elevator') ?? [];
      for (const id of this.areas.keys()) if (!fixed.has(id) && !rooms.get(id)?.present) this.areas.delete(id);
    }

    this.projectRooms.reconcile(rooms.values(), room => this.cacheProjectView(room, refresh));
    for (const [id, saved] of this.areas) if (saved.room && !saved.room.present) this.areas.delete(id);
    this.builtAssetsVersion = this.assetsVersion;
  }

  private cacheProjectView(room: RoomState, refresh: boolean): void {
    const previous = this.areas.get(room.id);
    if (!refresh && previous?.layout === room.layout && previous.version === room.version) {
      previous.room = room;
    } else {
      this.areas.set(room.id, buildAreaVis(this.art, room.layout, room, this.assets, this.theme));
    }
  }

  /** Base layer: outer area, slot courtyards and corridor closures. */
  private buildBase(): void {
    const cols = this.sim.building.cols;
    this.baseCols = cols;
    this.nearExterior = layoutExterior(cols);
    this.exterior = this.nearExterior;
    this.streetChunks.clear();
    const backdrop = buildOfficeBackdrop(this.art, this.nearExterior, cols, this.sim.patioSeed, ink => this.paintEntranceMats(ink));
    this.base = backdrop.canvas;
    this.baseX = backdrop.originX;
    this.baseY = backdrop.originY;
    this.shells = backdrop.shells;
    this.facades = backdrop.facades;
    this.shellWindows = backdrop.windows;
  }

  private paintEntranceMats(ctx: CanvasRenderingContext2D): void {
    const y = (RECEPTION_LANDING.y + RECEPTION_LANDING.h) * TILE - 19;
    for (const cx of RECEPTION_DOOR_CENTERS) {
      const x = cx * TILE - 13;
      ctx.fillStyle = '#3f4652';
      ctx.fillRect(x, y, 26, 15);
      ctx.fillStyle = '#596170';
      ctx.fillRect(x + 2, y + 2, 22, 11);
      ctx.fillStyle = '#4b525f';
      for (let row = y + 4; row < y + 12; row += 3) ctx.fillRect(x + 3, row, 20, 1);
    }
  }

  private coverExterior(view: ExteriorView): void {
    const { x, y, w, h } = this.exterior.bounds;
    if (view.x0 < x * TILE || view.y0 < y * TILE || view.x1 > (x + w) * TILE || view.y1 > (y + h) * TILE) {
      this.exterior = extendExterior(this.nearExterior, view);
    }
  }

  private drawTerrain(view: ExteriorView): void {
    const { ctx } = this;
    const left = Math.floor(view.x0);
    const top = Math.floor(view.y0);
    paintFarolGrass(ctx, left, top, Math.ceil(view.x1) - left, Math.ceil(view.y1) - top);
    const { streetY, streetH } = this.nearExterior;
    const upperWalk = streetY - 2 * TILE;
    const lowerWalk = streetY + streetH;
    const streetTop = upperWalk - 2;
    const height = lowerWalk + 2 * TILE - streetTop;
    if (view.y1 < streetTop || view.y0 > streetTop + height) return;

    for (let x = Math.floor(view.x0 / STREET_CHUNK) * STREET_CHUNK; x < view.x1; x += STREET_CHUNK) {
      let chunk = this.streetChunks.get(x);
      if (!chunk) {
        chunk = document.createElement('canvas');
        chunk.width = STREET_CHUNK + 2 * STREET_PADDING;
        chunk.height = height;
        const tile = chunk.getContext('2d')!;
        tile.imageSmoothingEnabled = false;
        const start = x - STREET_PADDING;
        tile.translate(-start, -streetTop);
        paintFarolPromenade(tile, start, start + chunk.width, upperWalk);
        paintFarolPaving(tile, start, lowerWalk, chunk.width, 2 * TILE);
        paintFarolRoad(tile, start, streetY, chunk.width, streetH, RECEPTION_PATH.x * TILE + 1);
        if (this.streetChunks.size >= 64) this.streetChunks.delete(this.streetChunks.keys().next().value!);
        this.streetChunks.set(x, chunk);
      }
      ctx.drawImage(chunk, STREET_PADDING, 0, STREET_CHUNK, height, x, streetTop, STREET_CHUNK, height);
    }
  }

  // =================================================================== frame

  releaseMail: OfficeReleaseMailFrame | null = null;

  frame(now: number, dt: number, opts: WorldOptions): void {
    const { ctx, camera } = this;
    this.mirrorSubjects.begin(this.sim.chars.values());
    updateOfficeWallClock(this.date, this.clock(), this.hourOverride);
    this.dt = dt;
    ctx.imageSmoothingEnabled = false;
    const transform = camera.transform();
    const { scale, ox, oy } = transform;
    ctx.setTransform(scale, 0, 0, scale, ox, oy);
    const view = new OfficeFrameView(transform, this.canvas.width, this.canvas.height);
    const visible = view.intersects;
    this.coverExterior(view);
    this.updateCars(dt);
    this.drawTerrain(view);

    const backdrop = this.base;
    if (backdrop) {
      const crop = view.backdropCrop(backdrop, this.baseX, this.baseY);
      if (crop) ctx.drawImage(backdrop, crop.x, crop.y, crop.w, crop.h,
        this.baseX + crop.x, this.baseY + crop.y, crop.w, crop.h);
    }
    for (const { slot, patio, door } of this.shells) {
      const { x, y, kind, entrance: e } = patio;
      const c = rectPx(patio.corridorAccess);
      const artVisible = visible(x, y, PATIO_WIDTH, PATIO_HEIGHT);
      const entranceVisible = visible(e.x, e.y, e.w, e.h);
      const corridorVisible = visible(c.x - 4, c.y, c.w + 8, c.h);
      if (!artVisible && !entranceVisible && !corridorVisible) continue;
      const alpha = this.patioVisibility(slot, now);
      if (alpha <= 0) continue;
      ctx.globalAlpha = alpha;
      if (entranceVisible) paintFarolPaving(ctx, e.x, e.y, e.w, e.h);
      if (artVisible) drawPatio(ctx, kind, x, y, now, kind === 'chess' ? this.sim.social.chessStartedAt(slot) : undefined);
      if (corridorVisible) {
        paintFarolPaving(ctx, c.x, c.y, c.w, c.h);
        if (door) {
          const item = toWallVis(door, patio.id);
          const sprites = wallSprites(this.art, item.kind, item.variant, 0, item.seed);
          if (sprites) {
            const origin = wallItemOrigin(item, sprites.base);
            ctx.drawImage(sprites.base.canvas, origin.x, origin.y);
          }
        }
      }
      ctx.globalAlpha = 1;
    }
    const hour = this.lighting.update(daylightModeOf(opts), this.hourOverride, this.date);
    const decoration = seasonalFrame(now, this.lighting.night > 0.5);
    const t = now;

    // facade windows on empty slots
    for (const window of visibleOfficeWindows(this.facades, visible, slot => this.roomInSlot(slot)?.phase === 'ready')) {
      this.officeWall.window(window, hour, t, 1, 0);
    }

    // Floors are painted first. Walls reuse the animation and culling result for this frame.
    const roomsOnScreen: { view: AreaVis; motion: BuildAnim }[] = [];
    for (const vis of this.areas.values()) {
      const p = vis.px;
      if (visible(p.x, p.y - WALL_MARGIN, p.w, p.h + WALL_MARGIN)) {
        const motion = vis.room ? buildAnim(vis.room.phase, vis.room.progress(now)) : NO_ANIM;
        roomsOnScreen.push({ view: vis, motion });
        this.drawFloor(vis, motion);
      }
    }
    for (const { view: area, motion } of roomsOnScreen) this.drawWalls(area, motion, now, hour, decoration);
    // CI alarm : red tone on the floor (under the furniture and characters)
    this.roomFx.capture(this.sim, now, view);
    this.roomFx.drawFloor(ctx);

    // Decorations, people and vehicles share the same world rows.
    this.depth.clear();
    for (const { area, fixture, scale } of officeFixturesInView(this.areas.values(), visible, now)) {
      this.depth.put(fixture.ay, 'furniture', { layer: 'furniture', fixture, area, scale });
      const state = fixtureFrame(fixture.kind, fixture.id, now, this.sim);
      if (furnitureSprites(this.art, fixture, state)?.front) {
        this.depth.put(fixture.ay + .5, 'foreground', { layer: 'foreground', fixture, area, scale });
      }
    }
    // The agents and the locally controlled character.
    if (this.sim.pets.all.length) prepareOfficePetArt();
    for (const pet of this.sim.pets.all) {
      if (visible(pet.x - 25, pet.y - 40, 50, 42)) {
        this.depth.put(Math.round(pet.y), 'person', { layer: 'pet', pet });
      }
    }
    for (const ch of this.sim.people()) {
      const head = this.headOf(ch);
      head.visible = false;
      switch (officeActorFrame(ch, visible, now)) {
        case 'offscreen':
          Object.assign(head, { x: ch.x, y: ch.y - 26, feetY: ch.y });
          break;
        case 'paint':
          this.depth.put(ch.depth(), 'person', { layer: 'person', actor: ch });
          break;
      }
    }
    for (const prop of this.exterior.props) {
      if (prop.kind === 'bitbuddies-sign') {
        if (!visible(prop.x - ENTRANCE_SIGN.width / 2, prop.y - ENTRANCE_SIGN.anchorY, ENTRANCE_SIGN.width, ENTRANCE_SIGN.height)) continue;
      } else if (!visible(prop.x - 32, prop.y - 56, 64, 62)) continue;
      // The hedge closes off the southern spur as its room replaces the patio.
      const alpha = prop.whenRoom === undefined ? 1 : 1 - this.patioVisibility(prop.whenRoom, now);
      if (alpha > 0) this.depth.put(prop.y, 'street', { layer: 'street', prop, alpha });
    }
    for (const car of this.cars) {
      if (visible(car.x - CAR_WIDTH / 2, car.y - CAR_TIRE_Y, CAR_WIDTH, CAR_HEIGHT)) {
        this.depth.put(car.y, 'vehicle', { layer: 'vehicle', car });
      }
    }
    const mail = this.releaseMail;
    const box = MAILBOX_BOUNDS;
    const mailboxVisible = !!mail && visible(box.x, box.y, box.w, box.h);
    if (mailboxVisible) this.depth.put(MAILBOX_FOOT.y, 'street', { layer: 'mail', paint: () => paintReleaseMailbox(ctx) });
    if (mail?.tripAt != null) {
      const age = now - mail.tripAt;
      const courier = releaseCourierAt(age);
      if (courier && visible(courier.x - 26, courier.y - 36, 52, 40)) {
        this.depth.put(Math.round(courier.y), 'person', { layer: 'mail', paint: () => paintReleaseCourier(ctx, this.art, courier, age) });
      }
      const car = releaseCarAt(age);
      const image = this.carImages[3];
      if (car && image && visible(car.x - CAR_WIDTH / 2, car.y - CAR_TIRE_Y - 15, CAR_WIDTH, CAR_HEIGHT + 15)) {
        this.depth.put(Math.round(car.y), 'vehicle', { layer: 'mail', paint: () => paintReleaseCar(ctx, image, car, CAR_TIRE_Y) });
      }
    }
    this.headStamps.begin();
    this.depth.paint(command => {
      switch (command.layer) {
        case 'furniture':
        case 'foreground':
          this.drawFurniture(command.fixture, command.area, command.scale, command.layer === 'foreground', now, decoration);
          return;
        case 'person': this.drawCharacter(command.actor, now); return;
        case 'pet': paintOfficePet(ctx, this.art, command.pet, now); return;
        case 'street': this.drawProp(command.prop, command.alpha, now); return;
        case 'vehicle': this.drawCar(command.car); return;
        case 'mail': command.paint(); return;
      }
    });
    paintOfficeDotPass(ctx, this.sim.dot.pass, now);
    paintOfficeRallies(ctx, this.sim.social.gatherings, id => this.sim.chars.get(id), now);
    this.advanceAtmosphere(now, dt);
    this.paintParticles(this.particles, view, now);
    this.drawLighting(now, view);
    this.night = this.lighting.night;
    if (mailboxVisible && mail?.unreadAt != null) paintReleaseMailAlert(ctx, Math.max(0, now - mail.unreadAt));

    // Before the status glyphs, paint the sources that can still be read through the night tint.
    for (const { area, light } of litSeasonalRooms(this.theme, roomsOnScreen, now)) {
      drawSeasonalLights(ctx, this.theme, area.layout, light, area.seasonalWall, this.night);
    }
    const reviewDoor = this.areas.get(REVIEW_ID)?.layout.door;
    if (reviewDoor) {
      const x = reviewDoor.x * TILE - 6;
      const y = reviewDoor.y * TILE + 2;
      if (visible(x, y, 7, 5)) {
        ctx.fillStyle = '#273940';
        ctx.fillRect(x, y, 7, 5);
        ctx.fillStyle = this.reviewPending ? '#ffc36f' : '#68817c';
        ctx.fillRect(x + 1, y + 1, 5, 3);
        if (this.reviewPending) {
          ctx.fillStyle = '#fff0bd';
          ctx.fillRect(x + 2, y + 1, 3, 1);
        }
      }
    }
    if (this.night > SIGN_LIGHT_ONSET && visible(
      ENTRANCE_SIGN.x - ENTRANCE_SIGN.width / 2,
      ENTRANCE_SIGN.y - ENTRANCE_SIGN.anchorY,
      ENTRANCE_SIGN.width,
      ENTRANCE_SIGN.height + 4,
    )) {
      const lights = this.entranceSignLights.update(this.night, dt * 1000, !document.hidden);
      drawEntranceSignLights(ctx, lights);
    } else {
      this.entranceSignLights.reset();
    }
    this.roomFx.drawLights(ctx, this.heads);
    this.paintParticles(this.reactions, view, now);
    this.drawInactivity(now);

    this.headStamps.paint(ctx, this.art);
  }

  /** Room weather receives ambient tint. Actor feedback stays legible above it. */
  private advanceAtmosphere(now: number, dt: number): void {
    publishOfficeEffects(this.sim.effects, this.heads, this.reactions, now);
    this.roomFx.emit(this.particles, dt);
    this.reactions.update(dt);
    this.particles.update(dt);
  }

  private paintParticles(layer: OfficeParticles, { x0, y0, x1, y1 }: OfficeFrameView, now: number): void {
    layer.draw(this.ctx, x0, y0, x1, y1, now);
  }

  private headOf(ch: Character): HeadInfo {
    const existing = this.heads.get(ch.id);
    if (existing) return existing;
    const placeholder: HeadInfo = { x: 0, y: 0, feetY: 0, visible: false, bx: 0, by: 0, bw: 0, bh: 0, depth: 0 };
    this.heads.set(ch.id, placeholder);
    return placeholder;
  }

  /** Removes entries from characters that have already left. */
  pruneHeads(): void {
    for (const id of this.heads.keys()) if (!this.sim.person(id)) this.heads.delete(id);
  }

  roomInSlot(slot: number): RoomState | undefined {
    return this.projectRooms.at(slot);
  }

  private patioVisibility(slot: number, now: number): number {
    const room = this.roomInSlot(slot);
    return patioOpacity(room?.phase, room?.progress(now));
  }

  // ==References====External links==

  private drawFloor(area: AreaVis, frame: BuildAnim): void {
    const { floor, px: { x, y }, layout: { rect } } = area;
    const coverage = frame.floor;
    if (coverage >= 1) return this.ctx.drawImage(floor, x, y);
    for (let row = 0; row < rect.h; row++) {
      const tiles = floorRun(rect.w, rect.h, row, coverage);
      if (tiles === 0) break;
      const width = TILE * tiles;
      const top = row * TILE;
      this.ctx.drawImage(floor, 0, top, width, TILE, x, y + top, width, TILE);
    }
  }

  private drawWalls(vis: AreaVis, anim: BuildAnim, now: number, hour: number, decoration: SeasonalFrame): void {
    if (!(anim.walls > 0)) return;
    const { ctx } = this;
    const { px, sign, seasonalWall } = vis;
    const yOffset = Math.round(10 * (1 - anim.walls));
    this.paintWallStage(anim.walls, () => {
      ctx.drawImage(vis.walls, px.x, px.y - WALL_MARGIN + yOffset);
      for (const mounting of vis.wallItems) this.officeWall.paint(vis, mounting, now, hour, yOffset);
      if (seasonalWall) drawSeasonalDecoration(ctx, seasonalWall.kind, seasonalWall.x, seasonalWall.y + yOffset, decoration);
    });
    if (!sign || anim.sign <= 0) return;
    this.paintWallStage(anim.sign, () => paintOfficePlaque(ctx, this.art, vis, Math.round((anim.sign - 1) * 18)));
  }

  private paintWallStage(alpha: number, paint: () => void): void {
    if (alpha < 1) this.ctx.globalAlpha = alpha;
    paint();
    this.ctx.globalAlpha = 1;
  }

  private drawReviewSurface(x: number, y: number, width: number, height: number): void {
    const review = this.sim.social.reviewScreen();
    const id = review?.delivery.id;
    if (id !== this.reviewPictureDelivery) {
      this.reviewPictures.clear();
      this.reviewPictureDelivery = id;
      for (const url of new Set(review?.delivery.images)) {
        if (!url) continue;
        const image = new Image();
        image.src = url;
        this.reviewPictures.set(url, image);
      }
    }
    if (!review) return;
    const { ctx } = this;
    ctx.fillStyle = '#2c2c2c';
    ctx.fillRect(x, y, width, height);
    ctx.fillStyle = '#a4a4a4';
    ctx.fillRect(x + 1, y + 1, width - 2, 1);
    const url = review.delivery.images[review.version];
    const image = url && this.reviewPictures.get(url);
    if (image && image.complete && image.naturalWidth) {
      const scale = Math.min((width - 4) / image.naturalWidth, (height - 4) / image.naturalHeight);
      const w = Math.max(1, Math.round(image.naturalWidth * scale));
      const h = Math.max(1, Math.round(image.naturalHeight * scale));
      ctx.drawImage(image, x + Math.round((width - w) / 2), y + Math.round((height - h) / 2), w, h);
      return;
    }
    const left = x + Math.round(width / 2) - 13;
    ctx.fillStyle = '#d0d0d0';
    ctx.fillRect(left, y + 4, 26, height - 7);
    ctx.fillStyle = review.version ? '#727272' : '#626262';
    ctx.fillRect(left + 3, y + 6, 20, 3);
    ctx.fillRect(left + 3, y + 11, review.version ? 16 : 12, 1);
  }

  /** Rectangle (world px) of the text area of the plate of an area, if any. */
  signRect(vis: AreaVis): { x: number; y: number; w: number; h: number } | null {
    return officePlaqueTextRect(this.art, vis);
  }

  whiteboardFrameRect(areaId: string): { x: number; y: number; w: number; h: number } | null {
    return officeBoardFrame(this.art, this.areas.get(areaId));
  }

  private intelligenceCube: CubeTransition = { from: 0, to: 0, start: 0, duration: 0 };
  private readonly intelligenceTable = new IntelligenceTableArt();

  setIntelligenceCube(open: boolean, duration: number): void {
    const now = performance.now();
    this.intelligenceCube = {
      from: intelligenceCubeStrength(this.intelligenceCube, now), to: +open, start: now, duration,
    };
  }

  meetingTableTerminalRect(areaId: string): Rect | null {
    const table = this.areas.get(areaId)?.furniture.find(item => item.kind === 'meeting_table');
    const sprite = table && this.tableSprites(table)?.base;
    const rect = sprite?.rects?.terminal;
    if (!table || !sprite || !rect) return null;
    const origin = officeFixtureOrigin(table, sprite);
    return { ...rect, x: origin.x + rect.x, y: origin.y + rect.y };
  }

  private readonly signs = new OfficeSignContrast();

  private tableSprites(fixture: FurnVis, phase = 0) {
    if (fixture.kind !== 'meeting_table' || fixture.variant !== 'intelligence') return furnitureSprites(this.art, fixture, phase);
    this.intelligenceTable.sync(this.sim.intelligence.laptops());
    return this.intelligenceTable.frame(phase);
  }

  signIsDark(vis: AreaVis): boolean {
    const art = vis.sign && wallSprites(this.art, 'sign', vis.sign.variant, 0, vis.sign.seed)?.base;
    return art ? this.signs.dark(art.canvas, art.rects?.sign) : false;
  }

  private drawFurniture(f: FurnVis, area: AreaVis, scale: number, front: boolean, now: number, decoration: SeasonalFrame): void {
    const { ctx } = this;
    const state = f.kind === 'meeting_table' && f.variant === 'intelligence'
      ? intelligenceCubeState(this.intelligenceCube, performance.now(), this.lighting.night > .5)
      : fixtureFrame(f.kind, f.id, now, this.sim);
    const fs = this.tableSprites(f, state);
    if (!fs) return;
    const s = front ? fs.front : fs.base;
    if (!s) return;
    withOfficeFixture(ctx, f, s, scale, (x, y) => {
      const decorated = !front && f.seasonal && drawSeasonalDecoration(ctx, f.seasonal, f.ax, f.ay, decoration);
      if (!decorated) ctx.drawImage(s.canvas, x, y);
      if (!front) this.paintFixtureFace(f, area, s.rects?.screen, x, y, state, now);
    });
  }

  private paintFixtureFace(f: FurnVis, area: AreaVis, screen: Rect | undefined, x: number, y: number, state: number, now: number): void {
    const paint = (rect: Rect, mode: ScreenMode, seed: number) => {
      const bounds = { x: x + rect.x, y: y + rect.y, w: rect.w, h: rect.h };
      this.safe(() => this.art.drawScreen(this.ctx, bounds, mode, now, seed));
    };
    const stations = f.screens?.length
      ? f.screens
      : f.kind === 'desk' && screen ? [{ rect: screen, spot: f.seatSpot }] : undefined;
    if (stations) {
      for (const station of stations) paint(station.rect, this.deskScreen(f, area, station.spot), f.seed);
      return;
    }
    switch (f.kind) {
      case 'meeting_table':
        if (screen) paint(screen, 'chat', f.seed);
        break;
      case 'coffee_machine':
        if (state === 1) paintOfficeSteam(this.ctx, f.ax, y + 2, now, f.seed);
        break;
      case 'arcade': {
        if (!screen) break;
        const match = this.sim.social.arcadeSeed();
        if (match !== null) paint(screen, 'game', match);
        break;
      }
    }
  }

  /** Monitor screen: follows the activity of those who sit there. */
  deskScreen(f: FurnVis, area: AreaVis, spot = f.seatSpot): ScreenMode {
    const owner = spot && this.sim.spots.ownerOf(spot);
    return monitorMode(area.room?.light(this.sim.now) ?? 1, spot,
      owner ? this.sim.chars.get(owner) : undefined, screenModeFor);
  }

  private drawCharacter(actor: Character, now: number): void {
    const x = Math.round(actor.x + actor.offX);
    const y = Math.round(actor.y + actor.offY);
    const context = this.ctx;
    context.globalAlpha = actor.alpha;
    if (!actor.seated) {
      const shadow = shadowSprite();
      context.drawImage(shadow.canvas, x - shadow.ax, y - shadow.ay);
    }

    const head = this.headOf(actor);
    head.x = x;
    head.feetY = y;
    head.depth = actor.depth();
    head.visible = true;
    const sprite = this.characterImage(actor);
    if (sprite) {
      const left = x - sprite.ax;
      const top = y - sprite.ay;
      const opaque = opaqueBounds(sprite.canvas);
      head.bx = left + opaque.x;
      head.by = top + opaque.y;
      head.bw = opaque.w;
      head.bh = opaque.h;
      context.drawImage(sprite.canvas, left, top);
    } else {
      head.bx = x - 7;
      head.by = y - 26;
      head.bw = 14;
      head.bh = 26;
    }
    head.y = head.by;
    context.globalAlpha = 1;

    const pending = actor.mode === 'shell' && actor.shellSince > 0 && !actor.leaving;
    this.queueCharacterStatus(actor, head, now, pending);
    if (sprite && pending && actor.pose === 'wait' && actor.held === 'popcorn') {
      emitOfficePopcorn(actor, x, y, now, (kernelX, kernelY) => this.particles.popcorn(kernelX, kernelY));
    }
  }

  private characterImage(actor: Character): Sprite | undefined {
    const request = this.req;
    const officePlayer = actor === this.sim.visitor || this.sim.isRemoteVisitor(actor);
    request.appearance = actor.appearance;
    request.dir = actor.dir;
    request.pose = actor.pose;
    request.held = actor.held;
    request.seated = actor.seated;
    const receptionDot = actor === this.sim.dot.actor;
    request.variant = receptionDot && this.sim.dot.usesSalazar ? 'salazar' : undefined;
    request.dotAvatar = receptionDot ? this.sim.dot.avatar : undefined;
    request.costume = officePlayer || receptionDot ? undefined : seasonalCostume(this.theme, actor.info.seed);
    // An idle participant gestures without reserving the agent or altering its work plan.
    const pet = this.sim.pets.guestOf(actor.id);
    if (pet) {
      request.dir = facing(actor.x, actor.y, pet.x, pet.y);
      if (pet.action === 'food' || pet.action === 'belly') request.pose = 'use';
    }
    const frames = request.pose === 'wait' || request.held === 'popcorn' ? 2 : 1;
    for (let attempt = 0; attempt < frames; attempt++) {
      try {
        const sprite = this.charSprite(request, pet ? this.sim.now - pet.since : actor.animT);
        if (sprite) return sprite;
      } catch {
        // A missing frame must not remove the actor's status or selection target.
      }
      if (request.pose === 'wait') request.pose = 'sit';
      request.held = 'none';
    }
  }

  private queueCharacterStatus(actor: Character, head: HeadInfo, now: number, pending: boolean): void {
    const permission = actor.info.permission;
    const waiting = actor.mode === 'wait';
    const isQuestion = waiting && isOfficeQuestion(actor);
    const routine = waiting ? (isQuestion ? 'question' : 'alert') : actor.icon;
    const timer = pending && (routine === null || routine === 'zzz');
    const at = timer ? actor.shellEnteredAt
      : isQuestion ? permission?.createdAt ?? actor.info.statusSince
      : actor.iconAt;
    const elapsed = Math.max(0, now - at);
    const icon = timer ? hourglassIcon(elapsed) : routine;
    const drift = Math.round(Math.sin(now / 500) * 1.5);
    if (icon && !(this.externalHeadSignals && (waiting || timer))) {
      const effect = icon === 'zzz' ? drift : icon === 'alert' ? Math.round(4 * Math.abs(Math.sin(now / 180)))
        : Math.round(4 * Math.max(0, 1 - elapsed / 250));
      this.pushIcon(head.x, head.y - 2 - (icon === 'storm' ? STORM_LIFT : 0), icon,
        isBitBuddiesProcessIcon(icon) ? 0 : effect, actor.alpha, timer ? actor.shellCount : 0, elapsed);
    }
    if (pending && actor.shellStage === 'nap' && actor.pose === 'sleep') {
      this.pushIcon(head.x + 10, head.y - 13, 'zzz', drift, actor.alpha, 0, actor.animT);
    }
  }

  private pushIcon(x: number, y: number, name: IconName, bounce: number, alpha: number, badge: number, elapsed = 0): void {
    this.headStamps.add(x, y, name, bounce, alpha, badge, elapsed);
  }

  /** Sprite of the character in the animation frame (tolera art without pose: invalid frame count or duration). */
  private charSprite(req: CharacterFrameRequest, animT: number, art = this.art): Sprite {
    return sampleOfficePose(art, req, animT);
  }

  private drawInactivity(now: number): void {
    let rows: OfficeHeadRows | undefined;
    for (const actor of this.sim.chars.values()) {
      if (!(actor.shellSince && actor.mode === 'shell' && actor.seated && !actor.leaving && actor.atSpot === actor.homeSpot)) continue;
      const head = this.heads.get(actor.id);
      if (!head?.visible) continue;
      const age = now - actor.shellSince;
      const scale = cobwebScale(age);
      if (!scale) continue;

      rows ??= new OfficeHeadRows(this.heads.values());
      const neighbors = rows.neighbors(head);
      const side = markerSide(actor.info.seed, neighbors);
      const art = this.art.iconSprite('cobweb', age - SHELL_COBWEB_MS).canvas;
      this.ctx.globalAlpha = actor.alpha * (1 - .27 * this.night);
      this.paintInactivityMarker(art, head, side, scale, side < 0 ? neighbors.left : neighbors.right);
      if (actor.shellStage === 'nap') {
        this.paintInactivityMarker(art, head, side < 0 ? 1 : -1, 1, side < 0 ? neighbors.right : neighbors.left);
      }
    }
    this.ctx.globalAlpha = 1;
  }

  private paintInactivityMarker(
    image: Sprite['canvas'], head: HeadInfo, side: Side, scale: number, crowded: boolean,
  ): void {
    const { ctx } = this;
    const rect = markerRect(head, side, image, scale, crowded);
    if (!rect.mirrored) {
      ctx.drawImage(image, rect.x, rect.y, rect.width, rect.height);
      return;
    }
    ctx.save();
    ctx.transform(-1, 0, 0, 1, rect.x + rect.width, rect.y);
    ctx.drawImage(image, 0, 0, rect.width, rect.height);
    ctx.restore();
  }

  private req: CharacterFrameRequest = {
    appearance: undefined as unknown as CharacterFrameRequest['appearance'],
    dir: 'down',
    pose: 'stand',
    frame: 0,
    held: 'none',
    seated: false,
  };

  private drawProp(prop: ExteriorProp, alpha: number, now: number): void {
    const s = propSprite(prop, now);
    if (alpha < 1) this.ctx.globalAlpha = alpha;
    this.ctx.drawImage(s.canvas, Math.round(prop.x - s.ax), Math.round(prop.y - s.ay));
    this.ctx.globalAlpha = 1;
  }

  private drawCar(car: Car): void {
    const phase = carWheelPhase(Math.abs(car.x - car.startX));
    paintCar(this.ctx, this.carImages[car.variant], phase, car.dir,
      Math.round(car.x - CAR_WIDTH / 2), Math.round(car.y - CAR_TIRE_Y));
  }

  private updateCars(dt: number): void {
    const b = this.exterior.bounds;
    const x0 = b.x * TILE - 40;
    const x1 = (b.x + b.w) * TILE + 40;
    const lanes = this.exterior.lanes;
    const variants = this.carImages.length;
    this.officeTraffic.advance(dt, x0, x1, this.sim.building.cols * COL_W * TILE, lanes, variants);
  }

  private drawLighting(now: number, view: OfficeFrameView): void {
    this.lighting.drawAmbient(this.ctx, this, view, now, this.dt);
    this.lighting.drawRoomShadows(this.ctx, this, now);
    this.lighting.drawGlows(this.ctx, this, view, now);
  }

  private safe(fn: () => void): void {
    try {
      fn();
    } catch {
      // incomplete art (stub) cannot overthrow the world
    }
  }


}
