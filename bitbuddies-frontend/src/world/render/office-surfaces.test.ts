import { describe, expect, it, vi } from 'vitest';
import type { ArtModule } from '../../art/api';
import type { AreaLayout, FloorPatch, WallSegment } from '../layout/types';
import { OfficeSurfacePainter, wallRuns } from './office-surfaces';

const wallInk = { base: '#123456' } as WallSegment['style'];
const south: WallSegment = { kind: 'south', x: 16, y: 20, w: 32, style: wallInk };
const face: WallSegment = { kind: 'face', x: 0, y: 12, w: 32, style: wallInk, doorways: [{ x: 16, w: 16 }] };
const cap: WallSegment = { kind: 'cap', x: 0, y: 4, w: 32, h: 8, style: wallInk };

describe('office surface painting', () => {
  it('paints elevation runs before caps without reordering offsets within each run', () => {
    const south2 = { ...south, x: 40 };
    const source = [south, cap, face, south2];
    expect(wallRuns(source)).toEqual([face, south, south2, cap]);
    expect(source).toEqual([south, cap, face, south2]);
  });

  it('keeps doorway geometry and uses the appropriate fallback height for a missing wall sprite', () => {
    const ink = { fillRect: vi.fn(), fillStyle: '' };
    const drawWallFace = vi.fn();
    const art = { drawWallFace, drawSouthWall: () => { throw Error('unavailable'); } } as unknown as ArtModule;
    const ctx = ink as unknown as CanvasRenderingContext2D;
    const painter = new OfficeSurfacePainter(art, ctx);
    painter.wall(face);
    painter.wall(south);
    expect(drawWallFace).toHaveBeenCalledExactlyOnceWith(ctx, 0, 12, 32, wallInk, { doorways: face.doorways });
    expect(ink.fillStyle).toBe('#123456');
    expect(ink.fillRect).toHaveBeenCalledExactlyOnceWith(16, 20, 32, 16);
  });

  it('preserves the floor underlay and tint order before the rug pass', () => {
    const calls: string[] = [];
    const ink = {
      fillStyle: '',
      fillRect: () => calls.push(ink.fillStyle),
      save: () => calls.push('save'),
      restore: () => calls.push('restore'),
    };
    const art = {
      drawFloor: () => { throw Error('unavailable'); },
      drawRug: () => calls.push('rug'),
    } as unknown as ArtModule;
    const rect = { x: 12, y: 24, w: 32, h: 16 };
    const patch = { ...rect, kind: 'wood', seed: 1 } as FloorPatch;
    const layout = { floors: [patch], rugs: [{ ...rect, color: '#ff0000' }], floorTint: '#336699' } as AreaLayout;
    new OfficeSurfacePainter(art, ink as unknown as CanvasRenderingContext2D).tiles(layout, rect, 'none');
    expect(calls).toEqual(['#d9dde2', 'save', 'rgb(235,240,245)', 'restore', 'rug']);
  });
});
