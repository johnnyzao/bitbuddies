import { describe, expect, it, vi } from 'vitest';
import { FREE, SEAT, WalkGrid } from '../path/grid';
import { forecastTraffic, handoffLanding, receptionLanding, StandingSpace } from './office-positioning';

describe('office traffic and available positions', () => {
  it('marks live actors and their immediate destinations without including people leaving the map', () => {
    const grid = new WalkGrid(10, 10);
    const actor = { id: 'one', tx: 1, ty: 2, gone: false, standTile: { x: 4, y: 1 }, queue: [] };
    const walking = { ...actor, step: { t: 'go' as const, tx: 8, ty: 7 }, queue: [{ t: 'go' as const, tx: 9, ty: 7 }] };
    expect([...forecastTraffic(grid, [walking, { ...walking, id: 'gone', gone: true }, { ...walking, id: 'self' }], 'self')])
      .toEqual([grid.index(1, 2), grid.index(8, 7), grid.index(4, 1)]);
  });

  it('keeps an existing overflow place, or picks the remaining viable tile away from the door', () => {
    const grid = new WalkGrid(18, 12);
    grid.set(2, 4, FREE);
    grid.set(9, 3, FREE);
    grid.set(11, 6, FREE);
    grid.set(2, 6, FREE);
    const room = { x: 0, y: 0, w: 17, h: 12 };
    const door = { x: 8, y: 3, w: 2, h: 1 };
    const random = vi.fn(() => 0);
    const actor = { tx: 11, ty: 6, standTile: { x: 11, y: 6 }, atSpot: null, rng: random };
    const quiet = new StandingSpace(grid, new Set(), [{ tx: 2, ty: 4 }]);
    expect(quiet.assign(actor, room, door, true)).toEqual({ x: 11, y: 6 });
    expect(random).not.toHaveBeenCalled();
    const crowded = new StandingSpace(grid, new Set([grid.index(11, 6)]), [{ tx: 2, ty: 4 }]);
    expect(crowded.assign(actor, room, door, true)).toEqual({ x: 2, y: 6 });
  });

  it('prefers an open handoff over a seat or a claimed tile, and has a reception fallback', () => {
    const grid = new WalkGrid(16, 12);
    grid.set(5, 6, FREE);
    grid.set(7, 6, SEAT);
    grid.set(6, 5, FREE);
    const occupied = new Set([grid.index(5, 6)]);
    expect(handoffLanding(grid, occupied, { tx: 6, ty: 6 }, { tx: 4, ty: 6 })).toEqual({ x: 6, y: 5 });
    const random = vi.fn(() => 0);
    expect(receptionLanding(grid, { x: 0, y: 0, w: 16, h: 12 }, random)).toEqual({ x: 6, y: 9 });
    expect(random).toHaveBeenCalledTimes(40);
  });
});
