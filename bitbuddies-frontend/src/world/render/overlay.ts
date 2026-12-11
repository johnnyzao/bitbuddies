// Passed in DE TELA SPACE (clear text in device resolution): Name tags with the
// account, activity balloons, names of the rooms, texts of the plates and highlight of the selection.
//
// Organization: everything that floats (plates, pills, balloons, labels) disputes space on the screen.
// The items are POSICIONADOS in descending order of priority (who arrives later deviates, turns
// only the icon or is discarded) and DESENHADOS in ascending order (the most important is on top).
import { drawCoinReward, coinRewardBounds, coinRewardScale } from '../../art/coin-reward';
import type { WorldOptions } from '../api';
import type { Camera } from '../camera';
import type { Character } from '../sim/character';
import { DOT_RESIDENT_ID } from '../sim/office-dot';
import { petNames } from '../sim/office-pet-clips';
import { STORM_LIFT } from '../sim/shell';
import type { Sim } from '../sim/sim';
import { SHORT_LABEL_FONT, TITLE_FONT } from '../typography';
import { AGENT_BIT_SLOT, LABEL_ICE, LABEL_INK, LABEL_PALE, drawAgentLabelBits } from './agent-label-bits';
import { drawFxBanner } from './github-fx';
import { paintDotMark } from './dot-mark';
import { drawEngineMark } from '../../art/engine-mark';
import { paintOfficeAccountDot } from './office-account-marks';
import { OfficeActorMarks, type OfficeActorBubble as Bubble } from './office-actor-marks';
import { OfficeInk } from './office-callout-layout';
import {
  NAMEPLATE_FONT as LABEL_FONT, NAMEPLATE_IDLE_FILL, NAMEPLATE_IDLE_TEXT, OfficeNameplates,
  NAMEPLATE_DOT_SLOT, NAMEPLATE_ENGINE_SIZE, NAMEPLATE_ENGINE_SLOT, PLATE_MARK_FONT,
  hitWidth, showDefaultNameplates, type OfficeNameplate as Label,
} from './office-nameplates';
import { OfficeHeadSignals } from './office-head-signals';
import { paintOfficeChatMark } from './office-chat-mark';
import { paintOfficeCoinLosses } from './office-coin-loss';
import { officeRibbonSites, paintOfficeRoomFocus } from './office-overlay-signals';
import { OfficeRoomCaptions } from './office-room-captions';
import { OfficeRoomLandmarks, type RoomBadgePosition } from './office-room-landmarks';
import { OverlayOccupancy } from './overlay-occupancy';
import type { Renderer } from './renderer';
import type { WorkTransferPosition } from './work-transfer-marker-layout';

const UI_FONT = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif';
const BUBBLE_FONT = `15px ${SHORT_LABEL_FONT}`;
const FLOAT_FONT = `800 12px ${UI_FONT}`;
const BADGE_FONT = PLATE_MARK_FONT;
const ROOM_FONT = `600 13px ${TITLE_FONT}`;
const CORE_FONT = `600 12px ${TITLE_FONT}`;
const CORE_FONT_SMALL = `600 10px ${TITLE_FONT}`;
const signFont = (size: number) => `600 ${size}px ${TITLE_FONT}`;

/** Height (world px) occupied by the icons on the head: balloons and labels go up to not cover them. */
export function headIconLift(ch: Pick<Character, 'mode' | 'icon'>): number {
  if (ch.icon === 'storm') return 18 + STORM_LIFT;
  if (ch.mode === 'shell') return 18;
  return ch.mode === 'wait' || ch.icon ? 13 : 0;
}

export class Overlay {
  private readonly localInk: OfficeInk;
  private readonly names: OfficeNameplates;
  private readonly actorMarks: OfficeActorMarks;
  private readonly headSignals: OfficeHeadSignals;
  private readonly landmarks: OfficeRoomLandmarks;
  private readonly freeNameplateSlot = (x: number, y: number, w: number, h: number) =>
    y >= 0 && y + h <= this.camera.viewH && !this.placed.covers(x, y, w, h);
  private readonly placed = new OverlayOccupancy();
  /** Transformation world -> screen (px CSS ) of the current frame. */
  private k = 1;
  private ox = 0;
  private oy = 0;
  private zoom = 1;
  private transferCandidates?: ReadonlyMap<string, number>;
  private transferPositions: readonly WorkTransferPosition[] = [];

  constructor(
    private readonly ctx: CanvasRenderingContext2D,
    private readonly sim: Sim,
    private readonly renderer: Renderer,
    private readonly camera: Camera,
  ) {
    this.localInk = new OfficeInk((font, value) => {
      this.ctx.font = font;
      return this.ctx.measureText(value).width;
    });
    this.names = new OfficeNameplates(this.localInk, {
      account: id => sim.accounts.get(id),
    });
    this.headSignals = new OfficeHeadSignals(ctx, this.localInk, this.placed, BUBBLE_FONT);
    renderer.externalHeadSignals = true;
    this.actorMarks = new OfficeActorMarks(this.names, {
      prepareSignals: badges => {
        this.headSignals.prepare(badges, badge => this.signalLift(badge));
        if (this.transferCandidates?.size) {
          const { top, right, bottom, left } = camera.insets;
          this.transferPositions = this.headSignals.prepareTransfers(this.transferCandidates, renderer.heads, {
            x: left, y: top, w: camera.viewW - left - right, h: camera.viewH - top - bottom,
          });
        }
      },
      reserveBubble: badge => this.headSignals.reserve(badge),
      reservePlate: badge => this.placeLabel(badge),
      drawBubble: badge => this.headSignals.paintCaption(badge),
      drawPlate: (badge, age) => this.drawLabel(badge, age),
    });
    const occupy = (x: number, y: number, w: number, h: number) => this.place(x, y, w, h);
    const captions = new OfficeRoomCaptions(ctx, this.localInk, {
      room: ROOM_FONT, core: CORE_FONT, smallCore: CORE_FONT_SMALL, counter: LABEL_FONT, sign: signFont,
    }, id => sim.accounts.get(id), (x, y, radius, lamp) => paintOfficeAccountDot(ctx, x, y, radius, lamp), occupy);
    this.landmarks = new OfficeRoomLandmarks(captions, occupy);
  }

  /** Discard measurements (e.g. after a source has loaded). */
  resetCaches(): void {
    this.localInk.reset();
  }

  private measure(font: string, text: string): number {
    return this.localInk.width(font, text);
  }

  /** Cut text with reticence to fit in `maxW` px. */
  private fit(font: string, text: string, maxW: number): string {
    return this.localInk.span(font, text, maxW);
  }

  /** x/y screen (px CSS ) from a point of the world, by the transformation of the frame. */
  private sx(wx: number): number {
    return wx * this.k + this.ox;
  }

  private sy(wy: number): number {
    return wy * this.k + this.oy;
  }

  private place(x: number, y: number, w: number, h: number): void {
    this.placed.add(x, y, w, h);
  }

  /** Match the visible part of the topmost label, not its reserved bit slot. */
  hitAgentLabel(x: number, y: number): string | null {
    return this.actorMarks.hit(x, y);
  }

  hitAgentNotice(x: number, y: number): string | null {
    return this.headSignals.hit(x, y);
  }

  draw(now: number, opts: WorldOptions, sel: { agent: string | null; room: string | null; hover: string | null },
    transfers?: ReadonlyMap<string, number>,
    badges?: { visible: ReadonlySet<string>; place(position: RoomBadgePosition): void }): readonly WorkTransferPosition[] {
    const { ctx, camera } = this;
    const dpr = camera.dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.textBaseline = 'middle';
    this.placed.clear();
    const t = camera.transform();
    this.k = t.scale / dpr;
    this.ox = t.ox / dpr;
    this.oy = t.oy / dpr;
    const zoom = (this.zoom = camera.zoom);

    const room = sel.room ? this.sim.rooms.get(sel.room) : undefined;
    if (room?.present) paintOfficeRoomFocus(ctx, room, now, x => this.sx(x), y => this.sy(y));

    // plates and pills first: are fixed and large; balloons and labels deviate from them
    this.landmarks.render({
      areas: this.renderer.areas.values(),
      signRect: area => this.renderer.signRect(area),
      signIsDark: area => this.renderer.signIsDark(area),
      occupants: () => this.sim.chars.values(),
    }, {
      now, zoom, scale: this.k, originX: this.ox, originY: this.oy,
      width: camera.viewW, height: camera.viewH, insetTop: camera.insets.top,
      insetLeft: camera.insets.left, insetRight: camera.insets.right, insetBottom: camera.insets.bottom,
    }, badges);
    this.drawFxBanners(now, zoom);
    this.drawCoinGains(now);
    this.headSignals.begin({ time: now, zoom, dark: this.renderer.night > .5,
      width: camera.viewW, height: camera.viewH, x: x => this.sx(x), y: y => this.sy(y) }, this.renderer.heads.values());

    this.transferCandidates = transfers;
    this.transferPositions = [];
    this.actorMarks.render(this.sim.people(), this.renderer.heads, {
      time: now, zoom, selected: sel.agent, hovered: sel.hover, visitor: this.sim.visitor,
      showNames: opts.showNames, bubbleMode: opts.bubbles, scale: this.k, originX: this.ox, originY: this.oy,
      width: camera.viewW, height: camera.viewH,
    });
    if (showDefaultNameplates(opts.showNames, zoom)) this.drawPetNames();
    this.drawChats(now);
    const notices = this.sim.social.floaters;
    if (notices.length) {
      paintOfficeCoinLosses(ctx, notices, this.renderer.heads, { zoom, x: x => this.sx(x), y: y => this.sy(y) }, now, FLOAT_FONT);
    }
    this.headSignals.commitIcons();
    ctx.textBaseline = 'alphabetic';
    return this.transferPositions;
  }

  // "==References====External links==

  /** Height of icons on the head, counting the balloon "!" of whom saw the CI fail ( render/github-fx.ts ). */
  private signalLift(badge: Bubble): number {
    const { ch } = badge;
    const routine = ch.mode !== 'wait' && ch.icon && !(badge.tone === 'shell' && ch.icon === 'zzz');
    const ci = this.sim.roomFx.active.size && this.sim.roomFx.alarmOwner(ch.id, this.sim.now);
    return Math.max(routine ? headIconLift({ icon: ch.icon, mode: 'idle' }) : 0, ci ? 13 : 0) * this.zoom;
  }

  /** Range of festa/alarme (events of GitHub ) at the top of the floor of each room with effect. */
  private drawFxBanners(now: number, zoom: number): void {
    const active = this.sim.roomFx.active;
    if (!active.size) return;
    const view = { width: this.camera.viewW, height: this.camera.viewH, zoom };
    const sites = officeRibbonSites(active.values(), this.sim.rooms, now, view, x => this.sx(x), y => this.sy(y));
    for (const { effect, center, top, maxWidth } of sites) {
      const reserved = drawFxBanner(this.ctx, effect, center, top, maxWidth, now,
        (font, text, span) => this.fit(font, text, span), (font, text) => this.measure(font, text));
      if (reserved) this.place(reserved.x, reserved.y, reserved.w, reserved.h);
    }
  }

  // "==References====External links==

  /** Mini-balloons of conversations (only emoji). */
  private drawChats(now: number): void {
    for (const ch of this.sim.chars.values()) {
      if (!ch.chatEmoji || now > ch.chatUntil || this.headSignals.hasSpeech(ch.id)) continue;
      const head = this.renderer.heads.get(ch.id);
      if (!head?.visible) continue;
      paintOfficeChatMark(this.ctx, {
        symbol: ch.chatEmoji, until: ch.chatUntil, left: ch.dir === 'left',
        headX: this.sx(head.x), headY: this.sy(head.y),
      }, now, `14px ${UI_FONT}`);
    }
  }

  /** Reserve space for the paper and coin animation before placing labels. */
  private drawCoinGains(now: number): void {
    const fl = this.sim.social.floaters;
    if (!fl.length) return;
    const { ctx } = this;
    ctx.save();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = 'rgba(20,24,36,0.85)';
    const scale = coinRewardScale(this.zoom);
    const slots = new Map<string, number>();
    for (const f of fl) {
      if (!(f.delta > 0)) continue;
      const head = this.renderer.heads.get(f.charId);
      if (!head || !head.visible || now < f.at) continue;
      const elapsed = now - f.at;
      const slot = slots.get(f.charId) ?? 0;
      slots.set(f.charId, slot + 1);
      const { left, right, above, below } = coinRewardBounds(f.text, scale);
      const x = Math.max(left, Math.min(this.camera.viewW - right, this.sx(head.x)));
      const y = Math.max(above, this.sy(head.y) - 9 * scale - slot * (above + below));
      this.place(x - left, y - above, left + right, above + below);
      drawCoinReward(ctx, Math.round(x), Math.round(y), scale, f.text, elapsed);
    }
    ctx.restore();
  }

  // =================================================================== etiquetas

  private placeLabel(label: Label): boolean {
    const { head } = label;
    if (!this.names.place(label, this.sx(head.x), this.sy(head.feetY), this.camera.viewW, this.freeNameplateSlot)) return false;
    this.place(label.x, label.y, hitWidth(label), label.h);
    return true;
  }

  private drawPetNames(): void {
    for (const pet of this.sim.pets.all) {
      const name = petNames[pet.id];
      const frame = this.names.placePet(name, this.sx(Math.round(pet.x)), this.sy(Math.round(pet.y)),
        this.camera.viewW, this.freeNameplateSlot);
      if (!frame) continue;
      const { x, y, w, h } = frame;
      this.place(x, y, w, h);
      this.paintNameplate(x, y, w, h, NAMEPLATE_IDLE_FILL);
      this.paintNameplateName(name, x + 5, y + h / 2 + .5, NAMEPLATE_IDLE_TEXT);
    }
  }

  private paintNameplate(x: number, y: number, w: number, h: number, fill: string): void {
    const { ctx } = this;
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, h / 2);
    ctx.fill();
  }

  private paintNameplateName(name: string, x: number, y: number, color: string): void {
    const { ctx } = this;
    ctx.font = LABEL_FONT;
    ctx.fillStyle = color;
    ctx.fillText(name, x, y);
  }

  private drawLabel(label: Label, selectedAge: number): void {
    const { ctx } = this;
    const { ch, x, y, w, h, focus } = label;
    const { engine, nameWidth, role, roleWidth } = label.content;
    const selected = focus === 'selected';
    const showingBits = focus !== 'idle';
    const baseWidth = w - AGENT_BIT_SLOT;
    const middle = y + h / 2;
    const baseline = middle + 0.5;
    const waiting = ch.mode === 'wait';
    const fill = selected ? LABEL_ICE : showingBits ? LABEL_INK : waiting ? 'rgba(120,78,0,0.92)' : NAMEPLATE_IDLE_FILL;
    const tagWidth = showingBits ? w : baseWidth;

    this.paintNameplate(x, y, tagWidth, h, fill);
    if (showingBits) {
      ctx.lineWidth = 1;
      ctx.strokeStyle = selected ? LABEL_INK : LABEL_ICE;
      ctx.stroke();
    }

    let pen = x + 4;
    if (ch.id === DOT_RESIDENT_ID) {
      paintDotMark(ctx, pen - 2, middle - 8);
      pen += NAMEPLATE_DOT_SLOT;
    } else if (engine) {
      drawEngineMark(ctx, engine, pen, middle - NAMEPLATE_ENGINE_SIZE / 2, NAMEPLATE_ENGINE_SIZE);
      pen += NAMEPLATE_ENGINE_SLOT;
    }
    this.paintNameplateName(ch.info.name, pen + 1, baseline, selected ? LABEL_INK : showingBits ? LABEL_PALE : NAMEPLATE_IDLE_TEXT);
    pen += nameWidth + 4;
    const badge = ch.appearance.lanyard ?? '#f2b33d';
    if (role) {
      this.paintTag(pen, y, roleWidth, h, role, badge, '#2a2000', 4);
    } else if (ch.info.kind === 'sub') {
      ctx.beginPath();
      ctx.arc(x + baseWidth - 3, y + 3, 2.5, 0, 2 * Math.PI);
      ctx.fillStyle = badge;
      ctx.fill();
    }
    drawAgentLabelBits(ctx, x + baseWidth + 1, y, h, focus, selectedAge);
  }

  private paintTag(x: number, y: number, width: number, height: number, text: string, background: string, foreground: string, radius: number): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.roundRect(x, y + 3, width, height - 6, radius);
    ctx.fillStyle = background;
    ctx.fill();
    ctx.font = BADGE_FONT;
    ctx.fillStyle = foreground;
    ctx.fillText(text, x + 3.5, y + (height + 1) / 2);
  }
}
