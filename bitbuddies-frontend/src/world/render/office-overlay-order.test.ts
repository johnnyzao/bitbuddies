import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../../../shared/hash';
import { OfficeLabelHits, OfficeOverlayOrder, type OfficeBadge } from './office-overlay-order';

describe('office badge placement', () => {
  it('reserves high priority bubbles first and paints only accepted marks, frontmost last', () => {
    const rng = mulberry32(34);
    type Badge = OfficeBadge & { id: number };
    const plan = new OfficeOverlayOrder<Badge>();
    for (let count = 0; count <= 80; count++) {
      const entries: Badge[] = Array.from({ length: count }, (_, id) => ({
        id, type: rng() > .5 ? 'bubble' : 'label', prio: Math.floor(rng() * 5), head: { feetY: Math.floor(rng() * 8) },
      }));
      const expected: number[] = [];
      for (const priority of [4, 3, 2, 1, 0]) {
        for (const type of ['bubble', 'label']) {
          for (let row = 0; row < 8; row++) {
            expected.push(...entries.filter(entry =>
              entry.prio === priority && entry.type === type && entry.head.feetY === row).map(entry => entry.id));
          }
        }
      }
      const attempts: number[] = [], painted: number[] = [];
      plan.paint(entries, entry => { attempts.push(entry.id); return entry.id % 3 !== 0; }, entry => painted.push(entry.id));
      expect(attempts).toEqual(expected);
      expect(painted).toEqual(expected.filter(id => id % 3 !== 0).reverse());
    }
  });

  it('matches half-open visible bounds across band boundaries and prefers the frontmost mark', () => {
    const labels = new OfficeLabelHits();
    labels.add('front', -5, 23, 10, 4);
    labels.add('back', 0, 20, 15, 15);
    expect(labels.at(3, 24)).toBe('front');
    expect(labels.at(5, 24)).toBe('back');
    expect(labels.at(0, 27)).toBe('back');
    expect(labels.at(15, 30)).toBeNull();
    expect(labels.at(-5, 23)).toBe('front');
    labels.reset();
    expect(labels.at(0, 23)).toBeNull();
  });
});
