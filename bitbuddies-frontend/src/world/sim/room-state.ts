// The canvas owns construction timing, occupancy and lighting for each project room.
import type { RoomInfo } from '../../../../shared/types';
import type { RoomTheme } from '../../art/api';
import { BUILD_MS, DISMANTLE_MS } from '../constants';
import type { AreaLayout } from '../layout/types';
import { lightLevel } from './behavior';

/** The phase determines whether the room still occupies the map and how much is painted. */
export type RoomPhase = 'building' | 'ready' | 'dismantling' | 'gone';

type RoomOpening = { phase: RoomPhase; at: number; lit: boolean; slot: number };
const dormantLightAt = -1e9;
const settledLightMs = 10_000;

const construction: Record<RoomPhase, { duration: number; onMap: boolean; fixedProgress: number }> = {
  building: { duration: BUILD_MS, onMap: true, fixedProgress: 0 },
  ready: { duration: 0, onMap: true, fixedProgress: 1 },
  dismantling: { duration: DISMANTLE_MS, onMap: true, fixedProgress: 0 },
  gone: { duration: 0, onMap: false, fixedProgress: 0 },
};

export class RoomState {
  /** Keep the initial layout seed even when the server updates room info. */
  readonly seed: number;
  /** Assigned client floor-plan slot, which can differ from the server ordering. */
  slot: number;
  phase: RoomPhase;
  phaseAt: number;
  listed = true;
  unlistedAt = 0;
  lightOn: boolean;
  lightAt: number;
  /** Agent holding the current switch interaction. */
  switchClaim: string | null = null;
  /** Candidate teardown time, or zero when teardown is not permitted. */
  readyToDismantleAt = 0;
  /** Account markers available to the room plate. */
  accounts: string[] = [];
  /** Kanban board items. */
  board: { status: 'pending' | 'in_progress' | 'completed' }[] = [];
  /** Invalidates the cached static drawing when the room configuration changes. */
  version = 0;
  /** A fading old location after a move. Agents no longer claim it as their project room. */
  ghost = false;

  constructor(public info: RoomInfo, public theme: RoomTheme, public layout: AreaLayout, opening: RoomOpening) {
    this.seed = info.seed;
    this.slot = opening.slot;
    this.phase = opening.phase;
    this.phaseAt = opening.at;
    this.lightOn = opening.lit;
    // A room restored as ready must not flash through the lamp's warm-up.
    this.lightAt = opening.lit ? opening.at - settledLightMs : dormantLightAt;
  }

  get id(): string {
    return this.info.id;
  }

  /** Animation progress for the active phase. */
  progress(now: number): number {
    const { duration, fixedProgress } = construction[this.phase];
    return duration ? Math.min((now - this.phaseAt) / duration, 1) : fixedProgress;
  }

  /** Whether this room still contributes to rendering and navigation. */
  get present(): boolean {
    return construction[this.phase].onMap;
  }

  setPhase(phase: RoomPhase, now: number): void {
    this.phase = phase;
    this.phaseAt = now;
  }

  /** Resume construction from the height already visible on the canvas. */
  rebuild(now: number): void {
    if (this.phase === 'ready' || this.phase === 'building') return;
    const fractionToRestore = this.phase === 'gone' ? 0 : 1 - this.progress(now);
    this.setPhase('building', now - fractionToRestore * construction.building.duration);
  }

  setLight(on: boolean, now: number): void {
    if (this.lightOn === on) return;
    this.lightOn = on;
    this.lightAt = now;
  }

  light(now: number): number {
    return lightLevel(this.lightOn, now - this.lightAt);
  }
}
