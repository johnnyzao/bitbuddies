import { describe, expect, it, vi } from 'vitest';
import type { Selection } from './api';
import { OfficeInteraction } from './office-interaction';

const agent = { type: 'agent', id: 'a' } as const;
const room = { type: 'room', id: 'check' } as const;
function fixture() {
  let visible: Selection = agent;
  const focus = vi.fn(), follow = vi.fn(), cursor = vi.fn();
  const port = { hit: () => visible, focus, follow, cursor, exists: (target: NonNullable<Selection>) => target.id === visible?.id, followEnabled: () => true };
  return { mouse: new OfficeInteraction(port), focus, follow, cursor, locate: (next: Selection) => { visible = next; } };
}

describe('office selections and pointer', () => {
  it('can refocus without announcing the same target twice and prunes a target no longer in the scene', () => {
    const { mouse, focus, follow, locate } = fixture();
    const selected = vi.fn();
    const unbind = mouse.onSelect(selected);
    mouse.select(agent);
    mouse.select({ ...agent }, true);
    expect(selected).toHaveBeenCalledTimes(1);
    expect(focus).toHaveBeenCalledWith(agent);
    expect(follow.mock.calls).toEqual([['a'], ['a']]);
    locate(room);
    mouse.prune();
    expect(selected.mock.calls).toEqual([[agent], [null]]);
    expect(follow).toHaveBeenLastCalledWith(null);
    unbind();
    mouse.select(room);
    expect(selected).toHaveBeenCalledTimes(2);
  });

  it('rechecks a stationary pointer when the scene rebuilds, but never when it has left the canvas', () => {
    const { mouse, cursor, locate } = fixture();
    mouse.move(200, 300, true);
    expect(mouse.marks()).toMatchObject({ hover: 'a' });
    mouse.scanPointer();
    expect(cursor).toHaveBeenCalledTimes(1);
    mouse.resetHover(false);
    mouse.scanPointer();
    expect(cursor.mock.calls).toEqual([['a'], [null], ['a']]);
    mouse.resetHover(true);
    mouse.scanPointer();
    expect(cursor).toHaveBeenCalledTimes(4);
    locate(room);
    mouse.move(200, 300, true);
    expect(mouse.marks()).toMatchObject({ hover: null });
    expect(cursor).toHaveBeenCalledTimes(4);
  });
});
