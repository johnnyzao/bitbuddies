import type { SoundCue } from './api';
import type { Camera } from './camera';
import type { Sim } from './sim/sim';

const KEYBOARD_SAMPLE_MS = 160;
const RALLY_TRIP_MS = 1_100;

interface Point { x: number; y: number }
type Emitter = (event: SoundCue) => void;

function listeningArea(camera: Camera) {
  const top = camera.screenToWorld(0, 0);
  const bottom = camera.screenToWorld(camera.viewW, camera.viewH);
  const mid = (top.x + bottom.x) / 2;
  const radius = Math.max(1, (bottom.x - top.x) / 2);
  return {
    level: Math.max(0.45, Math.min(1, 0.25 + camera.zoom * 0.25)),
    contains: (point: Point, margin: number) => point.x > top.x - margin && point.y > top.y - margin &&
      point.x < bottom.x + margin && point.y < bottom.y + margin,
    balance: (x: number) => Math.max(-0.7, Math.min(0.7, (x - mid) / radius * 0.7)),
  };
}
type Area = ReturnType<typeof listeningArea>;

class Population {
  count = 0;
  private x = 0;
  private y = 0;

  include(point: Point): void { this.count++; this.x += point.x; this.y += point.y; }
  center(): Point | undefined {
    return this.count ? { x: this.x / this.count, y: this.y / this.count } : undefined;
  }
}

/** Projects the local simulation into sound requests. Playback and timbre are handled outside the world. */
export class SoundCues {
  private readonly liftPosition: number[] = [];
  private lastTypingSample = 0;
  private typeAfter = 0;
  private arcadeAfter = 0;
  private previousBeat = new Map<number, number>();
  private currentBeat = new Map<number, number>();

  constructor(private readonly sim: Sim, private readonly camera: Camera, private readonly random: () => number = Math.random) {}

  update(now: number, emit: Emitter): void {
    const area = listeningArea(this.camera);
    this.lifts(area, emit);
    this.workspace(now, area, emit);
    this.recreation(now, area, emit);
  }

  private lifts(area: Area, emit: Emitter): void {
    for (const [index, lift] of this.sim.elevators.entries()) {
      if (!lift) continue;
      const previous = this.liftPosition[index];
      const position = lift.door;
      this.liftPosition[index] = position;
      if (previous === undefined || previous > 0.01 || position <= 0.01) continue;
      const anchor = this.sim.spots.get(lift.spotId);
      if (anchor) emit({ kind: 'elevator', gain: area.contains(anchor, 24) ? 1 : 0.5, pan: area.balance(anchor.x) });
    }
  }

  private workspace(now: number, area: Area, emit: Emitter): void {
    if (now - this.lastTypingSample < KEYBOARD_SAMPLE_MS) return;
    this.lastTypingSample = now;
    if (now < this.typeAfter) return;
    const typists = new Population();
    for (const actor of this.sim.chars.values()) {
      if (actor.inside || actor.leaving || !(actor.alpha > 0.5) || !actor.seated) continue;
      if (actor.mode === 'work' && actor.pose === 'type' && area.contains(actor, 16)) typists.include(actor);
    }
    const center = typists.center();
    const count = typists.count;
    if (!center || this.random() > Math.min(0.8, 0.3 + 0.12 * count)) return;
    this.typeAfter = now + (700 + this.random() * 1500) / Math.sqrt(Math.min(count, 6));
    emit({ kind: 'keys', gain: area.level * Math.min(1, 0.6 + 0.1 * count), pan: area.balance(center.x), count: 2 + Math.floor(this.random() * 5) });
  }

  private recreation(now: number, area: Area, emit: Emitter): void {
    for (const game of this.sim.social.gatherings) {
      if (game.phase !== 'run' || (game.kind !== 'arcade' && game.kind !== 'pingpong')) continue;
      const players = new Population();
      for (const member of game.members) {
        if (member.left || member.role !== 'player') continue;
        const actor = this.sim.chars.get(member.id);
        if (actor) players.include(actor);
      }
      const center = players.center();
      if (!center || !area.contains(center, 24)) continue;
      if (game.kind === 'arcade') {
        if (now >= this.arcadeAfter) {
          this.arcadeAfter = now + 500 + this.random() * 900;
          emit({ kind: 'arcade', gain: area.level * 0.8, pan: area.balance(center.x) });
        }
      } else {
        const cycle = (now - game.startAt) % (RALLY_TRIP_MS * 2);
        const beat = Math.floor(cycle / (RALLY_TRIP_MS / 2));
        const last = this.currentBeat.get(game.id) ?? this.previousBeat.get(game.id);
        this.currentBeat.set(game.id, beat);
        if (last !== undefined && last !== beat) emit({ kind: beat % 2 === 0 ? 'pingpong' : 'table', gain: area.level, pan: area.balance(center.x) });
      }
    }
    [this.previousBeat, this.currentBeat] = [this.currentBeat, this.previousBeat];
    this.currentBeat.clear();
  }
}
