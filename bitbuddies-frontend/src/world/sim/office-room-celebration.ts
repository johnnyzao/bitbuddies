import { hash32 } from '../../../../shared/hash';
import { inRect } from '../layout/geometry';
import type { Character } from './character';
import type { RoomFx } from './github';
import { SPOT_TRAVEL_MS } from './office-step';
import type { Sim } from './sim';
import type { Step } from './steps';

export const PARTY_CHEER_MS = 2_600;
const BALLOON_MS = 2_400;
const settleWindow = PARTY_CHEER_MS + SPOT_TRAVEL_MS * 2 + 200;
const blockedModes = new Set<Character['mode']>(['wait', 'leave', 'deliver']);
type Stage = Pick<Sim, 'rooms' | 'chars' | 'spots' | 'pushEffect'>;

/** Spread participants across the same visual schedule as their stable session IDs. */
export function cheerDelay(id: string): number {
  return hash32(id) % 700;
}

function isAvailable(actor: Character, at: number): boolean {
  return !(actor.gone || actor.leaving || actor.inside || actor.arriving)
    && actor.alpha >= .5 && actor.hiddenUntil <= at && !blockedModes.has(actor.mode);
}

function cheerAtDesk(actor: Character, spots: Stage['spots']): Step[] | undefined {
  if (actor.step || actor.queue.length || actor.gathering) return;
  const place = spots.get(actor.homeSpot);
  if (!place || place.id !== actor.atSpot) return;
  const cheer: Step = { t: 'act', pose: 'cheer', ms: PARTY_CHEER_MS };
  return place.seated ? [{ t: 'exit' }, cheer, { t: 'enter', spot: place.id }] : [cheer];
}

/** Dispatch the owner cue and a desk or roaming cue independently. */
export function celebrate(stage: Stage, party: RoomFx, at: number): void {
  const room = stage.rooms.get(party.roomId);
  if (!room?.present) return;
  const age = at - party.start;
  for (const actor of stage.chars.values()) {
    if (party.cheered.has(actor.id) || !isAvailable(actor, at)) continue;
    const belongs = actor.roomId === party.roomId || inRect(room.layout.rect, actor.tx, actor.ty);
    if (!belongs || cheerDelay(actor.id) > age) continue;

    party.cheered.add(actor.id);
    const owner = party.agentId === actor.id;
    if (owner) {
      actor.setIcon('star', PARTY_CHEER_MS, at);
      stage.pushEffect({ kind: 'confetti', charId: actor.id, at });
    }

    const routine = cheerAtDesk(actor, stage.spots);
    if (routine) {
      actor.reactUntil = at + settleWindow;
      actor.queue.push(...routine);
    } else if (!owner) {
      Object.assign(actor, { chatEmoji: '🎉', chatUntil: at + BALLOON_MS });
    }
  }
}
