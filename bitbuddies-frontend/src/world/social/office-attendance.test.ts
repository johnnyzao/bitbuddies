import { describe, expect, it, vi } from 'vitest';
import type { Dir } from '../../art/api';
import type { Gathering, Member } from './gathering';
import { attendOfficeGathering, OfficeSocialCleanup } from './office-attendance';

const participant = (seated: boolean) => ({ id: 'guest', seated, dir: 'down' as Dir, setPose: vi.fn() });
const entry = (patch: Partial<Member> = {}): Member => ({ id: 'guest', role: 'watcher', spot: 'seat', arrived: false,
  left: false, carry: 'coffee', pose: 'game', held: 'controller', actPose: null, actHeld: 'none', actUntil: 5, ...patch });

describe('office social attendance', () => {
  it('records arrival without starting the programme and chooses the travelling pose', () => {
    for (const seated of [false, true]) {
      const actor = participant(seated);
      const member = entry();
      expect(attendOfficeGathering({ phase: 'gather', members: [member] }, actor, 1, () => 'right')).toBe('attending');
      expect(member.arrived).toBe(true);
      expect(actor.setPose).toHaveBeenLastCalledWith(seated ? 'sit' : 'stand', 'coffee');
      expect(actor.dir).toBe('right');
    }
  });

  it('holds a gesture until the cutoff and prioritizes the standing tile for direction', () => {
    const actor = participant(false);
    const member = entry({ tile: { x: 1, y: 1, dir: 'up' }, actPose: 'cheer', actHeld: 'none' });
    const group = { phase: 'final', members: [member] } as const;
    const seat = vi.fn(() => 'right' as const);
    attendOfficeGathering(group, actor, 4, seat);
    attendOfficeGathering(group, actor, 5, seat);
    expect(actor.setPose.mock.calls).toEqual([['cheer', 'none'], ['game', 'controller']]);
    expect(actor.dir).toBe('up');
    expect(seat).not.toHaveBeenCalled();
  });

  it('does not reactivate an ended group or a member who left', () => {
    const actor = participant(false);
    const seat = vi.fn();
    const active = entry(), gone = entry({ left: true });
    expect(attendOfficeGathering({ phase: 'ended', members: [active] }, actor, 2, seat)).toBe('dismissed');
    expect(attendOfficeGathering({ phase: 'run', members: [gone] }, actor, 2, seat)).toBe('dismissed');
    expect(attendOfficeGathering({ phase: 'run', members: [] }, actor, 2, seat)).toBe('dismissed');
    expect(active.arrived || gone.arrived).toBe(false);
    expect(actor.setPose).not.toHaveBeenCalled();
    expect(seat).not.toHaveBeenCalled();
  });

  it('prunes expired floats in place and flushes once per scheduled window', () => {
    const cleanup = new OfficeSocialCleanup();
    const floats = [{ id: 'a', until: 11 }, { id: 'b', until: 10 }, { id: 'c', until: 9 }, { id: 'd', until: 12 }];
    cleanup.removeExpired(floats, 10);
    expect(floats.map(float => float.id)).toEqual(['a', 'd']);
    const closed = { phase: 'ended' } as Gathering, live = { phase: 'run' } as Gathering;
    const groups = new Set([closed, live]);
    const flush = vi.fn();
    for (const at of [0, 100, 4_999, 5_000, 30_000, 30_000, 32_000]) cleanup.maintain(groups, flush, at);
    expect([...groups]).toEqual([live]);
    expect(flush.mock.calls).toEqual([[0], [5_000], [30_000]]);
  });

  it('releases the full agenda before removing actor links and visible receipts', () => {
    const first = { phase: 'run' } as Gathering, last = { phase: 'gather' } as Gathering;
    const actors: { gathering: Gathering | null }[] = [{ gathering: last }, { gathering: first }, { gathering: null }];
    const groups = new Set([first, last]);
    const receipts = [{ until: 10 }];
    const release = vi.fn(() => {
      expect(groups.size).toBe(2);
      expect(actors[0].gathering).toBe(last);
      expect(receipts).toHaveLength(1);
    });
    new OfficeSocialCleanup().reset(groups, actors.values(), receipts, release);
    expect(release.mock.calls).toEqual([[first], [last]]);
    expect(groups.size).toBe(0);
    expect(actors.every(actor => actor.gathering === null)).toBe(true);
    expect(receipts).toHaveLength(0);
  });
});
