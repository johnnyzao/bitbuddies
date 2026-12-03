import { tr } from '../../../../shared/i18n';
import type { SpotDef } from '../layout/types';
import type { Character } from '../sim/character';
import { KINDS, pickKind, type GatherKind, type Gathering, type Member, type Role } from './gathering';
import { officeMemberCue } from './office-programme';
import { assignMember } from './office-roster';
import { bondBetween, hasTrait, type Persona } from './persona';

const kinds = Object.keys(KINDS) as GatherKind[];
const walkIn = {
  tv: { role: 'player', greeting: () => tr("Keep a cushion free for me. 📺") },
  kitchen: { role: 'talker', greeting: () => tr("Can I pull up a chair by the mugs? ☕") },
  videogame: { role: 'watcher' },
  pingpong: { role: 'watcher' },
  rps: { role: 'watcher', standing: true },
} satisfies Partial<Record<GatherKind, { role: Role; standing?: boolean; greeting?: () => string }>>;
type Admission = {
  role: Role;
  greeting: () => string;
} & ({ seat: string; tile?: never } | { seat?: never; tile: NonNullable<Member['tile']> });

/** Plan a single place before announcing a walk-in. Full, closed or invalid places never enter the roster. */
export function planWalkIn(group: Gathering, actorId: string, seat: (id: string) => SpotDef | undefined,
  standing: () => Member['tile'] | null): Admission | undefined {
  if (group.phase !== 'gather' && group.phase !== 'run') return;
  const policy = walkIn[group.kind as keyof typeof walkIn];
  if (!policy) return;
  const guests = group.members.filter(member => !member.left);
  if (guests.length >= KINDS[group.kind].max || guests.some(member => member.id === actorId)) return;
  const chair = group.pool.find(id => !guests.some(guest => guest.spot === id));
  const rules = { role: policy.role, greeting: 'greeting' in policy ? policy.greeting : () => tr("What does the scoreboard say from your seat?") };
  if (chair !== undefined) {
    const resolved = seat(chair);
    if (resolved) return { ...rules, seat: resolved.id };
  } else if ('standing' in policy) {
    const tile = standing();
    if (tile) return { ...rules, tile };
  }
}

export function enrolWalkIn(group: Gathering, actor: Pick<Character, 'id' | 'info'>, admission: Admission): Member {
  const member = assignMember(actor.id, admission.role, admission.seat);
  member.late = true;
  if (admission.tile) member.tile = admission.tile;
  if (group.phase === 'run') [member.pose, member.held] = officeMemberCue(group, member, actor.info.seed);
  group.members.push(member);
  return member;
}

function interest(kind: GatherKind, identity: Persona): number {
  if (kind === 'tv') return hasTrait(identity, 'series') ? 3 : 1.4;
  const traits = kind === 'kitchen' ? ['fofoca', 'cafeina'] as const : ['competicao', 'esporte', 'games'] as const;
  if (!traits.some(trait => hasTrait(identity, trait))) return 1;
  return kind === 'kitchen' ? 2.5 : 2;
}

export function bestOpenGathering(actor: Character, from: Iterable<Gathering>, identity: Persona,
  hasPlace: (group: Gathering) => boolean, peer: (id: string) => Character | undefined): Gathering | null {
  let winner: { score: number; group: Gathering } | undefined;
  for (const group of from) {
    if (!hasPlace(group)) continue;
    let score = interest(group.kind, identity) * (KINDS[group.kind].match ? 0.8 : 1);
    for (const member of group.members) {
      if (member.left) continue;
      const friend = peer(member.id);
      if (friend && bondBetween(actor.info.seed, friend.info.seed) === 'amizade') score += 0.8;
    }
    score *= 0.6 + actor.rng() * 0.8;
    if (score > (winner?.score ?? 0)) winner = { score, group };
  }
  return winner?.group ?? null;
}

export function chooseNewGathering(identity: Persona, random: () => number, guestCount: number, companyOnly: boolean,
  canSetTable: (kind: GatherKind, seats: number) => boolean): GatherKind | null {
  const available: Partial<Record<GatherKind, boolean>> = {};
  for (const kind of kinds) {
    const policy = KINDS[kind];
    if (kind === 'mirror') {
      if (!companyOnly) available[kind] = canSetTable(kind, 1);
      else if (guestCount !== 0) available[kind] = canSetTable(kind, 2);
      continue;
    }
    const others = policy.min - 1;
    if (others > guestCount || (others === 0 && policy.solo)) continue;
    available[kind] = canSetTable(kind, policy.min);
  }
  return pickKind(random, identity, available);
}
