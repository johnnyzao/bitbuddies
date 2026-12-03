import type { WorldOptions } from '../api';
import { personaFor } from '../social/persona';
import { idleSitMs } from './behavior';
import type { Character } from './character';
import type { RoomState } from './room-state';
import { shellStage } from './shell';
import type { Step } from './steps';

type FrameLoop = {
  discard: (person: Character) => void;
  execute: (person: Character, step: Step, seconds: number, at: number) => boolean;
  plan: (person: Character, at: number) => boolean;
  wait: (person: Character, at: number) => void;
};

function openCommand(frame: FrameLoop, actor: Character): Step | null {
  if (actor.step) return actor.step;
  discardIfRequested(frame, actor);
  actor.stepT = 0;
  actor.stepStarted = false;
  const command = actor.queue.shift() ?? null;
  actor.step = command;
  return command;
}

function discardIfRequested(frame: FrameLoop, actor: Character): void {
  if (!actor.replan) return;
  actor.replan = false;
  frame.discard(actor);
}

/** Snapshot reconciliation requests replans. A running command owns the frame until it completes. */
export function advanceOfficeActor(frame: FrameLoop, actor: Character, seconds: number, at: number): void {
  const ms = seconds * 1_000;
  actor.animT += ms;
  actor.updateLane(seconds);
  if (actor.icon && (at >= actor.iconUntil || (actor.icon === 'zzz' && actor.pose !== 'sleep'))) actor.icon = null;
  if (actor.mode === 'shell' && actor.shellSince) actor.shellStage = shellStage(at - actor.shellSince);

  const command = openCommand(frame, actor);
  if (!command) {
    if (at >= actor.thinkAt && !frame.plan(actor, at)) actor.thinkAt = at + 400;
    if (!actor.step && actor.queue.length === 0) frame.wait(actor, at);
    return;
  }
  const finished = frame.execute(actor, command, seconds, at);
  actor.stepT += ms;
  if (finished) {
    actor.step = null;
    discardIfRequested(frame, actor);
  }
}

type PlanSearch = {
  room: (id: string) => RoomState | undefined;
  seat: (person: Character) => void;
  ownsSwitch: (room: RoomState) => boolean;
  leave: (person: Character, at: number) => boolean;
  deliver: (person: Character, at: number) => boolean;
  lobby: (person: Character, room?: RoomState) => boolean;
  overflow: (person: Character, room: RoomState) => boolean;
  home: (person: Character, at: number) => boolean;
  outside: (person: Character, at: number) => boolean;
  isQuiet: (person: Character, at: number) => boolean;
  hasCompany: (person: Character, at: number) => boolean;
  invite: (person: Character, at: number) => boolean;
  pace: () => WorldOptions['liveliness'];
};

export function proposeOfficePlan(plan: PlanSearch, actor: Character, at: number): boolean {
  if (actor.gone) return false;
  switch (actor.mode) {
    case 'leave': return plan.leave(actor, at);
    case 'deliver': return plan.deliver(actor, at);
  }
  const room = plan.room(actor.roomId);
  if (!room?.present) return plan.lobby(actor, room);
  plan.seat(actor);
  if (!actor.homeSpot) return plan.overflow(actor, room);
  actor.standTile = null;
  if (!room.lightOn && room.phase !== 'dismantling' && !plan.ownsSwitch(room) && switchRoute(actor, room)) return true;
  if (actor.atSpot !== actor.homeSpot) return plan.home(actor, at);

  actor.arriving = false;
  const wait = () => idleSitMs(actor.rng, plan.pace());
  if (actor.mode === 'idle' && !plan.isQuiet(actor, at)) {
    actor.nextOutingAt ||= at + wait();
    if (at < actor.nextOutingAt) return false;
    if (plan.outside(actor, at)) return true;
    actor.nextOutingAt = at + wait();
  }
  if (actor.mode === 'shell') {
    actor.nextSocialAt ||= at + wait() * 1.3;
    if (at < actor.nextSocialAt) return false;
    actor.nextSocialAt = at + wait() * 1.3;
    const threshold = 0.5 + personaFor(actor.info.seed).sociability * 0.4;
    return plan.hasCompany(actor, at) && actor.rng() < threshold && plan.invite(actor, at);
  }
  return false;
}

function switchRoute(actor: Character, room: RoomState): boolean {
  room.switchClaim = actor.id;
  const mark = room.layout.spots.find(spot => spot.kind === 'switch');
  if (!mark) return false;
  if (actor.atSpot) actor.queue.push({ t: 'exit' });
  actor.queue.push(
    { t: 'go', tx: mark.tx, ty: mark.ty, fx: mark.x, fy: mark.y, dir: mark.dir, run: actor.mode === 'wait' },
    { t: 'until', cond: () => room.phase === 'ready', minMs: 0, maxMs: 6_000, dir: mark.dir },
    { t: 'switch', room: room.id, on: true, phase: 0 },
    { t: 'do', fn: () => { if (room.switchClaim === actor.id) room.switchClaim = null; } },
  );
  return true;
}
