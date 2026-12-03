import type { SpotDef } from '../layout/types';
import { isLongIdle } from './behavior';
import type { Character } from './character';
import { shellStage, spinDir, spinPhase, yawnPhase } from './shell';

type IdleActor = Pick<Character, 'atSpot' | 'homeSpot' | 'mode' | 'standTile' | 'dir' | 'info' | 'shellSince' |
  'shellStage' | 'chatUntil' | 'chatEmoji' | 'setPose'>;
type Address = Pick<SpotDef, 'kind' | 'dir' | 'seated'>;

function showShellWait(actor: IdleActor, place: Address, now: number): void {
  const age = now - actor.shellSince;
  const stage = actor.shellStage ?? shellStage(age);
  const seed = actor.info.seed;
  if (stage === 'popcorn') {
    actor.setPose('wait', 'popcorn');
    return;
  }
  if (stage === 'restless') {
    actor.dir = spinDir(spinPhase(age, seed), place.dir);
  }
  const yawns = stage === 'cobweb' && yawnPhase(age, seed) >= 0;
  if (yawns && now > actor.chatUntil) {
    actor.chatEmoji = '🥱';
    actor.chatUntil = now + 1300;
  }
  actor.setPose(stage === 'nap' || yawns ? 'sleep' : 'wait');
}

/** Projects the local actor's standing, desk, or rest cue when the route queue is empty. */
export function showOfficeIdlePose(actor: IdleActor, place: Address | undefined, now: number): void {
  const duty = actor.mode;
  if (!place || place.kind === 'stand') {
    if (place) actor.dir = place.dir;
    const usingStandingDesk = duty === 'work' && (place !== undefined || actor.standTile);
    if (usingStandingDesk) actor.setPose('read', 'laptop');
    else actor.setPose(duty === 'wait' ? 'raise_hand' : 'stand');
    return;
  }
  if (!place.seated) {
    actor.setPose('stand');
    return;
  }
  actor.dir = place.dir;
  if (actor.atSpot === actor.homeSpot) {
    switch (duty) {
      case 'work':
        actor.setPose('type', place.kind === 'stool' || place.kind === 'nook' ? 'laptop' : 'none');
        return;
      case 'wait':
        actor.setPose('raise_hand');
        return;
      case 'shell':
        showShellWait(actor, place, now);
        return;
    }
  }
  actor.setPose(duty === 'idle' && isLongIdle(actor.info.status, actor.info.statusSince, now) ? 'sleep' : 'sit');
}
