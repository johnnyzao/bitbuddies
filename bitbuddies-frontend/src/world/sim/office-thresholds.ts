import { FOOT_DX, FOOT_DY, TILE, WALK_SPEED } from '../constants';
import type { SpotDef } from '../layout/types';
import type { Character } from './character';
import type { Elevator } from './elevator';
import type { RoomState } from './room-state';
import type { Step } from './steps';

type ElevatorCommand = Extract<Step, { t: 'elevIn' | 'elevOut' }>;
type StallCommand = Extract<Step, { t: 'stall' }>;
type SwitchCommand = Extract<Step, { t: 'switch' }>;
type ThresholdSpot = Pick<SpotDef, 'x' | 'y' | 'tx' | 'ty' | 'furnitureId' | 'id'>;
type Lift = Pick<Elevator, 'request' | 'release' | 'door' | 'isOpen'>;

const corridorPoint = (spot: ThresholdSpot) => ({
  x: TILE * spot.tx + FOOT_DX,
  y: TILE * spot.ty + FOOT_DY,
});
const cabinPoint = (spot: ThresholdSpot) => ({ x: spot.x, y: spot.y - 6 });

function moveToward(actor: Character, goal: { x: number; y: number }, budget: number): boolean {
  const across = goal.x - actor.x;
  const down = goal.y - actor.y;
  const distance = Math.hypot(across, down);
  if (distance <= budget) {
    actor.x = goal.x;
    actor.y = goal.y;
    return true;
  }
  actor.x += across / distance * budget;
  actor.y += down / distance * budget;
  return false;
}

function restOnTile(actor: Character, spot: ThresholdSpot): void {
  actor.tx = spot.tx;
  actor.ty = spot.ty;
  actor.setPose('stand');
}

/** Lift travel exchanges the door lease only after the actor clears the threshold. */
export function operateLift(actor: Character, command: ElevatorCommand, lift: Lift, spot: ThresholdSpot, dt: number, now: number): boolean {
  const arriving = command.t === 'elevOut';
  switch (command.phase) {
    case 0:
      actor.dir = arriving ? 'down' : 'up';
      if (arriving) actor.alpha = 0;
      actor.setPose('stand');
      if (!arriving || actor.hiddenUntil <= now) {
        lift.request(actor.id);
        if (arriving || lift.isOpen) command.phase = 1;
      }
      return false;
    case 1:
      if (arriving) {
        const cabin = cabinPoint(spot);
        actor.dir = 'down';
        actor.x = cabin.x;
        actor.y = cabin.y;
        if (lift.door < 2.5) return false;
        actor.inside = false;
        actor.alpha = Math.min(1, actor.alpha + 5 * dt);
        if (lift.isOpen && actor.alpha === 1) command.phase = 2;
      } else {
        const entered = moveToward(actor, cabinPoint(spot), WALK_SPEED * dt);
        actor.dir = entered ? 'down' : 'up';
        actor.setPose(entered ? 'stand' : 'walk');
        if (entered) command.phase = 2;
      }
      return false;
    default:
      if (arriving) {
        actor.dir = 'down';
        actor.alpha = 1;
        if (!moveToward(actor, corridorPoint(spot), WALK_SPEED * dt)) {
          actor.setPose('walk');
          return false;
        }
        actor.tx = spot.tx;
        actor.ty = spot.ty;
        lift.release(actor.id, now);
        actor.setPose('stand');
      } else {
        actor.alpha = Math.max(0, actor.alpha - 3.5 * dt);
        if (actor.alpha > 0) return false;
        actor.inside = true;
        lift.release(actor.id, now);
      }
      return true;
  }
}

/** A stall is occupied only while the actor is hidden behind its door. */
export function useStall(actor: Character, command: StallCommand, spot: ThresholdSpot | undefined, occupied: Set<string>, dt: number, now: number): boolean {
  if (!spot) return true;
  const door = spot.furnitureId ?? spot.id;
  switch (command.phase) {
    case 0: {
      actor.dir = 'up';
      actor.setPose('walk');
      const arrived = moveToward(actor, spot, WALK_SPEED * 0.8 * dt);
      actor.alpha = Math.max(0, actor.alpha - 4 * dt);
      if (arrived && actor.alpha === 0) {
        occupied.add(door);
        command.phase = 1;
        actor.inside = true;
        actor.stallUntil = now + command.ms;
      }
      return false;
    }
    case 1:
      if (now >= (actor.stallUntil ?? 0)) {
        occupied.delete(door);
        command.phase = 2;
        actor.inside = false;
        actor.dir = 'down';
      }
      return false;
    default:
      actor.alpha = Math.min(1, actor.alpha + 4 * dt);
      actor.dir = 'down';
      actor.setPose('walk');
      if (!moveToward(actor, corridorPoint(spot), WALK_SPEED * 0.8 * dt)) return false;
      actor.alpha = 1;
      restOnTile(actor, spot);
      return true;
  }
}

export function operateRoomSwitch(
  actor: Character,
  command: SwitchCommand,
  room: Pick<RoomState, 'layout' | 'present' | 'setLight'> | undefined,
  isLast: () => boolean,
  now: number,
): boolean {
  if (!room) return true;
  const plate = room.layout.spots.find(spot => spot.kind === 'switch');
  if (plate) actor.dir = plate.dir;
  actor.setPose('use');
  if (command.phase !== 0) {
    if (actor.stepT < 700) return false;
    actor.setPose('stand');
    return true;
  }
  if (actor.stepT >= 420) {
    command.phase = 1;
    if ((!command.onlyIfLast || isLast()) && (!command.on || room.present)) room.setLight(command.on, now);
  }
  return false;
}
