import type { SpotDef } from '../layout/types';
import type { Character } from './character';
import type { Step } from './steps';

type PlanOwner = Pick<Character, 'id' | 'roomId' | 'step' | 'queue' | 'replan' | 'stallUntil' | 'thinkAt' | 'homeSpot' | 'tempSpots' | 'gathering' | 'chatUntil'>;
type ReservationOwner = Pick<PlanOwner, 'id' | 'homeSpot' | 'tempSpots'>;

interface OfficePlanServices<T extends PlanOwner> {
  claim(spot: string, owner: string): boolean;
  free(spot: string, owner: string): void;
  yieldSwitch(room: string, owner: string): void;
  exitGroup(owner: T, now: number): void;
}

const FLEXIBLE = new Set<Step['t']>(['act', 'do', 'gather', 'go', 'until']);

type Cut = { kind: 'now' } | { kind: 'threshold'; releaseAt?: number };
function cutAt(owner: PlanOwner, now: number): Cut {
  const action = owner.step;
  if (!action || FLEXIBLE.has(action.t)) return { kind: 'now' };
  if (action.t !== 'stall' || action.phase > 1) return { kind: 'threshold' };
  return { kind: 'threshold', releaseAt: Math.min(now + 2_000, owner.stallUntil ?? 0) };
}

/** Voluntary plans own temporary resources separately from the actor's permanent home. */
export class OfficePlanLedger<T extends PlanOwner = PlanOwner> {
  constructor(private readonly io: OfficePlanServices<T>) {}

  interruptible(action: Step): boolean { return FLEXIBLE.has(action.t); }

  interrupt(owner: T, now: number): void {
    const cut = cutAt(owner, now);
    if (cut.kind === 'now') { this.cancel(owner, now); return; }
    owner.replan = true;
    if (cut.releaseAt !== undefined) owner.stallUntil = cut.releaseAt;
  }

  cancel(owner: T, now: number): void {
    // Drop the plan before notifying its owners. A group can synchronously ask
    // about the actor again and must see that the old route is already gone.
    owner.step = null;
    owner.queue.splice(0);
    owner.thinkAt = 0;
    this.unclaim(owner);
    this.io.yieldSwitch(owner.roomId, owner.id);
    if (owner.gathering) this.io.exitGroup(owner, now);
    owner.chatUntil = 0;
  }

  claim(owner: ReservationOwner, anchor: SpotDef): boolean {
    if (!this.io.claim(anchor.id, owner.id)) return false;
    owner.tempSpots.push(anchor.id);
    return true;
  }

  unclaim(owner: ReservationOwner): void {
    for (const spot of owner.tempSpots.splice(0)) {
      if (spot !== owner.homeSpot) this.io.free(spot, owner.id);
    }
  }
}
