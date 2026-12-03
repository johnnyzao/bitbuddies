import { afterEach, expect, it, vi } from 'vitest';
import { loadWorldAssets } from './assets';
import { fitPainting, pickWallArt } from './render/office-wall-art';
import type { Sprite } from '../art/api';

afterEach(() => vi.unstubAllGlobals());

it('loads each local image once, skips broken entries, and chooses native artwork in catalogue order', async () => {
  const requested: string[] = [];
  class Picture {
    naturalWidth = 48;
    naturalHeight = 24;
    src = '';
    async decode() {
      requested.push(this.src);
      if (this.src.endsWith('broken.png')) throw Error('unavailable');
    }
  }
  vi.stubGlobal('Image', Picture);
  const piece = { kind: 'poster', file: '/pictures/poster.png' };
  const catalogue = [null, { kind: 'painting', id: 8, file: 'pictures/wide.png', framed: { file: 'broken.png' } },
    { ...piece, id: 'plain' }, { ...piece, id: 'coffee', variant: 'coffee' }, { ...piece, file: '../skip.png' }];
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ wallArt: catalogue })));
  const assets = await loadWorldAssets();
  expect(requested.sort()).toEqual(['/assets/broken.png', '/assets/pictures/poster.png', '/assets/pictures/wide.png']);
  expect(assets?.wallArt.map(p => [p.id, p.tiles])).toEqual([['8', 4], ['plain', 1], ['coffee', 1]]);
  expect(pickWallArt(assets, 'painting', 2, undefined, 0)).toBeNull();
  expect(pickWallArt(assets, 'poster', 1, 'coffee', 0)?.id).toBe('coffee');
  expect(pickWallArt(assets, 'poster', 1, 'other', -1)?.id).toBe('coffee');
  const paint = vi.fn();
  const sprite = { rects: { art: { x: 2, y: 1, w: 17, h: 31 } } } as Sprite;
  const painting = assets!.wallArt[0];
  const measure = vi.fn();
  fitPainting({ drawImage: paint } as unknown as CanvasRenderingContext2D, sprite, 20, 15, painting, measure);
  expect(paint).toHaveBeenCalledWith(painting.img, 15, 0, 17, 24, 22, 19, 17, 24);
  expect(measure).not.toHaveBeenCalled();
});

it('keeps the procedural scene available for missing catalogues and releases a discarded load', async () => {
  const stop = new AbortController();
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ wallArt: [] })));
  expect(await loadWorldAssets()).toBeNull();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('offline', { status: 404 })));
  expect(await loadWorldAssets()).toBeNull();
  vi.stubGlobal('Image', class {
    naturalWidth = 12; naturalHeight = 12;
    async decode() { stop.abort(); }
  });
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({ wallArt: [{ id: 'p', kind: 'poster', file: 'p.png' }] })));
  expect(await loadWorldAssets(stop.signal)).toBeNull();
});
