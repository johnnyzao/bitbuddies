// BitBuddies Wardrobe & Camarim (Studio 01 · At the Mirror).
// Native accessible <dialog> with interactive clickable body zones, procedural
// dressing-room backdrops, live pixel-art item grids, and 8 saved outfit slots.
import './wardrobe.css';
import {
  ACCESSORIES,
  BOTTOM_STYLES,
  FACIAL_HAIR,
  HAIR_STYLES,
  TOP_STYLES,
  type PartKey,
} from '../../../shared/appearance';
import { tr } from '../../../shared/i18n';
import type { Appearance, Dir, Pose, Sprite } from '../art/api';
import { appearanceKey } from '../art/character/appearance';
import {
  getCircuitPlayerAppearance,
  loadWardrobeSlots,
  markCircuitPlayerLocalDraft,
  saveCircuitPlayerAppearance,
  saveWardrobeSlots,
  serializeWireAppearance,
  serializeWireWardrobe,
  type WardrobeSlot,
} from '../art/character/circuit-player';
import { saveCircuitAccountAppearance } from './circuit-account';
import { editorConflict, editorOptions, fitToOptions, type EditorOptions } from '../art/character/editor-palette';
import { CHAR_H, CHAR_W, POSE_DURATION, POSE_FRAMES, renderOfficeHuman } from '../art/character/office-human-render';
import { officeSprite } from '../art/office-portraits';
import { styleLabel } from './character-model';
import { renderWardrobeStage } from './wardrobe-stage';
import {
  WARDROBE_ZONES,
  createInteractiveMirror,
  wardrobeZoneLabel,
  type InteractiveMirror,
  type WardrobeZone,
} from './wardrobe-zones';

export const OPEN_WARDROBE_EVENT = 'bitbuddies:open-wardrobe';

type WardrobeTab = 'face' | 'head' | 'torso' | 'bottom' | 'outfits';
type PieceTab = Exclude<WardrobeTab, 'outfits'>;
type ThumbCrop = 'hairStyle' | 'accessory' | 'facialHair' | 'topStyle' | 'bottomStyle' | 'full';
type WardrobeProfile = {
  id: string;
  title: string;
  read: () => Appearance;
  apply: (next: Appearance, outfits: readonly (WardrobeSlot | null)[]) => void | Promise<void>;
  outfits?: () => readonly (WardrobeSlot | null)[];
  avatar?: () => Uint8ClampedArray<ArrayBuffer> | undefined;
};

const DIR_ORDER: readonly Dir[] = ['down', 'right', 'up', 'left'];

const THUMB_CROPS: Record<ThumbCrop, { sx: number; sy: number; sw: number; sh: number; outW: number; outH: number; scale: number; dy: number }> = {
  hairStyle: { sx: 4, sy: 1, sw: 16, sh: 16, outW: 48, outH: 48, scale: 3, dy: 0 },
  accessory: { sx: 4, sy: 1, sw: 16, sh: 16, outW: 48, outH: 48, scale: 3, dy: 0 },
  facialHair: { sx: 4, sy: 3, sw: 16, sh: 16, outW: 48, outH: 48, scale: 3, dy: 0 },
  topStyle: { sx: 4, sy: 14, sw: 16, sh: 13, outW: 48, outH: 48, scale: 3, dy: 4 },
  bottomStyle: { sx: 4, sy: 20, sw: 16, sh: 14, outW: 48, outH: 48, scale: 3, dy: 3 },
  full: { sx: 0, sy: 0, sw: 24, sh: 34, outW: 48, outH: 68, scale: 2, dy: 0 },
};

function hexLuminance(hex: string): number {
  const clean = String(hex || '#000000').replace('#', '');
  if (clean.length !== 6) return 0.5;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function drawCrispSpriteCanvas(canvas: HTMLCanvasElement, sprite: Sprite, scale: number): void {
  const w = CHAR_W * scale;
  const h = CHAR_H * scale;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(sprite.canvas, 0, 0, CHAR_W, CHAR_H, 0, 0, w, h);
}

export class WardrobeModal {
  readonly el: HTMLDialogElement;
  private readonly stageCanvas: HTMLCanvasElement;
  private readonly scale1xCanvas: HTMLCanvasElement;
  private readonly scale2xCanvas: HTMLCanvasElement;
  private readonly compareBadge: HTMLSpanElement;
  private readonly compareBtn: HTMLButtonElement;
  private readonly zoomBtn: HTMLButtonElement;
  private readonly zoneTourBtn: HTMLButtonElement;
  private readonly zoneBadge: HTMLSpanElement;
  private readonly statusMount: HTMLDivElement;
  private readonly tabsMount: HTMLDivElement;
  private readonly controlsMount: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;
  private readonly toastText: HTMLSpanElement;
  private readonly dirBtns = new Map<Dir, HTMLButtonElement>();
  private readonly poseBtns = new Map<Pose, HTMLButtonElement>();
  private readonly tabBtns = new Map<WardrobeTab, HTMLButtonElement>();
  private readonly mirror: InteractiveMirror;

  private readonly spriteCache = new Map<string, Sprite>();
  private readonly thumbCache = new Map<string, string>();
  private dotAvatar?: Uint8ClampedArray<ArrayBuffer>;

  private tab: WardrobeTab = 'head';
  private colorRegionByTab: Record<PieceTab, PartKey> = {
    face: 'skin',
    head: 'hair',
    torso: 'top',
    bottom: 'bottom',
  };
  private wardrobeSlots: (WardrobeSlot | null)[] = [];
  private activeSlotIndex: number | null = 0;
  private originalAppearance: Appearance;
  private appearance: Appearance;
  private dir: Dir = 'down';
  private pose: Pose = 'stand';
  private comparing = false;
  private zoomed = false;
  private zoneTour = false;
  private zoneTourIndex = 0;
  private zoneTourTimer: ReturnType<typeof setInterval> | null = null;
  private celebrateUntil = 0;
  private savedPoseBeforeCelebrate: Pose | null = null;
  private celebratePoseTimer: ReturnType<typeof setTimeout> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private rafId: number | null = null;
  private applyingProfile = false;

  constructor(private readonly announce: (msg: string) => void = () => {}, private readonly profile?: WardrobeProfile) {
    this.originalAppearance = this.profile?.read() ?? getCircuitPlayerAppearance();
    this.appearance = { ...this.originalAppearance };
    this.wardrobeSlots = this.readSlots();
    this.activeSlotIndex = this.findMatchingSlot(this.appearance);

    this.el = document.createElement('dialog');
    this.el.id = this.profile?.id ?? 'ui-wardrobe';
    this.el.className = 'bb-wardrobe-dialog';
    this.el.setAttribute('aria-labelledby', `${this.el.id}-title`);

    const shell = document.createElement('div');
    shell.className = 'bb-wardrobe-shell';

    // -----------------------------------------------------------------------
    // Left Column: Dressing Room Mirror Stage (maximized)
    // -----------------------------------------------------------------------
    const stageCol = document.createElement('div');
    stageCol.className = 'bb-wardrobe-stage-col';

    // Interactive Body-Zone Pedestal
    const pedestal = document.createElement('div');
    pedestal.className = 'bb-wardrobe-pedestal';

    this.stageCanvas = document.createElement('canvas');
    this.stageCanvas.className = 'bb-wardrobe-stage-canvas';
    this.stageCanvas.setAttribute('aria-hidden', 'true');

    const badges = document.createElement('div');
    badges.className = 'bb-wardrobe-stage-badges';
    this.compareBadge = document.createElement('span');
    this.compareBadge.className = 'bb-wardrobe-mode-badge';
    this.compareBadge.textContent = tr("Draft");
    const hintPill = document.createElement('span');
    hintPill.className = 'bb-wardrobe-hint-pill';
    hintPill.textContent = tr("Click body zones");
    badges.append(this.compareBadge, hintPill);

    const rotGroup = document.createElement('div');
    rotGroup.className = 'bb-wardrobe-rotation';
    rotGroup.setAttribute('role', 'group');
    rotGroup.setAttribute('aria-label', tr("Rotate character"));

    const rotPrev = document.createElement('button');
    rotPrev.type = 'button';
    rotPrev.className = 'bb-wardrobe-rot-btn';
    rotPrev.textContent = '↶';
    rotPrev.title = tr("Rotate left");
    rotPrev.setAttribute('aria-label', tr("Rotate left"));
    rotPrev.addEventListener('click', () => this.rotate(-1));

    const rotNext = document.createElement('button');
    rotNext.type = 'button';
    rotNext.className = 'bb-wardrobe-rot-btn';
    rotNext.textContent = '↷';
    rotNext.title = tr("Rotate right");
    rotNext.setAttribute('aria-label', tr("Rotate right"));
    rotNext.addEventListener('click', () => this.rotate(1));
    rotGroup.append(rotPrev, rotNext);

    const mirrorAnchor = document.createElement('div');
    mirrorAnchor.className = 'bb-wardrobe-mirror-anchor';
    const mirrorHost = document.createElement('div');
    mirrorHost.setAttribute('aria-label', tr("Interactive character mirror"));
    this.zoneBadge = document.createElement('span');
    this.zoneBadge.className = 'bb-wardrobe-zone-badge';
    this.zoneBadge.setAttribute('aria-live', 'polite');
    this.zoneBadge.hidden = true;
    mirrorAnchor.append(mirrorHost, this.zoneBadge);

    this.mirror = createInteractiveMirror(mirrorHost, {
      onSelectZone: (zone) => this.handleZoneSelect(zone),
      onHoverChange: (zone, label) => {
        if (zone && label) {
          this.zoneBadge.textContent = label;
          this.zoneBadge.hidden = false;
        } else {
          this.zoneBadge.hidden = true;
        }
      },
    });

    // Bottom stage controls + 4-direction turntable
    const bottomDock = document.createElement('div');
    bottomDock.className = 'bb-wardrobe-bottom-dock';

    const sceneCtrls = document.createElement('div');
    sceneCtrls.className = 'bb-wardrobe-scene-controls';
    sceneCtrls.setAttribute('role', 'group');
    sceneCtrls.setAttribute('aria-label', tr("Mirror controls"));

    this.compareBtn = document.createElement('button');
    this.compareBtn.type = 'button';
    this.compareBtn.className = 'bb-wardrobe-ctrl-btn';
    this.compareBtn.textContent = `◧ ${tr("Compare")}`;
    this.compareBtn.addEventListener('click', () => {
      this.comparing = !this.comparing;
      this.syncStageControls();
    });

    this.zoomBtn = document.createElement('button');
    this.zoomBtn.type = 'button';
    this.zoomBtn.className = 'bb-wardrobe-ctrl-btn';
    this.zoomBtn.addEventListener('click', () => {
      this.zoomed = !this.zoomed;
      this.syncStageControls();
    });

    this.zoneTourBtn = document.createElement('button');
    this.zoneTourBtn.type = 'button';
    this.zoneTourBtn.className = 'bb-wardrobe-ctrl-btn';
    this.zoneTourBtn.addEventListener('click', () => this.toggleZoneTour());

    sceneCtrls.append(this.compareBtn, this.zoomBtn, this.zoneTourBtn);

    const turntable = document.createElement('div');
    turntable.className = 'bb-wardrobe-turntable';
    turntable.setAttribute('role', 'group');
    turntable.setAttribute('aria-label', tr("Character direction"));
    const dirs: readonly { id: Dir; label: string }[] = [
      { id: 'down', label: tr("Front") },
      { id: 'right', label: tr("Right") },
      { id: 'up', label: tr("Back") },
      { id: 'left', label: tr("Left") },
    ];
    for (const d of dirs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bb-wardrobe-dir-btn';
      btn.textContent = d.label;
      btn.addEventListener('click', () => {
        this.dir = d.id;
        this.syncDirButtons();
      });
      this.dirBtns.set(d.id, btn);
      turntable.append(btn);
    }

    bottomDock.append(sceneCtrls, turntable);
    pedestal.append(this.stageCanvas, badges, rotGroup, mirrorAnchor, bottomDock);

    // Bottom strip: Pose switcher + Real scale comparison
    const footerGrid = document.createElement('div');
    footerGrid.className = 'bb-wardrobe-footer-grid';

    const posesBox = document.createElement('div');
    posesBox.className = 'bb-wardrobe-poses-box';
    const posesLabel = document.createElement('span');
    posesLabel.className = 'bb-wardrobe-field-label';
    posesLabel.textContent = tr("Pose and motion");
    const posesMount = document.createElement('div');
    posesMount.className = 'bb-wardrobe-pose-grid';
    posesMount.setAttribute('role', 'group');
    posesMount.setAttribute('aria-label', tr("Choose pose"));

    const poses: readonly { id: Pose; label: string }[] = [
      { id: 'stand', label: tr("Idle") },
      { id: 'walk', label: tr("Walk") },
      { id: 'run', label: tr("Run") },
      { id: 'sit', label: tr("Sit") },
      { id: 'type', label: tr("Type") },
      { id: 'raise_hand', label: tr("Wave") },
      { id: 'talk', label: tr("Talk") },
      { id: 'cheer', label: tr("Celebrate") },
      { id: 'laugh', label: tr("Laugh") },
      { id: 'read', label: tr("Read") },
      { id: 'drink', label: tr("Drink") },
      { id: 'stretch', label: tr("Stretch") },
      { id: 'wait', label: tr("Wait") },
      { id: 'game', label: tr("Play") },
    ];
    for (const p of poses) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bb-wardrobe-pose-btn';
      btn.textContent = p.label;
      btn.addEventListener('click', () => {
        this.pose = p.id;
        this.syncPoseButtons();
      });
      this.poseBtns.set(p.id, btn);
      posesMount.append(btn);
    }
    posesBox.append(posesLabel, posesMount);

    const scaleBox = document.createElement('div');
    scaleBox.className = 'bb-wardrobe-scale-box';
    const scaleLabel = document.createElement('span');
    scaleLabel.className = 'bb-wardrobe-field-label';
    scaleLabel.textContent = tr("Real map scale");
    const scaleCompare = document.createElement('div');
    scaleCompare.className = 'bb-wardrobe-scale-compare';

    const sample1 = document.createElement('div');
    sample1.className = 'bb-wardrobe-scale-sample';
    this.scale1xCanvas = document.createElement('canvas');
    this.scale1xCanvas.width = CHAR_W;
    this.scale1xCanvas.height = CHAR_H;
    const label1 = document.createElement('span');
    label1.textContent = '1:1';
    sample1.append(this.scale1xCanvas, label1);

    const sample2 = document.createElement('div');
    sample2.className = 'bb-wardrobe-scale-sample';
    this.scale2xCanvas = document.createElement('canvas');
    this.scale2xCanvas.width = CHAR_W * 2;
    this.scale2xCanvas.height = CHAR_H * 2;
    const label2 = document.createElement('span');
    label2.textContent = '2×';
    sample2.append(this.scale2xCanvas, label2);

    scaleCompare.append(sample1, sample2);
    scaleBox.append(scaleLabel, scaleCompare);
    footerGrid.append(posesBox, scaleBox);

    stageCol.append(pedestal, footerGrid);

    // -----------------------------------------------------------------------
    // Right Column: Visual Wardrobe Dock
    // -----------------------------------------------------------------------
    const dock = document.createElement('aside');
    dock.className = 'bb-wardrobe-dock';
    dock.setAttribute('aria-label', tr("Wardrobe controls"));

    const dockInner = document.createElement('div');
    dockInner.className = 'bb-wardrobe-dock__inner';

    const dockTop = document.createElement('div');
    dockTop.className = 'bb-wardrobe-dock__top';

    const nameplate = document.createElement('div');
    nameplate.className = 'bb-wardrobe-nameplate';
    const plateLeft = document.createElement('div');
    plateLeft.className = 'bb-wardrobe-nameplate__left';
    const plateDot = document.createElement('span');
    plateDot.className = 'bb-wardrobe-nameplate__dot';
    plateDot.setAttribute('aria-hidden', 'true');
    const plateText = document.createElement('h2');
    plateText.id = `${this.el.id}-title`;
    plateText.className = 'bb-wardrobe-nameplate__text';
    plateText.textContent = this.profile?.title ?? tr("Wardrobe");
    plateLeft.append(plateDot, plateText);
    const plateTag = document.createElement('span');
    plateTag.className = 'bb-wardrobe-nameplate__tag';
    plateTag.textContent = tr("House 01");
    nameplate.append(plateLeft, plateTag);

    const topCloseBtn = document.createElement('button');
    topCloseBtn.type = 'button';
    topCloseBtn.className = 'bb-wardrobe-close-btn';
    topCloseBtn.textContent = '×';
    topCloseBtn.title = tr("Close");
    topCloseBtn.setAttribute('aria-label', tr("Close"));
    topCloseBtn.addEventListener('click', () => this.close());

    dockTop.append(nameplate, topCloseBtn);

    this.statusMount = document.createElement('div');
    this.statusMount.className = 'bb-wardrobe-status';

    this.tabsMount = document.createElement('div');
    this.tabsMount.className = 'bb-wardrobe-tabs';
    this.tabsMount.setAttribute('role', 'tablist');
    this.tabsMount.setAttribute('aria-label', tr("Wardrobe sections"));

    const tabs: readonly { id: WardrobeTab; label: string }[] = [
      { id: 'face', label: tr("Face") },
      { id: 'head', label: tr("Head") },
      { id: 'torso', label: tr("Top") },
      { id: 'bottom', label: tr("Bottom") },
      { id: 'outfits', label: tr("Outfits") },
    ];
    for (const t of tabs) {
      if (this.profile && !this.profile.outfits && t.id === 'outfits') continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bb-wardrobe-tab';
      btn.setAttribute('role', 'tab');
      btn.textContent = t.label;
      btn.addEventListener('click', () => {
        this.tab = t.id;
        this.syncUI();
      });
      this.tabBtns.set(t.id, btn);
      this.tabsMount.append(btn);
    }

    this.controlsMount = document.createElement('div');
    this.controlsMount.className = 'bb-wardrobe-controls';

    const actionsRow = document.createElement('div');
    actionsRow.className = 'bb-wardrobe-actions';

    const saveSlotBtn = document.createElement('button');
    saveSlotBtn.type = 'button';
    saveSlotBtn.className = 'bb-wardrobe-btn-secondary';
    saveSlotBtn.textContent = tr("Save outfit");
    saveSlotBtn.addEventListener('click', () => this.saveToSlot());

    const applyBtn = document.createElement('button');
    applyBtn.type = 'button';
    applyBtn.className = 'bb-wardrobe-btn-primary';
    applyBtn.textContent = tr("Apply look");
    applyBtn.addEventListener('click', () => this.applyLook());

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'bb-wardrobe-btn-secondary';
    closeBtn.textContent = tr("Close");
    closeBtn.addEventListener('click', () => this.close());

    if (!this.profile || this.profile.outfits) actionsRow.append(saveSlotBtn);
    actionsRow.append(applyBtn, closeBtn);

    dockInner.append(dockTop, this.statusMount, this.tabsMount, this.controlsMount, actionsRow);

    const footnote = document.createElement('footer');
    footnote.className = 'bb-wardrobe-footnote';
    const footLeft = document.createElement('span');
    footLeft.textContent = tr("Native 24×34 px grid");
    const footRight = document.createElement('span');
    footRight.textContent = tr("Integer pixel scaling");
    footnote.append(footLeft, footRight);

    dock.append(dockInner, footnote);

    // Inline toast banner inside dialog top-layer
    this.toastEl = document.createElement('div');
    this.toastEl.className = 'bb-wardrobe-toast';
    this.toastEl.setAttribute('role', 'status');
    this.toastEl.setAttribute('aria-live', 'polite');
    const toastDot = document.createElement('span');
    toastDot.className = 'bb-wardrobe-toast__dot';
    toastDot.setAttribute('aria-hidden', 'true');
    this.toastText = document.createElement('span');
    this.toastEl.append(toastDot, this.toastText);

    shell.append(stageCol, dock, this.toastEl);
    this.el.append(shell);

    this.el.addEventListener('click', (event) => {
      if (event.target === this.el) this.close();
    });
    this.el.addEventListener('close', () => this.onClosed());

    this.syncUI();
  }

  get open(): boolean {
    return this.el.open;
  }

  show(): void {
    this.originalAppearance = this.profile?.read() ?? getCircuitPlayerAppearance();
    if (this.profile) {
      this.dotAvatar = this.profile.avatar?.();
      this.spriteCache.clear();
      this.thumbCache.clear();
      for (const tab of ['face', 'head'] as const) this.tabBtns.get(tab)?.toggleAttribute('hidden', !!this.dotAvatar);
      if (this.dotAvatar && (this.tab === 'face' || this.tab === 'head')) this.tab = 'torso';
    }
    this.appearance = this.profile?.outfits ? { ...this.originalAppearance } : fitToOptions({ ...this.originalAppearance });
    this.wardrobeSlots = this.readSlots();
    this.activeSlotIndex = this.findMatchingSlot(this.appearance);
    this.comparing = false;
    this.stopZoneTour();
    this.syncUI();

    if (!this.el.open) {
      this.el.showModal();
    }
    this.startLoop();
  }

  close(): void {
    if (this.el.open) {
      this.el.close();
    }
  }

  private onClosed(): void {
    this.stopLoop();
    this.stopZoneTour();
    if (this.celebratePoseTimer) {
      clearTimeout(this.celebratePoseTimer);
      this.celebratePoseTimer = null;
    }
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.toastEl.classList.remove('is-visible');
  }

  private readSlots(): (WardrobeSlot | null)[] {
    const slots = this.profile ? this.profile.outfits?.() ?? []
      : loadWardrobeSlots([tr("Office day"), tr("Circuit stroll"), tr("Studio night")]);
    return slots.map((slot) =>
      slot ? { name: slot.name, appearance: this.profile?.outfits ? { ...slot.appearance } : fitToOptions({ ...slot.appearance }) } : null,
    );
  }

  private findMatchingSlot(appearance: Appearance): number | null {
    const target = appearanceKey(appearance);
    const idx = this.wardrobeSlots.findIndex((slot) => slot !== null && appearanceKey(slot.appearance) === target);
    return idx >= 0 ? idx : null;
  }

  private isDirty(): boolean {
    return appearanceKey(this.appearance) !== appearanceKey(this.originalAppearance);
  }

  private getSprite(appearance: Appearance, dir: Dir, pose: Pose, frame: number): Sprite {
    const periods = POSE_FRAMES[pose] || 2;
    const f = ((Math.floor(frame) % periods) + periods) % periods;
    const key = `${dir}|${pose}|${f}|${appearanceKey(appearance)}`;
    let hit = this.spriteCache.get(key);
    if (!hit) {
      hit = officeSprite(renderOfficeHuman({ appearance, dir, pose, frame: f, dotAvatar: this.dotAvatar }));
      if (this.spriteCache.size > 400) {
        const oldest = this.spriteCache.keys().next();
        if (!oldest.done) this.spriteCache.delete(oldest.value);
      }
      this.spriteCache.set(key, hit);
    }
    return hit;
  }

  private getThumbnailUrl(appearance: Appearance, cropType: ThumbCrop): string {
    const crop = THUMB_CROPS[cropType];
    const key = `${cropType}|${appearanceKey(appearance)}`;
    let url = this.thumbCache.get(key);
    if (!url) {
      const sp = this.getSprite(appearance, 'down', 'stand', 0);
      const cv = document.createElement('canvas');
      cv.width = crop.outW;
      cv.height = crop.outH;
      const ctx = cv.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(
          sp.canvas,
          crop.sx, crop.sy, crop.sw, crop.sh,
          Math.floor((crop.outW - crop.sw * crop.scale) / 2),
          crop.dy,
          crop.sw * crop.scale,
          crop.sh * crop.scale,
        );
      }
      url = cv.toDataURL();
      if (this.thumbCache.size > 360) {
        const oldest = this.thumbCache.keys().next();
        if (!oldest.done) this.thumbCache.delete(oldest.value);
      }
      this.thumbCache.set(key, url);
    }
    return url;
  }

  private setPart(key: PartKey, value: string): void {
    if (editorConflict(this.appearance, key, value)) return;
    this.appearance = fitToOptions({ ...this.appearance, [key]: value }, key);
    this.comparing = false;
    this.syncUI();
  }

  private rotate(delta: number): void {
    const idx = DIR_ORDER.indexOf(this.dir);
    this.dir = DIR_ORDER[(idx + delta + DIR_ORDER.length) % DIR_ORDER.length];
    this.syncDirButtons();
  }

  private handleZoneSelect(zone: WardrobeZone): void {
    if (this.dotAvatar && zone === 'head') return;
    this.stopZoneTour();
    if (zone === 'head') {
      this.tab = 'head';
      this.colorRegionByTab.head = 'hair';
    } else if (zone === 'torso') {
      this.tab = 'torso';
      this.colorRegionByTab.torso = 'top';
    } else if (zone === 'legs') {
      this.tab = 'bottom';
      this.colorRegionByTab.bottom = 'bottom';
    } else {
      this.tab = 'bottom';
      this.colorRegionByTab.bottom = 'shoes';
    }
    this.syncUI();
    this.showToast(tr("Selected zone: {0}", [wardrobeZoneLabel(zone)]));
  }

  private undoChanges(): void {
    if (!this.isDirty()) return;
    this.appearance = { ...this.originalAppearance };
    this.comparing = false;
    this.syncUI();
    this.showToast(tr("Changes undone."));
  }

  private randomizeAppearance(): void {
    const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)];
    const base: Appearance = { ...this.appearance };
    base.look = Math.random() > 0.5 ? 'f' : 'm';
    base.hairStyle = pick(HAIR_STYLES);
    base.topStyle = pick(TOP_STYLES);
    base.bottomStyle = pick(BOTTOM_STYLES);
    base.facialHair = Math.random() > 0.68 ? pick(FACIAL_HAIR) : 'none';

    const validAccessories = ACCESSORIES.filter((acc) => !editorConflict(base, 'accessory', acc));
    base.accessory = Math.random() > 0.35 ? pick(validAccessories) : 'none';

    const opts = editorOptions(base);
    base.skin = pick(opts.skin);
    base.hair = pick(opts.hair);
    base.eyes = pick(opts.eyes);
    base.top = pick(opts.top);
    base.topAccent = pick(opts.topAccent);
    base.bottom = pick(opts.bottom);
    base.shoes = pick(opts.shoes);
    base.accessoryColor = pick(opts.accessoryColor);

    this.appearance = fitToOptions(base);
    this.comparing = false;
    this.syncUI();
  }

  private loadSlot(index: number): void {
    const slot = this.wardrobeSlots[index];
    if (!slot) return;
    this.activeSlotIndex = index;
    this.appearance = this.profile?.outfits ? { ...slot.appearance } : fitToOptions({ ...slot.appearance });
    // Picking a saved outfit dresses the player at once, on the street and in the office.
    if (!this.profile) this.commitAppearance();
    this.syncUI();
    const message = tr("Wearing outfit {0} — {1}", [index + 1, slot.name]);
    this.showToast(message);
    this.announce(message);
  }

  private saveToSlot(index?: number): void {
    const targetIdx = typeof index === 'number'
      ? index
      : (this.activeSlotIndex !== null
        ? this.activeSlotIndex
        : Math.max(0, this.wardrobeSlots.findIndex((s) => s === null)));
    const existing = this.wardrobeSlots[targetIdx];
    const slotLabel = existing ? existing.name : tr("Outfit {0}", [targetIdx + 1]);

    this.wardrobeSlots[targetIdx] = {
      name: slotLabel,
      appearance: { ...this.appearance },
    };
    this.activeSlotIndex = targetIdx;
    this.persistLocalSlots();
    this.syncUI();
    this.showToast(tr("Saved to Outfit {0}!", [targetIdx + 1]));
  }

  private clearSlot(index: number): void {
    if (!this.wardrobeSlots[index]) return;
    this.wardrobeSlots[index] = null;
    if (this.activeSlotIndex === index) {
      this.activeSlotIndex = null;
    }
    this.persistLocalSlots();
    this.syncUI();
    this.showToast(tr("Outfit {0} cleared.", [index + 1]));
  }

  private persistLocalSlots(): void {
    if (this.profile) return;
    saveWardrobeSlots(this.wardrobeSlots);
    void saveCircuitAccountAppearance({ wardrobe: serializeWireWardrobe(this.wardrobeSlots) });
  }

  private commitAppearance(): void {
    const saved = saveCircuitPlayerAppearance(this.appearance);
    void saveCircuitAccountAppearance({
      appearance: serializeWireAppearance(saved),
      wardrobe: serializeWireWardrobe(this.wardrobeSlots),
    }).then((account) => {
      if (account?.state === 'signed_in') {
        markCircuitPlayerLocalDraft(false);
      }
    });
    this.originalAppearance = { ...saved };
    this.appearance = { ...saved };
    this.comparing = false;
  }

  private applyLook(): void {
    if (this.profile) {
      void this.applyProfile();
      return;
    }
    this.commitAppearance();
    this.celebrateUntil = performance.now() + 950;

    if (this.pose !== 'cheer') {
      this.savedPoseBeforeCelebrate = this.pose;
      this.pose = 'cheer';
      this.syncPoseButtons();
      if (this.celebratePoseTimer) clearTimeout(this.celebratePoseTimer);
      this.celebratePoseTimer = setTimeout(() => {
        if (this.savedPoseBeforeCelebrate) {
          this.pose = this.savedPoseBeforeCelebrate;
          this.savedPoseBeforeCelebrate = null;
          this.syncPoseButtons();
        }
      }, 950);
    }

    this.syncUI();
    const message = tr("Look applied!");
    this.showToast(message);
    this.announce(message);
  }

  private async applyProfile(): Promise<void> {
    if (!this.profile || this.applyingProfile) return;
    this.applyingProfile = true;
    this.el.setAttribute('aria-busy', 'true');
    try {
      await this.profile.apply({ ...this.appearance }, this.wardrobeSlots);
      this.close();
    } catch (error) {
      const message = error instanceof Error ? error.message : tr('Try again');
      this.showToast(message);
      this.announce(message);
    } finally {
      this.el.removeAttribute('aria-busy');
      this.applyingProfile = false;
    }
  }

  private stopZoneTour(): void {
    if (this.zoneTourTimer) {
      clearInterval(this.zoneTourTimer);
      this.zoneTourTimer = null;
    }
    this.zoneTour = false;
    this.syncStageControls();
  }

  private toggleZoneTour(): void {
    if (this.zoneTour) {
      this.stopZoneTour();
      return;
    }
    this.zoneTour = true;
    this.zoneTourIndex = 0;
    this.syncStageControls();
    this.zoneTourTimer = setInterval(() => {
      this.zoneTourIndex++;
      if (this.zoneTourIndex >= WARDROBE_ZONES.length) {
        this.stopZoneTour();
      }
    }, 750);
  }

  private showToast(message: string): void {
    this.toastText.textContent = message;
    this.toastEl.classList.add('is-visible');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => {
      this.toastEl.classList.remove('is-visible');
    }, 2400);
  }

  private syncDirButtons(): void {
    for (const [id, btn] of this.dirBtns) {
      btn.setAttribute('aria-pressed', String(id === this.dir));
    }
  }

  private syncPoseButtons(): void {
    for (const [id, btn] of this.poseBtns) {
      btn.setAttribute('aria-pressed', String(id === this.pose));
    }
  }

  private syncStageControls(): void {
    this.compareBtn.setAttribute('aria-pressed', String(this.comparing));
    this.compareBadge.textContent = this.comparing ? tr("Original") : tr("Draft");
    this.compareBadge.classList.toggle('is-original', this.comparing);

    this.zoomBtn.setAttribute('aria-pressed', String(this.zoomed));
    this.zoomBtn.textContent = this.zoomed ? `− ${tr("Zoom out")}` : `+ ${tr("Zoom in")}`;

    this.zoneTourBtn.setAttribute('aria-pressed', String(this.zoneTour));
    this.zoneTourBtn.textContent = this.zoneTour ? tr("Stop tour") : tr("Tour zones");
  }

  private renderStatusBar(): void {
    const dirty = this.isDirty();
    const slotTitle = this.activeSlotIndex !== null
      ? tr("Outfit {0} · Editing", [this.activeSlotIndex + 1])
      : tr("Free look · Editing");

    this.statusMount.innerHTML = '';

    const meta = document.createElement('div');
    meta.className = 'bb-wardrobe-status__meta';
    const slotEl = document.createElement('span');
    slotEl.className = 'bb-wardrobe-status__slot';
    slotEl.textContent = slotTitle;
    const pill = document.createElement('span');
    pill.className = `bb-wardrobe-status__pill ${dirty ? 'is-dirty' : 'is-clean'}`;
    pill.textContent = dirty ? tr("Unsaved changes") : tr("Saved");
    meta.append(slotEl, pill);

    const actions = document.createElement('div');
    actions.className = 'bb-wardrobe-status__actions';
    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'bb-wardrobe-mini-btn';
    undoBtn.textContent = tr("Undo");
    undoBtn.disabled = !dirty;
    undoBtn.addEventListener('click', () => this.undoChanges());

    const randBtn = document.createElement('button');
    randBtn.type = 'button';
    randBtn.className = 'bb-wardrobe-mini-btn';
    randBtn.textContent = tr("Randomize");
    randBtn.addEventListener('click', () => this.randomizeAppearance());

    actions.append(undoBtn, randBtn);
    this.statusMount.append(meta, actions);
  }

  private renderItemGrid(title: string, partKey: PartKey, items: readonly string[], cropType: ThumbCrop): void {
    const group = document.createElement('div');
    group.className = 'bb-wardrobe-group';

    const lbl = document.createElement('span');
    lbl.className = 'bb-wardrobe-field-label';
    const currentValue = this.appearance[partKey] ?? '';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = title;
    const hintSpan = document.createElement('span');
    hintSpan.className = 'bb-wardrobe-field-hint';
    hintSpan.textContent = styleLabel(partKey, currentValue);
    lbl.append(titleSpan, hintSpan);
    group.append(lbl);

    const grid = document.createElement('div');
    grid.className = 'bb-wardrobe-item-grid';
    grid.setAttribute('role', 'group');
    grid.setAttribute('aria-label', title);

    let anyConflict = '';

    for (const id of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bb-wardrobe-item-card';
      const selected = currentValue === id;
      btn.setAttribute('aria-pressed', String(selected));

      const conflict = editorConflict(this.appearance, partKey, id);
      if (conflict) {
        btn.disabled = true;
        btn.title = conflict;
        anyConflict = conflict;
      }

      const previewApp: Appearance = conflict
        ? { ...this.appearance, [partKey]: id }
        : fitToOptions({ ...this.appearance, [partKey]: id }, partKey);
      if (partKey === 'accessory' && id !== 'none' && previewApp.accessory !== id) {
        previewApp.accessory = id as Appearance['accessory'];
      }

      const thumbWrap = document.createElement('span');
      thumbWrap.className = 'bb-wardrobe-item-card__art';

      const img = document.createElement('img');
      img.src = this.getThumbnailUrl(previewApp, cropType);
      img.width = 48;
      img.height = 48;
      img.alt = '';
      img.draggable = false;
      thumbWrap.append(img);

      if (selected) {
        const check = document.createElement('span');
        check.className = 'bb-wardrobe-item-card__check';
        check.setAttribute('aria-hidden', 'true');
        check.textContent = '✓';
        thumbWrap.append(check);
      }

      const nameEl = document.createElement('span');
      nameEl.className = 'bb-wardrobe-item-card__label';
      nameEl.textContent = styleLabel(partKey, id);

      btn.append(thumbWrap, nameEl);
      btn.addEventListener('click', () => this.setPart(partKey, id));
      grid.append(btn);
    }

    group.append(grid);

    if (anyConflict) {
      const note = document.createElement('p');
      note.className = 'bb-wardrobe-conflict';
      note.textContent = tr("Some items are unavailable — {0}", [anyConflict.toLowerCase()]);
      group.append(note);
    }

    this.controlsMount.append(group);
  }

  private renderColorSwatchTray(tabId: PieceTab, opts: EditorOptions): void {
    const regionsByTab: Record<PieceTab, readonly { key: PartKey; label: string }[]> = {
      face: [
        { key: 'skin', label: tr("Skin tone") },
        { key: 'eyes', label: tr("Eyes") },
      ],
      head: [
        { key: 'hair', label: tr("Hair color") },
        { key: 'accessoryColor', label: tr("Accessory") },
      ],
      torso: [
        { key: 'top', label: tr("Primary color") },
        { key: 'topAccent', label: tr("Accent color") },
      ],
      bottom: [
        { key: 'bottom', label: tr("Bottoms") },
        { key: 'shoes', label: tr("Footwear") },
      ],
    };

    const regions = regionsByTab[tabId];
    let activeRegionKey = this.colorRegionByTab[tabId];
    if (!regions.some((r) => r.key === activeRegionKey)) {
      activeRegionKey = regions[0].key;
    }

    const tray = document.createElement('div');
    tray.className = 'bb-wardrobe-swatch-tray';

    const header = document.createElement('div');
    header.className = 'bb-wardrobe-swatch-head';

    const title = document.createElement('span');
    title.className = 'bb-wardrobe-field-label';
    title.textContent = tr("Color palette");
    header.append(title);

    const seg = document.createElement('div');
    seg.className = 'bb-wardrobe-region-tabs';
    seg.setAttribute('role', 'group');
    seg.setAttribute('aria-label', tr("Color region"));

    for (const r of regions) {
      const rBtn = document.createElement('button');
      rBtn.type = 'button';
      rBtn.className = 'bb-wardrobe-region-tab';
      rBtn.textContent = r.label;
      rBtn.setAttribute('aria-pressed', String(r.key === activeRegionKey));
      if (r.key === 'accessoryColor' && this.appearance.accessory === 'none') {
        rBtn.title = tr("Choose an accessory first");
      }
      rBtn.addEventListener('click', () => {
        this.colorRegionByTab[tabId] = r.key;
        this.syncUI();
      });
      seg.append(rBtn);
    }
    header.append(seg);
    tray.append(header);

    const colors = opts[activeRegionKey] ?? [];
    if (activeRegionKey === 'accessoryColor' && this.appearance.accessory === 'none') {
      const emptyMsg = document.createElement('p');
      emptyMsg.className = 'bb-wardrobe-swatch-empty';
      emptyMsg.textContent = tr("Select an accessory above to pick its color.");
      tray.append(emptyMsg);
    } else {
      const grid = document.createElement('div');
      grid.className = 'bb-wardrobe-swatch-grid';
      grid.setAttribute('role', 'group');
      const regionMeta = regions.find((r) => r.key === activeRegionKey);
      grid.setAttribute('aria-label', regionMeta ? regionMeta.label : tr("Color"));

      const currentHex = this.appearance[activeRegionKey] ?? '';
      const swatches = currentHex && !colors.includes(currentHex) ? [currentHex, ...colors] : colors;

      for (const hex of swatches) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bb-wardrobe-swatch';
        btn.style.backgroundColor = hex;
        const selected = currentHex === hex;
        btn.setAttribute('aria-label', `${regionMeta ? regionMeta.label : tr("Color")}: ${hex}`);
        btn.setAttribute('aria-pressed', String(selected));
        if (selected) {
          btn.dataset.ink = hexLuminance(hex) > 0.56 ? 'dark' : 'light';
        }
        btn.addEventListener('click', () => this.setPart(activeRegionKey, hex));
        grid.append(btn);
      }

      tray.append(grid);
    }

    this.controlsMount.append(tray);
  }

  private renderOutfitsTab(): void {
    const intro = document.createElement('div');
    intro.className = 'bb-wardrobe-outfits-intro';
    const title = document.createElement('span');
    title.className = 'bb-wardrobe-field-label';
    title.textContent = tr("Saved outfits");
    const hint = document.createElement('span');
    hint.className = 'bb-wardrobe-field-hint';
    hint.textContent = tr("8 local slots");
    intro.append(title, hint);
    this.controlsMount.append(intro);

    const grid = document.createElement('div');
    grid.className = 'bb-wardrobe-outfits-grid';

    this.wardrobeSlots.forEach((slot, idx) => {
      const card = document.createElement('div');
      card.className = `bb-wardrobe-slot${slot ? ' is-occupied' : ' is-empty'}${this.activeSlotIndex === idx ? ' is-active' : ''}`;

      const head = document.createElement('div');
      head.className = 'bb-wardrobe-slot__head';
      const num = document.createElement('span');
      num.className = 'bb-wardrobe-slot__num';
      num.textContent = String(idx + 1).padStart(2, '0');
      head.append(num);

      if (this.activeSlotIndex === idx) {
        const tag = document.createElement('span');
        tag.className = 'bb-wardrobe-slot__tag';
        tag.textContent = tr("Active");
        head.append(tag);
      }

      const stage = document.createElement('button');
      stage.type = 'button';
      stage.className = 'bb-wardrobe-slot__preview';
      stage.disabled = !slot;
      stage.title = slot ? tr("Wear {0}", [slot.name]) : tr("Empty slot");

      if (slot) {
        const img = document.createElement('img');
        img.src = this.getThumbnailUrl(slot.appearance, 'full');
        img.width = 48;
        img.height = 68;
        img.alt = slot.name;
        img.draggable = false;
        stage.append(img);
        stage.addEventListener('click', () => this.loadSlot(idx));
      } else {
        const emptyIcon = document.createElement('span');
        emptyIcon.className = 'bb-wardrobe-slot__placeholder';
        emptyIcon.textContent = '+';
        stage.append(emptyIcon);
      }

      const name = document.createElement('span');
      name.className = 'bb-wardrobe-slot__name';
      name.textContent = slot ? slot.name : tr("Empty slot");

      const actions = document.createElement('div');
      actions.className = 'bb-wardrobe-slot__actions';

      if (slot) {
        const wearBtn = document.createElement('button');
        wearBtn.type = 'button';
        wearBtn.className = 'bb-wardrobe-slot-btn bb-wardrobe-slot-btn--primary';
        wearBtn.textContent = tr("Wear");
        wearBtn.addEventListener('click', () => this.loadSlot(idx));

        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'bb-wardrobe-slot-btn';
        saveBtn.textContent = tr("Save here");
        saveBtn.addEventListener('click', () => this.saveToSlot(idx));

        const clearBtn = document.createElement('button');
        clearBtn.type = 'button';
        clearBtn.className = 'bb-wardrobe-slot-btn bb-wardrobe-slot-btn--danger';
        clearBtn.textContent = tr("Clear");
        clearBtn.addEventListener('click', () => this.clearSlot(idx));

        actions.append(wearBtn, saveBtn, clearBtn);
      } else {
        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'bb-wardrobe-slot-btn bb-wardrobe-slot-btn--primary';
        saveBtn.textContent = tr("Save here");
        saveBtn.addEventListener('click', () => this.saveToSlot(idx));
        actions.append(saveBtn);
      }

      card.append(head, stage, name, actions);
      grid.append(card);
    });

    this.controlsMount.append(grid);
  }

  private renderCategoryControls(): void {
    const opts = editorOptions(this.appearance);
    this.controlsMount.innerHTML = '';

    if (this.tab === 'outfits') {
      this.renderOutfitsTab();
      return;
    }

    if (this.tab === 'face') {
      this.renderItemGrid(tr("Facial hair"), 'facialHair', FACIAL_HAIR, 'facialHair');
      this.renderColorSwatchTray('face', opts);
    } else if (this.tab === 'head') {
      this.renderItemGrid(tr("Hairstyle"), 'hairStyle', HAIR_STYLES, 'hairStyle');
      this.renderItemGrid(tr("Accessory"), 'accessory', ACCESSORIES, 'accessory');
      this.renderColorSwatchTray('head', opts);
    } else if (this.tab === 'torso') {
      this.renderItemGrid(tr("Top"), 'topStyle', TOP_STYLES, 'topStyle');
      this.renderColorSwatchTray('torso', opts);
    } else if (this.tab === 'bottom') {
      this.renderItemGrid(tr("Pants and skirts"), 'bottomStyle', BOTTOM_STYLES, 'bottomStyle');
      this.renderColorSwatchTray('bottom', opts);
    }
  }

  private syncUI(): void {
    for (const [id, btn] of this.tabBtns) {
      btn.setAttribute('aria-selected', String(id === this.tab));
    }
    this.renderStatusBar();
    this.renderCategoryControls();
    this.syncDirButtons();
    this.syncPoseButtons();
    this.syncStageControls();
  }

  private startLoop(): void {
    if (this.rafId !== null) return;
    const tick = (now: number) => {
      if (!this.el.open) {
        this.rafId = null;
        return;
      }
      const isNight = document.documentElement.dataset.theme === 'noite';
      const shownAppearance = this.comparing ? this.originalAppearance : this.appearance;
      const duration = POSE_DURATION[this.pose] || 300;
      const frame = Math.floor(now / duration);
      const activeSprite = this.getSprite(shownAppearance, this.dir, this.pose, frame);

      renderWardrobeStage(this.stageCanvas, {
        isNight,
        backdrop: 'studio',
        timeMs: now,
        celebrateUntil: this.celebrateUntil,
      });

      const compact = window.innerWidth < 680;
      const scale = this.zoomed ? (compact ? 7 : 10) : (compact ? 5 : 8);
      const forcedZone = this.zoneTour ? WARDROBE_ZONES[this.zoneTourIndex] ?? null : null;
      this.mirror.update(activeSprite.canvas, scale, forcedZone);

      drawCrispSpriteCanvas(this.scale1xCanvas, activeSprite, 1);
      drawCrispSpriteCanvas(this.scale2xCanvas, activeSprite, 2);

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }
}
