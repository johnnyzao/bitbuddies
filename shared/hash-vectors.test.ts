import { describe, expect, it } from 'vitest';
import { hash32, mulberry32 } from './hash';

describe('published office seed vectors', () => {
  it.each([
    ['', 2166136261],
    ['office:42', 1509520311],
    ['a\u{1f603}z', 1975754830],
    ['\ud800', 75617567],
    ['a'.repeat(1024), 3908415941],
  ] as const)('hashes the original UTF-16 code units', (value, expected) => {
    expect(hash32(value)).toBe(expected);
  });

  it.each([
    [0, [1144304738, 1416247, 958946056, 627933444]],
    [42, [2581720956, 1925393290, 3661312704, 2876485805]],
    [-1, [3850105811, 813802916, 3073704848, 4054706436]],
    [2 ** 32 + 42, [2581720956, 1925393290, 3661312704, 2876485805]],
  ] as const)('preserves independent draws from seed %d', (seed, expected) => {
    const first = mulberry32(seed);
    const second = mulberry32(seed);
    for (const word of expected) {
      expect(first() * 2 ** 32).toBe(word);
      expect(second() * 2 ** 32).toBe(word);
    }
  });
});
