import type { SpotDef } from '../layout/types';
import type { Character } from './character';
import type { RoomPhase, RoomState } from './room-state';
import type { Step } from './steps';

const MAX_STEPS_PER_ACTOR = 60;
const SEATED_MODES: ReadonlySet<Character['mode']> = new Set(['work', 'wait', 'idle', 'shell']);
const settledRoomAge = 10_000;
const completed: Partial<Record<RoomPhase, RoomPhase>> = { building: 'ready', dismantling: 'gone' };

/** A hidden tab resumes with completed building work before the roster claims its places. */
export function completeOfficeBuilds(rooms: Iterable<RoomState>, now: number): void {
  const settledAt = now - settledRoomAge;
  for (const room of rooms) {
    const phase = completed[room.phase];
    if (phase) room.setPhase(phase, phase === 'ready' ? settledAt : now);
    room.lightAt = settledAt;
  }
}

/** Reset shift-local switches after all resumed figures have been placed. */
export function settleOfficeSwitches(rooms: Iterable<RoomState>, now: number, hasOccupants: (room: RoomState) => boolean): void {
  const settledAt = now - settledRoomAge;
  for (const room of rooms) {
    if (room.present && hasOccupants(room)) room.setLight(true, settledAt);
    room.switchClaim = null;
  }
}

interface ResumeOperations {
  finish(actor: Character, step: Step): void;
  remove(actor: Character): void;
  home(actor: Character): SpotDef | undefined;
  seat(actor: Character, anchor: SpotDef): void;
  stand(actor: Character): void;
  schedule(actor: Character): void;
}

/** Restore the office after an inactive tab without advancing the simulation clock once per queued step. */
export function settleOfficeRoster(actors: Iterable<Character>, plan: ResumeOperations): void {
  for (const actor of Array.from(actors)) {
    let remaining = MAX_STEPS_PER_ACTOR;
    while (!actor.gone && remaining-- > 0) {
      const step = actor.step ?? actor.queue.shift() ?? null;
      if (!step) break;
      actor.step = step;
      plan.finish(actor, step);
      actor.step = null;
    }
    actor.gathering = null;
    if (actor.leaving || actor.gone) {
      actor.gone = true;
      plan.remove(actor);
      continue;
    }
    Object.assign(actor, { alpha: 1, inside: false, arriving: false, hiddenUntil: 0, stepT: 0 });
    if (!SEATED_MODES.has(actor.mode)) continue;
    actor.reactUntil = 0;
    const anchor = plan.home(actor);
    if (anchor) {
      plan.seat(actor, anchor);
      actor.standTile = null;
    } else {
      Object.assign(actor, { atSpot: null, seated: false, sortY: null });
      plan.stand(actor);
    }
    plan.schedule(actor);
  }
}
