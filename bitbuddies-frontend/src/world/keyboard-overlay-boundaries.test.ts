import { afterEach, expect, it, vi } from 'vitest';
import type { Camera } from './camera';
import { attachInput } from './input';

afterEach(() => vi.unstubAllGlobals());

it('hands arrow keys back to the office after an overlay closes without stealing focus from controls', () => {
  const view = new EventTarget();
  const surface = Object.assign(new EventTarget(), { style: {} });
  const canvas = surface as unknown as HTMLCanvasElement;
  const panBy = vi.fn();
  const stop = (() => {
    vi.stubGlobal('window', view);
    return attachInput(canvas, { panBy } as unknown as Camera, {
      pick: () => null, click: vi.fn(), doubleClick: vi.fn(), hover: vi.fn(),
      interact: vi.fn(), overview: vi.fn(), zoomStep: vi.fn(),
    });
  })();

  const keyFrom = (target: object) => {
    const event = Object.defineProperties(new Event('keydown', { cancelable: true }), {
      key: { value: 'ArrowUp' }, target: { value: target },
    });
    view.dispatchEvent(event);
    return event.defaultPrevented;
  };

  let visible = false;
  let supportsPopover = true;
  let modal = false;
  const popover = {
    localName: 'aside',
    hasAttribute: (name: string) => name === 'popover',
    getAttribute: () => null,
    matches: (selector: string) => {
      if (!supportsPopover) throw new DOMException('Unsupported selector', 'SyntaxError');
      return selector === ':popover-open' && visible;
    },
  };
  vi.stubGlobal('document', { querySelectorAll: () => [
    { localName: 'dialog', hasAttribute: () => false, getAttribute: () => 'true' },
    { localName: 'section', hasAttribute: () => false, getAttribute: () => modal ? 'true' : null },
    popover,
  ] });
  const body = { tagName: 'BODY' };
  const button = { tagName: 'BUTTON', getAttribute: () => null };
  try {
    expect(keyFrom(button)).toBe(true);
    visible = true;
    expect(keyFrom(body)).toBe(false);
    visible = false;
    modal = true;
    expect(keyFrom(body)).toBe(false);
    modal = false;
    supportsPopover = false;
    expect(keyFrom(body)).toBe(true);
    expect(keyFrom({ tagName: 'INPUT' })).toBe(false);
    expect(keyFrom({ tagName: 'DIV', isContentEditable: true })).toBe(false);
    expect(panBy.mock.calls).toEqual([[0, 90], [0, 90]]);
  } finally { stop(); }
  expect(keyFrom(body)).toBe(false);
});
