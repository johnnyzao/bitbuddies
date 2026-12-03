import { describe, expect, it, vi } from 'vitest';
import { FOOT_DX, FOOT_DY, TILE } from '../constants';
import type { Character } from './character';
import { Elevator } from './elevator';
import { operateLift, operateRoomSwitch, useStall } from './office-thresholds';
import type { RoomState } from './room-state';
import type { Step } from './steps';

const spot = { id: 'inside-stall', furnitureId: 'stall-front', x: 52, y: 29, tx: 3, ty: 2 };
const landing = { x: 3 * TILE + FOOT_DX, y: 2 * TILE + FOOT_DY };

function agent() {
  return {
    id: 'a', ...landing, tx: 1, ty: 1, alpha: 1, inside: false, hiddenUntil: 1000,
    setPose: vi.fn(),
  } as unknown as Character;
}

describe('office thresholds', () => {
  it('reveals an arrival behind an open door and retains the lease until they reach the floor', () => {
    const actor = agent();
    actor.inside = true;
    const lift = new Elevator(0, spot.id);
    const command: Extract<Step, { t: 'elevOut' }> = { t: 'elevOut', elev: 0, phase: 0 };
    expect(operateLift(actor, command, lift, spot, 0.1, 999)).toBe(false);
    expect([actor.alpha, command.phase, lift.load]).toEqual([0, 0, 0]);
    operateLift(actor, command, lift, spot, 0.1, 1000);
    expect([command.phase, lift.load]).toEqual([1, 1]);
    lift.door = 2.4;
    operateLift(actor, command, lift, spot, 0.1, 1100);
    expect([actor.inside, actor.alpha]).toEqual([true, 0]);
    lift.door = 2.5;
    operateLift(actor, command, lift, spot, 0.1, 1200);
    expect([actor.inside, actor.alpha, command.phase]).toEqual([false, 0.5, 1]);
    lift.door = 4;
    operateLift(actor, command, lift, spot, 0.1, 1300);
    expect(command.phase).toBe(2);
    expect(operateLift(actor, command, lift, spot, 1, 2300)).toBe(true);
    expect(actor).toMatchObject({ ...landing, tx: spot.tx, ty: spot.ty, dir: 'down', alpha: 1 });
    expect(lift.load).toBe(0);
  });

  it('keeps a departure visible and the door leased until after the actor crosses the threshold', () => {
    const actor = agent();
    const lift = new Elevator(0, spot.id);
    const command: Extract<Step, { t: 'elevIn' }> = { t: 'elevIn', elev: 0, phase: 0 };
    operateLift(actor, command, lift, spot, 0.1, 1000);
    expect([command.phase, lift.load, actor.dir]).toEqual([0, 1, 'up']);
    lift.door = 4;
    operateLift(actor, command, lift, spot, 0.1, 1100);
    operateLift(actor, command, lift, spot, 1, 2100);
    expect(actor).toMatchObject({ x: spot.x, y: spot.y - 6, alpha: 1, inside: false, dir: 'down' });
    expect(command.phase).toBe(2);
    expect(operateLift(actor, command, lift, spot, 0.1, 2200)).toBe(false);
    expect(lift.load).toBe(1);
    expect(operateLift(actor, command, lift, spot, 0.3, 2500)).toBe(true);
    expect([actor.inside, actor.alpha, lift.load]).toEqual([true, 0, 0]);
  });

  it('closes a stall only after entering and reopens it before leaving', () => {
    const actor = agent();
    const command: Extract<Step, { t: 'stall' }> = { t: 'stall', phase: 0, ms: 750, spot: spot.id };
    const occupied = new Set<string>();
    expect(useStall(actor, command, spot, occupied, 1, 1000)).toBe(false);
    expect(actor).toMatchObject({ inside: true, stallUntil: 1750, alpha: 0 });
    expect([...occupied]).toEqual(['stall-front']);
    useStall(actor, command, spot, occupied, 0.1, 1749);
    expect(actor.inside).toBe(true);
    useStall(actor, command, spot, occupied, 0.1, 1750);
    expect([actor.inside, occupied.size, command.phase]).toEqual([false, 0, 2]);
    expect(useStall(actor, command, spot, occupied, 1, 2750)).toBe(true);
    expect(actor).toMatchObject({ ...landing, tx: spot.tx, ty: spot.ty, alpha: 1, dir: 'down' });
  });

  it('checks the last occupant at the switch contact and ignores turn-on for retired rooms', () => {
    const actor = agent();
    const layout = { spots: [{ kind: 'switch', dir: 'left' }] } as RoomState['layout'];
    const room = { present: true, layout, setLight: vi.fn() };
    const command: Extract<Step, { t: 'switch' }> = { t: 'switch', room: 'p', on: false, onlyIfLast: true, phase: 0 };
    const last = vi.fn(() => false);
    actor.stepT = 419;
    operateRoomSwitch(actor, command, room, last, 1000);
    expect(last).not.toHaveBeenCalled();
    actor.stepT = 420;
    operateRoomSwitch(actor, command, room, last, 1100);
    expect(last).toHaveBeenCalledOnce();
    expect(room.setLight).not.toHaveBeenCalled();
    actor.stepT = 700;
    expect(operateRoomSwitch(actor, command, room, last, 1300)).toBe(true);
    expect(actor.dir).toBe('left');

    const turnOn = { ...command, on: true, onlyIfLast: false, phase: 0 };
    actor.stepT = 420;
    operateRoomSwitch(actor, turnOn, { ...room, present: false }, last, 2000);
    expect(room.setLight).not.toHaveBeenCalled();
    operateRoomSwitch(actor, { ...turnOn, phase: 0 }, room, last, 2100);
    expect(room.setLight).toHaveBeenCalledWith(true, 2100);
  });
});
