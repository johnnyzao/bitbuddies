import { describe, expect, it } from 'vitest';
import { HoverMotion } from './hover-motion';

describe('agent hint frame ownership', () => {
  it('does not draw a frame for the previous actor after moving to another', () => {
    const pending: (() => void)[] = [], removed: number[] = [], positioned: string[] = [];
    const motion = new HoverMotion({
      enqueue: fn => pending.push(fn) - 1,
      discard: id => { removed.push(id); },
    }, id => positioned.push(id));
    motion.follow('a');
    motion.follow('b');
    pending[0]();
    pending[1]();
    motion.follow(null);
    pending[2]();
    expect(removed).toEqual([0, 2]);
    expect(positioned).toEqual(['a', 'b', 'b']);
  });
});
