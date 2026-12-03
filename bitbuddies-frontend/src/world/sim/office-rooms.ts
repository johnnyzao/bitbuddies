import { COMPACT_DELAY_MS, DISMANTLE_DELAY_MS } from '../constants';
import { inRect } from '../layout/geometry';
import { layoutProjectRoom } from '../layout/room';
import { canDismantle } from './behavior';
import type { Character } from './character';
import { RoomState } from './room-state';
import type { SpotRegistry } from './spots';
import type { Step } from './steps';

interface RoomFloor {
  rooms: Map<string, RoomState>;
  chars: ReadonlyMap<string, Character>;
  spots: SpotRegistry;
  relayout(): void;
  interrupt(actor: Character): void;
}

export function countRoomOccupants(
  people: Iterable<Character>, room: RoomState, except?: string, includeAssigned = true,
): number {
  let total = 0;
  for (const actor of people) {
    if (actor.id === except || actor.gone) continue;
    const assigned = includeAssigned && actor.roomId === room.id && !actor.leaving;
    total += Number(assigned || inRect(room.layout.rect, actor.tx, actor.ty));
  }
  return total;
}

export function switchHasOwner(room: RoomState, people: ReadonlyMap<string, Character>): boolean {
  const claimant = room.switchClaim === null || room.switchClaim === '' ? undefined : people.get(room.switchClaim);
  if (claimant && !claimant.gone) return true;
  if (room.switchClaim) room.switchClaim = null;
  return false;
}

/** One pass over actors supplies the signs and boards for the entire floor. */
export function collectRoomDisplays(rooms: Iterable<RoomState>, people: Iterable<Character>): void {
  const displays = new Map<string, { accounts: Set<string>; board: RoomState['board'] }>();
  for (const actor of people) {
    if (actor.leaving) continue;
    let display = displays.get(actor.roomId);
    if (!display) {
      display = { accounts: new Set<string>(), board: [] };
      displays.set(actor.roomId, display);
    }
    const { account, kind, tasks } = actor.info;
    display.accounts.add(account);
    if (kind !== 'main') continue;
    const remaining = Math.min(tasks.length, 15 - display.board.length);
    for (let index = 0; index < remaining; index++) display.board.push({ status: tasks[index].status });
  }
  for (const room of rooms) {
    const display = displays.get(room.id);
    room.accounts = display ? Array.from(display.accounts).sort() : [];
    room.board = display?.board ?? [];
  }
}

function updatePower(room: RoomState, now: number, floor: RoomFloor): void {
  const occupants = countRoomOccupants(floor.chars.values(), room);
  const inactiveFor = now - room.unlistedAt;
  // A vacant room still needs to finish fading out before it can come down.
  if (!occupants && room.lightOn && !switchHasOwner(room, floor.chars) && inactiveFor > 2500) {
    room.setLight(false, now);
  }
  const eligible = canDismantle({
    listed: room.listed, occupants, lightOn: room.lightOn,
    dark: room.light(now) <= 0.01, unlistedForMs: inactiveFor,
  }, 0);
  if (!eligible) {
    room.readyToDismantleAt = 0;
    return;
  }
  if (!room.readyToDismantleAt) room.readyToDismantleAt = now;
  else if (now - room.readyToDismantleAt >= DISMANTLE_DELAY_MS) room.setPhase('dismantling', now);
}

function redirectStep(step: Step, before: RoomState['layout'], ghost: RoomState, aliases: ReadonlyMap<string, string>): boolean {
  switch (step.t) {
    case 'enter': {
      const replacement = aliases.get(step.spot);
      if (replacement === undefined) return false;
      step.spot = replacement;
      return true;
    }
    case 'switch':
      if (step.room !== before.id) return false;
      step.room = ghost.id;
      return true;
    case 'go':
      return inRect(before.rect, step.tx, step.ty);
    default:
      return false;
  }
}

function holdOldAddress(room: RoomState, id: string, now: number): RoomState {
  const { theme, seed, slot } = room;
  const layout = layoutProjectRoom({ id, slot, seed }, theme);
  const previous = new RoomState({ ...room.info, id, seed }, theme, layout, { phase: 'ready', at: now, lit: false, slot });
  Object.assign(previous, {
    ghost: true, listed: false, unlistedAt: now, lightOn: room.lightOn, lightAt: room.lightAt,
  });
  return previous;
}

export class OfficeRooms {
  private vacancySince = 0;
  private moveNumber = 0;

  advance(now: number, floor: RoomFloor, findVacancy: () => number): void {
    const retired: string[] = [];
    for (const [id, room] of floor.rooms) {
      if (room.phase === 'dismantling' && room.progress(now) >= 1) room.setPhase('gone', now);
      if (room.phase === 'gone') {
        retired.push(id);
        continue;
      }
      if (room.phase === 'building' && room.progress(now) >= 1) room.setPhase('ready', now);
      if (!room.listed && (room.phase === 'building' || room.phase === 'ready')) updatePower(room, now, floor);
    }
    if (retired.length) {
      for (const id of retired) floor.rooms.delete(id);
      floor.relayout();
    }
    const vacancy = findVacancy();
    let candidate: RoomState | undefined;
    for (const room of floor.rooms.values()) {
      if (room.ghost || !room.listed || room.phase !== 'ready') continue;
      if (room.slot > (candidate?.slot ?? vacancy)) candidate = room;
    }
    if (!candidate) {
      this.vacancySince = 0;
      return;
    }
    this.vacancySince ||= now;
    if (now - this.vacancySince < COMPACT_DELAY_MS) return;
    this.vacancySince = 0;
    this.relocate(candidate, vacancy, now, floor);
  }

  relocate(room: RoomState, slot: number, now: number, floor: RoomFloor): void {
    const oldLayout = room.layout;
    const ghost = holdOldAddress(room, room.id + '#move' + ++this.moveNumber, now);
    floor.rooms.set(ghost.id, ghost);
    // The layout generator uses the same seed at both addresses, so spot indices refer to the same furniture.
    const aliases = new Map<string, string>();
    for (const [index, spot] of oldLayout.spots.entries()) {
      const counterpart = ghost.layout.spots[index];
      if (counterpart?.kind === spot.kind) aliases.set(spot.id, counterpart.id);
    }
    room.setPhase('building', now);
    Object.assign(room, {
      slot, layout: layoutProjectRoom({ id: room.id, slot, seed: room.seed }, room.theme),
      lightOn: false, lightAt: -1e9, switchClaim: null, readyToDismantleAt: 0, version: room.version + 1,
    });
    floor.relayout();
    for (const spot of ghost.layout.spots) floor.spots.reserve(spot.id, '@move');

    for (const actor of floor.chars.values()) {
      if (actor.gone) continue;
      const replacement = actor.atSpot && aliases.get(actor.atSpot);
      if (replacement) actor.atSpot = replacement;
      let reroute = !!replacement || actor.tempSpots.some(id => aliases.has(id));
      if (actor.step && redirectStep(actor.step, oldLayout, ghost, aliases)) reroute = true;
      for (const step of actor.queue) if (redirectStep(step, oldLayout, ghost, aliases)) reroute = true;
      const displaced = (actor.roomId === room.id && actor.standTile) || inRect(oldLayout.rect, actor.tx, actor.ty);
      if (reroute || displaced) {
        actor.standTile = null;
        floor.interrupt(actor);
      }
    }
  }
}
