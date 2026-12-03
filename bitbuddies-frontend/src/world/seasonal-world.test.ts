import { describe, expect, it } from 'vitest';
import { seasonalThemeFor } from './api';
import { seasonalFrame } from '../art/seasonal-decoration';
import { layoutCafe, layoutReception, layoutRestroom } from './layout/core';
import { seasonalFurniture, seasonalWallProp } from './render/seasonal';

describe('calendar of office themes', () => {
  it('exchange the theme on scheduled dates', () => {
    expect(seasonalThemeFor('auto', new Date(2026, 8, 30, 12))).toBe('none');
    expect(seasonalThemeFor('auto', new Date(2026, 9, 1, 12))).toBe('halloween');
    expect(seasonalThemeFor('auto', new Date(2026, 9, 31, 12))).toBe('halloween');
    expect(seasonalThemeFor('auto', new Date(2026, 10, 1, 12))).toBe('christmas');
    expect(seasonalThemeFor('auto', new Date(2026, 11, 26, 12))).toBe('christmas');
    expect(seasonalThemeFor('auto', new Date(2026, 11, 27, 12))).toBe('none');
  });
});

describe('decorations of the Atlantic workshop', () => {
  it('assembles each set of approved reception and canopy supports', () => {
    const reception = layoutReception();
    const cafe = layoutCafe();
    const placements = (theme: 'christmas' | 'halloween', area: typeof reception) => {
      const props = seasonalFurniture(theme, area);
      return area.furniture.flatMap(f => props.has(f.id) ? [[props.get(f.id), f.tx, f.ty]] : []);
    };
    expect(placements('christmas', reception)).toEqual([['tree', 14, 4], ['gift', 12, 5]]);
    expect(seasonalWallProp('christmas', reception)).toEqual({ kind: 'wreath', x: 77, y: 3 });
    expect(placements('halloween', cafe)).toEqual([['pumpkin', 19, 5], ['ghost', 17, 10]]);
    expect(seasonalWallProp('halloween', cafe)).toEqual({ kind: 'bat', x: 415, y: 3 });
    expect(seasonalWallProp('halloween', reception)).toBeUndefined();
    expect(seasonalFurniture('christmas', layoutRestroom()).size).toBe(0);
    expect(seasonalFurniture('none', reception).size).toBe(0);
    expect(seasonalWallProp('none', reception)).toBeUndefined();
  });

  it('keeps the cadence approved in Day and Night', () => {
    expect(seasonalFrame(219, false)).toEqual({ light: 'day', index: 0 });
    expect(seasonalFrame(220, false)).toEqual({ light: 'day', index: 1 });
    expect(seasonalFrame(1759, true)).toEqual({ light: 'night', index: 7 });
    expect(seasonalFrame(1760, true)).toEqual({ light: 'night', index: 0 });
  });
});
