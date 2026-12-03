import type { Dir, HeldItem, Pose } from '../../art/api';
import type { Gathering, Member } from './gathering';

type Participant = {
  id: string;
  seated: boolean;
  dir: Dir;
  setPose(pose: Pose, held: HeldItem): void;
};

function present(member: Member, phase: Gathering['phase'], seated: boolean, at: number): readonly [Pose, HeldItem] {
  if (member.actPose !== null && at < member.actUntil) return [member.actPose, member.actHeld];
  return phase === 'gather' ? [seated ? 'sit' : 'stand', member.carry] : [member.pose, member.held];
}

/** Projects the state of a participant after their route has reached its destination. */
export function attendOfficeGathering(
  gathering: { phase: Gathering['phase']; members: readonly Member[] }, actor: Participant, at: number,
  directionOfSeat: (id: string) => Dir | undefined,
): 'attending' | 'dismissed' {
  if (gathering.phase === 'ended') return 'dismissed';
  for (const member of gathering.members) {
    if (member.id !== actor.id) continue;
    if (member.left) break;
    member.arrived = true;
    actor.setPose(...present(member, gathering.phase, actor.seated, at));
    const direction = member.tile?.dir ?? (member.spot ? directionOfSeat(member.spot) : undefined);
    if (direction !== undefined) actor.dir = direction;
    return 'attending';
  }
  return 'dismissed';
}

/** Keeps the existing public list references stable for renderer and UI consumers. */
export class OfficeSocialCleanup {
  private walletDue = 0;

  reset(groups: Set<Gathering>, actors: Iterable<{ gathering: Gathering | null }>, receipts: unknown[],
    release: (group: Gathering) => void): void {
    // Release seats before clearing the roster the departure hooks can still consult.
    groups.forEach(group => release(group));
    groups.clear();
    for (const actor of actors) actor.gathering = null;
    receipts.splice(0);
  }

  removeExpired<T extends { until: number }>(list: T[], now: number): void {
    for (let index = list.length - 1; index >= 0; index--) {
      if (!(now < list[index].until)) list.splice(index, 1);
    }
  }

  maintain(groups: Set<Gathering>, flushWallet: (at: number) => void, now: number): void {
    groups.forEach(group => { if (group.phase === 'ended') groups.delete(group); });
    if (!(now >= this.walletDue)) return;
    this.walletDue = now + 5_000;
    flushWallet(now);
  }
}
