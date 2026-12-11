// Office world: connects simulation, rendering, camera and input,
// and implements the WorldApi contract consumed by UI.
import type { Dir, Rect } from '../art/api';
import {
  getCircuitPlayerAppearance, sanitizeCircuitAppearance, subscribeCircuitPlayerAppearance,
} from '../art/character/circuit-player';
import { appearanceKey } from '../art/character/appearance';
import { bitbuddiesAppearance } from '../art/character/cast';
import { hash32 } from '../../../shared/hash';
import type { IntelligenceRun } from '../../../shared/intelligence';
import { officeArt } from '../art/office-art';
import type { OfficeViewStore } from '../net/store';
import { watchOfficeDot, type OfficeDotView } from '../net/office-dot';
import { DEFAULT_WORLD_OPTIONS, seasonalThemeFor, type SocialEvent, type SoundCue, type WorldApi, type WorldOptions, type WorldPlayback } from './api';
import { loadWorldAssets } from './assets';
import { Camera } from './camera';
import { canvasPointer } from './canvas-pointer';
import type { WorldDebug } from './debug';
import { TILE } from './constants';
import { RECEPTION_ID } from './layout/core';
import { INTELLIGENCE_ID } from './layout/intelligence';
import { PLANNING_ID, REVIEW_ID } from './layout/meeting';
import { officePatioSeed } from './layout/patios';
import { attachInput, attachPlayerMovement, type Hit } from './input';
import type { OfficeSnapshot } from '../../../shared/types';
import { snapshotAtWorldTime } from './playback';
import { OfficeCameraDirector } from './office-camera-director';
import { OfficeFrameClock } from './office-frame-clock';
import { OfficeFrameLoop } from './office-frame-loop';
import { OfficeInteraction } from './office-interaction';
import { OfficeScene } from './office-scene';
import { OfficeCanvasViewport, officeHit, officeMenuRoom, officeRoomAt, putCamera, visibleOfficeHead, visibleSurface } from './office-viewport';
import { VISITOR_ID, visitorInfo } from './sim/visitor';
import { DOT_RESIDENT_ID } from './sim/office-dot';
import type { ReviewDelivery } from './social/gathering';
import { browserStorage } from './social/wallet';
import type { WorkTransferPosition } from './render/work-transfer-marker-layout';
import type { RoomBadgePosition } from './render/office-room-landmarks';
import { MAILBOX_BOUNDS, type OfficeReleaseMailFrame } from './release-mail-motion';

export * from './api';
export type { WorldDebug } from './debug';

export interface CreateWorldOptions {
  /** Receives the night level of the painted frame. */
  onDaylight?: (night: number) => void;
  trackDot?: boolean;
}

export interface OfficeSurfaceWorld {
  onPosition(listener: (rect: Rect | null) => void): void;
  /** Moves the camera so the surface lands on target. `dive` multiplies the zoom (1.32 by default). */
  approach(target: { x: number; y: number }, duration: number, dive?: number): (duration: number) => void;
}

export interface ReviewScreenWorld extends OfficeSurfaceWorld {
  setDeliveries(deliveries: readonly ReviewDelivery[]): void;
  activeDelivery(): string | undefined;
}

type OfficePlayer = { name: string; onReceptionExit(): void };

export interface OfficePlayerPosition {
  x: number;
  y: number;
  dir: Dir;
  moving: boolean;
}

export interface RemoteInteriorPeer {
  id: string;
  name?: string;
  owner?: boolean;
  position: OfficePlayerPosition;
  appearance?: unknown;
}

export function createWorld(canvas: HTMLCanvasElement, store: Pick<OfficeViewStore, 'mock' | 'snapshot'> & {
  on(event: 'snapshot', listener: (snapshot: OfficeSnapshot) => void): () => void;
}, o: CreateWorldOptions = {}): WorldApi & {
  debug: WorldDebug;
  meetingBoard: OfficeSurfaceWorld;
  planningComputer: OfficeSurfaceWorld;
  intelligenceTerminal: OfficeSurfaceWorld;
  receptionDesk: OfficeSurfaceWorld;
  releaseMailbox: Pick<OfficeSurfaceWorld, 'onPosition'> & { show(frame: OfficeReleaseMailFrame | null): void };
  reviewScreen: ReviewScreenWorld;
  trackWorkTransferMarkers(candidates: ReadonlyMap<string, number>, position: (markers: readonly WorkTransferPosition[]) => void): () => void;
  trackRoomBadges(visible: ReadonlySet<string>, position: (badges: readonly RoomBadgePosition[]) => void): () => void;
  setOfficePlayer(player: OfficePlayer | null): void;
  getOfficePlayerPosition(): OfficePlayerPosition | null;
  focusVisitor(): void;
  setRemoteVisitors(peers: readonly RemoteInteriorPeer[]): void;
} {
  let options: WorldOptions = { ...DEFAULT_WORLD_OPTIONS };
  const demoSeed = store.mock ? Number(new URLSearchParams(globalThis.location?.search).get('patioSeed')) >>> 0 : 0;
  const patioSeed = store.mock ? demoSeed : officePatioSeed(browserStorage());
  const camera = new Camera();
  const scene = new OfficeScene(canvas, camera, officeArt, () => options, patioSeed, () => { lens.moved = true; });
  let current = scene.selectTimeline(null);
  let intelligenceRun: IntelligenceRun | null = null;
  const lens = new OfficeCameraDirector(camera, () => current.sim);
  /** The replay clock replaces the live simulation clock only while replay is active. */
  let playback: WorldPlayback | null = null;
  let officePlayer: OfficePlayer | null = null;
  const clock = new OfficeFrameClock();
  const socialCbs = new Set<(e: SocialEvent) => void>();
  const soundCbs = new Set<(c: SoundCue) => void>();
  const roomMenuCbs = new Set<(roomId: string, at: { x: number; y: number }) => void>();
  /** Rendering and pointer updates pause while the canvas is covered by another scene. */
  let suspended = false;
  const surfacePositions = new Map<() => Rect | null, (rect: Rect | null) => void>();
  let workTransfer: { candidates: ReadonlyMap<string, number>; position: (markers: readonly WorkTransferPosition[]) => void } | undefined;
  let roomBadges: { visible: ReadonlySet<string>; position: (badges: readonly RoomBadgePosition[]) => void } | undefined;
  let reviewPending = false;
  let releaseMail: OfficeReleaseMailFrame | null = null;
  const abort = new AbortController();
  let dotView: OfficeDotView | null = null;
  const dotListeners = new Set<() => void>();
  if (o.trackDot && !store.mock) watchOfficeDot(view => {
    dotView = view;
    scene.dot.accept(view);
    for (const listener of dotListeners) listener();
  }, abort.signal);

  const projectSurface = (bounds: () => Rect | null, listener: (rect: Rect | null) => void) => {
    listener(suspended ? null : visibleSurface(camera, bounds()));
  };

  // ------------------------------------------------------------------ viewport size and pixel ratio

  const viewport = new OfficeCanvasViewport(canvas, camera, () => lens.bounds());
  const resize = () => viewport.refresh();

  const noticeCbs = new Set<(agentId: string) => void>();
  const pick = (sx: number, sy: number): Hit => {
    const notice = current.overlay.hitAgentNotice(sx, sy);
    const hit = notice ? { type: 'agent', id: notice, notice: true } as const
      : officeHit(camera.screenToWorld(sx, sy), camera.zoom, current.overlay.hitAgentLabel(sx, sy), current.renderer.heads, current.sim.rooms.values());
    return hit?.type === 'agent' && hit.id === DOT_RESIDENT_ID ? null : hit;
  };
  const interaction = new OfficeInteraction({
    hit: pick,
    follow: id => { camera.follow = id; },
    followEnabled: () => options.followSelected,
    focus: target => {
      if (target.type === 'agent') lens.focusAgent(target.id, { follow: options.followSelected });
      else lens.focusRoom(target.id);
    },
    exists: target => target.type === 'agent' ? current.sim.chars.has(target.id) : current.sim.rooms.has(target.id),
    cursor: id => { canvas.style.cursor = id ? 'pointer' : 'grab'; },
  });

  const followVisitor = () => {
    if (!current.sim.visitor) return;
    lens.moved = true;
    camera.follow = VISITOR_ID;
  };

  const resetPlayerMovement = attachPlayerMovement(
    () => !suspended && !playback && !!current.sim.visitor,
    intent => { current.sim.visitorIntent = intent; },
    abort.signal,
  );

  const syncOfficePlayer = () => {
    resetPlayerMovement();
    const now = Date.now();
    const appearance = getCircuitPlayerAppearance();
    const info = !officePlayer || playback ? null : visitorInfo({ name: officePlayer.name, look: appearance.look }, now, '');
    const player = current.sim.setVisitor(info, now, appearance);
    current.renderer.heads.delete(VISITOR_ID);
    if (player) lens.focusAgent(player.id, { follow: true });
    else if (camera.follow === VISITOR_ID) lens.beginManualMotion();
  };
  const offPlayerAppearance = subscribeCircuitPlayerAppearance(() => {
    if (officePlayer !== null) syncOfficePlayer();
  });

  const detachInput = attachInput(canvas, camera, {
    pick,
    click: hit => {
      if (hit?.type === 'agent' && hit.notice) {
        interaction.select({ type: 'agent', id: hit.id });
        if (!playback) for (const listener of noticeCbs) listener(hit.id);
      } else interaction.select(hit);
    },
    doubleClick: (hit) => {
      if (hit?.type === 'agent') {
        interaction.select(hit);
        lens.focusAgent(hit.id, { follow: true });
      } else if (hit?.type === 'room') lens.focusRoom(hit.id);
    },
    hover: (sx, sy, inside) => interaction.move(sx, sy, inside),
    interact: () => lens.beginManualMotion(),
    overview: () => lens.frame(false),
    zoomStep: (steps, x, y) => lens.zoomSteps(steps, x, y),
    active: () => !suspended,
  });

  // ------------------------------------------------------------------ dados

  let pendingSnapshot: OfficeSnapshot | null = null;
  const applySnapshot = (snap: OfficeSnapshot) => {
    try {
      // In the timelapse, snapshot times go to the world clock (world/playback.ts ).
      const at = playback ? clock.replayAt : Date.now();
      current.sim.applySnapshot(playback ? snapshotAtWorldTime(snap, at) : snap, at);
    } catch (err) {
      console.error('[world] Ignoring invalid snapshot', err);
    }
  };
  const onSnapshot = () => {
    const snap = store.snapshot;
    if (!snap) return;
    if (suspended) {
      pendingSnapshot = snap;
      return;
    }
    applySnapshot(snap);
  };
  const offSnapshot = store.on('snapshot', onSnapshot);
  if (store.snapshot) onSnapshot();

  void loadWorldAssets(abort.signal).then((a) => {
    if (a) scene.setAssets(a);
  });

  // cached text measurements: redo when some source finishes loading
  document.fonts?.addEventListener?.('loadingdone', () => current.overlay.resetCaches(), { signal: abort.signal });

  // -----------------------------------------------------------------

  const paint = (ts: number) => {
    const real = Date.now();
    const { realDt, dt, now } = clock.sample(ts, real, playback?.scale());
    try {
      viewport.refresh(false);
      current.sim.update(dt, now);
      if (officePlayer && current.sim.officePlayerAtReceptionExit) {
        officePlayer.onReceptionExit();
        if (suspended) return;
      }
      // games and bets resolved: for the feed (timelapse ones are staged from the past: stay out)
      const events = current.sim.social.events;
      if (events.length) {
        if (!playback) for (const e of events) for (const cb of socialCbs) cb(e);
        events.length = 0;
      }
      current.renderer.sync(seasonalThemeFor(options.theme, new Date()));
      lens.refreshLayout();
      const { visitor, visitorIntent } = current.sim;
      if (visitor && (visitorIntent.dx || visitorIntent.dy) && camera.follow !== VISITOR_ID) followVisitor();
      lens.advance(real, realDt);
      for (const [bounds, listener] of surfacePositions) projectSurface(bounds, listener);
      current.renderer.reviewPending = reviewPending && !playback;
      current.renderer.releaseMail = playback ? null : releaseMail;
      current.renderer.frame(now, dt, options);
      interaction.scanPointer();
      o.onDaylight?.(current.renderer.night);
      const positions: RoomBadgePosition[] = [];
      const markers = current.overlay.draw(now, options, interaction.marks(), playback ? undefined : workTransfer?.candidates,
        !playback && roomBadges ? { visible: roomBadges.visible, place: position => positions.push(position) } : undefined);
      workTransfer?.position(markers);
      roomBadges?.position(positions);
      current.renderer.pruneHeads();
      // Playback never sends positional sound cues.
      if (soundCbs.size && !playback) current.cues.update(now, (c) => soundCbs.forEach((cb) => cb(c)));
      interaction.prune();
    } catch (err) {
      console.error('[world] frame error', err);
    }
  };

  const onVisibility = () => {
    if (suspended) return;
    const at = Date.now();
    if (document.hidden) {
      resetPlayerMovement();
      clock.hidden(at);
    }
    else if (clock.shown(at)) current.sim.fastForward(playback ? clock.replayAt : at);
  };

  const openRoomMenu = (event: MouseEvent) => {
    if (roomMenuCbs.size === 0) return;
    const { x, y } = canvasPointer(canvas, event);
    const room = officeMenuRoom(pick(x, y),
      () => officeRoomAt(current.sim.rooms.values(), camera.screenToWorld(x, y)),
      id => current.sim.chars.get(id)?.roomId);
    if (!room || !current.sim.rooms.has(room)) return;
    event.preventDefault();
    for (const showMenu of roomMenuCbs) {
      showMenu(room, { x: event.clientX, y: event.clientY });
    }
  };
  const lifecycle = { signal: abort.signal };
  canvas.addEventListener('contextmenu', openRoomMenu, lifecycle);
  canvas.ownerDocument.addEventListener('visibilitychange', onVisibility, lifecycle);
  (canvas.ownerDocument.defaultView ?? window).addEventListener('resize', resize, lifecycle);
  const frames = new OfficeFrameLoop({
    request: callback => requestAnimationFrame(callback),
    cancel: handle => cancelAnimationFrame(handle),
  }, paint);
  resize();
  frames.play();

  const selectTimeline = (next: WorldPlayback | null) => {
    playback = next;
    if (playback) workTransfer?.position([]);
    if (playback) roomBadges?.position([]);
    clock.replayAt = next?.clock() ?? 0;
    pendingSnapshot = null;
    current = scene.selectTimeline(next);
    if (!playback) current.sim.setIntelligence(intelligenceRun);
    lens.resetScene();
    interaction.resetHover(false);
    if (officePlayer !== null) syncOfficePlayer();
  };

  const officeSurface = (bounds: () => Rect | null): OfficeSurfaceWorld => ({
      onPosition(listener) {
        surfacePositions.set(bounds, listener);
        projectSurface(bounds, listener);
      },
      approach(target, duration, dive = 1.32) {
        const surface = bounds();
        if (!surface) return () => {};
        const previous = { x: camera.x, y: camera.y, zoom: camera.zoom, follow: camera.follow, moved: lens.moved };
        const zoom = Math.min(6, Math.max(camera.zoom * dive, camera.viewH / 218, 2));
        const x = surface.x + surface.w / 2 - (target.x - camera.viewW / 2) / zoom;
        const y = surface.y + surface.h / 2 - (target.y - camera.viewH / 2) / zoom;
        lens.moved = true;
        camera.follow = null;
        putCamera(camera, { x, y, zoom }, Date.now(), duration);
        return ms => {
          putCamera(camera, previous, Date.now(), ms);
          camera.follow = previous.follow;
          lens.moved = previous.moved;
        };
      },
  });

  const intelligenceTerminal = officeSurface(() => current.renderer.meetingTableTerminalRect(INTELLIGENCE_ID));

  return {
    getOfficeDot: () => playback ? null : dotView,
    onOfficeDotChange: listener => {
      dotListeners.add(listener);
      return () => { dotListeners.delete(listener); };
    },
    select: (sel, opts) => interaction.select(sel, !!opts?.focus),
    getSelection: () => interaction.selection,
    onSelect: cb => interaction.onSelect(cb),
    onHover: cb => interaction.onHover(cb),
    onAgentNotice: cb => { noticeCbs.add(cb); return () => void noticeCbs.delete(cb); },
    trackWorkTransferMarkers: (candidates, position) => {
      const link = { candidates, position };
      workTransfer = link;
      return () => {
        if (workTransfer === link) workTransfer = undefined;
        position([]);
      };
    },
    trackRoomBadges: (visible, position) => {
      const link = { visible, position };
      roomBadges = link;
      return () => {
        if (roomBadges === link) roomBadges = undefined;
        position([]);
      };
    },
    focusAgent: (id, opts) => lens.focusAgent(id, opts),
    focusRoom: id => lens.focusRoom(id),
    setIntelligence: run => {
      intelligenceRun = run;
      if (playback) return;
      const sim = current.sim;
      if (store.mock) {
        const snapshot = store.snapshot;
        const template = snapshot?.agents.find(agent => agent.kind === 'main');
        const room = snapshot?.rooms.find(room => room.name === run?.project);
        const old = sim.injected.agents.filter(agent => !agent.id.startsWith('mock-intelligence-'));
        const demo = !template || !room ? [] : run?.members.flatMap(member => member.agentId ? [{
          ...template, id: member.agentId, sessionId: member.agentId, roomId: room.id, provider: member.engine,
          name: member.character.name, look: member.character.look, seed: member.character.seed, appearanceSeed: member.character.seed,
          parts: undefined, parentId: undefined, shells: [], status: 'working' as const,
        }] : []) ?? [];
        sim.injected.agents = old.concat(demo);
        if (snapshot) sim.applySnapshot(snapshot, Date.now());
      }
      sim.setIntelligence(run);
    },
    overview: () => lens.restoreOverview(),
    zoomBy: factor => lens.zoomBy(factor),
    getOptions: () => ({ ...options }),
    setOptions: (o) => {
      options = { ...options, ...o };
      if (o.followSelected !== undefined) camera.follow = o.followSelected ? interaction.agent : null;
    },
    setViewInsets: ins => lens.insets(ins),
    screenPositionOf: id => visibleOfficeHead(camera, current.renderer.heads.get(id)),
    social: (id) => current.sim.social.info(id),
    onRoomContextMenu: (cb) => {
      roomMenuCbs.add(cb);
      return () => void roomMenuCbs.delete(cb);
    },
    onSocialEvent: (cb) => {
      socialCbs.add(cb);
      return () => void socialCbs.delete(cb);
    },
    setPlayback: selectTimeline,
    setOfficePlayer: player => {
      if (player === officePlayer) return;
      officePlayer = player;
      syncOfficePlayer();
    },
    getOfficePlayerPosition: () => {
      const v = current.sim.visitor;
      if (!v) return null;
      return { x: Math.round(v.x), y: Math.round(v.y), dir: v.dir, moving: v.pose === 'walk' };
    },
    focusVisitor: () => {
      if (current.sim.visitor) lens.focusAgent(VISITOR_ID, { follow: true });
    },
    setRemoteVisitors: peers => {
      const now = Date.now();
      const mapped = peers.map(peer => {
        const id = `visita:peer:${peer.id}`;
        const name = peer.name || peer.id;
        const appearance = sanitizeCircuitAppearance(peer.appearance)
          ?? bitbuddiesAppearance(hash32(id));
        const info = {
          ...visitorInfo({ name, look: appearance.look }, now, ''),
          id,
          sessionId: id,
          seed: hash32(id),
        };
        return {
          id,
          info,
          appearance,
          appearanceKey: appearanceKey(appearance),
          x: peer.position.x,
          y: peer.position.y,
          dir: peer.position.dir,
          moving: peer.position.moving,
        };
      });
      current.sim.setRemoteVisitors(mapped, now);
    },
    onSound: (cb) => {
      soundCbs.add(cb);
      return () => void soundCbs.delete(cb);
    },
    setSuspended: (on) => {
      if (on === suspended) return;
      suspended = on;
      if (on) {
        resetPlayerMovement();
        frames.pause();
        for (const listener of surfacePositions.values()) listener(null);
        workTransfer?.position([]);
        roomBadges?.position([]);
        clock.suspend(Date.now());
        interaction.resetHover(true);
        return;
      }
      const at = Date.now();
      if (clock.resume(at)) current.sim.fastForward(playback ? clock.replayAt : at);
      if (pendingSnapshot) {
        const snap = pendingSnapshot;
        pendingSnapshot = null;
        applySnapshot(snap);
      }
      frames.play();
    },
    destroy: () => {
      frames.dispose();
      abort.abort();
      offPlayerAppearance();
      offSnapshot();
      detachInput();
      interaction.detach();
      socialCbs.clear();
      soundCbs.clear();
      noticeCbs.clear();
      dotListeners.clear();
      for (const listener of surfacePositions.values()) listener(null);
      surfacePositions.clear();
      workTransfer?.position([]);
      workTransfer = undefined;
      roomBadges?.position([]);
      roomBadges = undefined;
    },
    get debug() {
      return current.debug;
    },
    meetingBoard: officeSurface(() => current.renderer.whiteboardFrameRect(PLANNING_ID)),
    planningComputer: officeSurface(() => current.renderer.meetingTableTerminalRect(PLANNING_ID)),
    intelligenceTerminal: {
      ...intelligenceTerminal,
      approach(target, duration, dive) {
        const renderer = current.renderer;
        const restore = intelligenceTerminal.approach(target, duration, dive);
        renderer.setIntelligenceCube(true, duration * .57);
        return ms => {
          renderer.setIntelligenceCube(false, ms);
          restore(ms);
        };
      },
    },
    receptionDesk: officeSurface(() => {
      const desk = current.sim.building.core.find(area => area.id === RECEPTION_ID)?.furniture.find(item => item.kind === 'reception_desk');
      // The independent 16×13 prop replaces the entry book in the 52×21 reception sprite.
      return desk ? { x: (desk.tx + 1.5) * TILE + (desk.dx ?? 0) - 8,
        y: (desk.ty + 1) * TILE + (desk.dy ?? 0) - 26, w: 16, h: 13 } : null;
    }),
    releaseMailbox: {
      onPosition: officeSurface(() => releaseMail && !playback ? MAILBOX_BOUNDS : null).onPosition,
      show(frame) { releaseMail = frame; },
    },
    reviewScreen: {
      ...officeSurface(() => current.renderer.whiteboardFrameRect(REVIEW_ID)),
      setDeliveries(deliveries) {
        reviewPending = deliveries.length > 0;
        if (!playback) current.sim.social.setReviewDeliveries(deliveries, Date.now());
      },
      activeDelivery() { return current.sim.social.reviewScreen()?.delivery.id; },
    },
  };
}
