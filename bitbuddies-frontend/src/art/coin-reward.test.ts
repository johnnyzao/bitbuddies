/// <reference types="node" />

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { coinRewardBounds, coinRewardFrame, coinRewardScale } from './coin-reward';

describe('pennies envelope', () => {
  it('opens the tab before revealing the currency and lets the value settle before leaving', () => {
    expect(coinRewardFrame(0)).toEqual({ time: 0, paper: 1, coin: 0, value: 0 });
    expect(coinRewardFrame(539)).toEqual({ time: 520, paper: 1, coin: 0, value: 0 });
    expect(coinRewardFrame(540)).toEqual({ time: 540, paper: 1, coin: 1, value: 0 });
    expect(coinRewardFrame(740)).toMatchObject({ paper: 1, coin: 1, value: 1 });
    expect(coinRewardFrame(1040)).toMatchObject({ paper: 0, coin: 1, value: 1 });
    expect(coinRewardFrame(1810).coin).toBeLessThan(1);
    expect(coinRewardFrame(1900)).toMatchObject({ paper: 0, coin: 0, value: 0 });
  });

  it('accompanies zoom between reading limits', () => {
    expect(coinRewardScale(0.35)).toBe(1);
    expect(coinRewardScale(3)).toBe(2);
    expect(coinRewardScale(10)).toBe(4);
    expect(coinRewardBounds('+150', 2)).toEqual({ left: 34, right: 58, above: 52, below: 16 });
  });
});

it('prevents the return of inherited symbols and monetary sprite', () => {
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const sourceDirs = ['bitbuddies-frontend/src', 'shared/locales', 'identity/tostoes'];
  const files = sourceDirs.flatMap(dir => readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })
    .filter(file => /\.(?:ts|js|mjs|html|css|md)$/.test(file) && !file.endsWith('.test.ts'))
    .map(file => join(dir, file)));
  files.push('README.md');
  const legacyGlyph = new RegExp(`[${String.fromCodePoint(0x1fa99, 0x1f4b0)}]`, 'u');
  const legacyCode = /\\u\{(?:1fa99|1f4b0)\}|\\ud83e\\ude99|\\ud83d\\udcb0|\bCOIN_(?:BODY|EDGE|SHINE)\b|ui-social__purse/i;
  const matches = files.filter(file => {
    const source = readFileSync(join(root, file), 'utf8');
    return legacyGlyph.test(source) || legacyCode.test(source);
  });
  expect(matches).toEqual([]);
});
