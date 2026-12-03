import { FOOT_DX, FOOT_DY, TILE } from '../constants';
import type { SpotDef } from '../layout/types';
import type { Character } from './character';
import type { Step } from './steps';

export const SPOT_TRAVEL_MS = 180;

type FixtureStep = Extract<Step, { t: 'enter' | 'exit' }>;
export type RoutedStep = Exclude<Step, FixtureStep | { t: 'act' | 'until' | 'do' | 'remove' }>;

type Scene = {
  inspect(id: string | null): SpotDef | undefined | null;
  dock(actor: Character, fixture: SpotDef): void;
  emit(machine: string, stopAt: number): void;
  route(actor: Character, step: RoutedStep, seconds: number, now: number): boolean;
};

type Point = { x: number; y: number };

function transfer(actor: Character, target: Point, dt: number): boolean {
  const started = actor.enterFrom ?? actor;
  const progress = Math.min(1, (actor.stepT + dt * 1000) / SPOT_TRAVEL_MS);
  actor.x = started.x + (target.x - started.x) * progress;
  actor.y = started.y + (target.y - started.y) * progress;
  return progress === 1;
}

function adjustSeat(scene: Scene, actor: Character, step: FixtureStep, first: boolean, dt: number): boolean {
  const taking = step.t === 'enter';
  if (!taking && !actor.atSpot) return true;
  const fixture = scene.inspect(taking ? step.spot : actor.atSpot);
  if (!fixture) {
    if (!taking) {
      actor.atSpot = null;
      actor.seated = false;
      actor.sortY = null;
    }
    return true;
  }

  if (first) {
    actor.enterFrom = { x: actor.x, y: actor.y };
    if (taking && fixture.seated) actor.sortY = fixture.sortY ?? null;
  }
  if (taking) {
    if (!transfer(actor, fixture, dt)) return false;
    scene.dock(actor, fixture);
    actor.setPose(fixture.seated ? 'sit' : 'stand', actor.held);
    return true;
  }

  actor.seated = false;
  actor.setPose('stand', actor.held);
  if (!transfer(actor, { x: TILE * fixture.tx + FOOT_DX, y: TILE * fixture.ty + FOOT_DY }, dt)) return false;
  actor.atSpot = null;
  actor.sortY = null;
  actor.tx = fixture.tx;
  actor.ty = fixture.ty;
  return true;
}

/**
 * Execute the commands that only affect one actor. Routes delegate to the
 * scene because they can touch the elevator, another actor, or the layout.
 */
export function runOfficeStep(scene: Scene, actor: Character, step: Step, dt: number, now: number): boolean {
  const first = !actor.stepStarted;
  actor.stepStarted = true;
  if (step.t === 'enter' || step.t === 'exit') return adjustSeat(scene, actor, step, first, dt);
  if (step.t === 'do') {
    step.fn();
    return true;
  }
  if (step.t === 'remove') {
    actor.gone = true;
    return true;
  }
  if (step.t !== 'act' && step.t !== 'until') return scene.route(actor, step, dt, now);

  if (first && step.dir) actor.dir = step.dir;
  if (step.t === 'until') {
    actor.setPose(step.pose ?? (actor.seated ? 'sit' : 'stand'), step.held ?? actor.held);
    return actor.stepT >= step.maxMs || actor.stepT >= step.minMs && step.cond();
  }
  if (first) {
    if (step.icon) actor.setIcon(step.icon, step.ms, now);
    if (step.machine) scene.emit(step.machine, now + step.ms);
  }
  actor.setPose(step.pose, step.held ?? 'none');
  return actor.stepT >= step.ms;
}
