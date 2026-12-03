import { expect, it, vi } from 'vitest';
import { PortraitAtlas, type AvatarSource } from './portrait-atlas';

const visitor: AvatarSource = { seed: 8, look: 'f', kind: 'main', parts: { skin: '#ffac84' } };

it('reuses the encoded image for equivalent appearance metadata at the same scale', () => {
  const draw = vi.fn(() => ({ url: 'fixture image', width: 14, height: 22 }));
  const atlas = new PortraitAtlas(draw);
  const original = atlas.reference(visitor, 2);
  const same = atlas.reference({ ...visitor, seed: 4, appearanceSeed: 8, parts: { skin: '#ffac84' } }, 2);
  expect(same.token).toBe(original.token);
  expect(same.read()).toBe(original.read());
  expect(draw).toHaveBeenCalledExactlyOnceWith({ seed: 8, look: 'f', sub: false, scale: 2, parts: visitor.parts });
});

it('renders a distinct image for the other scale, seed, role or edited parts', () => {
  const draw = vi.fn(() => ({ url: 'fixture image', width: 14, height: 22 }));
  const atlas = new PortraitAtlas(draw);
  const variants = [
    atlas.reference(visitor, 1),
    atlas.reference(visitor, 2),
    atlas.reference({ ...visitor, seed: 4 }, 2),
    atlas.reference({ ...visitor, kind: 'sub' }, 2),
    atlas.reference({ ...visitor, parts: { skin: '#ffac84', accessory: 'cap' } }, 2),
  ];
  expect(new Set(variants.map(variant => variant.token)).size).toBe(5);
  for (const variant of variants) variant.read();
  expect(draw).toHaveBeenCalledTimes(5);
});
