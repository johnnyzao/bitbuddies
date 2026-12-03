export type MirrorMember = { id: string; held: string };
type MirrorState<M extends MirrorMember> = {
  members: readonly M[];
  until: number;
  step: number;
  rng: () => number;
};

type Port<M extends MirrorMember, Actor> = {
  actor: (member: M) => Actor | undefined;
  duo: (actor: Actor) => void;
  glance: (member: M, emoji: '💅' | '✨') => void;
  farewell: (member: M, actor: Actor, lipstick: boolean) => void;
};

type MirrorBeat =
  | { kind: 'waiting' }
  | { kind: 'next'; nextAt: number; step: number }
  | { kind: 'closing'; until: number };

/** Resolve the mirror's beat separately from the simulator's animation fields. */
export function mirrorBeat<M extends MirrorMember, Actor>(state: MirrorState<M>, now: number, port: Port<M,Actor>): MirrorBeat {
  const { members, until, step, rng } = state;
  const count = members.length;
  if (!count) return {kind:'waiting'};
  if (now >= until) {
    for (const member of members) {
      const actor = port.actor(member);
      if (actor !== undefined) port.farewell(member,actor,member.held==='lipstick' && rng()<.6);
    }
    return {kind:'closing',until:now+1600};
  }
  const nextAt=now+(2600+rng()*1000);
  if (count === 1) {
    const solo=members[0];
    if (rng()<.3 && port.actor(solo)!==undefined) port.glance(solo,rng()<.5?'💅':'✨');
    return {kind:'next',nextAt,step};
  }
  const speaker=port.actor(members[step%count]);
  if (speaker!==undefined) port.duo(speaker);
  return {kind:'next',nextAt,step:step+1};
}
