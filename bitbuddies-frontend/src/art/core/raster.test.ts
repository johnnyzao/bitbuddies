import { expect, it } from 'vitest';
import { mix, parseColor, tone, toHex, withAlpha } from './color';
import { PixelBuf } from './pixbuf';

it('converts the color spellings used by procedural artwork, including alpha', () => {
  expect(parseColor('#f680')).toEqual([255, 102, 136, 0]);
  expect(parseColor('rgb(100% 0% 50% / 25%)')).toEqual([255, 0, 128, 64]);
  expect(parseColor('hsl(-120 100% 50% / .1)')).toEqual([0, 0, 255, 26]);
  expect(toHex(300, -8, 8, 234)).toBe('#ff0008ea');
  expect(withAlpha('#fff', .5)).toBe('#ffffff80');
  expect(mix('#0000', '#ffff', .5)).toBe('#80808080');
  expect(tone('#ff0000cc', { h: 120 })).toBe('#00ff00cc');
});

it('composites source and destination layers without painting outside a clipped row', () => {
  const sprite = new PixelBuf(3, 2);
  sprite.rect(-1, 0, 3, 1, 'rgba(255,0,0,.5)');
  sprite.under(0, 0, '#0000ff');
  expect(Array.from(sprite.data.slice(0, 4))).toEqual([128, 0, 127, 255]);
  expect(sprite.alpha(2, 0)).toBe(0);
  expect(sprite.alpha(0, 1)).toBe(0);
  sprite.clearRect(-1, 0, 2, 1);
  expect(sprite.bounds()).toEqual({ x: 1, y: 0, w: 1, h: 1 });
});

it('draws a one-pixel outline and keeps clipped crop and mirror anchors', () => {
  const sprite = new PixelBuf(4, 3);
  sprite.put(1, 1, [225, 40, 30, 255]);
  sprite.outline();
  expect(sprite.countOpaque()).toBe(5);
  expect(sprite.alpha(0, 0)).toBe(0);
  const clipped = sprite.crop(-1, 0, 4, 3);
  expect(clipped.bounds()).toEqual({ x: 1, y: 0, w: 3, h: 3 });
  expect(clipped.flipped().bounds()).toEqual({ x: 0, y: 0, w: 3, h: 3 });
});
