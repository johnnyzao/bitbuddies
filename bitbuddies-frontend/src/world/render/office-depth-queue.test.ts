import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../../../shared/hash';
import { depthLayers, OfficeDepthQueue } from './office-depth-queue';

describe('office painter rows', () => {
  it('paints from the back and leaves equal-layer submissions stable', () => {
    const queue = new OfficeDepthQueue<string>();
    queue.put(30, 'vehicle', 'car');
    queue.put(30, 'person', 'first at 30');
    queue.put(10.5, 'foreground', 'front of low desk');
    queue.put(30, 'person', 'second at 30');
    queue.put(10, 'furniture', 'low desk');
    queue.put(30, 'street', 'planter');
    const commands: string[] = [];
    queue.paint(item => commands.push(item));
    expect(commands).toEqual(['low desk', 'front of low desk', 'first at 30', 'second at 30', 'planter', 'car']);
    queue.paint(item => commands.push(item));
    expect(commands).toHaveLength(6);
  });

  it('agrees with a stable full sort on colliding fractional depths', () => {
    const next = mulberry32(42);
    const queue = new OfficeDepthQueue<number>();
    for (let frame = 0; frame < 300; frame++) {
      const items = Array.from({ length: frame }, (_, id) => ({
        id, row: (Math.floor(next() * 40) - 20) / 2, priority: Math.floor(next() * depthLayers.length),
      }));
      for (const { id, row, priority } of items) queue.put(row, depthLayers[priority], id);
      const painted: number[] = [];
      queue.paint(id => painted.push(id));
      const sorted = items.sort((a, b) => a.row - b.row || a.priority - b.priority).map(item => item.id);
      expect(painted).toEqual(sorted);
    }
  });

  it('discards the current frame if a painter throws', () => {
    const queue = new OfficeDepthQueue<string>();
    queue.put(0, 'furniture', 'blocked');
    expect(() => queue.paint(() => { throw new Error('test painter'); })).toThrow('test painter');
    queue.put(0, 'furniture', 'new frame');
    const paints: string[] = [];
    queue.paint(value => paints.push(value));
    expect(paints).toEqual(['new frame']);
  });
});
