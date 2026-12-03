import type { Pose, HeldItem } from '../../art/api';
import type { GatherKind, Gathering, Member } from './gathering';
import { hasTrait, personaFor } from './persona';

type Delay = number | readonly [start: number, end: number];
type Slot = { allotted?: Delay; entrance?: Delay };
type Bench = Pick<Gathering, 'host' | 'kind' | 'review' | 'rng'>;

const slots: Partial<Record<GatherKind, Slot>> = {
  tv: { allotted: [30_000, 65_000], entrance: 1500 },
  kitchen: { allotted: [24_000, 45_000], entrance: 500 },
  talk: { allotted: [10_000, 18_000], entrance: 400 },
  mirror: { allotted: [6000, 11000], entrance: [2000, 3500] },
  videogame: { allotted: [7000, 10000], entrance: 1200 },
  arcade: { allotted: [7000, 10000], entrance: 1200 },
  pingpong: { entrance: [1800, 3000] },
  rps: { entrance: 600 },
};

function duration(time: Delay, random: () => number): number {
  return typeof time === 'number' ? time : time[0] + (time[1] - time[0]) * random();
}

const defaultCue: readonly [Pose, HeldItem] = ['stand', 'none'];

/** What a participant is doing between interactions, including a late arrival. */
export function officeMemberCue(group: Bench, member: Pick<Member, 'id' | 'role' | 'carry' | 'held'>, actorSeed: number | undefined): readonly [Pose, HeldItem] {
  const place = group.kind;
  if (place === 'meeting' || place === 'review') {
    return [place === 'review' && group.review && member.id === group.host ? 'stand' : 'sit', member.held];
  }
  if (place === 'tv' && actorSeed !== undefined) {
    const taste = personaFor(actorSeed);
    if (hasTrait(taste, 'series') || hasTrait(taste, 'sonecas') || group.rng() < .3) return ['wait', 'popcorn'];
  }
  if (place === 'tv') return ['sit', 'none'];
  if (place === 'kitchen') return ['sit', member.carry];
  if (place === 'mirror') return ['groom', group.rng() < .5 ? 'lipstick' : 'comb'];
  if (place === 'arcade') return ['use', 'none'];
  if (place === 'videogame') return member.role === 'player' ? ['game', 'controller'] : ['sit', 'none'];
  if (place === 'pingpong' && member.role === 'player') return ['play', 'paddle'];
  return defaultCue;
}

interface Programme {
  seedOf(id: string): number | undefined;
  acknowledge(id: string): void;
  kickOff(place: 'patio' | 'review', at: number): void;
}

/** Starts the activity clock once attendance is resolved, before scheduling recurring beats. */
export function openOfficeProgramme(group: Gathering, now: number, programme: Programme): void {
  group.phase = 'run';
  group.startAt = now;
  group.nextAt = now + 900;
  if (group.review) programme.acknowledge(group.review.delivery.id);
  for (const member of group.members) if (!member.left) {
    [member.pose, member.held] = officeMemberCue(group, member, programme.seedOf(member.id));
  }
  if (group.kind === 'patio') {
    group.until = now + duration(group.patio?.kind === 'chess' ? 12_000 : [9000, 15000], group.rng);
    programme.kickOff('patio', now);
  } else if (group.kind === 'review' && !group.review) {
    group.reviewTv = { programme: group.rng() < .5 ? 'dance' : 'wave', startedAt: now };
    programme.kickOff('review', now);
  } else {
    const slot = slots[group.kind];
    if (slot?.allotted !== undefined) group.until = now + duration(slot.allotted, group.rng);
    if (slot?.entrance !== undefined) group.nextAt = now + duration(slot.entrance, group.rng);
  }
}
