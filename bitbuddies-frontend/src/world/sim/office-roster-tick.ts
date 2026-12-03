import type { Character } from './character';

type ActorClock = Pick<Character, 'missingSince' | 'leaving' | 'gone'>;

export interface OfficeRosterServices<T extends ActorClock> {
  refresh(actor: T): void;
  advance(actor: T, delta: number, time: number): void;
  advancePlayer(delta: number, time: number): void;
  release(id: string): void;
  maintain(time: number): void;
}

/** An actor completes its exit during its own step, but is retired after the player phase. */
export class OfficeRosterTick<T extends ActorClock> {
  private readonly retired: string[] = [];
  private nextMaintenance = 0;

  constructor(private readonly departureDelay: number, private readonly refreshPeriod = 1000) {}

  run(actors: Map<string, T>, time: number, delta: number, service: OfficeRosterServices<T>): void {
    this.retired.length = 0;
    const confirmedMissingBefore = time - this.departureDelay;
    for (const [id, actor] of actors) {
      const { missingSince, leaving } = actor;
      if (!leaving && missingSince !== null && missingSince <= confirmedMissingBefore) service.refresh(actor);
      service.advance(actor, delta, time);
      if (actor.gone) this.retired.push(id);
    }
    service.advancePlayer(delta, time);
    for (const id of this.retired) {
      service.release(id);
      actors.delete(id);
    }
    // Hidden tabs do not cause a burst of missed maintenance ticks.
    if (time >= this.nextMaintenance) {
      this.nextMaintenance = time + this.refreshPeriod;
      service.maintain(time);
    }
  }
}

export function needsRosterRefresh(actor: Pick<Character, 'leaving' | 'info' | 'mode'>): boolean {
  if (actor.leaving) return false;
  const { kind, status, shells } = actor.info;
  return kind === 'sub' || actor.mode === 'shell' || (status === 'working' && Boolean(shells?.length));
}
