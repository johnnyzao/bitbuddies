import { expect, it, vi } from 'vitest';
import type { OfficeStore } from '../net/store';
import { ReloadWindow } from './reload-window';
import { fixtureElement, officeElements } from './test-support/office-elements';
import { UpdateBanner } from './update';

it('keeps the first deadline across duplicate events and delayed browser ticks', () => {
  const gate = new ReloadWindow();
  expect(gate.claim()).toBe(false);
  gate.offer(100);
  expect(gate.read(100)).toEqual({ kind: 'waiting', seconds: 5, untilNext: 1000 });
  gate.offer(900);
  expect(gate.read(3850)).toEqual({ kind: 'waiting', seconds: 2, untilNext: 250 });
  expect(gate.read(5200)).toEqual({ kind: 'due' });
  expect(gate.claim()).toBe(true);
  expect(gate.claim()).toBe(false);
});

it('does not rearm the page reload after choosing Later and still permits one manual reload', () => {
  const { frame } = officeElements();
  vi.useFakeTimers();
  try {
    let receive = () => {};
    const store = { on: (_name: string, run: () => void) => { receive = run; } } as Pick<OfficeStore, 'on'>;
    const reload = vi.fn();
    const banner = fixtureElement(new UpdateBanner(store, reload).el);
    expect(banner.hidden).toBe(true);
    receive();
    const [refresh, later] = banner.querySelectorAll('button');
    const text = banner.querySelector('[role="status"]')!;
    expect(text.textContent).toContain('5 s');
    later.click();
    expect(later.disabled).toBe(true);
    expect(text.textContent).toContain('whenever you like');
    frame(8_000);
    receive();
    vi.advanceTimersByTime(8_000);
    expect(reload).not.toHaveBeenCalled();
    refresh.click();
    refresh.click();
    expect(reload).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
