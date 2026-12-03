import { describe, expect, it } from 'vitest';
import { PART_KEYS } from '../../../../shared/appearance';
import { bitbuddiesAppearance, comparisonSeeds } from './cast';
import { editorConflict, editorOptions, fitToOptions } from './editor-palette';

describe('office appearance editor', () => {
  const cast = bitbuddiesAppearance(comparisonSeeds[0]);

  it('keeps the approved cast and preserves explicit saved choices', () => {
    expect(bitbuddiesAppearance(comparisonSeeds[0], { parts: { top: '#c0ffee' } })).toEqual({ ...cast, top: '#c0ffee' });
    expect(bitbuddiesAppearance(comparisonSeeds[0], { parts: { top: undefined } })).toEqual(cast);
    for (const key of PART_KEYS) expect(editorOptions(cast)[key].length, key).toBeGreaterThan(0);
  });

  it('changes only the dependent colors when picking a new style', () => {
    const saved = { ...cast, topStyle: 'shirt_tie' as const, top: '#c0ffee', topAccent: '#abcdef',
      accessory: 'sunglasses' as const, accessoryColor: '#123456' };
    expect(fitToOptions(saved, 'topStyle')).toEqual({ ...saved, top: '#f4f4f0', topAccent: '#c0392b' });
    expect(fitToOptions(saved, 'accessory')).toEqual({ ...saved, accessoryColor: '#22232b' });
    expect(fitToOptions(saved, 'shoes')).toBe(saved);
  });

  it('rejects overlapping hair and accessory shapes whichever field is edited first', () => {
    expect(editorConflict({ ...cast, hairStyle: 'afro' }, 'accessory', 'cap')).toMatch(/hair/);
    expect(editorConflict({ ...cast, accessory: 'beanie' }, 'hairStyle', 'mohawk')).toMatch(/beanie/);
    expect(editorConflict({ ...cast, accessory: 'bow' }, 'hairStyle', 'bald')).toMatch(/bow/);
    expect(editorConflict({ ...cast, hairStyle: 'afro' }, 'accessory', 'glasses')).toBeUndefined();
  });
});
