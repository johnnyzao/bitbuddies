import { describe, expect, it } from 'vitest';
import { parseAppearanceParts, partsKey } from './appearance';

describe('saved office appearance input', () => {
  it('uses the saved field order and normalizes only hexadecimal colors', () => {
    const raw = { accessory: 'bow', skin: '#ABc123', hairStyle: 'bob', top: undefined };
    const appearance = parseAppearanceParts(raw);
    expect(appearance).toEqual({ skin: '#abc123', hairStyle: 'bob', accessory: 'bow' });
    expect(Object.keys(appearance!)).toEqual(['skin', 'hairStyle', 'accessory']);
    expect(partsKey(appearance!)).toBe(partsKey({ accessory: 'bow', hairStyle: 'bob', skin: '#abc123' }));
  });

  it.each([null, [], 42, { unknown: undefined }, { skin: '#abc' }, { skin: '#abcd😀' }, { skin: '#123456\n' },
    { skin: null }, { bottomStyle: 'jacket' }, { accessory: 'BOW' }])('rejects invalid input %j', raw => {
    expect(parseAppearanceParts(raw)).toBeNull();
  });

  it('accepts empty input and a null-prototype object with known parts', () => {
    expect(parseAppearanceParts({})).toEqual({});
    expect(parseAppearanceParts(Object.assign(Object.create(null), { facialHair: 'stubble' })))
      .toEqual({ facialHair: 'stubble' });
  });
});
