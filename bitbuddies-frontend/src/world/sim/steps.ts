// Steps in a character's action queue. Created in the planning (never by frame).
import type { Dir, HeldItem, IconName, Pose } from '../../art/api';
import type { Gathering } from '../social/gathering';
import type { OfficeRoute } from './office-route';

export type Step =
  /** Walk (or run) to the tile (tx, ty); then optionally to the fine position (fx, fy) and turn to `dir` . */
  | { t: 'go'; tx: number; ty: number; run?: boolean; fx?: number; fy?: number; dir?: Dir; held?: HeldItem; route?: OfficeRoute }
  /** Fits the spot (seat or point of use). Requires to be in the approximation tile. */
  | { t: 'enter'; spot: string }
  /** Exits the current spot back to the approach tile (uplift). */
  | { t: 'exit' }
  /** Stay in a pose for a while. */
  | { t: 'act'; pose: Pose; ms: number; held?: HeldItem; dir?: Dir; icon?: IconName; machine?: string; seated?: boolean }
  /** Expects a condition (or maximum time) in a pose. */
  | { t: 'until'; cond: () => boolean; minMs: number; maxMs: number; pose?: Pose; held?: HeldItem; dir?: Dir }
  /** Comes up in the elevator and comes out to the front tile. */
  | { t: 'elevOut'; elev: number; phase: number }
  /** Get in the elevator and get lost. */
  | { t: 'elevIn'; elev: number; phase: number }
  /** Uses the bathroom cabin: enter, disappear, door closes; then leave. */
  | { t: 'stall'; spot: string; ms: number; phase: number }
  /** Liga/desliga the room light on the switch (needs to be on the switch spot). */
  | { t: 'switch'; room: string; on: boolean; phase: number; onlyIfLast?: boolean }
  /** Participate in a wheel (TV, game, chat...) until it is finished; the pose comes from the director ( social/social.ts). */
  | { t: 'gather'; g: Gathering }
  /** Immediate collateral effect. */
  | { t: 'do'; fn: () => void }
  /** Remove the character from the world. */
  | { t: 'remove' };
