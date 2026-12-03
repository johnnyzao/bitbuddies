import type { AgentInfo } from '../../../../shared/types';
import type { ArtModule } from '../../art/api';
import type { WorldOptions } from '../api';
import type { SpotDef, SpotKind } from '../layout/types';
import { idleSitMs, isLongIdle } from './behavior';
import { Character } from './character';
import type { Elevator } from './elevator';
import { sampleUnclaimedSpot } from './office-breaks';
import { latestShellDone } from './shell';
import type { SpotRegistry } from './spots';

const idleSeats: SpotKind[] = ['sofa', 'armchair', 'beanbag', 'cafe_seat'];

export function newOfficeActor(report: AgentInfo, appearance: ArtModule['appearanceFromSeed']): Character | null {
  let costume: ReturnType<typeof appearance>;
  try {
    const { seed, look, kind, parts } = report;
    costume = appearance(report.appearanceSeed ?? seed, { look, sub: kind === 'sub', parts });
  } catch { return null; }
  const actor = new Character(report, costume);
  actor.lastActivityId = report.activity?.id ?? null;
  actor.shellDoneAt = latestShellDone(report)?.at ?? 0;
  return actor;
}

export function leastBusyLift(lifts: readonly Elevator[], draw: () => number): Elevator {
  let chosen = lifts[0];
  for (const lift of lifts) {
    const gap = lift.load - chosen.load;
    if (gap < 0 || (gap === 0 && draw() < 0.5)) chosen = lift;
  }
  return chosen;
}

export function stageArrival(actor: Character, lift: Elevator, anchor: SpotDef, at: number): void {
  actor.placeAtTile(anchor.tx, anchor.ty);
  actor.x = anchor.x;
  actor.y = anchor.y - 6;
  actor.dir = 'down';
  actor.alpha = 0;
  actor.inside = true;
  actor.arriving = true;
  const turn = lift.reserveAppear(at);
  actor.hiddenUntil = actor.info.kind === 'sub' ? turn + Math.floor(actor.rng() * 600) : turn;
  actor.queue.push({ t: 'elevOut', elev: lift.index, phase: 0 });
}

type Seating = {
  spots: SpotRegistry;
  snap: (actor: Character, spot: SpotDef) => void;
  unclaim: (actor: Character) => void;
  stand: (actor: Character) => void;
  assign: (actor: Character) => void;
  pace: () => WorldOptions['liveliness'];
};

/** Place the first snapshot immediately and keep at least one resident near each project desk. */
export function settleInitialActor(io: Seating, actor: Character, at: number, anchored: Set<string>): void {
  io.assign(actor);
  const desk = io.spots.get(actor.homeSpot);
  actor.nextOutingAt = at + 5_000 + idleSitMs(actor.rng, io.pace()) * actor.rng();
  if (!desk) return io.stand(actor);
  const { status, statusSince } = actor.info;
  const hasTime = at - statusSince >= 90_000 && !isLongIdle(status, statusSince, at);
  if (actor.mode === 'idle' && anchored.has(actor.roomId) && hasTime && actor.rng() < 0.15) {
    const lounge = sampleUnclaimedSpot(io.spots, idleSeats, actor);
    if (lounge && io.spots.reserve(lounge.id, actor.id)) {
      actor.tempSpots.push(lounge.id);
      io.snap(actor, lounge);
      const beverage = lounge.kind === 'cafe_seat' ? 'coffee' : 'none';
      actor.queue.push(
        { t: 'act', pose: 'sit', held: beverage, ms: 4_000 + actor.rng() * 10_000 },
        { t: 'exit' },
        { t: 'do', fn: () => io.unclaim(actor) },
      );
      return;
    }
  }
  io.snap(actor, desk);
  anchored.add(actor.roomId);
}
