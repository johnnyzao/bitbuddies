import { describe, expect, it, vi } from 'vitest';
import { OfficeRenderQueue } from './office-render-queue';
import { attachOfficeShortcuts, chooseOfficeAction } from './office-shortcuts';

const office = { typing: false, editorOpen: false, mock: false };

describe('office shortcuts', () => {
  it('respects inline editors and mock playback limits', () => {
    expect(chooseOfficeAction('T', office)).toBe('terminal');
    expect(chooseOfficeAction('P', office)).toBe('permission');
    expect(chooseOfficeAction('?', office)).toBe('help');
    expect(chooseOfficeAction('T', { ...office, typing: true })).toBeUndefined();
    expect(chooseOfficeAction('P', { ...office, editorOpen: true })).toBeUndefined();
    expect(chooseOfficeAction('L', { ...office, mock: true })).toBeUndefined();
  });

  it('only registers capabilities provided by the current office', () => {
    const port = new EventTarget();
    const overview = vi.fn();
    const release = attachOfficeShortcuts(port, {
      modalEscape: () => false, editing: () => false, followsText: () => false,
      mock: false, closeOffice: [], perform: { overview },
    });
    const press = (key: string, extra = {}) => port.dispatchEvent(
      Object.assign(new Event('keydown', { cancelable: true }), { key, ...extra }),
    );
    for (const key of ['T', 'L', 'M', 'P']) expect(press(key)).toBe(true);
    expect(press('j', { altKey: true, code: 'KeyJ' })).toBe(true);
    expect(press('O')).toBe(false);
    expect(overview).toHaveBeenCalledOnce();
    release();
    expect(press('O')).toBe(true);
  });

  it('does not close more than one visible layer or override a modal escape', () => {
    const port = new EventTarget();
    const top = vi.fn(() => false);
    const terminal = vi.fn(() => true);
    const drawer = vi.fn(() => true);
    const action = vi.fn();
    let modal = false;
    const release = attachOfficeShortcuts(port, {
      modalEscape: () => modal, editing: () => modal, followsText: () => false,
      mock: false, closeOffice: [top,terminal,drawer], perform: {
        search:action,help:action,follow:action,terminal:action,replay:action,permission:action,overview:action,day:action,dock:action,feed:action,
      },
    });
    const press = (key: string) => {
      const event = Object.assign(new Event('keydown',{cancelable:true}), {key});
      return !port.dispatchEvent(event);
    };
    expect(press('Escape')).toBe(true);
    expect(terminal).toHaveBeenCalledOnce();
    expect(drawer).not.toHaveBeenCalled();
    modal = true;
    expect(press('Escape')).toBe(false);
    expect(terminal).toHaveBeenCalledOnce();
    release();
    expect(press('?')).toBe(false);
    expect(action).not.toHaveBeenCalled();
  });
});

it('coalesces repaint bursts but still processes notices while a tab is hidden', () => {
  let hidden = false;
  const queue: Array<() => void> = [];
  const notices: Array<() => void> = [];
  const paint = vi.fn();
  const alert = vi.fn();
  const renderer = new OfficeRenderQueue({
    hidden: () => hidden, nextFrame: callback => queue.push(callback), idle: callback => notices.push(callback),
  }, paint, alert);
  renderer.changed();
  renderer.changed();
  hidden = true;
  renderer.changed();
  renderer.changed();
  expect(queue).toHaveLength(1);
  expect(notices).toHaveLength(1);
  notices.shift()!();
  expect(paint).not.toHaveBeenCalled();
  expect(alert).toHaveBeenCalledOnce();
  hidden = false;
  queue.shift()!();
  expect(paint).toHaveBeenCalledOnce();
});
