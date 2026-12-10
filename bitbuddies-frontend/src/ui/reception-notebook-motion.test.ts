import { describe, expect, it } from 'vitest';
import { RECEPTION_CLOSE_MS, RECEPTION_OPEN_MS, receptionFlight } from './reception-notebook-motion';

const desk = { x: 110, y: 380, w: 15, h: 12 };
const center = { x: 600, y: 400 };

describe('reception slip opening', () => {
  it('flies from the counter to the screen center without enlarging the notebook', () => {
    const closed = receptionFlight(0, desk, center);
    const trail = receptionFlight(.45, desk, center);
    const arrival = receptionFlight(.68, desk, center);
    const opened = receptionFlight(1, desk, center);
    expect(closed).toMatchObject({ deskFrame: 0, panel: 0, slip: { x: 117.5, y: 386, opacity: 0 }, shade: 0 });
    expect(trail.slip!.x).toBeGreaterThan(closed.slip!.x);
    expect(trail.slip!.x).toBeLessThan(center.x);
    expect(trail.slip!.y).toBeLessThan(closed.slip!.y);
    expect(trail.deskFrame).toBe(4);
    expect(trail.slip).not.toHaveProperty('scale');
    expect(arrival.slip).toMatchObject({ ...center, angle: expect.closeTo(0) });
    expect(opened).toMatchObject({ panel: 1, panelY: 0, slip: { opacity: 0, trailOpacity: 0 }, trails: [] });
  });
  it('draws three distinct curves with one moving convergence point on the slip', () => {
    const a = receptionFlight(.35, desk, center);
    const b = receptionFlight(.53, desk, center);
    expect(a.trails).toHaveLength(3);
    expect(b.trails).toHaveLength(3);
    expect(new Set(b.trails).size).toBe(3);
    expect(b.trails.every(path => path.includes(' C '))).toBe(true);
    expect(new Set(b.trails.map(path => path.split(' ').slice(-2).join(' '))).size).toBe(1);
    expect(a.trails[0]!.split(' ').slice(-2)).not.toEqual(b.trails[0]!.split(' ').slice(-2));
  });
  it('reverses the same trajectory and avoids an invented flight when opened from the toolbar', () => {
    const poses = [0, .24, .45, .70, 1].map(p => receptionFlight(p, desk, center));
    expect([1, .70, .45, .24, 0].map(p => receptionFlight(p, desk, center))).toEqual([...poses].reverse());
    expect(receptionFlight(.45, null, center)).toMatchObject({ deskFrame: 0, slip: null, trails: [] });
    expect(receptionFlight(1, null, center)).toMatchObject({ panel: 1, panelY: 0 });
    expect(RECEPTION_OPEN_MS).toBe(690);
    expect(RECEPTION_CLOSE_MS).toBe(465);
  });
});
