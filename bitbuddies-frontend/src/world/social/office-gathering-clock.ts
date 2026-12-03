import { KINDS, ownerTag, type Gathering, type Member } from './gathering';

type OfficeClock = {
  send: (who: string, text: string, now: number) => void;
  start: (group: Gathering, now: number) => void;
  beat: (group: Gathering, now: number) => void;
  finish: (group: Gathering, now: number) => void;
  releaseSeat: (seat: string, owner: string) => void;
  disengage: (member: Member, group: Gathering) => void;
  forfeit: (winner: Member, now: number) => void;
};

const arrivalWindow = 35_000;

function attendance(group: Gathering) {
  const live = group.members.filter(member => !member.left);
  const required = live.filter(member => member.role !== 'watcher' && !member.late);
  const minimum = group.patio?.kind === 'chess' && group.members.length === 2 ? 2 : KINDS[group.kind].min;
  return {
    live, required, minimum,
    present: required.reduce((total, member) => total + Number(member.arrived), 0),
    competitors: live.filter(member => member.role === 'player'),
  };
}

export function tickGathering(clock: OfficeClock, group: Gathering, now: number): void {
  if (group.phase === 'ended') return;
  const waiting: Gathering['pending'] = [];
  for (const speech of group.pending) {
    if (speech.at <= now) clock.send(speech.id, speech.text, now);
    else waiting.push(speech);
  }
  if (waiting.length !== group.pending.length) group.pending = waiting;
  switch (group.phase) {
    case 'run':
      if (group.nextAt <= now) clock.beat(group, now);
      return;
    case 'final':
      if (group.until <= now) clock.finish(group, now);
      return;
    case 'gather': {
      const { required, present, minimum } = attendance(group);
      if (present >= minimum && present === required.length) {
        clock.start(group, now);
        return;
      }
      if (now < group.createdAt + arrivalWindow) return;
      if (KINDS[group.kind].match || present < minimum) clock.finish(group, now);
      else {
        for (const member of required) {
          if (member.arrived) continue;
          member.left = true;
          clock.disengage(member, group);
        }
        clock.start(group, now);
      }
    }
  }
}

export function withdrawFromGathering(clock: OfficeClock, group: Gathering, actorId: string, now: number): void {
  if (group.phase === 'ended') return;
  const member = group.members.find(entry => entry.id === actorId);
  if (!member || member.left) return;
  member.left = true;
  group.pending = group.pending.filter(speech => speech.id !== actorId);
  const { live, competitors, minimum } = attendance(group);
  const isMatch = KINDS[group.kind].match === true;
  if (live.length === 0 || (group.phase === 'gather' && (isMatch ? competitors.length < 2 : live.length < minimum))) {
    clock.finish(group, now);
    return;
  }
  if (group.phase !== 'run') return;
  if (isMatch && member.role === 'player') {
    const winner = competitors[0];
    if (winner) clock.forfeit(winner, now);
    group.phase = 'final';
    group.until = now + 1800;
  } else if (live.length < minimum || (live.length < 2 && group.kind !== 'tv' && group.kind !== 'mirror')) {
    if (group.kind === 'tv') group.until = Math.min(group.until || Infinity, now + 4000);
    else {
      group.phase = 'final';
      group.until = now + 1200;
    }
  }
}

export function closeGathering(clock: OfficeClock, group: Gathering): void {
  if (group.phase === 'ended') return;
  group.phase = 'ended';
  const lease = ownerTag(group);
  for (const seat of group.pool.splice(0)) clock.releaseSeat(seat, lease);
  for (const attendee of group.members) {
    if (attendee.left || (attendee.arrived && group.kind !== 'review')) continue;
    clock.disengage(attendee, group);
  }
}

export type { OfficeClock };
