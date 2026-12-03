import { describe, expect, it } from 'vitest';
import { CORE_COLS, TILE } from '../constants';
import { extendExterior, layoutExterior, slotShell } from './exterior';
import { slotAt } from './geometry';

describe('office exterior through the camera', () => {
  it('extends the view without moving base furniture or planting trees in the street', () => {
    const base = layoutExterior(CORE_COLS + 2);
    const west = base.bounds.x * TILE;
    const north = base.bounds.y * TILE;
    const east = (base.bounds.x + base.bounds.w) * TILE;
    const south = (base.bounds.y + base.bounds.h) * TILE;
    const view = { x0: west - 400, y0: north - 250, x1: east + 600, y1: south + 300 };
    const outer = extendExterior(base, view);
    const larger = extendExterior(base, { x0: view.x0 - 200, y0: view.y0 - 200, x1: view.x1 + 200, y1: view.y1 + 200 });

    expect(outer.bounds.x * TILE).toBeLessThan(view.x0);
    expect((outer.bounds.y + outer.bounds.h) * TILE).toBeGreaterThan(view.y1);
    expect(outer.lanes).toEqual(base.lanes);
    expect(outer.props.slice(0, base.props.length)).toEqual(base.props);
    expect(larger.props).toEqual(expect.arrayContaining(outer.props));
    const generated = outer.props.slice(base.props.length);
    expect(generated.filter(prop => prop.kind === 'lamp').length).toBeGreaterThan(1);
    expect(generated.filter(prop => prop.kind === 'tree' || prop.kind === 'pine').length).toBeGreaterThan(10);
    for (const prop of generated.filter(prop => prop.kind === 'tree' || prop.kind === 'pine')) {
      expect(prop.y < base.streetY - 3 * TILE || prop.y >= base.streetY + base.streetH + 5 * TILE).toBe(true);
    }
    expect(extendExterior(base, view)).toEqual(outer);
  });

  it.each(['north', 'south'] as const)('adds the end wall on the %s without moving the patio entrance', side => {
    const slot = slotAt(CORE_COLS + 1, side);
    const middle = slotShell(slot, false, 91);
    const end = slotShell(slot, true, 91);
    expect(end.patio).toEqual(middle.patio);
    expect(end.walls.slice(0, middle.walls.length)).toEqual(middle.walls);
    expect(end.walls.at(-1)?.kind).toBe('cap');
    const corridor = end.walls[0];
    expect('doorways' in corridor ? corridor.doorways?.[0]?.w : 0).toBeGreaterThan(0);
  });
});
