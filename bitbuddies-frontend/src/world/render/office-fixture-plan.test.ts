import { expect, it, vi } from 'vitest';
import type { ArtModule, FurnitureSprites } from '../../art/api';
import type { AreaLayout } from '../layout/types';
import { furnitureSprites, mountOfficeWalls, type FurnVis } from './office-fixture-plan';

it('plans the live wall projections independently of the archive baked into the canvas', () => {
  const drawImage = vi.fn();
  const draw = { drawImage } as unknown as CanvasRenderingContext2D;
  const furnitureSprites = vi.fn(() => ({ base: { canvas: {}, ax: 2, ay: 5 } }));
  const art = { furnitureSprites } as unknown as ArtModule;
  const layout = {
    id: 'room',
    wallItems: [
      { id: 'poster', kind: 'poster', variant: 'wide', cx: 18, baseY: 28, on: 'face', order: 0 },
      { id: 'sign', kind: 'sign', cx: 28, baseY: 28, on: 'face', order: 1 },
      { id: 'clock', kind: 'clock', cx: 40, baseY: 28, on: 'face', order: 2 },
    ],
  } as AreaLayout;
  const plan = mountOfficeWalls(art, draw, layout, null);
  expect(plan.sign?.id).toBe('sign');
  expect(plan.wallItems.map(x => x.id)).toEqual(['clock']);
  expect(drawImage).toHaveBeenCalledExactlyOnceWith(expect.anything(), 16, 23);
  expect(furnitureSprites).toHaveBeenCalledExactlyOnceWith('poster', undefined, 0, { seed: expect.any(Number) });
});

it('keeps project art and avoids retrying missing textures each frame', () => {
  const custom = { base: { canvas: {} } } as FurnitureSprites;
  const shelf: FurnVis = { id: 'shelf', areaId: 'room', kind: 'plant_small', seed: 3, ax: 0, ay: 0, order: 0,
    frames: new Map([[0, custom]]) };
  const art = { furnitureSprites: vi.fn(() => null) } as unknown as ArtModule;
  expect(furnitureSprites(art, shelf)).toBe(custom);
  expect(furnitureSprites(art, shelf, 2)).toBeNull();
  expect(furnitureSprites(art, shelf, 2)).toBeNull();
  expect(art.furnitureSprites).toHaveBeenCalledExactlyOnceWith('plant_small', undefined, 2, { seed: 3 });
});
