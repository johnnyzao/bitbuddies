import { afterEach, expect, it, vi } from 'vitest';
import type { Camera } from './camera';
import { attachInput, attachPlayerMovement, type Hit } from './input';

const origin = { left: 80, top: 45 };

class TestSurface extends EventTarget {
  style = { cursor: '', touchAction: '' };
  setPointerCapture = vi.fn();
  getBoundingClientRect() { return origin; }
}

function send(to: EventTarget, name: string, fields: Record<string, unknown> = {}) {
  const event = new Event(name, { cancelable: true });
  for (const [field, value] of Object.entries(fields)) Object.defineProperty(event, field, { value });
  to.dispatchEvent(event);
  return event;
}

function setup() {
  const win = new EventTarget();
  vi.stubGlobal('window', win);
  const surface = new TestSurface();
  const camera = { zoom: 2, panBy: vi.fn(), zoomAt: vi.fn(), settle: vi.fn() };
  const selected: Hit = { type: 'room', id: 'toolroom' };
  const controls = {
    pick: vi.fn(() => selected), click: vi.fn(), doubleClick: vi.fn(), hover: vi.fn(),
    interact: vi.fn(), overview: vi.fn(), zoomStep: vi.fn(), active: vi.fn(() => true), keys: vi.fn(() => true),
  };
  const cleanup = attachInput(surface as unknown as HTMLCanvasElement, camera as unknown as Camera, controls);
  return {
    win, surface, camera, selected, controls, cleanup,
    point: (name: string, x: number, y: number, pointerId = 11, pointerType = 'mouse') =>
      send(surface, name, { pointerId, pointerType, button: 0, clientX: x + origin.left, clientY: y + origin.top }),
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('distinguishes an office selection from a drag, hover and double click in canvas coordinates', () => {
  const { surface, camera, controls, point, cleanup, selected } = setup();
  point('pointermove', 8, 14);
  expect(controls.hover).toHaveBeenLastCalledWith(8, 14, true);
  point('pointerdown', 18, 30);
  point('pointermove', 19, 30);
  point('pointerup', 19, 30);
  expect(controls.click).toHaveBeenLastCalledWith(selected, { x: 19, y: 30 });
  point('pointerdown', 25, 30);
  point('pointermove', 34, 36);
  expect(surface.style.cursor).toBe('grabbing');
  point('pointerup', 34, 36);
  expect(camera.panBy).toHaveBeenCalledWith(9, 6);
  expect(controls.click).toHaveBeenCalledOnce();
  expect(controls.interact).toHaveBeenCalledOnce();
  send(surface, 'dblclick', { clientX: 92, clientY: 71 });
  expect(controls.doubleClick).toHaveBeenCalledWith(selected);
  expect(controls.pick).toHaveBeenLastCalledWith(12, 26);
  send(surface, 'pointerleave');
  expect(controls.hover).toHaveBeenLastCalledWith(0, 0, false);
  cleanup();
  point('pointermove', 40, 50);
  expect(controls.hover).toHaveBeenCalledTimes(2);
});

it('zooms a two-contact gesture around its midpoint and never selects a room on release', () => {
  const { camera, controls, point, cleanup } = setup();
  point('pointerdown', 20, 20, 1, 'touch');
  point('pointerdown', 40, 20, 2, 'touch');
  point('pointermove', 60, 20, 2, 'touch');
  expect(camera.panBy).toHaveBeenCalledWith(10, 0);
  expect(camera.zoomAt).toHaveBeenCalledWith(4, 40, 20, expect.any(Number), false);
  point('pointerup', 60, 20, 2, 'touch');
  point('pointerup', 20, 20, 1, 'touch');
  expect(camera.settle).toHaveBeenCalledOnce();
  expect(controls.click).not.toHaveBeenCalled();
  point('pointerdown', 20, 20, 5, 'touch');
  point('pointercancel', 20, 20, 5, 'touch');
  point('pointerup', 20, 20, 5, 'touch');
  expect(controls.click).not.toHaveBeenCalled();
  cleanup();
});

it('accumulates a small wheel gesture without stealing the browser zoom settling callback', () => {
  vi.useFakeTimers();
  const { surface, camera, controls, cleanup } = setup();
  const at = { clientX: 100, clientY: 60, deltaMode: 0 };
  expect(send(surface, 'wheel', { ...at, deltaY: 24 }).defaultPrevented).toBe(true);
  expect(controls.zoomStep).not.toHaveBeenCalled();
  send(surface, 'wheel', { ...at, deltaY: 27 });
  expect(controls.zoomStep).toHaveBeenCalledWith(-1, 20, 15);
  send(surface, 'wheel', { ...at, deltaY: -10, ctrlKey: true });
  expect(camera.zoomAt).toHaveBeenCalledWith(expect.any(Number), 20, 15, expect.any(Number), false);
  vi.advanceTimersByTime(180);
  expect(camera.settle).toHaveBeenCalledOnce();
  cleanup();
});

it('protects dialog and radio focus and keeps camera commands separate from visitor movement', () => {
  const { win, camera, controls, cleanup } = setup();
  const key = (name: string, extra: Record<string, unknown> = {}) => send(win, 'keydown', { key: name, ...extra });
  expect(key('ArrowRight', { target: { getAttribute: () => 'radio' } }).defaultPrevented).toBe(false);
  vi.stubGlobal('document', { querySelectorAll: () => [{ localName: 'dialog', hasAttribute: () => true }] });
  expect(key('D').defaultPrevented).toBe(false);
  vi.stubGlobal('document', { querySelectorAll: () => [] });
  expect(key('D').defaultPrevented).toBe(true);
  expect(camera.panBy).toHaveBeenLastCalledWith(-90, 0);
  expect(key('0').defaultPrevented).toBe(true);
  expect(controls.overview).toHaveBeenCalledOnce();
  key('+'); key('-');
  expect(controls.zoomStep.mock.calls).toEqual([[1], [-1]]);
  controls.keys.mockReturnValue(false);
  const visitor = vi.fn();
  const stop = new AbortController();
  attachPlayerMovement(() => true, visitor, stop.signal);
  expect(key('w', { shiftKey: true }).defaultPrevented).toBe(true);
  expect(visitor).toHaveBeenLastCalledWith({ dx: 0, dy: -1, run: true });
  key('ArrowRight', { shiftKey: true });
  expect(visitor).toHaveBeenLastCalledWith({ dx: 1, dy: -1, run: true });
  send(win, 'keyup', { key: 'w', shiftKey: false });
  expect(visitor).toHaveBeenLastCalledWith({ dx: 1, dy: 0, run: false });
  send(win, 'blur');
  expect(visitor).toHaveBeenLastCalledWith({ dx: 0, dy: 0, run: false });
  stop.abort();
  cleanup();
});
