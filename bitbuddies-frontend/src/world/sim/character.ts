// Status of a character: position, pose, animation, row of steps and visual markers.
import type { AgentInfo } from '../../../../shared/types';
import type { Appearance, Dir, HeldItem, IconName, Pose } from '../../art/api';
import { mulberry32 } from '../../../../shared/hash';
import { FOOT_DX, FOOT_DY, TILE } from '../constants';
import type { Mode } from './behavior';
import type { Gathering } from '../social/gathering';
import type { SpotDef } from '../layout/types';
import type { ShellStage } from './shell';
import type { Step } from './steps';

const walkingLane: Readonly<Record<Dir, readonly [number, number]>> = {
  up: [1, 0],
  down: [1, 0],
  left: [0, 0.6],
  right: [0, 0.6],
};
const centeredLane = [0, 0] as const;
const easeLane = (current: number, target: number, pace: number) => {
  const next = current + (target - current) * pace;
  return Math.abs(next) < 0.05 ? 0 : next;
};

function motionProfile(seed: number): { pace: number; track: number } {
  // Keep the visual draws on a separate stream from decisions and conversations.
  const draw = mulberry32((seed ^ 0x51ed27a3) >>> 0);
  const pace = draw();
  const track = draw();
  return { pace: 0.92 + pace * 0.16, track: Math.round((track * 2 - 1) * 3.5) };
}

export class Character {
  readonly id: string;
  readonly rng: () => number;

  // position (world px; feet) and logical tile (always walkable when stopped)
  x = 0;
  y = 0;
  tx = 0;
  ty = 0;
  dir: Dir = 'down';
  private motion: { pose: Pose; held: HeldItem; elapsed: number } = { pose: 'stand', held: 'none', elapsed: 0 };
  get pose(): Pose { return this.motion.pose; }
  get held(): HeldItem { return this.motion.held; }
  set held(item: HeldItem) { this.motion.held = item; }
  seated = false;
  alpha = 1;
  visible = true;
  /** Forced depth (seats). null = uses y. */
  sortY: number | null = null;
  /** Time (ms) in the current pose, to choose the animation frame. */
  get animT(): number { return this.motion.elapsed; }
  set animT(elapsed: number) { this.motion.elapsed = elapsed; }

  // behaviour
  mode: Mode = 'idle';
  queue: Step[] = [];
  step: Step | null = null;
  stepT = 0;
  stepStarted = false;
  /** Replan as soon as the current step (not interruptable) ends. */
  replan = false;
  /** Work mesa/banqueta/ponto Spot (reserved as long as the character exists). */
  homeSpot: string | null = null;
  /** Current interaction spot, such as a seat or a machine, away from the home desk. */
  atSpot: string | null = null;
  /** Temporary spots booked during a walk. */
  tempSpots: string[] = [];
  roomId: string;
  leaving = false;
  gone = false;
  arriving = false;
  missingSince: number | null = null;
  /** Next walk of idle (ms epoch). */
  nextOutingAt = 0;
  /** Wheel of which it participates (or on the way to it). */
  gathering: Gathering | null = null;
  /** Who expects a shell: next attempt to enter a wheel (ms epoch; 0 = schedule). */
  nextSocialAt = 0;
  /** Draw only after this instant (row in the elevator). */
  hiddenUntil = 0;
  /** Hidden (within cabin or closed elevator). */
  inside = false;
  /** Next time the planner can rotate (avoids replanning at each frame without need). */
  thinkAt = 0;
  /** Subagent already gave his father the results. */
  delivered = false;
  /** End of cabin use (ms epoch). */
  stallUntil = 0;
  /** Starting point for the short interpolation into or out of a seat. */
  enterFrom: { x: number; y: number } | null = null;
  /** Occupied room: piece where you work standing (no place reserved). */
  standTile: { x: number; y: number } | null = null;
  /** Own rhythm of the walk (± 8% ), for those who go out together do not walk in perfect row. */
  readonly speedK: number;
  /** Sideband (px) on the floor: two characters on the same path do not overlap. */
  readonly lane: number;
  /** Current visual shift (px), smoothed towards the track while walking. */
  offX = 0;
  offY = 0;

  // The animation clock and the two timed presentation channels have separate lifetimes.
  private glyph: { value: IconName | null; from: number; to: number } = { value: null, from: 0, to: 0 };
  private caption: { text: string; icon: string; from: number; to: number } | null = null;
  get icon(): IconName | null { return this.glyph.value; }
  set icon(value: IconName | null) { this.glyph.value = value; }
  get iconAt(): number { return this.glyph.from; }
  get iconUntil(): number { return this.glyph.to; }
  get bubbleText(): string | null { return this.caption?.text ?? null; }
  get bubbleIcon(): string { return this.caption?.icon ?? ''; }
  get bubbleAt(): number { return this.caption?.from ?? 0; }
  get bubbleUntil(): number { return this.caption?.to ?? 0; }
  /** Mini-balloon conversation (emoji). */
  chatEmoji = '';
  chatUntil = 0;
  /** Short talk (balloon with text) of the wheels: invitations, chat, cheers, bets. */
  sayText = '';
  sayAt = 0;
  sayUntil = 0;
  lastActivityId: string | null = null;
  activityChangedAt = 0;

  // shell waiting (shell mode; sim/shell.ts rules)
  /** Start (epoch ms) of the current wait: the oldest shell. 0 = is not waiting. */
  shellSince = 0;
  /** How many shells do you expect (the hourglass "×N"). */
  shellCount = 0;
  shellLabel = '';
  /** Stage of gag (recalculated at each frame by the age of waiting). */
  shellStage: ShellStage | null = null;
  /** When you entered shell mode (world clock): balloon rhythm in important mode. */
  shellEnteredAt = 0;
  /** Cached balloon text: redone only when the displayed time changes (no new string by frame). */
  shellText = '';
  shellTextKey = -1;
  /**
   * Reaction at the end of a shell (commemoration/lating) in progress until this instant: a mode change does not
   * interrupt it (the queue ends back at the table and the planner follows the current status).
   */
  reactUntil = 0;
  /** `at` of the latest 'ShellDone' activity already treated (the ones prior to arrival do not celebrate). */
  shellDoneAt = 0;
  /** Render: Next popcorn jumping out of the bucket (epoch ms). */
  popcornAt = 0;

  constructor(public info: AgentInfo, public appearance: Appearance) {
    const motion = motionProfile(info.seed);
    this.id = info.id;
    this.roomId = info.roomId;
    this.rng = mulberry32((info.seed ^ 0x9e3779b9) >>> 0);
    this.speedK = motion.pace;
    this.lane = motion.track;
  }

  /** Draw on a narrow lane while walking and ease back to the tile centre at rest. */
  updateLane(dt: number): void {
    const [across, down] = this.pose === 'walk' || this.pose === 'run' ? walkingLane[this.dir] : centeredLane;
    const pace = Math.min(1, dt * 5);
    this.offX = easeLane(this.offX, this.lane * across, pace);
    this.offY = easeLane(this.offY, this.lane * down, pace);
  }

  /** Put your feet at the standard point of a tile. */
  placeAtTile(tx: number, ty: number): void {
    this.relocate(tx, ty, tx * TILE + FOOT_DX, ty * TILE + FOOT_DY);
  }

  /** A fixture can offset feet and depth independently of its navigation tile. */
  occupyAnchor(spot: SpotDef): void {
    this.relocate(spot.tx, spot.ty, spot.x, spot.y);
    this.dir = spot.dir;
    this.atSpot = spot.id;
    this.seated = Boolean(spot.seated);
    this.sortY = spot.sortY ?? null;
  }

  private relocate(tx: number, ty: number, footX: number, footY: number): void {
    this.tx = tx;
    this.ty = ty;
    this.x = footX;
    this.y = footY;
  }

  setPose(pose: Pose, held: HeldItem = 'none'): void {
    // Props can change during a stride. Only entering another pose starts a new clip.
    if (pose === this.motion.pose) {
      this.motion.held = held;
      return;
    }
    this.motion = { pose, held, elapsed: 0 };
  }

  setIcon(value: IconName | null, duration: number, at: number): void {
    this.glyph = { value, from: at, to: value === null ? 0 : at + duration };
  }

  showBubble(icon: string, text: string, duration: number, at: number): void {
    this.caption = { text, icon, from: at, to: at + duration };
  }

  depth(): number {
    return this.sortY ?? this.y;
  }
}

/** Dominant direction of a displacement. */
export function dirOf(dx: number, dy: number, fallback: Dir): Dir {
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const axis = horizontal ? dx : dy;
  if (Math.abs(axis) < 0.01) return fallback;
  if (axis > 0) return horizontal ? 'right' : 'down';
  return horizontal ? 'left' : 'up';
}

/** A direction looking at B. */
export function facing(ax: number, ay: number, bx: number, by: number): Dir {
  return dirOf(bx - ax, by - ay, 'down');
}
