import { describe, expect, it, vi } from 'vitest';
import type { SpotDef } from '../layout/types';
import type { Character } from '../sim/character';
import type { Gathering } from './gathering';
import { advanceOfficeReview, OfficeReviewQueue } from './office-review';
import { assignMember } from './office-roster';

const actor = (id: string) => ({ id, step: { t: 'gather' }, queue: [] }) as unknown as Character;
const seat = (id: string, kind: SpotDef['kind']): SpotDef => ({ id, kind, areaId: 'review', tx: 1, ty: 2, x: 16, y: 32, dir: 'down' });

describe('office delivery review', () => {
  it('lets the delivery author present, retries an unplayed delivery, and never announces it twice', () => {
    const queue = new OfficeReviewQueue();
    const a = actor('a');
    const b = actor('b');
    const delivery = { id: 'report', agentId: 'b', images: ['image'] };
    queue.replace([delivery, { id: 'notes', images: [] }]);
    expect(queue.audition(20, [], () => [a])).toBeUndefined();
    expect(queue.audition(1519, [], () => [a, b])).toBeUndefined();
    expect(queue.audition(1520, [], () => [a, b])).toMatchObject({ delivery, host: b, guests: [a] });
    expect(queue.audition(3020, [], () => [a, b])?.delivery.id).toBe('report');
    queue.acknowledge('report');
    expect(queue.audition(4520, [], () => [a, b])?.delivery.id).toBe('notes');
    queue.replace([delivery]);
    expect(queue.contains(delivery.id)).toBe(true);
    expect(queue.queued).toBe(false);
  });

  it('briefly shows the second image and sends the guest to the close-up before returning to the same seat', () => {
    const host = actor('a');
    const guest = actor('b');
    const g: Gathering = {
      phase: 'run', step: 0, host: 'a', pool: ['close'], kind: 'review', id: 1,
      members: [assignMember('a', 'talker'), assignMember('b', 'talker', 'guest')],
      review: { delivery: { id: 'report', images: ['before', 'after'] }, version: 0 },
      createdAt: 0, startAt: 0, nextAt: 0, until: 0, seed: 1, rng: () => 0.5, program: null,
      pending: [], lastLine: null, lastSpeaker: null, bet: 0, score: [0, 0],
      gestures: null, ties: 0, rematches: 0, winner: null, loser: null,
    };
    const actions = {
      actor: (id: string) => id === host.id ? host : guest,
      spot: (id: string) => seat(id, id === 'close' ? 'review_closeup' : 'review_presenter'),
      point: vi.fn(),
      speak: vi.fn(),
      dismiss: vi.fn(),
    };
    advanceOfficeReview(g, 100, 2600, actions);
    expect(g.review?.version).toBe(0);
    advanceOfficeReview(g, 2950, 2600, actions);
    expect(g.review?.version).toBe(1);
    advanceOfficeReview(g, 5800, 2600, actions);
    expect(g.review?.version).toBe(0);
    expect(actions.speak.mock.calls.map(([speaker]) => speaker.id)).toEqual(['a', 'b', 'a']);
    expect(g.phase).toBe('final');
    expect(g.until).toBe(19800);
    expect(guest.queue.map(step => step.t)).toEqual(['exit', 'go', 'act', 'go', 'enter', 'act', 'do', 'gather']);
    expect(guest.queue[4]).toEqual({ t: 'enter', spot: 'guest' });
    expect(actions.dismiss).not.toHaveBeenCalled();
  });
});
