import { expect, it, vi } from 'vitest';
import { noticeTarget } from './notice-target';

it('opens the current agent before falling back to the room on an office toast', () => {
  const room = vi.fn(() => true);
  const notice = { agentId: 'claude:7', roomId: 'project:4' };
  const lookup = { agent: () => true, store: { room } };
  expect(noticeTarget(lookup, notice, true)).toEqual({ type: 'agent', id: 'claude:7' });
  expect(room).not.toHaveBeenCalled();
  expect(noticeTarget({ ...lookup, agent: () => false }, notice, true)).toEqual({ type: 'room', id: 'project:4' });
});

it('does not open a stale agent or a room-only notice from a desktop notification', () => {
  const room = vi.fn(() => true);
  const lookup = { agent: () => false, store: { room } };
  expect(noticeTarget(lookup, { agentId: 'missing', roomId: 'office' }, false)).toBeNull();
  expect(noticeTarget(lookup, { roomId: 'office' }, false)).toBeNull();
  expect(room).not.toHaveBeenCalled();
  expect(noticeTarget({ ...lookup, store: { room: () => false } }, { roomId: 'missing' }, true)).toBeNull();
});
