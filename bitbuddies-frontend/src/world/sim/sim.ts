// Office simulation: concilia snapshots of the server with the characters and rooms of the world,
// plans behaviors and executes the rows of steps at each frame.
import { partsKey } from '../../../../shared/appearance';
import type { AgentInfo, OfficeSnapshot, Provider, RoomInfo } from '../../../../shared/types';
import type { Appearance, ArtModule, RoomTheme } from '../../art/api';
import type { WorldOptions } from '../api';
import { BUILDING_H, COL_W, CORE_COLS, CORRIDOR_Y, MISSING_DEBOUNCE_MS, NORTH_Y, RUN_SPEED, SOUTH_Y, TILE, WALK_SPEED } from '../constants';
import { assembleBuilding, type BuildingLayout } from '../layout/building';
import { RECEPTION_ID } from '../layout/core';
import { columnsFor, INTELLIGENCE_SLOT, RECEPTION_DOOR_TILES, slotAt } from '../layout/geometry';
import { layoutProjectRoom } from '../layout/room';
import type { SpotDef } from '../layout/types';
import { PathFinder } from '../path/astar';
import { PROGRAM_SEED } from '../social/gathering';
import { Social } from '../social/social';
import { browserStorage, type StorageLike } from '../social/wallet';
import {
  chooseSeat,
  idleSitMs,
  isLastInRoom,
  isLongIdle,
  type Mode,
} from './behavior';
import { Character } from './character';
import { Elevator } from './elevator';
import { advanceOfficeActor, proposeOfficePlan } from './office-actor-clock';
import { OfficeDot } from './office-dot';
import { scheduleOfficeBreak } from './office-breaks';
import { leastBusyLift, newOfficeActor, settleInitialActor, stageArrival } from './office-arrivals';
import { chooseOfficeSize, repairOfficeRoutes } from './office-estate';
import { showOfficeIdlePose } from './office-idle-pose';
import { awaitRoom, briefNewTeammates, departOffice, handOffWork, returnFromBreak, returnToDesk, standInRoom } from './office-itinerary';
import { advanceOfficeRoute, createOfficeRoute } from './office-route';
import { OfficePets } from './office-pets';
import { OfficePlanLedger } from './office-plan-ledger';
import { forecastTraffic, handoffLanding, receptionLanding, StandingSpace } from './office-positioning';
import { applyReportMode, observeAgentReport, projectShell, reportMode } from './office-presence';
import { availableHome, bookOfficeHome } from './office-home-seat';
import { completeOfficeBuilds, settleOfficeRoster, settleOfficeSwitches } from './office-resume';
import { finishOfficeCommand } from './office-resume-command';
import { OfficeRosterTick, type OfficeRosterServices } from './office-roster-tick';
import { maintainOffice, OfficeFixtureSignals } from './office-maintenance';
import { collectRoomDisplays, countRoomOccupants, OfficeRooms, switchHasOwner } from './office-rooms';
import { RoomFxState } from './github';
import { RoomState } from './room-state';
import { SpotRegistry } from './spots';
import type { Step } from './steps';
import { runOfficeStep, SPOT_TRAVEL_MS as ENTER_MS, type RoutedStep } from './office-step';
import { IntelligenceSeats } from './intelligence-seats';
import type { IntelligenceRun } from '../../../../shared/intelligence';
import { operateLift, operateRoomSwitch, useStall } from './office-thresholds';
import { NO_INTENT, stepFree, tileAt, type VisitorIntent } from './visitor';

/**
 * Pointy visual effect requested by the simulation when rendering (drenned every frame): confetti (completed
 * shell), flying coins from those who lost the bet to those who won and shine (mirror).
 */
export type WorldEffect =
  | { kind: 'confetti'; charId: string; at: number }
  | { kind: 'coins'; charId: string; toId: string; at: number }
  | { kind: 'sparkle'; charId: string; at: number };

export { SHELL_DONE_TOOL } from './shell';

export interface SimMode { patioSeed?: number; replay?: boolean; dot?: OfficeDot }

/** Commemoration (shell completed) and regret ( falhou/morto ). */
const CHEER_MS = 2_200;
const SULK_MS = 4_000;
const MAX_EFFECTS = 32;

const FALLBACK_THEME: RoomTheme = {
  carpet: '#5b7fa6',
  carpet2: '#4f7093',
  wall: { base: '#e7e3db', trim: '#9b9184', pattern: 'plain' },
  accent: '#3f7fd8',
  deskVariant: 'wood',
  chairVariant: 'black',
};

/** What defines the appearance of a character (change when the character is edited). */
const lookSig = (a: AgentInfo): string => `${a.appearanceSeed ?? a.seed}|${a.look}|${a.kind}|${partsKey(a.parts)}`;

export class Sim {
  readonly chars = new Map<string, Character>();
  readonly dot: OfficeDot;
  readonly rooms = new Map<string, RoomState>();
  readonly spots = new SpotRegistry();
  readonly intelligence = new IntelligenceSeats(this);
  readonly elevators: Elevator[];
  building: BuildingLayout;
  readonly finder: PathFinder;
  /** Increases when the building changes (surgem/somem rooms, width). */
  layoutVersion = 0;
  now = 0;
  initialized = false;
  /** furnitureId -> even when the machine is in use (coffee ironing). */
  private readonly fixtures = new OfficeFixtureSignals();
  readonly machineUntil = this.fixtures.active;
  /** Cabines ocupadas (furnitureId). */
  readonly stallBusy = new Set<string>();
  /** Social life: wheels of idle persons, personalities and wallets ( social/social.ts ). */
  readonly social: Social;
  /** Debugging: agents forced to shut down and rooms forced to disappear from the snapshot. */
  readonly forcedOffline = new Set<string>();
  readonly hiddenRooms = new Set<string>();
  /** Snapshot accounts (id -> cor/letra/ferramenta) for tags: Codex's wins leaked chip and seal. */
  accounts = new Map<string, { short: string; color: string; name: string; provider?: Provider }>();
  /** Debugging: Extra salas/agentes mixed with each snapshot (simulated sessions). */
  injected: { rooms: RoomInfo[]; agents: AgentInfo[] } = { rooms: [], agents: [] };
  /** Debugging: fields superimposed on actual snapshot agents (e.g. forced shells). */
  readonly agentPatches = new Map<string, Partial<AgentInfo>>();
  /** Point effects (confide) to render it draw; render emptys the list. */
  readonly effects: WorldEffect[] = [];
  /** Party and alarm of the rooms (events of GitHub ; sim/github.ts ). */
  readonly roomFx = new RoomFxState();
  private lastSnapshot: OfficeSnapshot | null = null;
  private readonly roomLifecycle = new OfficeRooms();
  private readonly firstVacantSlot = () => this.availableSlots().next().value!;
  private shrinkPending = false;
  private readonly rosterTick = new OfficeRosterTick<Character>(MISSING_DEBOUNCE_MS);
  readonly patioSeed: number;
  readonly pets: OfficePets;
  private readonly animatePets: boolean;
  /** The returning Circuit player is not part of the simulated roster. */
  visitor: Character | null = null;
  readonly remoteVisitors = new Map<string, {
    ch: Character;
    fromX: number;
    fromY: number;
    toX: number;
    toY: number;
    at: number;
    appearanceKey: string;
  }>();
  officePlayerAtReceptionExit = false;
  visitorIntent: VisitorIntent = { ...NO_INTENT };
  /** `storage` of wallets: null = memory only (timelapse does not touch the real money). */
  constructor(
    private readonly art: ArtModule,
    private readonly options: () => WorldOptions,
    storage: StorageLike | null = browserStorage(),
    mode: SimMode = {},
  ) {
    this.dot = mode.dot ?? new OfficeDot((seed, options) => this.art.appearanceFromSeed(seed, options));
    this.patioSeed = mode.patioSeed ?? 0;
    this.pets = new OfficePets(this.patioSeed, area => {
      const room = this.rooms.get(area.id);
      return room?.layout === area && room.phase === 'ready' && room.listed && !room.ghost;
    });
    this.animatePets = !mode.replay;
    const estate = assembleBuilding(columnsFor([]), [], 0, this.patioSeed);
    this.building = estate;
    this.finder = new PathFinder(estate.grid);
    this.spots.setSpots(estate.spots);
    // Door numbers are part of queued arrival/departure commands. Bind them to the
    // reception's door tiles, not to the insertion order of the estate-wide index.
    const reception = estate.core.find(area => area.id === RECEPTION_ID)!;
    this.elevators = RECEPTION_DOOR_TILES.map((tx, door) => {
      const mount = reception.spots.find(spot => spot.kind === 'elevator' && spot.tx === tx);
      if (!mount) throw new Error(`Missing reception elevator anchor at tile ${tx}`);
      return new Elevator(door, mount.id);
    });
    this.social = new Social(this, storage);
  }

  // =================================================================== snapshot

  setIntelligence(run: IntelligenceRun | null): void {
    if (this.intelligence.sync(run) && this.lastSnapshot) this.applySnapshot(this.lastSnapshot, this.now);
  }

  applySnapshot(input: OfficeSnapshot, now: number): void {
    const initial = !this.initialized;
    this.lastSnapshot = input;
    this.now = now;
    this.initialized = true;
    const rooms = this.injected.rooms.length ? input.rooms.concat(this.injected.rooms) : input.rooms;
    const agents = this.injected.agents.length ? input.agents.concat(this.injected.agents) : input.agents;
    this.accounts.clear();
    for (const { id, short, name, color, provider } of input.accounts) {
      this.accounts.set(id, provider === 'codex' ? { short, name, color, provider } : { short, name, color });
    }
    this.reconcileRooms(rooms, initial);
    this.roomFx.sync(rooms, input.serverTime, now);
    this.reconcileAgents(agents, initial);
    collectRoomDisplays(this.rooms.values(), this.chars.values());
  }

  private reconcileRooms(incoming: readonly RoomInfo[], initial: boolean): void {
    const changed = new Set(this.rooms.keys());
    const additions: RoomInfo[] = [];
    // The slot sent by the server orders arrivals. The physical slots are ours to assign.
    const ordered = Array.from(incoming).sort((left, right) => left.slot - right.slot);
    for (const info of ordered) {
      if (this.hiddenRooms.has(info.id)) continue;
      changed.delete(info.id);
      const room = this.rooms.get(info.id);
      if (!room) {
        additions.push(info);
        continue;
      }
      this.updateRoomListing(room, info);
    }
    if (additions.length) {
      const slots = this.availableSlots();
      for (const info of additions) {
        // Development fixtures may update a room that was also present on the server.
        const existing = this.rooms.get(info.id);
        if (existing) this.updateRoomListing(existing, info);
        else this.createRoom(info, initial, this.now, slots.next().value!);
      }
    }
    for (const id of changed) {
      const room = this.rooms.get(id);
      if (!room?.listed) continue;
      room.listed = false;
      room.unlistedAt = this.now;
    }
    if (additions.length) this.relayout();
  }

  private updateRoomListing(room: RoomState, info: RoomInfo): void {
    if (info.name !== room.info.name || info.seed !== room.info.seed) room.version++;
    room.info = info;
    if (room.listed) return;
    room.listed = true;
    room.readyToDismantleAt = 0;
    if (room.phase === 'dismantling') room.rebuild(this.now);
  }

  private reconcileAgents(incoming: readonly AgentInfo[], initial: boolean): void {
    const now = this.now;
    const unreported = new Set(this.chars.keys());
    const introduced: Character[] = [];
    for (const original of incoming) {
      const received = this.intelligence.report(original);
      const patch = this.agentPatches.get(received.id);
      const info = patch ? { ...received, ...patch } : received;
      unreported.delete(info.id);
      const actor = this.chars.get(info.id);
      if (actor) {
        this.updateAgent(actor, info, now);
        this.social.syncAgent(actor, info, now, true);
      } else if (this.canEnter(info)) {
        const created = this.spawn(info, initial, now);
        if (created) {
          this.social.syncAgent(created, info, now, false);
          introduced.push(created);
        }
      }
    }
    for (const id of unreported) {
      const actor = this.chars.get(id);
      if (actor && !actor.leaving && actor.missingSince === null) actor.missingSince = now;
    }
    const idle: Character[] = [];
    const seatedRooms = new Set<string>();
    for (const actor of introduced) {
      actor.mode = this.modeOf(actor);
      projectShell(actor, now);
      if (!initial) continue;
      if (actor.mode === 'idle') idle.push(actor);
      else this.placeInitial(actor, now, seatedRooms);
    }
    for (const actor of idle) this.placeInitial(actor, now, seatedRooms);
  }

  private canEnter(agent: AgentInfo): boolean {
    if (agent.status === 'offline' || agent.status === 'done') return false;
    if (this.forcedOffline.has(agent.id) || this.hiddenRooms.has(agent.roomId)) return false;
    const parent = agent.kind === 'sub' && agent.parentId ? this.chars.get(agent.parentId) : undefined;
    return !parent || !(parent.leaving || parent.gone);
  }

  /** Reapply the last snapshot. */
  reapply(now: number): void {
    if (this.lastSnapshot) this.applySnapshot(this.lastSnapshot, now);
  }

  private createRoom(info: RoomInfo, initial: boolean, now: number, slot: number): void {
    let theme: RoomTheme;
    try {
      theme = this.art.roomTheme(info.seed) ?? FALLBACK_THEME;
    } catch {
      theme = FALLBACK_THEME;
    }
    const layout = layoutProjectRoom({ id: info.id, slot, seed: info.seed }, theme);
    this.rooms.set(info.id, new RoomState(info, theme, layout, { phase: initial ? 'ready' : 'building', at: now, lit: initial, slot }));
  }

  private *availableSlots(): Generator<number> {
    const unavailable = new Set<number>([INTELLIGENCE_SLOT]);
    for (const room of this.rooms.values()) {
      if (room.phase !== 'gone') unavailable.add(room.slot);
    }
    // A patio remains walkable until its occupants leave, even when a project needs a room.
    const stride = COL_W * TILE;
    for (const actor of this.people()) {
      if (actor.gone || actor.inside) continue;
      const column = Math.floor(actor.x / stride);
      const row = Math.floor(actor.y / TILE);
      const projectColumn = column >= CORE_COLS && column < this.building.cols;
      const side = row >= NORTH_Y && row < CORRIDOR_Y ? 'north'
        : row >= SOUTH_Y && row < BUILDING_H ? 'south' : undefined;
      if (projectColumn && side) unavailable.add(slotAt(column, side));
    }
    for (let slot = 0; ; slot++) if (!unavailable.has(slot)) yield slot;
  }

  private updateAgent(actor: Character, report: AgentInfo, now: number): void {
    const current = actor.info;
    const newCostume = lookSig(current) !== lookSig(report);
    const rehome = report.roomId !== actor.roomId && !actor.leaving;
    actor.info = report;
    actor.missingSince = null;

    if (newCostume) {
      const { seed, look, kind, parts } = report;
      try {
        actor.appearance = this.art.appearanceFromSeed(report.appearanceSeed ?? seed, { look, parts, sub: kind === 'sub' });
      } catch {
        // Keep the last working appearance when a draft is missing.
      }
    }
    if (rehome) {
      if (actor.homeSpot) this.spots.release(actor.homeSpot, actor.id);
      actor.homeSpot = null;
      actor.roomId = report.roomId;
      this.interrupt(actor);
    }

    observeAgentReport(actor, now, {
      completedTurn: () => this.social.turnDone(actor, now),
      delegated: () => this.planDelegate(actor, now),
      completedShell: success => this.reactShellDone(actor, success, now),
    });

    const durationChanged = current.status !== report.status || current.shells?.length || report.shells?.length;
    const mayChangeMode = durationChanged || actor.mode === 'shell' || this.forcedOffline.has(actor.id);
    if (!mayChangeMode || !this.refreshMode(actor)) projectShell(actor, now);
  }

  private refreshMode(actor: Character): boolean {
    if (actor.leaving) return false;
    return applyReportMode(actor, this.modeOf(actor), this.now, {
      leaveGroup: former => this.social.calledAway(actor, former, this.now),
      cancelRoute: () => { if (!this.intelligence.owns(actor)) this.interrupt(actor); },
    });
  }

  private modeOf(actor: Character): Mode {
    const supervisor = actor.info.parentId;
    return reportMode(actor, this.now, this.forcedOffline.has(actor.id), supervisor ? this.chars.get(supervisor) : undefined);
  }

  private reactShellDone(actor: Character, succeeded: boolean, now: number): void {
    if (actor.leaving || actor.mode === 'leave' || actor.mode === 'deliver') return;
    actor.setIcon(succeeded ? 'star' : 'storm', succeeded ? CHEER_MS : SULK_MS, now);
    if (succeeded) this.pushEffect({ kind: 'confetti', charId: actor.id, at: now });

    const desk = this.spots.get(actor.homeSpot);
    if (!desk || desk.id !== actor.atSpot || actor.step || actor.queue.length || actor.gathering) return;
    if (!succeeded) {
      actor.queue.push({ t: 'act', pose: desk.seated ? 'sleep' : 'stand', ms: SULK_MS });
      actor.reactUntil = now + SULK_MS;
      return;
    }

    const gesture: Step[] = [
      { t: 'act', pose: 'stretch', ms: CHEER_MS * .55 },
      { t: 'act', pose: 'raise_hand', ms: CHEER_MS * .45 },
    ];
    if (desk.seated) {
      gesture.unshift({ t: 'exit' });
      gesture.push({ t: 'enter', spot: desk.id });
    }
    actor.reactUntil = now + CHEER_MS + 2 * ENTER_MS + 200;
    actor.queue.push(...gesture);
  }

  /** Launch of TV football now (for the fans to celebrate along with the " GOL " of the screen). */
  footballLance(t: number): { lance: number; progress: number; right: boolean; period: number; goalAt: number } | null {
    try {
      return this.art.footballLance?.(t, PROGRAM_SEED.football) ?? null;
    } catch {
      return null;
    }
  }

  /** Asks for a visual effect when rendering (confete, grinds, shine). */
  pushEffect(e: WorldEffect): void {
    if (this.effects.length >= MAX_EFFECTS) this.effects.shift();
    this.effects.push(e);
  }

  // ==References====External links==

  private spawn(report: AgentInfo, initial: boolean, now: number): Character | null {
    const actor = newOfficeActor(report, (seed, parameters) => this.art.appearanceFromSeed(seed, parameters));
    if (!actor) return null;
    this.chars.set(actor.id, actor);
    if (!initial) {
      const nearestReceptionLift = this.dot.isDispatch(report, now) ? this.elevators[1] : undefined;
      const lift = nearestReceptionLift ?? this.pickElevator(actor);
      stageArrival(actor, lift, this.spots.get(lift.spotId)!, now);
    }
    return actor;
  }

  private readonly seating = {
    spots: this.spots,
    snap: (actor: Character, anchor: SpotDef) => actor.occupyAnchor(anchor),
    unclaim: (actor: Character) => this.releaseTemp(actor),
    stand: (actor: Character) => this.placeOverflow(actor),
    assign: (actor: Character) => this.assignHome(actor),
    pace: () => this.options().liveliness,
  };

  private placeInitial(actor: Character, at: number, anchored: Set<string>): void {
    settleInitialActor(this.seating, actor, at, anchored);
  }

  /** No place reserved: standing inside the room itself (if it exists) or at reception. */
  private placeOverflow(actor: Character): void {
    const project = this.rooms.get(actor.roomId);
    const place = project?.present ? this.overflowTile(actor, project) : null;
    actor.standTile = place;
    const { x, y } = place ?? this.lobbyTile(actor);
    actor.placeAtTile(x, y);
  }

  /** Reserve table (or banqueta/ponto standing) in the character's room. */
  private assignHome(ch: Character): void {
    ch.homeSpot = bookOfficeHome(ch, this.rooms.get(ch.roomId), this.spots, chooseSeat);
  }

  private pickElevator(ch: Character): Elevator {
    return leastBusyLift(this.elevators, ch.rng);
  }

  // =================================================================== layout

  /** Recalculate the building (width, grid, spots) from the present rooms. */
  relayout(force = false): void {
    const { floor, width, deferred } = chooseOfficeSize(this.rooms.values(), this.chars.values(), this.building.cols, force);
    this.shrinkPending = deferred;
    const generation = this.layoutVersion + 1;
    const next = assembleBuilding(width, floor.map(room => room.layout), generation, this.patioSeed);
    this.building = next;
    this.layoutVersion = generation;
    this.finder.setGrid(next.grid);
    this.social.retainPatios(next.patios);
    const displaced = this.spots.setSpots(next.spots);
    repairOfficeRoutes(next.grid, this.chars, this.spots, displaced, actor => this.interrupt(actor));
  }

  // ==References====External links==

  update(dt: number, now: number): void {
    this.now = now;
    for (const e of this.elevators) e.update(dt, now);
    this.roomLifecycle.advance(now, this, this.firstVacantSlot);
    this.social.update(now);
    if (this.roomFx.active.size) this.roomFx.update(this, now);
    const reception = this.building.core.find(area => area.id === RECEPTION_ID);
    if (reception) this.dot.update({
      grid: this.building.grid, reception: reception.rect, actors: this.chars,
    }, dt, now);
    this.rosterTick.run(this.chars, now, dt, this.rosterServices);
    if (this.animatePets) this.pets.update(this.building, this.chars, now, dt);
  }

  private readonly rosterServices: OfficeRosterServices<Character> = {
    refresh: actor => { this.refreshMode(actor); },
    advance: (actor, delta, time) => { advanceOfficeActor(this.actorClock, actor, delta, time); },
    advancePlayer: (delta, time) => {
      if (this.visitor) this.runVisitor(this.visitor, delta, time);
      this.advanceRemoteVisitors(delta, time);
    },
    release: id => { this.spots.releaseAll(id); },
    maintain: time => maintainOffice(this.maintenance, time),
  };

  private readonly maintenance = {
    actors: this.chars,
    rooms: this.rooms,
    refresh: (actor: Character) => this.refreshMode(actor),
    hasRested: (actor: Character, at: number) => this.longIdle(actor, at),
    reconcileLayout: () => { if (this.shrinkPending) this.relayout(); },
    reconcileSocial: (at: number) => this.social.housekeeping(at),
    retireSignals: (at: number) => this.fixtures.retire(at),
  };

  moveRoom(room: RoomState, slot: number, now: number): void {
    this.roomLifecycle.relocate(room, slot, now, this);
  }

  private switchClaimValid(room: RoomState): boolean {
    return switchHasOwner(room, this.chars);
  }

  occupants(room: RoomState, except?: string): number {
    return countRoomOccupants(this.chars.values(), room, except);
  }

  private physicallyInside(room: RoomState, except?: string): number {
    return countRoomOccupants(this.chars.values(), room, except, false);
  }

  private readonly actorClock = {
    discard: (person: Character) => this.clearPlan(person),
    execute: (person: Character, command: Step, seconds: number, at: number) => this.runStep(person, command, seconds, at),
    plan: (person: Character, at: number) =>
      this.dot.planArrival(person, this.building.grid, this.finder, at)
      || this.intelligence.plan(person) || proposeOfficePlan(this.plans, person, at),
    wait: (person: Character, at: number) => this.restPose(person, at),
  };

  private readonly commands = {
    inspect: (id: string | null) => this.spots.get(id),
    dock: (actor: Character, anchor: SpotDef) => actor.occupyAnchor(anchor),
    emit: (machine: string, at: number) => this.fixtures.pulse(machine, at),
    route: (actor: Character, command: RoutedStep, dt: number, now: number): boolean => {
      switch (command.t) {
        case 'go': return this.stepGo(actor, command, dt);
        case 'elevOut':
        case 'elevIn': {
          const lift = this.elevators[command.elev] ?? this.elevators[0];
          return operateLift(actor, command, lift, this.spots.get(lift.spotId)!, dt, now);
        }
        case 'stall':
          return useStall(actor, command, this.spots.get(command.spot), this.stallBusy, dt, now);
        case 'switch':
          return operateRoomSwitch(actor, command, this.rooms.get(command.room),
            () => isLastInRoom(command.room, actor.id, this.chars.values()), now);
        case 'gather': return this.social.stepGather(actor, command.g, now);
      }
    },
  };

  private runStep(actor: Character, command: Step, dt: number, now: number): boolean {
    return runOfficeStep(this.commands, actor, command, dt, now);
  }

  private stepGo(actor: Character, walk: Extract<Step, { t: 'go' }>, elapsed: number): boolean {
    const route = walk.route ?? createOfficeRoute(this.building.grid, this.finder, actor, walk, true);
    if (!route) return true;
    walk.route = route;
    return advanceOfficeRoute(actor, walk, route, elapsed);
  }

  /** Interrupt the current plan (respecting steps that need to be completed). */
  interrupt(ch: Character): void {
    // A fast turn can change mode before the queued elevator command gets its first frame.
    // Let the arrival make the actor visible before planning for the new mode.
    if (ch.mode !== 'leave' && ch.arriving && ch.inside && !ch.step && ch.queue[0]?.t === 'elevOut') return;
    this.planLedger.interrupt(ch, this.now);
  }

  interruptible(s: Step): boolean {
    return this.planLedger.interruptible(s);
  }

  clearPlan(ch: Character): void {
    this.planLedger.cancel(ch, this.now);
  }

  releaseTemp(ch: Character): void {
    this.planLedger.unclaim(ch);
  }

  reserveTemp(ch: Character, spot: SpotDef): boolean {
    return this.planLedger.claim(ch, spot);
  }

  private readonly planLedger = new OfficePlanLedger<Character>({
    claim: (spot, owner) => this.spots.reserve(spot, owner),
    free: (spot, owner) => this.spots.release(spot, owner),
    yieldSwitch: (room, owner) => {
      const current = this.rooms.get(room);
      if (current?.switchClaim === owner) current.switchClaim = null;
    },
    exitGroup: (actor, now) => this.social.leave(actor, now),
  });

  private readonly plans = {
    room: (id: string) => this.rooms.get(id),
    seat: (person: Character) => this.assignHome(person),
    ownsSwitch: (room: RoomState) => this.switchClaimValid(room),
    leave: (person: Character, at: number) => this.planLeave(person, at),
    deliver: (person: Character, at: number) => this.planDeliver(person, at),
    lobby: (person: Character, room?: RoomState) => this.planLobby(person, room),
    overflow: (person: Character, room: RoomState) => this.planOverflow(person, room),
    home: (person: Character) => this.planGoHome(person),
    outside: (person: Character, at: number) => this.planOuting(person, at),
    isQuiet: (person: Character, at: number) => this.longIdle(person, at),
    hasCompany: (person: Character, at: number) => this.social.hasCompany(person, at),
    invite: (person: Character, at: number) => this.social.tryInitiate(person, at, true),
    pace: () => this.options().liveliness,
  };

  private resetBreak(actor: Character): void {
    actor.nextOutingAt = this.now + idleSitMs(actor.rng, this.options().liveliness);
  }

  private planGoHome(actor: Character): boolean {
    return returnToDesk(actor, this.spots.get(actor.homeSpot), 'none', () => this.resetBreak(actor));
  }

  private planLobby(actor: Character, room: RoomState | undefined): boolean {
    return awaitRoom(actor, this.lobbyTile(actor), room);
  }

  private planOverflow(actor: Character, room: RoomState): boolean {
    const square = this.overflowTile(actor, room, true);
    return square ? standInRoom(actor, square, room, () => this.hasFreeSeat(room, actor)) : this.planLobby(actor, room);
  }

  private hasFreeSeat(room: RoomState, ch: Character): boolean {
    return !!availableHome(ch, room, this.spots, chooseSeat);
  }

  private overflowTile(actor: Character, room: RoomState, keepPosition = false): { x: number; y: number } | null {
    const space = new StandingSpace(this.building.grid, this.busyTiles(actor.id), this.spots.all());
    return space.assign(actor, room.layout.rect, room.layout.door, keepPosition);
  }

  private lobbyTile(actor: Character): { x: number; y: number } {
    const reception = this.building.core.find(area => area.id === RECEPTION_ID)!;
    return receptionLanding(this.building.grid, reception.rect, actor.rng);
  }

  private planDelegate(actor: Character, now: number): void {
    briefNewTeammates(actor, now, this.rooms.get(actor.roomId), () => {
      for (const helper of this.chars.values()) if (helper.info.parentId === actor.id && helper.arriving) return false;
      return true;
    });
  }

  private planLeave(actor: Character, now: number): true {
    const room = this.rooms.get(actor.roomId);
    return departOffice(actor, {
      room,
      release: () => {
        this.spots.releaseAll(actor.id);
        actor.homeSpot = null;
        actor.tempSpots.length = 0;
        if (actor.gathering) this.social.leave(actor, now);
      },
      finalOccupant: () => !!room && !this.switchClaimValid(room) && isLastInRoom(room.id, actor.id, this.chars.values()),
      vacant: () => !!room && this.physicallyInside(room, actor.id) === 0,
      lift: () => {
        const lift = this.pickElevator(actor);
        return { lift, spot: this.spots.get(lift.spotId)! };
      },
    });
  }

  private planDeliver(actor: Character, now: number): boolean {
    return handOffWork(actor, {
      lead: actor.info.parentId ? this.chars.get(actor.info.parentId) : undefined,
      near: lead => handoffLanding(this.building.grid, this.busyTiles(actor.id, lead.id), lead, actor),
      abandon: () => this.planLeave(actor, now),
      award: () => this.social.delivered(actor, this.now),
      clock: () => this.now,
    });
  }

  busyTiles(a: string, b?: string): Set<number> {
    return forecastTraffic(this.building.grid, this.chars.values(), a, b);
  }

  private planOuting(actor: Character, now: number): boolean {
    return scheduleOfficeBreak({
      spots: this.spots,
      social: this.social,
      reserve: spot => this.reserveTemp(actor, spot),
      returnHome: held => this.pushHome(actor, held),
      resetDelay: () => { actor.nextOutingAt = this.now + idleSitMs(actor.rng, this.options().liveliness); },
    }, actor, now);
  }

  /** Go back to the table at the end of a walk. */
  pushHome(ch: Character, held: 'none' | 'coffee' | 'water'): void {
    returnFromBreak(ch, this.spots.get(ch.homeSpot), held, () => this.releaseTemp(ch), () => this.resetBreak(ch));
  }

  /** Rest pose when there are no steps (at the table: typing, asking for attention, sitting or napping). */
  private restPose(ch: Character, now: number): void {
    if (this.intelligence.rest(ch, now)) return;
    showOfficeIdlePose(ch, this.spots.get(ch.atSpot), now);
  }

  longIdle(ch: Character, now: number): boolean {
    return isLongIdle(ch.info.status, ch.info.statusSince, now);
  }

  /** Draw the controlled character after the simulated agents. */
  *people(): IterableIterator<Character> {
    yield* this.chars.values();
    if (this.dot.actor) yield this.dot.actor;
    for (const remote of this.remoteVisitors.values()) {
      if (!remote.ch.gone) yield remote.ch;
    }
    if (this.visitor && !this.visitor.gone) yield this.visitor;
  }

  /** Whether an actor is a remote Circuit player visiting or owning this office. */
  isRemoteVisitor(actor: Character): boolean {
    const entry = this.remoteVisitors.get(actor.id);
    return entry?.ch === actor;
  }

  /** A character designed by the id (agent or visitor). */
  person(id: string): Character | undefined {
    return this.chars.get(id)
      ?? (this.dot.actor?.id === id ? this.dot.actor : undefined)
      ?? (this.visitor?.id === id ? this.visitor : undefined)
      ?? this.remoteVisitors.get(id)?.ch;
  }

  /** Synchronize remote Circuit players currently inside this office. */
  setRemoteVisitors(
    peers: readonly {
      id: string;
      info: AgentInfo;
      appearance: Appearance;
      appearanceKey: string;
      x: number;
      y: number;
      dir: 'up' | 'down' | 'left' | 'right';
      moving: boolean;
    }[],
    now: number,
  ): void {
    const live = new Set<string>();
    for (const peer of peers) {
      live.add(peer.id);
      const existing = this.remoteVisitors.get(peer.id);
      if (existing && existing.appearanceKey === peer.appearanceKey) {
        const ch = existing.ch;
        ch.info = peer.info;
        ch.dir = peer.dir;
        ch.setPose(peer.moving ? 'walk' : 'stand');
        const jump = Math.hypot(peer.x - ch.x, peer.y - ch.y) > 48;
        existing.fromX = jump ? peer.x : ch.x;
        existing.fromY = jump ? peer.y : ch.y;
        existing.toX = peer.x;
        existing.toY = peer.y;
        existing.at = now;
        if (jump) {
          ch.x = peer.x;
          ch.y = peer.y;
        }
        continue;
      }
      const ch = new Character(peer.info, peer.appearance);
      ch.x = peer.x;
      ch.y = peer.y;
      ch.dir = peer.dir;
      ch.setPose(peer.moving ? 'walk' : 'stand');
      this.remoteVisitors.set(peer.id, {
        ch,
        fromX: peer.x,
        fromY: peer.y,
        toX: peer.x,
        toY: peer.y,
        at: now,
        appearanceKey: peer.appearanceKey,
      });
    }
    for (const id of this.remoteVisitors.keys()) {
      if (!live.has(id)) this.remoteVisitors.delete(id);
    }
  }

  private advanceRemoteVisitors(dt: number, now: number): void {
    for (const remote of this.remoteVisitors.values()) {
      remote.ch.animT += dt * 1000;
      const k = Math.max(0, Math.min(1, (now - remote.at) / 200));
      remote.ch.x = remote.fromX + (remote.toX - remote.fromX) * k;
      remote.ch.y = remote.fromY + (remote.toY - remote.fromY) * k;
    }
  }

  /** A player returning from the Circuit starts inside reception. */
  setVisitor(info: AgentInfo | null, now: number, officeAppearance: Appearance): Character | null {
    const old = this.visitor;
    if (old) for (const e of this.elevators) e.release(old.id, now);
    this.visitor = null;
    this.officePlayerAtReceptionExit = false;
    this.visitorIntent = { ...NO_INTENT };
    if (!info) return null;
    const ch = new Character(info, officeAppearance);
    ch.dir = 'down';
    ch.placeAtTile(RECEPTION_DOOR_TILES[0], NORTH_Y + 3);
    this.visitor = ch;
    return ch;
  }

  /** Process local keyboard movement without changing the office roster. */
  private runVisitor(v: Character, dt: number, now: number): void {
    this.officePlayerAtReceptionExit = false;
    v.animT += dt * 1000;
    if (v.icon && now >= v.iconUntil) v.icon = null;
    const intent = this.visitorIntent;
    if (!v.leaving) {
      for (const door of this.elevators) {
        const spot = this.spots.get(door.spotId);
        const near = spot && Math.abs(v.x - spot.x) <= TILE / 2 + 2 && v.y >= spot.y - 4 * TILE && v.y <= spot.y + 4;
        if (near) door.request(v.id);
        else door.release(v.id, now);
      }
    }
    if (intent.dx || intent.dy) {
      const r = stepFree(this.building.grid, v, intent, (intent.run ? RUN_SPEED : WALK_SPEED) * dt, true);
      v.x = r.x;
      v.y = r.y;
      this.officePlayerAtReceptionExit = r.receptionExit === true;
      v.dir = r.dir;
      const t = tileAt(v.x, v.y);
      v.tx = t.x;
      v.ty = t.y;
      v.setPose(r.moved ? (intent.run ? 'run' : 'walk') : 'stand');
      return;
    }
    v.setPose('stand');
  }

  // ==References====External links==

  /** It instantly advances everything to destinations (used to return from a hidden tab). */
  fastForward(now: number): void {
    this.now = now;
    completeOfficeBuilds(this.rooms.values(), now);
    this.roomLifecycle.advance(now, this, this.firstVacantSlot);
    for (const e of this.elevators) e.reset();
    this.fixtures.reset();
    this.social.reset(now);
    settleOfficeRoster(this.chars.values(), {
      finish: (actor, step) => finishOfficeCommand(actor, step, {
        fixture: id => this.spots.get(id),
        elevator: index => this.spots.get((this.elevators[index] ?? this.elevators[0]).spotId),
        occupy: (actor, spot) => actor.occupyAnchor(spot),
        light: (command, actor) => {
          const room = this.rooms.get(command.room);
          if (!room || (command.onlyIfLast && !isLastInRoom(room.id, actor.id, this.chars.values()))) return;
          room.setLight(command.on, now - 10_000);
        },
      }),
      remove: actor => { this.spots.releaseAll(actor.id); this.chars.delete(actor.id); },
      home: actor => { this.assignHome(actor); return this.spots.get(actor.homeSpot); },
      seat: (actor, spot) => actor.occupyAnchor(spot),
      stand: actor => this.placeOverflow(actor),
      schedule: actor => {
        this.releaseTemp(actor);
        actor.nextOutingAt = now + idleSitMs(actor.rng, this.options().liveliness);
      },
    });
    settleOfficeSwitches(this.rooms.values(), now, room => this.occupants(room) > 0);
    this.stallBusy.clear();
    this.visitor?.setPose('stand');
  }

}
