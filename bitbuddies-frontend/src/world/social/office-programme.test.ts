import { describe, expect, it } from 'vitest';
import { assignMember } from './office-roster';
import type { GatherKind, Gathering } from './gathering';
import { officeMemberCue, openOfficeProgramme } from './office-programme';

function fixture(kind: GatherKind, rolls = [0.25, 0.75]) {
  let at = 0;
  const member = assignMember('host', 'player');
  const group = {
    host: member.id, kind, members: [member], phase: 'gather', rng: () => rolls[at++],
    until: 9999, nextAt: 0, startAt: 0,
  } as Gathering;
  return { group, member, calls: () => at };
}

describe('local activity programme', () => {
  it('keeps the mirror prop, start and two timing draws in order', () => {
    const { group, member, calls } = fixture('mirror', [.3, .7, .8]);
    openOfficeProgramme(group, 100, { seedOf: () => undefined, kickOff: () => {}, acknowledge: () => {} });
    expect(member).toMatchObject({ pose: 'groom', held: 'lipstick' });
    expect(group).toMatchObject({ phase:'run', startAt:100, until:9600, nextAt:3300 });
    expect(calls()).toBe(3);
  });

  it('rehearses the stage effect only for a review without a delivery', () => {
    const { group, calls } = fixture('review');
    const order: string[] = [];
    const io = { seedOf() { order.push('member'); return undefined; }, acknowledge: (id: string) => order.push(id),
      kickOff: (place: string) => order.push(place) };
    openOfficeProgramme(group, 10, io);
    expect(order).toEqual(['member', 'review']);
    expect(group.reviewTv).toEqual({ programme:'dance', startedAt:10 });
    expect(calls()).toBe(1);
    group.review = { delivery: {id:'doc',images:[]}, version:0 };
    order.length = 0;
    openOfficeProgramme(group, 20, io);
    expect(order).toEqual(['doc', 'member']);
    expect(group.members[0].pose).toBe('stand');
    expect(calls()).toBe(1);
  });

  it('gives late guests their own cues without starting or consuming the shared programme', () => {
    const { group, member, calls } = fixture('pingpong');
    expect(officeMemberCue(group, {...member,role:'watcher'}, undefined)).toEqual(['stand','none']);
    expect(officeMemberCue(group, member, undefined)).toEqual(['play','paddle']);
    expect(calls()).toBe(0);
    expect(group.startAt).toBe(0);
    expect(group.phase).toBe('gather');
  });
});
