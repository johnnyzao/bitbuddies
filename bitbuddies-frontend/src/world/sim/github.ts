// GitHub in the office, side of the simulation: the party and alarm of the rooms arriving in the snapshot
// ( RoomInfo .effect), with server times converted to the browser clock, and
// celebration of the characters at the beginning of the party. The drawing (confete, gyroflex, red tone in the
// floor, track and balloon "!") is in render/github-fx.ts.
import type { RoomEffect, RoomInfo } from '../../../../shared/types';
import { celebrate } from './office-room-celebration';
import type { Sim } from './sim';

export { celebrate, cheerDelay, PARTY_CHEER_MS } from './office-room-celebration';

/** Active effect in a room, on the navigator clock. */
export interface RoomFx {
  roomId: string;
  kind: 'party' | 'alarm';
  text: string;
  /** Responsible agent (whom abriu/mergeou ; who saw CI fail). */
  agentId?: string;
  /** Server `at`: identifies the effect (other value = new effect, animation starts again). */
  key: number;
  /** Start and end on the browser clock. */
  start: number;
  end: number;
  /** Whoever celebrated this party already. */
  cheered: Set<string>;
  /** Forced by debug (roomEffect ): snapshot does not delete. */
  sticky?: boolean;
}

/** Party with less time than this ahead doesn't start a new celebration. */
const CHEER_MIN_LEFT_MS = 3_000;

/** Conciliate the effects of the rooms with the snapshot. Pure (without DOM ), testable. */
export class RoomFxState {
  readonly active = new Map<string, RoomFx>();

  /**
   * Apply snapshot effects. Server and browser clocks may differ: what counts is how much has passed and how much
   * is missing from the server itself ( `serverTime` ).
   */
  sync(rooms: readonly RoomInfo[], serverTime: number, now: number): void {
    const retired = new Set<string>();
    for (const [id, effect] of this.active) if (!effect.sticky) retired.add(id);
    for (const { id, effect } of rooms) {
      if (!effect || effect.until <= serverTime) continue;
      retired.delete(id);
      this.receive(id, effect, serverTime, now);
    }
    for (const id of retired) this.active.delete(id);
  }

  private receive(roomId: string, effect: RoomEffect, sourceAt: number, arrivedAt: number): void {
    const remaining = effect.until - sourceAt;
    const content = { text: effect.text, agentId: effect.agentId, end: arrivedAt + remaining };
    const current = this.active.get(roomId);
    if (current?.key === effect.at && current.kind === effect.kind) {
      Object.assign(current, content);
      return;
    }
    const age = Math.max(0, Math.min(sourceAt - effect.at, effect.until - effect.at));
    this.active.set(roomId, { ...content, roomId, key: effect.at, kind: effect.kind, start: arrivedAt - age, cheered: new Set() });
  }

  get(roomId: string, now: number): RoomFx | undefined {
    const fx = this.active.get(roomId);
    if (fx && fx.end > now) return fx;
  }

  alarmOwner(agentId: string, now: number): RoomFx | undefined {
    for (const [id, entry] of this.active) {
      if (entry.agentId === agentId && entry.kind === 'alarm' && this.get(id, now)) return entry;
    }
  }

  update(sim: Sim, now: number): void {
    for (const [id, effect] of this.active) {
      const remaining = effect.end - now;
      if (effect.end <= now) {
        this.active.delete(id);
      } else if (remaining >= CHEER_MIN_LEFT_MS && effect.kind === 'party') {
        celebrate(sim, effect, now);
      }
    }
  }
}
