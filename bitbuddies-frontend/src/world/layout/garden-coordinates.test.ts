import { expect, it } from 'vitest';
import { CORE_COLS, TILE } from '../constants';
import { layoutExterior } from './exterior';
import { ENTRANCE_SIGN, INTELLIGENCE_SLOT, slotAt } from './geometry';

it('keeps the existing street, sign, benches and courtyard gate openings', () => {
  const exterior = layoutExterior(CORE_COLS + 2);
  expect(exterior.props.filter(p => p.kind === 'bitbuddies-sign')).toEqual([
    { kind: 'bitbuddies-sign', x: ENTRANCE_SIGN.x, y: ENTRANCE_SIGN.y, seed: 2 },
  ]);
  expect(exterior.props.filter(p => p.kind === 'bench-path')).toHaveLength(4);
  expect(exterior.lanes.map(({ y, dir }) => [y - exterior.streetY, dir]))
    .toEqual([[Math.round(5 * TILE * .36), 1], [Math.round(5 * TILE * .86), -1]]);
  expect(exterior.props.filter(prop => prop.whenRoom === slotAt(CORE_COLS + 1, 'south')).map(prop => prop.kind))
    .toEqual(['hedge', 'hedge']);
  // The Intelligence room holds the first southern slot, so its hedge stays closed.
  expect(exterior.props.filter(prop => prop.whenRoom === INTELLIGENCE_SLOT)).toEqual([]);
});

it('seeds the western beds by position even when more rooms are added to the east', () => {
  const westernGrove = (columns: number) => layoutExterior(columns).props.filter(
    prop => prop.x < -5 * TILE && prop.y < -TILE && ['pine', 'tree', 'bush', 'flowers'].includes(prop.kind),
  );
  expect(westernGrove(CORE_COLS)).not.toHaveLength(0);
  expect(westernGrove(CORE_COLS + 6)).toEqual(westernGrove(CORE_COLS));
});
