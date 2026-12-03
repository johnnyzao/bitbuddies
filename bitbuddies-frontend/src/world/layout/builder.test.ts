import { describe, expect, it } from 'vitest';
import { AreaBuilder } from './builder';

describe('office plan coordinates', () => {
  it('uses the same room origin for walls and routes but rounds only carpet images', () => {
    const area = new AreaBuilder('floor', 'cafe', { x: 16, y: 12, w: 16, h: 12 });
    area.floor('wood', .2, .4, 10.1, 4.3, 5);
    area.rug(.2, .4, 10.1, 4.3, '#17393c', 6);
    area.walk(1, 2, 14, 9);
    area.face(.5, 15, { base: '#abc', trim: '#abc' }, [{ lx: 7, w: 2 }]);
    expect(area.build().floors[0]).toMatchObject({ x: (16 + .2) * 16, y: (12 + .4) * 16, w: 10.1 * 16 });
    expect(area.build().rugs[0]).toMatchObject({ x: 259, y: 198, w: 162 });
    expect(area.build().walkable).toEqual([{ x: 17, y: 14, w: 14, h: 9 }]);
    expect(area.build().walls[0]).toMatchObject({ doorways: [{ x: 368, w: 32 }] });
  });

  it('keeps new seats linked to their fixture and gives shared benches one ID', () => {
    const area = new AreaBuilder('floor', 'lounge', { x: 0, y: 0, w: 16, h: 12 });
    const bench = area.furn('bench', 2, 4);
    const second = area.seat('bench', 'bench', 3, 4, 'up', undefined, { noFurniture: true, furnitureId: bench });
    const armchair = area.seat('armchair', 'armchair', 6, 3, 'down');
    expect(area.build().furniture.map(row => row.id)).toEqual([bench, 'floor#f2:armchair']);
    expect(second).toMatchObject({ id: 'floor#s1:bench', furnitureId: bench, x: 56, y: 77, sortY: 80.25 });
    expect(armchair).toMatchObject({ id: 'floor#s3:armchair', furnitureId: 'floor#f2:armchair', seated: true });
  });
});
