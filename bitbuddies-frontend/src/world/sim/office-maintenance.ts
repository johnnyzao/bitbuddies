import type { Character } from './character';
import { needsRosterRefresh } from './office-roster-tick';
import { collectRoomDisplays } from './office-rooms';
import type { RoomState } from './room-state';

type OfficeMaintenance = {
  actors: ReadonlyMap<string, Character>;
  rooms: ReadonlyMap<string, RoomState>;
  refresh(actor: Character): void;
  hasRested(actor: Character, at: number): boolean;
  reconcileLayout(): void;
  reconcileSocial(at: number): void;
  retireSignals(at: number): void;
};

/** Reconcile the actors first, then refresh the view from the resulting office state. */
export function maintainOffice(office: OfficeMaintenance, at: number): void {
  for (const actor of office.actors.values()) {
    if (needsRosterRefresh(actor)) office.refresh(actor);
    const sleepingAtHome = actor.mode === 'idle' && actor.pose === 'sleep' && actor.atSpot === actor.homeSpot;
    if (sleepingAtHome && actor.icon !== 'zzz' && office.hasRested(actor, at)) actor.setIcon('zzz', 1e12, at);
  }
  office.reconcileLayout();
  office.reconcileSocial(at);
  office.retireSignals(at);
  collectRoomDisplays(office.rooms.values(), office.actors.values());
}

/** Renderer and simulation share fixture deadlines. The office clock may be replaced during replay. */
export class OfficeFixtureSignals {
  private readonly deadlines = new Map<string, number>();
  readonly active: ReadonlyMap<string, number> = this.deadlines;
  private first = Infinity;

  pulse(fixture: string, until: number): void {
    this.deadlines.set(fixture, until);
    this.first = Math.min(this.first, until);
  }

  retire(at: number): void {
    if (at <= this.first) return;
    this.first = Infinity;
    for (const [fixture, until] of this.deadlines) {
      if (until < at) this.deadlines.delete(fixture);
      else this.first = Math.min(this.first, until);
    }
  }

  reset(): void {
    this.deadlines.clear();
    this.first = Infinity;
  }
}
