import { describe, expect, it, vi } from 'vitest';
import { SpawnPopover, spawnPosition } from './spawn-popover';

describe('new agent popover', () => {
  it('aligns the panel with the launcher and holds a gutter at the edge', () => {
    expect(spawnPosition({ bottom: 47.6, right: 270 }, 400)).toEqual({ top: 56, right: 126 });
    expect(spawnPosition({ bottom: 23, right: 390 }, 390)).toEqual({ top: 31, right: 8 });
  });

  it.each([false, true])('keeps focus and expansion in sync without native popovers on a coarse pointer %s', coarse => {
    const style = {};
    const classes = new Set<string>();
    const root = Object.assign(new EventTarget(), {
      ownerDocument: { defaultView: { innerWidth: 400, matchMedia: () => ({ matches: coarse }) } },
      style,
      classList: { add: (value: string) => classes.add(value), remove: (value: string) => classes.delete(value) },
    }) as unknown as HTMLElement;
    const focus = vi.fn(), aria = vi.fn(), dismiss = vi.fn();
    const trigger = { getBoundingClientRect: () => ({ bottom: 46, right: 270 }), setAttribute: aria } as unknown as HTMLElement;
    const popover = new SpawnPopover(root, { focus } as unknown as HTMLElement, dismiss);
    popover.show(trigger);
    expect(classes.has('is-open')).toBe(true);
    expect(style).toEqual({ top: '54px', right: '126px' });
    expect(popover.open).toBe(true);
    expect(focus).toHaveBeenCalledTimes(coarse ? 0 : 1);
    popover.hide();
    expect(popover.open).toBe(false);
    expect(aria.mock.calls).toEqual([['aria-expanded', 'true'], ['aria-expanded', 'false']]);
    expect(dismiss).toHaveBeenCalledOnce();
  });
});
