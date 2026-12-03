import { describe, expect, it, vi } from 'vitest';
import type { Selection } from '../world/api';
import { OfficeSelection } from './office-selection';

const room = { type: 'room', id: 'ops' } as const;
const actor = { type: 'agent', id: 'ada' } as const;

function fixture(initial: Selection = null) {
  const events: unknown[][] = [];
  const selection = new OfficeSelection(initial, {
    focus: target => events.push(['focus', target]),
    releaseGuard: () => events.push(['release']),
    layout: refocus => events.push(['layout', selection.target, refocus]),
    external: (previous, next) => events.push(['gesture', previous, next]),
    commit: (target, options) => {
      events.push(['world', target, options]);
      commit(target);
    },
    changed: () => events.push(['render']),
  });
  const commit = vi.fn((target: Selection) => selection.accept(target));
  return { selection, events, commit };
}

describe('office selection', () => {
  it('reserves the drawer before a focused selection moves the camera', () => {
    const { selection, events } = fixture();
    selection.request(room, { focus: true });
    expect(events).toEqual([
      ['focus', room], ['release'], ['layout', room, false],
      ['world', room, { focus: true }], ['layout', room, false], ['render'],
    ]);
  });

  it('keeps canvas gestures and lost subjects on the guarded layout path', () => {
    const { selection, events } = fixture(actor);
    selection.accept(null);
    expect(events).toEqual([['gesture', actor, null], ['layout', null, true], ['render']]);
    selection.center();
    expect(events).toHaveLength(3);
  });

  it('restores the original layout on a failed camera request', () => {
    const { selection, events, commit } = fixture(actor);
    const failure = new Error('test failure');
    commit.mockImplementationOnce(() => { throw failure; });
    expect(() => selection.request(room)).toThrow(failure);
    expect(events.slice(-1)).toEqual([['layout', actor, true]]);
    selection.accept(room);
    expect(events.slice(-3)).toEqual([['gesture', actor, room], ['layout', room, true], ['render']]);
  });
});
