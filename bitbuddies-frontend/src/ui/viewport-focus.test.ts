import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DBLCLICK_GUARD_MS, ViewportFocus, withinOffice } from './viewport-focus';

const agent = { type: 'agent', id: 'one' } as const;
const room = { type: 'room', id: 'two' } as const;

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('office viewport focus', () => {
  it('lets a second click resolve before inspecting a clipped agent', () => {
    const visit = vi.fn(), paint = vi.fn();
    const focus = new ViewportFocus(paint, visit);
    focus.external(null, agent);
    expect(focus.guarding).toBe(true);
    vi.advanceTimersByTime(DBLCLICK_GUARD_MS);
    expect(focus.guarding).toBe(false);
    expect(paint.mock.calls).toEqual([[true], [false]]);
    expect(visit).not.toHaveBeenCalled();
    vi.advanceTimersByTime(480);
    expect(visit).toHaveBeenCalledOnce();
  });

  it.each([130, 430])('does not pull the camera back from a gesture at %d ms', time => {
    const visit = vi.fn();
    const focus = new ViewportFocus(vi.fn(), visit);
    focus.external(null, agent);
    vi.advanceTimersByTime(time);
    focus.clear();
    vi.runAllTimers();
    expect(focus.guarding).toBe(false);
    expect(visit).not.toHaveBeenCalled();
  });

  it('keeps focus only for the selected target and cancels previous inspections', () => {
    const visit = vi.fn();
    const focus = new ViewportFocus(vi.fn(), visit);
    focus.external(null, agent);
    vi.advanceTimersByTime(DBLCLICK_GUARD_MS + 10);
    focus.external(agent, room);
    focus.set(room, 'option');
    expect(focus.resolve({ ...room })).toEqual({ target: room, follow: 'option' });
    expect(focus.resolve(agent)).toBeUndefined();
    vi.runAllTimers();
    expect(visit).not.toHaveBeenCalled();
  });

  it('treats the exact inner edges as visible', () => {
    const box = { top: 50, right: 90, bottom: 60, left: 10 };
    expect(withinOffice({ x: 10, y: 50 }, box, 200, 300)).toBe(true);
    expect(withinOffice({ x: 110, y: 240 }, box, 200, 300)).toBe(true);
    expect(withinOffice({ x: 111, y: 240 }, box, 200, 300)).toBe(false);
    expect(withinOffice(null, box, 200, 300)).toBe(false);
  });
});
